"""WebSocket endpoint for real-time word prediction."""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from time import perf_counter

from fastapi import WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, ValidationError

from src.core.errors import (
    DATABASE_UNAVAILABLE_DETAIL,
    DATABASE_UNAVAILABLE_ERRORS,
    error_detail,
)
from src.db.session import SessionLocal
from src.ml.word_predictor import WORD_FEATURE_COUNT
from src.models.user import User
from src.services.word_detection.word_prediction_service import (
    get_word_prediction_service,
)
from src.services.word_detection.word_prediction_service_label_match import (
    get_word_label_match_prediction_service,
)
from src.utils.jwt_utils import verify_token

logger = logging.getLogger(__name__)


class AuthMessage(BaseModel):
    type: str = "auth"
    guestId: str | None = None
    token: str | None = None


class PredictMessage(BaseModel):
    type: str = "predict"
    features: list[float]
    target_label: str | None = None
    targetLabel: str | None = None
    requestId: int | None = None
    attemptId: int | None = None


class WsPredictResponse(BaseModel):
    type: str = "prediction"
    label: str | None
    confidence: float
    classIndex: int
    targetLabel: str | None = None
    labelMatches: bool | None = None
    requestId: int | None = None
    attemptId: int | None = None
    processingMs: float | None = None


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

    service = get_word_prediction_service()
    if not service.is_available:
        await websocket.send_json(
            WsErrorResponse(
                message=service.unavailable_reason
                or "Word prediction model is not configured"
            ).model_dump()
        )
        await websocket.close(code=status.WS_1011_INTERNAL_ERROR)
        return
    label_match_service = get_word_label_match_prediction_service()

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

            elif msg_type in {"predict", "predict_label_match"}:
                if not authenticated:
                    await websocket.send_json(
                        WsErrorResponse(message="Send auth message first").model_dump()
                    )
                    continue

                try:
                    pred_msg = PredictMessage(**data)
                except ValidationError as exc:
                    await websocket.send_json(
                        WsErrorResponse(message=f"Invalid predict message: {exc}").model_dump()
                    )
                    continue

                if len(pred_msg.features) != WORD_FEATURE_COUNT:
                    await websocket.send_json(
                        WsErrorResponse(
                            message=f"Expected {WORD_FEATURE_COUNT} features, got {len(pred_msg.features)}",
                            requestId=pred_msg.requestId, attemptId=pred_msg.attemptId
                        ).model_dump()
                    )
                    continue

                try:
                    started = perf_counter()
                    label_match = None
                    if msg_type == "predict_label_match":
                        # Inference is CPU-bound; run it off the event loop so
                        # REST requests (progress, curriculum) are not blocked.
                        label_match_result = await asyncio.to_thread(
                            label_match_service.predict_from_features_with_target,
                            pred_msg.features,
                            target_label=pred_msg.target_label or pred_msg.targetLabel,
                        )
                        result = label_match_result.base
                        label_match = label_match_result.label_match
                    else:
                        result = await asyncio.to_thread(
                            service.predict_from_features, pred_msg.features
                        )
                except Exception as exc:
                    logger.exception("Word prediction failed")
                    await websocket.send_json(WsErrorResponse(message=error_detail(exc, "Prediction failed"), requestId=pred_msg.requestId, attemptId=pred_msg.attemptId).model_dump())
                    continue

                await websocket.send_json(
                    WsPredictResponse(
                        requestId=pred_msg.requestId,
                        attemptId=pred_msg.attemptId,
                        processingMs=round((perf_counter() - started) * 1000, 2),
                        label=result.prediction.predicted_label,
                        confidence=result.match_confidence,
                        classIndex=result.prediction.predicted_class_index,
                        targetLabel=label_match.target_label if label_match else None,
                        labelMatches=label_match.label_matches if label_match else None,
                    ).model_dump()
                )

            else:
                await websocket.send_json(
                    WsErrorResponse(message=f"Unknown message type: {msg_type}").model_dump()
                )

    except WebSocketDisconnect:
        logger.info("Word prediction WebSocket disconnected (subject=%s)", subject_id)
    except Exception:
        logger.exception("Unexpected word prediction WebSocket error")
