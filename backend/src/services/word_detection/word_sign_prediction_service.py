"""Per-sign word prediction: one recorded sign in, one verdict out.

Word translation uses the domain the user picked. Lessons and chapter practice
send the education domain with a target word; when that word belongs only to
another domain's model (e.g. a healthcare lesson), that model is used instead. The browser segments the signs (wordSignSegmenter.ts:
"learning" / "translation" presets) and sends each finished sign once.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Literal

import numpy as np

from src.core.config import settings
from src.ml.label_match_filter import LabelMatchResult, filter_by_label_match
from src.ml.sign_word import SignRejected, SignWordPrediction, SignWordPredictor

SignDomain = Literal["education", "healthcare"]
SIGN_DOMAINS: tuple[SignDomain, ...] = ("education", "healthcare")


@dataclass(frozen=True)
class WordSignPredictionResponse:
    prediction: SignWordPrediction | None
    rejected: str | None  # "too_short" / "no_hands" when the sign failed the safety checks
    rejected_message: str | None
    label_match: LabelMatchResult | None
    frame_count: int
    domain: SignDomain = "education"  # the model that actually ran (see resolve_domain)


@lru_cache
def _predictor(path: Path) -> SignWordPredictor:
    return SignWordPredictor(path)


class WordSignPredictionService:
    @staticmethod
    def model_path(domain: SignDomain) -> Path:
        if domain == "education":
            return settings.word_sign_education_model_path
        if domain == "healthcare":
            return settings.word_sign_healthcare_model_path
        raise ValueError(f"Unknown domain: {domain}")

    def unavailable_reason(self, domain: SignDomain) -> str | None:
        if not settings.word_sign_enabled:
            return "Sign prediction is disabled"
        path = self.model_path(domain)
        if not path.is_file():
            return f"Sign model not found: {path.name}"
        return None

    def is_available(self, domain: SignDomain) -> bool:
        return self.unavailable_reason(domain) is None

    def metadata(self, domain: SignDomain) -> dict[str, object]:
        return _predictor(self.model_path(domain)).metadata()

    def labels(self, domain: SignDomain) -> list[str]:
        return _predictor(self.model_path(domain)).labels

    def resolve_domain(self, domain: SignDomain, target_label: str | None) -> SignDomain:
        """Use the model that knows ``target_label`` when the requested one does not."""
        if not target_label or not self.is_available(domain) or target_label in self.labels(domain):
            return domain
        for other in SIGN_DOMAINS:
            if other != domain and self.is_available(other) and target_label in self.labels(other):
                return other
        return domain

    def predict(
        self,
        frames: list[list[float]] | np.ndarray,
        *,
        domain: SignDomain,
        target_label: str | None = None,
    ) -> WordSignPredictionResponse:
        domain = self.resolve_domain(domain, target_label)
        reason = self.unavailable_reason(domain)
        if reason:
            raise FileNotFoundError(reason)
        array = np.asarray(frames, dtype=np.float32)
        predictor = _predictor(self.model_path(domain))
        try:
            prediction = predictor.predict(array)
        except SignRejected as exc:
            return WordSignPredictionResponse(None, exc.reason, str(exc), None, len(array), domain)
        label_match = (
            filter_by_label_match(prediction.result.predicted_label, target_label) if target_label else None
        )
        return WordSignPredictionResponse(prediction, None, None, label_match, len(array), domain)


@lru_cache
def get_word_sign_prediction_service() -> WordSignPredictionService:
    return WordSignPredictionService()
