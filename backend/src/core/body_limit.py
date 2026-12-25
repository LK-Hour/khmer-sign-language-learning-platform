"""Reject oversized HTTP request bodies before anything buffers them.

FastAPI reads and parses the whole body *before* it runs the login dependency,
so a per-route check comes too late: the memory is already spent. This plain
ASGI middleware checks ``Content-Length`` first and then counts the bytes that
really arrive, because a chunked request does not announce its size.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping

from fastapi import HTTPException
from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from src.utils.jwt_utils import verify_token

KB = 1024
MB = 1024 * KB

DEFAULT_LIMIT = 256 * KB
BODY_TOO_LARGE_CODE = "body_too_large"

LimitRule = int | Callable[[Headers], int]


def _has_signed_token(headers: Headers) -> bool:
    scheme, _, token = headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        return False
    try:
        verify_token(token.strip())
    except HTTPException:
        return False
    return True


def _admin_media_limit(headers: Headers) -> int:
    """The route still checks for an admin; this only keeps strangers out."""
    return 51 * MB if _has_signed_token(headers) else DEFAULT_LIMIT


# (method, path) -> limit. Uploads get 1 MB on top of the handler's own file
# limit for the multipart envelope, so the handler's clearer message wins.
ROUTE_LIMITS: Mapping[tuple[str, str], LimitRule] = {
    ("POST", "/api/word_detection/practice/predict/sign"): 2 * MB,
    ("POST", "/api/word_detection/contributions"): 11 * MB,
    ("POST", "/api/admin/media"): _admin_media_limit,
}


class BodyLimitMiddleware:
    def __init__(
        self,
        app: ASGIApp,
        default_limit: int = DEFAULT_LIMIT,
        route_limits: Mapping[tuple[str, str], LimitRule] = ROUTE_LIMITS,
    ) -> None:
        self.app = app
        self.default_limit = default_limit
        self.route_limits = route_limits

    def _limit_for(self, scope: Scope, headers: Headers) -> int:
        rule = self.route_limits.get((scope["method"], scope["path"]), self.default_limit)
        return rule(headers) if callable(rule) else rule

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = Headers(scope=scope)
        limit = self._limit_for(scope, headers)
        too_large = JSONResponse(
            {"detail": "Request body too large", "code": BODY_TOO_LARGE_CODE}, status_code=413
        )

        declared = headers.get("content-length")
        # The length cap on the text avoids parsing an absurdly long number.
        if declared is not None and (
            not (declared.isascii() and declared.isdigit())
            or len(declared) > 15
            or int(declared) > limit
        ):
            await too_large(scope, receive, send)
            return

        received = 0
        exceeded = False
        response_started = False

        async def limited_receive() -> Message:
            # Over the limit, the app is told the client left: every reader
            # already handles that, however often it asks again.
            nonlocal received, exceeded
            if exceeded:
                return {"type": "http.disconnect"}
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > limit:
                    exceeded = True
                    return {"type": "http.disconnect"}
            return message

        async def limited_send(message: Message) -> None:
            nonlocal response_started
            if exceeded and not response_started:
                return  # the app's own error reply; ours is sent below
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        try:
            await self.app(scope, limited_receive, limited_send)
        except Exception:
            if not exceeded:
                raise
        if exceeded and not response_started:
            await too_large(scope, receive, send)
