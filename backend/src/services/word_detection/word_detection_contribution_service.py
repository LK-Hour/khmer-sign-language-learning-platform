"""Accepting contributed sign videos."""

from __future__ import annotations

import logging
from uuid import UUID, uuid4

from fastapi import HTTPException, UploadFile, status
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from src.core.config import settings
from src.models.contribution_media import ContributionMedia
from src.models.media import MediaType
from src.models.publishable import live
from src.models.word_detection import (
    WordDetectionChapter,
    WordDetectionContribution,
    WordDetectionLesson,
    WordDetectionUnit,
    WordDetectionWord,
)
from src.services.word_detection.contribution_storage import (
    STORAGE_PREFIX,
    detect_video_extension,
    safe_path_part,
    storage_used_bytes,
)

logger = logging.getLogger(__name__)

MAX_UPLOAD_BYTES = 10 * 1024 * 1024

# Uploads take this lock one after another, so parallel ones cannot all pass a
# limit that only has room for one.
_UPLOAD_LOCK_ID = 7203401


class WordDetectionContributionService:
    def __init__(self, db: Session):
        self.db = db

    def get_word_by_label(self, label: str) -> WordDetectionWord | None:
        """An active word; a hidden one looks the same as a missing one."""
        return (
            self.db.query(WordDetectionWord)
            .filter(WordDetectionWord.word_kh == label, live(WordDetectionWord))
            .one_or_none()
        )

    def get_lesson(self, lesson_id: int | None) -> WordDetectionLesson | None:
        """A lesson that learners can open, so its chapter and unit are live too."""
        if lesson_id is None:
            return None
        return self.db.scalars(
            select(WordDetectionLesson)
            .join(WordDetectionChapter, WordDetectionLesson.chapter_id == WordDetectionChapter.id)
            .join(WordDetectionUnit, WordDetectionChapter.unit_id == WordDetectionUnit.id)
            .where(
                WordDetectionLesson.id == lesson_id,
                live(WordDetectionLesson),
                live(WordDetectionChapter),
                live(WordDetectionUnit),
            )
        ).one_or_none()

    def _check_quotas(self, *, size: int, user_id: UUID | None, guest_id: str | None) -> None:
        self.db.execute(text("SELECT pg_advisory_xact_lock(:id)"), {"id": _UPLOAD_LOCK_ID})
        owner = (
            WordDetectionContribution.user_id == user_id
            if user_id is not None
            else WordDetectionContribution.guest_id == guest_id
        )
        pending = self.db.scalar(
            select(func.count(WordDetectionContribution.id)).where(
                owner, WordDetectionContribution.status == "pending"
            )
        )
        if pending >= settings.contribution_max_pending_per_person:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="You have many videos waiting for review. Please try again later.",
            )
        if storage_used_bytes() + size > settings.contribution_max_storage_mb * 1024 * 1024:
            logger.error(
                "Contribution refused: storage limit of %d MB reached",
                settings.contribution_max_storage_mb,
            )
            raise HTTPException(
                status_code=status.HTTP_507_INSUFFICIENT_STORAGE,
                detail="Video donations are paused right now. Please try again later.",
            )

    def save_upload(
        self,
        *,
        upload: UploadFile,
        word: WordDetectionWord,
        lesson: WordDetectionLesson | None,
        user_id: UUID | None,
        guest_id: str | None,
    ) -> WordDetectionContribution:
        content = upload.file.read(MAX_UPLOAD_BYTES + 1)
        if len(content) > MAX_UPLOAD_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail="Video file is too large",
            )
        ext = detect_video_extension(content[:16])
        if ext is None:
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail="Uploaded file must be a WebM or MP4 video",
            )

        folder = safe_path_part(word.word_kh)
        filename = f"{folder}-contribution-{uuid4().hex}{ext}"
        file_path = settings.word_detection_contributions_dir / folder / filename

        try:
            self._check_quotas(size=len(content), user_id=user_id, guest_id=guest_id)
            file_path.parent.mkdir(parents=True, exist_ok=True)
            file_path.write_bytes(content)

            contribution_media = ContributionMedia(
                media_type=MediaType.VIDEO.value,
                file_url=f"{STORAGE_PREFIX}{folder}/{filename}",
            )
            self.db.add(contribution_media)
            self.db.flush()

            contribution = WordDetectionContribution(
                user_id=user_id,
                guest_id=guest_id,
                word_id=word.id,
                word_detection_lesson_id=lesson.id if lesson else None,
                filename=filename,
                contribution_media_id=contribution_media.id,
                status="pending",
                consent_version="deferred-v1",
                consent_given=False,
            )
            self.db.add(contribution)
            self.db.commit()
            self.db.refresh(contribution)
            return contribution
        except Exception:
            self.db.rollback()
            file_path.unlink(missing_ok=True)
            raise
