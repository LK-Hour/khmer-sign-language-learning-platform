"""
OAuth Request/Response Schemas
"""

from pydantic import AfterValidator, BaseModel, EmailStr, Field
from typing import Annotated, Optional
from datetime import datetime, timezone

from src.schemas.finger_spelling import MAX_SESSION_QUESTIONS


class OAuthLoginRequest(BaseModel):
    """OAuth login request-accepts id_token or access_token from provider."""
    code: str
    redirect_uri: Optional[str] = None
    guest_token: Optional[str] = None


class EmailLoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(max_length=256)
    remember_me: bool = False


class OAuthUserResponse(BaseModel):
    """OAuth user response"""
    id: str
    email: Optional[EmailStr] = None
    first_name: str
    last_name: Optional[str] = None
    picture: Optional[str] = None
    provider: str
    account_type: Optional[str] = None
    is_guest: Optional[bool] = None


class AuthTokenResponse(BaseModel):
    """Authentication token response"""
    access_token: str
    token_type: str = "bearer"
    user: OAuthUserResponse


class AccessTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: Optional[OAuthUserResponse] = None


# Guest progress comes from the browser's own storage. Odd values are moved into
# range, not refused: a refused import would fail again at every login, and one
# wrong clock or number must not cost a learner all their progress.
MAX_IMPORT_ATTEMPTS = 1000
_OLDEST_IMPORT = datetime(2020, 1, 1, tzinfo=timezone.utc)

ItemId = Annotated[int, Field(ge=1, le=2**63 - 1)]
ImportAttempts = Annotated[int, AfterValidator(lambda n: min(max(n, 0), MAX_IMPORT_ATTEMPTS))]
ImportQuestions = Annotated[int, AfterValidator(lambda n: min(max(n, 0), MAX_SESSION_QUESTIONS))]


def _import_score(value: float | None) -> float:
    return min(max(value or 0.0, 0.0), 100.0)


def _import_date(value: datetime | None) -> datetime | None:
    """Local time without a zone, as the progress tables store it."""
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    value = min(max(value, _OLDEST_IMPORT), datetime.now(timezone.utc))
    return value.astimezone().replace(tzinfo=None)


ImportDate = Annotated[datetime | None, AfterValidator(_import_date)]


class GuestLessonProgressImport(BaseModel):
    lesson_id: ItemId
    is_completed: bool = False
    attempt_count: ImportAttempts = 0
    completed_at: ImportDate = None


class GuestPracticeSummaryImport(BaseModel):
    lesson_id: ItemId
    attempt_count: ImportAttempts = 0
    completed_at: ImportDate = None


class GuestChapterPracticeImport(BaseModel):
    chapter_id: ItemId
    avg_score: Annotated[
        Annotated[float, Field(allow_inf_nan=False)] | None, AfterValidator(_import_score)
    ] = 0.0
    completed_at: ImportDate = None


class GuestUnitExerciseImport(BaseModel):
    unit_id: ItemId
    score: ImportQuestions
    max_score: ImportQuestions
    question_ids: list[int] = Field(default=[], max_length=MAX_SESSION_QUESTIONS)
    completed_at: ImportDate = None


class GuestProgressImportRequest(BaseModel):
    lessons: list[GuestLessonProgressImport] = Field(default=[], max_length=500)
    practice_summaries: list[GuestPracticeSummaryImport] = Field(default=[], max_length=500)
    last_accessed_lesson_id: ItemId | None = None
    chapter_practices: list[GuestChapterPracticeImport] = Field(default=[], max_length=200)
    unit_exercises: list[GuestUnitExerciseImport] = Field(default=[], max_length=50)


class GuestProgressImportResponse(BaseModel):
    imported_lessons: int
    skipped_lessons: int
    imported_chapter_practices: int = 0
    imported_unit_exercises: int = 0
