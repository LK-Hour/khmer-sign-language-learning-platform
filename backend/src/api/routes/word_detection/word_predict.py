"""Word prediction endpoints: one recorded sign in, one word out (NumPy models, src/ml/sign_word)."""

from __future__ import annotations

import logging

from time import perf_counter
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status

from src.api.deps import GUEST_ID_HEADER, get_optional_user, require_user_or_guest
from src.api.rate_limits import prediction_limiters
from src.core.inference_pool import BUSY_DETAIL, InferenceBusy, sign_inference_pool
from src.models.user import User
from src.schemas.word_detection import (
    WordSignCandidate,
    WordSignPredictRequest,
    WordSignPredictResponse,
    WordSignStatusResponse,
)
from src.services.word_detection.word_sign_prediction_service import (
    SignDomain,
    WordSignPredictionResponse,
    get_word_sign_prediction_service,
)

logger = logging.getLogger(__name__)

router = APIRouter()


# ---------------------------------------------------------------------------
# Lessons, chapter practice and word translation
# ---------------------------------------------------------------------------
def build_sign_response(
    result: WordSignPredictionResponse, domain: SignDomain, processing_ms: float | None = None
) -> WordSignPredictResponse:
    """Shared by the REST endpoint and the WebSocket ``predict_sign`` message."""
    prediction = result.prediction
    if prediction is None:
        return WordSignPredictResponse(
            domain=domain, rejected=result.rejected, message=result.rejected_message,
            frames_used=result.frame_count, processing_ms=processing_ms,
        )
    return WordSignPredictResponse(
        domain=domain,
        label=prediction.result.predicted_label,
        confidence=prediction.result.confidence,
        class_index=prediction.result.predicted_class_index,
        top=[WordSignCandidate(label=label, confidence=conf) for label, conf in prediction.top],
        frames_used=prediction.frames_used,
        target_label=result.label_match.target_label if result.label_match else None,
        label_matches=result.label_match.label_matches if result.label_match else None,
        processing_ms=processing_ms,
    )


@router.get("/predict/sign/status", response_model=WordSignStatusResponse)
def word_sign_status(
    domain: Literal["education", "healthcare"] = Query("education"),
    user: User | None = Depends(get_optional_user),
    guest_id: str | None = Header(default=None, alias=GUEST_ID_HEADER),
) -> WordSignStatusResponse:
    require_user_or_guest(user, guest_id)
    service = get_word_sign_prediction_service()
    reason = service.unavailable_reason(domain)
    if reason:
        return WordSignStatusResponse(domain=domain, available=False, reason=reason)
    try:
        labels = service.labels(domain)
    except (OSError, ValueError) as exc:
        logger.error("Sign model failed to load: %s", exc)
        return WordSignStatusResponse(domain=domain, available=False, reason="Sign model failed to load")
    return WordSignStatusResponse(domain=domain, available=True, label_count=len(labels), labels=labels)


@router.post("/predict/sign", response_model=WordSignPredictResponse, dependencies=prediction_limiters)
def predict_sign(
    body: WordSignPredictRequest,
    user: User | None = Depends(get_optional_user),
    guest_id: str | None = Header(default=None, alias=GUEST_ID_HEADER),
) -> WordSignPredictResponse:
    """Classify one recorded sign (the browser segments the signs)."""
    require_user_or_guest(user, guest_id)
    service = get_word_sign_prediction_service()
    started = perf_counter()
    try:
        result = sign_inference_pool.run_blocking(
            service.predict, body.frames, domain=body.domain, target_label=body.target_label
        )
    except InferenceBusy as exc:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, BUSY_DETAIL, headers={"Retry-After": "2"}
        ) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
    return build_sign_response(result, result.domain, round((perf_counter() - started) * 1000, 2))
