"""Pydantic schemas for the Word Detection track.

Frontend-facing shapes use camelCase field names aligned to
frontend/src/features/word-detection/types/curriculum.ts.
Admin shapes use snake_case and are WD-specific so that
`level` is never added to the shared admin/curriculum.py
(which would break the Finger Spelling admin endpoints).
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import List, Literal, Optional

from pydantic import BaseModel, Field

from .media import MediaResponse
from .percent import Percent
from .prediction_input import ShortText, SignFrame


# ── Internal / admin base schemas (snake_case) ────────────────────────────────

class WdUnitBase(BaseModel):
    name_en: str
    name_kh: str
    description_en: Optional[str] = None
    description_kh: Optional[str] = None
    order_index: int = 0
    is_active: bool = True


class WdChapterBase(BaseModel):
    unit_id: int
    name_en: str
    name_kh: str
    description_en: Optional[str] = None
    description_kh: Optional[str] = None
    order_index: int = 0
    level: int = 0
    is_active: bool = True


class WdLessonBase(BaseModel):
    chapter_id: int
    name_en: str
    name_kh: str
    description_en: Optional[str] = None
    description_kh: Optional[str] = None
    order_index: int = 0
    is_active: bool = True


# ── Frontend-aligned API shapes (/api/word_detection/*) ──────────────────────

class WdUnitResponse(BaseModel):
    """Mirrors WdUnit in the frontend curriculum types."""
    id: int
    title: str
    titleKh: str
    category: str | None = None
    categoryKh: str | None = None
    orderIndex: int
    chapterCount: int
    completedLessonCount: int
    totalLessonCount: int
    isLocked: bool = False
    isExerciseUnlocked: bool = False


class WdChapterResponse(BaseModel):
    """Mirrors WdChapter in the frontend curriculum types. Includes level."""
    id: int
    unitId: int
    title: str
    titleKh: str
    description: str | None = None
    descriptionKh: str | None = None
    orderIndex: int
    level: int
    lessonCount: int
    completedLessonCount: int
    isLocked: bool = False
    isPracticeUnlocked: bool = False
    isPracticeComplete: bool = False


class WdLessonResponse(BaseModel):
    """Mirrors WdLesson in the frontend curriculum types."""
    id: int
    chapterId: int
    word: str
    wordEn: str | None = None
    videoUrl: str
    orderIndex: int
    isLocked: bool
    progressStatus: str
    progressPercent: int = 0


class WdLessonDetailResponse(WdLessonResponse):
    """Mirrors WdLessonDetail-extends WdLessonResponse with descriptions."""
    description: str | None = None
    descriptionKh: str | None = None


class WdLessonLearningResponse(BaseModel):
    """One request for the learning page, with fresh per-user progress."""
    lesson: WdLessonDetailResponse
    chapter: WdChapterResponse
    unit: WdUnitResponse
    nextLessonId: int | None = None


# ── Exercise schemas ──────────────────────────────────────────────────────────

class WdExerciseOptionResponse(BaseModel):
    id: int
    option_text_en: str | None = None
    option_text_kh: str | None = None
    media_id: int | None = None
    order_index: int
    media: MediaResponse | None = None

    model_config = {"from_attributes": True}


class WdExerciseResponse(BaseModel):
    id: int
    lesson_id: int
    question_en: str
    question_kh: str
    exercise_type: str
    media_id: int | None = None
    order_index: int
    options: List[WdExerciseOptionResponse] = []
    media: MediaResponse | None = None

    model_config = {"from_attributes": True}


class WdExerciseSubmitRequest(BaseModel):
    selected_option_id: int | None = None
    selected_answer: str | None = None
    time_taken: int = 0


class WdExerciseSubmitResponse(BaseModel):
    is_correct: bool
    attempt_number: int
    lesson_id: int
    progress_id: uuid.UUID
    explanation_en: str | None = None
    explanation_kh: str | None = None


# ── Practice schemas ──────────────────────────────────────────────────────────

class WdPracticeAttemptRequest(BaseModel):
    accuracy: Percent | None = None
    label_matched: bool = False


class WdPracticeAttemptResponse(BaseModel):
    lesson_id: int
    accuracy: float | None = None
    lesson_completed: bool


# ── Chapter practice schemas ──────────────────────────────────────────────────

class WdPracticeItemResponse(BaseModel):
    lessonId: int
    wordId: int
    wordKh: str
    wordEn: str | None = None
    orderIndex: int
    practiceImageUrl: str


class WdChapterPracticeResponse(BaseModel):
    chapterId: int
    chapterTitle: str
    chapterTitleKh: str
    unitId: int
    unitTitle: str
    unitTitleKh: str
    isUnlocked: bool
    practiceId: int | None = None
    items: list[WdPracticeItemResponse] = []
    isComplete: bool = False
    attempts: int = 0
    avgScore: float = 0.0


class WdChapterPracticeResultRequest(BaseModel):
    avgScore: Percent
    isComplete: bool


class WdChapterPracticeResultResponse(BaseModel):
    chapterId: int
    practiceId: int
    avgScore: float
    isComplete: bool
    attempts: int


SIGN_MAX_FRAMES = 240  # the models use at most 180; a little slack for the browser's tail


class WordSignPredictRequest(BaseModel):
    """One recorded sign: raw (N, 258) landmark frames on a 30 fps grid."""

    frames: list[SignFrame] = Field(min_length=1, max_length=SIGN_MAX_FRAMES)
    domain: Literal["education", "healthcare"] = "education"
    target_label: ShortText | None = None


class WordSignCandidate(BaseModel):
    label: str
    confidence: float


class WordSignPredictResponse(BaseModel):
    """``rejected`` ("too_short" / "no_hands") means no prediction was made."""

    domain: Literal["education", "healthcare"]
    label: str | None = None
    confidence: float = 0.0
    class_index: int | None = None
    top: list[WordSignCandidate] = []
    rejected: str | None = None
    message: str | None = None
    frames_used: int = 0
    target_label: str | None = None
    label_matches: bool | None = None
    processing_ms: float | None = None


class WordSignStatusResponse(BaseModel):
    domain: Literal["education", "healthcare"]
    available: bool
    reason: str | None = None
    label_count: int = 0
    labels: list[str] = []


class WdContributionUploadResponse(BaseModel):
    id: uuid.UUID
    contribution_media_id: int
    status: str


# ── Progress schemas ──────────────────────────────────────────────────────────

class WdLessonProgressResponse(BaseModel):
    lessonId: int
    progressStatus: str
    isLocked: bool
    attemptCount: int
    lastPracticedAt: datetime | None = None
    completedAt: datetime | None = None


class WdChapterLessonProgressItem(BaseModel):
    lessonId: int
    orderIndex: int
    progressStatus: str
    isLocked: bool


class WdChapterProgressResponse(BaseModel):
    chapterId: int
    completedLessonCount: int
    totalLessonCount: int
    lessons: List[WdChapterLessonProgressItem] = []
