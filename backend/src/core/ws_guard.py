"""Shared protection for the three prediction WebSockets.

``serve_predictions`` owns everything except the prediction itself: connection
caps, message size, JSON checks, login, idle and login timeouts, and error
replies. Each track only supplies a ``handle`` function.

Close codes: the word client stops reconnecting on 1008 and 1011 and retries on
anything else, so timeouts use private 4xxx codes and misuse uses 1008.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from collections import Counter
from collections.abc import Awaitable, Callable
from typing import Any

from fastapi import WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, Field, ValidationError

from src.core.config import settings
from src.core.errors import (
    DATABASE_UNAVAILABLE_DETAIL,
    DATABASE_UNAVAILABLE_ERRORS,
    error_detail,
)
from src.core.inference_pool import InferenceBusy, hand_inference_pool
from src.db.session import SessionLocal
from src.dependencies.auth import user_from_access_token
from src.utils.guest_id import is_valid_guest_id

logger = logging.getLogger(__name__)

KB = 1024
PRE_LOGIN_MESSAGE_LIMIT = 4 * KB
HAND_MESSAGE_LIMIT = 16 * KB
SIGN_MESSAGE_LIMIT = 1024 * KB  # a full 240-frame sign is about 460 KB

LOGIN_TIMEOUT_SECONDS = 10.0
IDLE_TIMEOUT_SECONDS = 300.0
MAX_CONSECUTIVE_INVALID = 3

WS_CLOSE_LOGIN_TIMEOUT = 4408
WS_CLOSE_IDLE = 4000

Reply = dict[str, Any]
Handler = Callable[[str, dict[str, Any]], Awaitable[Reply]]


class InvalidMessage(Exception):
    """The client broke the protocol; three in a row close the socket."""


class PredictionFailed(Exception):
    """A prediction could not be made, but the client did nothing wrong."""


class AuthMessage(BaseModel):
    guestId: str | None = Field(default=None, max_length=100)
    token: str | None = Field(default=None, max_length=PRE_LOGIN_MESSAGE_LIMIT)


class ConnectionLimiter:
    """Counts open sockets in this process, per IP and in total.

    Only touched from the event loop, so no lock is needed.
    """

    def __init__(self) -> None:
        self._per_ip: Counter[str] = Counter()

    def acquire(self, ip: str) -> bool:
        if self._per_ip.total() >= settings.ws_max_connections:
            return False
        if self._per_ip[ip] >= settings.ws_max_connections_per_ip:
            return False
        self._per_ip[ip] += 1
        return True

    def release(self, ip: str) -> None:
        self._per_ip[ip] -= 1
        if self._per_ip[ip] <= 0:
            del self._per_ip[ip]


connections = ConnectionLimiter()


def _reject_constant(_: str) -> float:
    raise ValueError("NaN and Infinity are not valid JSON")


def parse_message(raw: str) -> dict[str, Any]:
    try:
        data = json.loads(raw, parse_constant=_reject_constant)
    except (ValueError, RecursionError):
        # ValueError covers JSONDecodeError and over-long integers.
        raise InvalidMessage("Invalid JSON") from None
    if not isinstance(data, dict):
        raise InvalidMessage("Expected a JSON object")
    return data


def _correlation(data: dict[str, Any]) -> Reply:
    """``requestId``/``attemptId`` to echo in an error, only if they are plain ints."""
    return {
        key: value
        for key in ("requestId", "attemptId")
        if type(value := data.get(key)) is int and abs(value) < 2**53
    }


def _active_user_id(token: str) -> str | None:
    """User id for a valid token of an active account. Blocking: uses the database."""
    db = SessionLocal()
    try:
        user = user_from_access_token(db, token)
        return str(user.id) if user else None
    finally:
        db.close()


async def _login(data: dict[str, Any]) -> str:
    """Return the subject id, or raise the reason for refusing."""
    try:
        auth = AuthMessage.model_validate(data)
    except ValidationError:
        raise InvalidMessage("Invalid auth message") from None
    if is_valid_guest_id(auth.guestId):
        return str(auth.guestId)
    if auth.token:
        try:
            user_id = await asyncio.to_thread(_active_user_id, auth.token)
        except DATABASE_UNAVAILABLE_ERRORS:
            raise PredictionFailed(DATABASE_UNAVAILABLE_DETAIL) from None
        if user_id:
            return user_id
    raise InvalidMessage("Authentication required")


async def serve_predictions(
    websocket: WebSocket,
    *,
    name: str,
    message_limit: int,
    unavailable_reason: Callable[[], str | None],
    handle: Handler,
) -> None:
    ip = websocket.client.host if websocket.client else "unknown"
    if not connections.acquire(ip):
        logger.warning("%s WebSocket refused: too many connections (ip=%r)", name, ip)
        await websocket.close(code=status.WS_1013_TRY_AGAIN_LATER)  # before accept: HTTP 403
        return
    try:
        await _serve(websocket, name, message_limit, unavailable_reason, handle)
    except WebSocketDisconnect:
        pass
    except Exception:
        logger.exception("Unexpected %s WebSocket error", name)
    finally:
        connections.release(ip)


async def _serve(
    websocket: WebSocket,
    name: str,
    message_limit: int,
    unavailable_reason: Callable[[], str | None],
    handle: Handler,
) -> None:
    await websocket.accept()

    async def send_error(message: str, data: dict[str, Any]) -> None:
        await websocket.send_json(
            {"type": "error", "message": message, "requestId": None, "attemptId": None}
            | _correlation(data)
        )

    if reason := unavailable_reason():
        await send_error(reason, {})
        await websocket.close(code=status.WS_1011_INTERNAL_ERROR)
        return

    subject: str | None = None
    invalid_in_a_row = 0
    login_deadline = time.monotonic() + LOGIN_TIMEOUT_SECONDS

    while True:
        timeout = IDLE_TIMEOUT_SECONDS if subject else login_deadline - time.monotonic()
        try:
            message = await asyncio.wait_for(websocket.receive(), max(timeout, 0))
        except asyncio.TimeoutError:
            await websocket.close(code=WS_CLOSE_IDLE if subject else WS_CLOSE_LOGIN_TIMEOUT)
            return
        if message["type"] == "websocket.disconnect":
            logger.info("%s WebSocket disconnected (subject=%r)", name, subject)
            return

        raw = message.get("text")
        size = len(raw) if raw is not None else len(message.get("bytes") or b"")
        if size > (message_limit if subject else PRE_LOGIN_MESSAGE_LIMIT):
            await websocket.close(code=status.WS_1009_MESSAGE_TOO_BIG)
            return

        data: dict[str, Any] = {}
        try:
            if raw is None:
                raise InvalidMessage("Expected a text message")
            data = parse_message(raw)
            msg_type = data.get("type")
            if msg_type == "auth":
                if subject:
                    raise InvalidMessage("Already authenticated")
                subject = await _login(data)
                reply: Reply = {"type": "auth_ok"}
            elif not subject:
                raise InvalidMessage("Send auth message first")
            else:
                reply = await handle(msg_type if isinstance(msg_type, str) else "", data)
        except InvalidMessage as exc:
            await send_error(str(exc), data)
            invalid_in_a_row += 1
            if invalid_in_a_row >= MAX_CONSECUTIVE_INVALID:
                await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
                return
            continue
        except (PredictionFailed, InferenceBusy) as exc:
            await send_error(str(exc), data)
            continue
        except Exception as exc:
            logger.exception("%s prediction failed", name)
            await send_error(error_detail(exc, "Prediction failed"), data)
            continue

        invalid_in_a_row = 0
        await websocket.send_json(reply)


def hand_prediction_handler(
    model: type[BaseModel], predict: Callable[[Any, bool], tuple[Any, Any]]
) -> Handler:
    """``handle`` for the finger and sentence tracks, which share one protocol.

    ``predict(message, match_target)`` returns ``(prediction, label_match | None)``.
    """
    async def handle(msg_type: str, data: dict[str, Any]) -> Reply:
        if msg_type not in {"predict", "predict_label_match"}:
            raise InvalidMessage("Unknown message type")
        try:
            message = model.model_validate(data)
        except ValidationError:
            raise InvalidMessage("Invalid predict message") from None
        base, match = await hand_inference_pool.run(
            predict, message, msg_type == "predict_label_match"
        )
        return {
            "type": "prediction",
            "label": base.prediction.predicted_label,
            "confidence": base.match_confidence,
            "handedness": base.features.handedness,
            "targetLabel": match.target_label if match else None,
            "labelMatches": match.label_matches if match else None,
        }

    return handle
