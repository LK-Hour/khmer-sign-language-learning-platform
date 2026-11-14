"""WebSocket endpoint for real-time sentence-spelling hand prediction (streaming).

Mirrors ``finger_spelling/finger_hand_predict_ws.py``'s protocol exactly
(``auth`` / ``predict`` / ``predict_label_match``) against the sentence-
spelling model instead.
"""

from __future__ import annotations

import json
import logging
import uuid
from fastapi import WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, ValidationError

from src.core.errors import (
    DATABASE_UNAVAILABLE_DETAIL,
    DATABASE_UNAVAILABLE_ERRORS,
    error_detail,
)
from src.db.session import SessionLocal
from src.models.user import User
from src.services.sentence_spelling.sentence_hand_prediction_service import (
    get_sentence_hand_prediction_service,
)
from src.services.sentence_spelling.sentence_hand_prediction_service_label_match import (
    get_sentence_hand_label_match_prediction_service,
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
    handedness: str = "Unknown"
    target_label: str | None = None
    targetLabel: str | None = None


class WsPredictResponse(BaseModel):
    type: str = "prediction"
    label: str | None
    confidence: float
    handedness: str
    targetLabel: str | None = None
    labelMatches: bool | None = None


class WsErrorResponse(BaseModel):
    type: str = "error"
    message: str


def _authenticate_token(token: str) -> str | None:
    """Return the authenticated user id when a bearer token is valid."""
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
    """Handle a single WebSocket connection for real-time prediction."""
    await websocket.accept()

    service = get_sentence_hand_prediction_service()
    if not service.is_available:
        await websocket.send_json(
            WsErrorResponse(message="Sentence hand prediction model is not configured").model_dump()
        )
        await websocket.close(code=status.WS_1011_INTERNAL_ERROR)
        return
    label_match_service = get_sentence_hand_label_match_prediction_service()

    authenticated = False
    subject_id: str | None = None

    try:
        while True:
            raw = await websocket.receive_text()

            try:
                data = json.loads(raw)
            except json.JSONDecodeError:
                await websocket.send_json(
                    WsErrorResponse(message="Invalid JSON").model_dump()
                )
                continue

            msg_type = data.get("type", "")

            # ── Auth ───────────────────────────────────────────────────────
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
                        user_id = _authenticate_token(auth.token)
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

            # ── Predict ────────────────────────────────────────────────────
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

                if len(pred_msg.features) != 126:
                    await websocket.send_json(
                        WsErrorResponse(
                            message=f"Expected 126 features, got {len(pred_msg.features)}"
                        ).model_dump()
                    )
                    continue

                try:
                    label_match = None
                    if msg_type == "predict_label_match":
                        label_match_result = (
                            label_match_service.predict_from_features_with_target(
                                pred_msg.features,
                                handedness=pred_msg.handedness,
                                target_label=pred_msg.target_label or pred_msg.targetLabel,
                            )
                        )
                        result = label_match_result.base
                        label_match = label_match_result.label_match
                    else:
                        result = service.predict_from_features(
                            pred_msg.features,
                            handedness=pred_msg.handedness,
                        )
                except Exception as exc:
                    logger.exception("Prediction failed")
                    await websocket.send_json(
                        WsErrorResponse(message=error_detail(exc, "Prediction failed")).model_dump()
                    )
                    continue

                await websocket.send_json(
                    WsPredictResponse(
                        label=result.prediction.predicted_label,
                        confidence=result.match_confidence,
                        handedness=result.features.handedness,
                        targetLabel=label_match.target_label if label_match else None,
                        labelMatches=label_match.label_matches if label_match else None,
                    ).model_dump()
                )

            else:
                await websocket.send_json(
                    WsErrorResponse(message=f"Unknown message type: {msg_type}").model_dump()
                )

    except WebSocketDisconnect:
        logger.info("Sentence-spelling WebSocket disconnected (subject=%s)", subject_id)
    except Exception:
        logger.exception("Unexpected sentence-spelling WebSocket error")
