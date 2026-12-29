from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from .prediction_input import HandFeatures, ShortText


class SentenceResponse(BaseModel):
    id: int
    text_kh: str
    text_en: str | None = None


class PracticeAttemptRequest(BaseModel):
    source: Literal["sample", "custom"]
    sentence_id: int | None = None
    # The database cannot store NUL characters.
    practiced_text: str = Field(max_length=500, pattern=r"^[^\x00]*$")
    character_count: int = Field(ge=0, le=500)
    accuracy_percent: float = Field(ge=0, le=100, allow_inf_nan=False)


class PracticeAttemptResponse(BaseModel):
    id: str
    source: str
    sentence_id: int | None = None
    practiced_text: str
    character_count: int
    accuracy_percent: float
    completed_at: datetime


class RecentPracticeResponse(BaseModel):
    source: str | None = None
    practiced_text: str | None = None
    accuracy_percent: float | None = None
    completed_at: datetime | None = None


class CustomHistoryEntryResponse(BaseModel):
    practiced_text: str
    completed_at: datetime


class HandPredictFeaturesRequest(BaseModel):
    features: HandFeatures
    handedness: ShortText | None = None
    target_label: ShortText | None = None


class HandPredictResponse(BaseModel):
    match_confidence: float
    predicted_class_index: int
    predicted_label: str | None = None
    handedness: str
    target_label: str | None = None
    label_matches: bool | None = None


class HandPredictStatusResponse(BaseModel):
    model_config = {"protected_namespaces": ()}

    available: bool
    model_loaded: bool = False
    label_count: int = 0
    output_class_count: int | None = None
