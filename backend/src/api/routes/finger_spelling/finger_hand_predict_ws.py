"""WebSocket endpoint for real-time hand prediction (streaming).

Connection caps, login, size limits and errors live in ``src.core.ws_guard``.
"""

from __future__ import annotations

from fastapi import WebSocket
from pydantic import BaseModel

from src.core.ws_guard import HAND_MESSAGE_LIMIT, hand_prediction_handler, serve_predictions
from src.schemas.prediction_input import HandFeatures, ShortText
from src.services.finger_spelling.hand_prediction_service import (
    get_hand_prediction_service,
)
from src.services.finger_spelling.hand_prediction_service_label_match import (
    get_hand_label_match_prediction_service,
)


class PredictMessage(BaseModel):
    features: HandFeatures
    handedness: ShortText = "Unknown"
    category: ShortText | None = None
    target_label: ShortText | None = None
    targetLabel: ShortText | None = None


def _predict(message: PredictMessage, match_target: bool):
    if match_target:
        result = get_hand_label_match_prediction_service().predict_from_features_with_target(
            message.features,
            handedness=message.handedness,
            category=message.category,
            target_label=message.target_label or message.targetLabel,
        )
        return result.base, result.label_match
    result = get_hand_prediction_service().predict_from_features(
        message.features, handedness=message.handedness, category=message.category
    )
    return result, None


_handle = hand_prediction_handler(PredictMessage, _predict)


def _unavailable_reason() -> str | None:
    if get_hand_prediction_service().is_available:
        return None
    return "Hand prediction model is not configured"


async def handle_websocket(websocket: WebSocket) -> None:
    """Handle a single WebSocket connection for real-time prediction."""
    await serve_predictions(
        websocket,
        name="Finger-spelling",
        message_limit=HAND_MESSAGE_LIMIT,
        unavailable_reason=_unavailable_reason,
        handle=_handle,
    )
