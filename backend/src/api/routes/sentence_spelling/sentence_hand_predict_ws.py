"""WebSocket endpoint for real-time sentence-spelling hand prediction (streaming).

Same protocol as ``finger_spelling/finger_hand_predict_ws.py`` (``auth`` /
``predict`` / ``predict_label_match``) against the sentence-spelling model.
Connection caps, login, size limits and errors live in ``src.core.ws_guard``.
"""

from __future__ import annotations

from fastapi import WebSocket
from pydantic import BaseModel

from src.core.ws_guard import HAND_MESSAGE_LIMIT, hand_prediction_handler, serve_predictions
from src.schemas.prediction_input import HandFeatures, ShortText
from src.services.sentence_spelling.sentence_hand_prediction_service import (
    get_sentence_hand_prediction_service,
)
from src.services.sentence_spelling.sentence_hand_prediction_service_label_match import (
    get_sentence_hand_label_match_prediction_service,
)


class PredictMessage(BaseModel):
    features: HandFeatures
    handedness: ShortText = "Unknown"
    target_label: ShortText | None = None
    targetLabel: ShortText | None = None


def _predict(message: PredictMessage, match_target: bool):
    if match_target:
        service = get_sentence_hand_label_match_prediction_service()
        result = service.predict_from_features_with_target(
            message.features,
            handedness=message.handedness,
            target_label=message.target_label or message.targetLabel,
        )
        return result.base, result.label_match
    result = get_sentence_hand_prediction_service().predict_from_features(
        message.features, handedness=message.handedness
    )
    return result, None


_handle = hand_prediction_handler(PredictMessage, _predict)


def _unavailable_reason() -> str | None:
    if get_sentence_hand_prediction_service().is_available:
        return None
    return "Sentence hand prediction model is not configured"


async def handle_websocket(websocket: WebSocket) -> None:
    """Handle a single WebSocket connection for real-time prediction."""
    await serve_predictions(
        websocket,
        name="Sentence-spelling",
        message_limit=HAND_MESSAGE_LIMIT,
        unavailable_reason=_unavailable_reason,
        handle=_handle,
    )
