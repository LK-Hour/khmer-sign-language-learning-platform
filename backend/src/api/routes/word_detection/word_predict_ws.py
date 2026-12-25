"""WebSocket endpoint for word prediction: the browser segments each sign and sends
it as one ``predict_sign`` message; replies are matched by ``requestId``."""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from time import perf_counter
from typing import Literal

from fastapi import WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, Field, ValidationError

from src.core.errors import (
    DATABASE_UNAVAILABLE_DETAIL,
    DATABASE_UNAVAILABLE_ERRORS,
    error_detail,
)
from src.db.session import SessionLocal
from src.schemas.word_detection import SIGN_MAX_FRAMES
from src.models.user import User
from src.services.word_detection.word_sign_prediction_service import (
    SIGN_DOMAINS,
    get_word_sign_prediction_service,
)
from src.utils.jwt_utils import verify_token

from .word_predict import build_sign_response

logger = logging.getLogger(__name__)


class AuthMessage(BaseModel):
    type: str = "auth"
    guestId: str | None = None
    token: str | None = None


class PredictSignMessage(BaseModel):
    """One recorded sign, segmented in the browser (wordSignSegmenter.ts)."""

    type: str = "predict_sign"
    frames: list[list[float]] = Field(min_length=1, max_length=SIGN_MAX_FRAMES)
    domain: Literal["education", "healthcare"] = "education"
    targetLabel: str | None = None
    requestId: int | None = None
    attemptId: int | None = None


class WsErrorResponse(BaseModel):
    type: str = "error"
    message: str
    requestId: int | None = None
    attemptId: int | None = None


def _authenticate_token(token: str) -> str | None:
    try:
        payload = verify_token(token)
    except Exception:
        return None

    user_id = payload.get("sub")
    if not user_id:
        return None

    try:
        uid = uuid.UUID(str(user_id))
    except ValueError:
        return None

    db = SessionLocal()
    try:
        user = db.query(User).filter(User.id == uid, User.is_active.is_(True)).first()
        return str(user.id) if user else None
    finally:
        db.close()


async def handle_websocket(websocket: WebSocket) -> None:
    await websocket.accept()

    sign_service = get_word_sign_prediction_service()
    if not any(sign_service.is_available(d) for d in SIGN_DOMAINS):
        reason = sign_service.unavailable_reason("education") or "Word prediction model is not configured"
        await websocket.send_json(WsErrorResponse(message=reason).model_dump())
        await websocket.close(code=status.WS_1011_INTERNAL_ERROR)
        return

    authenticated = False
    subject_id: str | None = None

    try:
        while True:
            raw = await websocket.receive_text()

            try:
                data = json.loads(raw)
            except json.JSONDecodeError:
                await websocket.send_json(WsErrorResponse(message="Invalid JSON").model_dump())
                continue

            msg_type = data.get("type", "")

            if msg_type == "auth":
                try:
                    auth = AuthMessage(**data)
                except ValidationError as exc:
                    await websocket.send_json(
                        WsErrorResponse(message=f"Invalid auth message: {exc}").model_dump()
                    )
                    continue

                if auth.guestId and auth.guestId.startswith("guest_"):
                    authenticated = True
                    subject_id = auth.guestId
                    await websocket.send_json({"type": "auth_ok"})
                elif auth.token:
                    try:
                        user_id = await asyncio.to_thread(_authenticate_token, auth.token)
                    except DATABASE_UNAVAILABLE_ERRORS:
                        await websocket.send_json(
                            WsErrorResponse(message=DATABASE_UNAVAILABLE_DETAIL).model_dump()
                        )
                        continue
                    if not user_id:
                        await websocket.send_json(
                            WsErrorResponse(message="Authentication required").model_dump()
                        )
                        continue
                    authenticated = True
                    subject_id = user_id
                    await websocket.send_json({"type": "auth_ok"})
                else:
                    await websocket.send_json(
                        WsErrorResponse(message="Authentication required").model_dump()
                    )
                    continue

            elif msg_type == "predict_sign":
                if not authenticated:
                    await websocket.send_json(
                        WsErrorResponse(message="Send auth message first").model_dump()
                    )
                    continue
                try:
                    sign_msg = PredictSignMessage(**data)
                except ValidationError as exc:
                    await websocket.send_json(
                        WsErrorResponse(
                            message=f"Invalid predict_sign message: {exc.errors()[0]['msg']}",
                            requestId=data.get("requestId"), attemptId=data.get("attemptId"),
                        ).model_dump()
                    )
                    continue
                started = perf_counter()
                try:
                    # CPU-bound: keep the event loop free for other connections.
                    sign_result = await asyncio.to_thread(
                        sign_service.predict, sign_msg.frames,
                        domain=sign_msg.domain, target_label=sign_msg.targetLabel,
                    )
                except (FileNotFoundError, ValueError) as exc:
                    await websocket.send_json(WsErrorResponse(
                        message=str(exc), requestId=sign_msg.requestId, attemptId=sign_msg.attemptId,
                    ).model_dump())
                    continue
                except Exception as exc:
                    logger.exception("Sign prediction failed")
                    await websocket.send_json(WsErrorResponse(
                        message=error_detail(exc, "Prediction failed"),
                        requestId=sign_msg.requestId, attemptId=sign_msg.attemptId,
                    ).model_dump())
                    continue
                response = build_sign_response(
                    sign_result, sign_result.domain, round((perf_counter() - started) * 1000, 2)
                )
                await websocket.send_json({
                    "type": "sign_prediction",
                    "requestId": sign_msg.requestId,
                    "attemptId": sign_msg.attemptId,
                    "result": response.model_dump(),
                })

            else:
                await websocket.send_json(
                    WsErrorResponse(message=f"Unknown message type: {msg_type}").model_dump()
                )

    except WebSocketDisconnect:
        logger.info("Word prediction WebSocket disconnected (subject=%s)", subject_id)
    except Exception:
        logger.exception("Unexpected word prediction WebSocket error")
