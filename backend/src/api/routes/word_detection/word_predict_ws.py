"""WebSocket endpoint for word prediction: the browser segments each sign and sends
it as one ``predict_sign`` message; replies are matched by ``requestId``.

Connection caps, login, size limits and errors live in ``src.core.ws_guard``.
"""

from __future__ import annotations

from time import perf_counter
from typing import Annotated, Any, Literal

from fastapi import WebSocket
from pydantic import BaseModel, Field, ValidationError

from src.core.inference_pool import sign_inference_pool
from src.core.ws_guard import (
    SIGN_MESSAGE_LIMIT,
    InvalidMessage,
    PredictionFailed,
    serve_predictions,
)
from src.schemas.prediction_input import ShortText, SignFrame
from src.schemas.word_detection import SIGN_MAX_FRAMES
from src.services.word_detection.word_sign_prediction_service import (
    SIGN_DOMAINS,
    get_word_sign_prediction_service,
)

from .word_predict import build_sign_response

MessageId = Annotated[int, Field(ge=0, lt=2**53)]  # JavaScript's safe integers


class PredictSignMessage(BaseModel):
    """One recorded sign, segmented in the browser (wordSignSegmenter.ts)."""

    frames: list[SignFrame] = Field(min_length=1, max_length=SIGN_MAX_FRAMES)
    domain: Literal["education", "healthcare"] = "education"
    targetLabel: ShortText | None = None
    requestId: MessageId | None = None
    attemptId: MessageId | None = None


async def _handle(msg_type: str, data: dict[str, Any]) -> dict[str, Any]:
    if msg_type != "predict_sign":
        raise InvalidMessage("Unknown message type")
    try:
        message = PredictSignMessage.model_validate(data)
    except ValidationError:
        raise InvalidMessage("Invalid predict_sign message") from None

    started = perf_counter()
    try:
        result = await sign_inference_pool.run(
            get_word_sign_prediction_service().predict,
            message.frames,
            domain=message.domain,
            target_label=message.targetLabel,
        )
    except FileNotFoundError as exc:
        # Our own short text ("Sign model not found: <name>"), never a full path.
        raise PredictionFailed(str(exc)) from exc
    response = build_sign_response(
        result, result.domain, round((perf_counter() - started) * 1000, 2)
    )
    return {
        "type": "sign_prediction",
        "requestId": message.requestId,
        "attemptId": message.attemptId,
        "result": response.model_dump(),
    }


def _unavailable_reason() -> str | None:
    service = get_word_sign_prediction_service()
    if any(service.is_available(domain) for domain in SIGN_DOMAINS):
        return None
    return service.unavailable_reason("education") or "Word prediction model is not configured"


async def handle_websocket(websocket: WebSocket) -> None:
    await serve_predictions(
        websocket,
        name="Word prediction",
        message_limit=SIGN_MESSAGE_LIMIT,
        unavailable_reason=_unavailable_reason,
        handle=_handle,
    )
