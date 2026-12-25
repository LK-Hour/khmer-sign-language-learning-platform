"""Result type shared by every word-detection predictor."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class WordPredictionResult:
    predicted_class_index: int
    predicted_label: str | None
    confidence: float
    probabilities: list[float]
