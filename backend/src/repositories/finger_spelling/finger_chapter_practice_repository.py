"""Data access for finger spelling chapter-level practice sessions."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from src.models.finger_spelling import (
    FingerPractice,
    FingerPracticeMedia,
    FingerUserPracticeProgress,
)
from src.models.media import Media


class FingerChapterPracticeRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    # ── FingerPractice rows (1:1 with chapter) ──────────────────────────────

    def get_practice_by_chapter(self, chapter_id: int) -> FingerPractice | None:
        stmt = select(FingerPractice).where(FingerPractice.chapter_id == chapter_id)
        return self.db.scalars(stmt).first()

    def get_or_create_practice(self, chapter_id: int, lesson_count: int) -> FingerPractice:
        practice = self.get_practice_by_chapter(chapter_id)
        if practice is not None:
            return practice
        practice = FingerPractice(
            chapter_id=chapter_id,
            lesson_count=lesson_count,
            is_active=True,
        )
        self.db.add(practice)
        self.db.flush()
        return practice

    # ── FingerUserPracticeProgress rows ──────────────────────────────────────

    def get_user_progress(
        self, user_id: uuid.UUID, practice_id: int
    ) -> FingerUserPracticeProgress | None:
        stmt = select(FingerUserPracticeProgress).where(
            FingerUserPracticeProgress.user_id == user_id,
            FingerUserPracticeProgress.finger_practice_id == practice_id,
        )
        return self.db.scalars(stmt).first()

    def upsert_user_progress(
        self,
        *,
        user_id: uuid.UUID,
        practice_id: int,
        avg_score: float,
        is_complete: bool,
    ) -> FingerUserPracticeProgress:
        progress = self.get_user_progress(user_id, practice_id)
        now = datetime.now()

        if progress is None:
            progress = FingerUserPracticeProgress(
                user_id=user_id,
                finger_practice_id=practice_id,
                is_complete=is_complete,
                is_locked=False,
                attempts=1,
                avg_score=avg_score,
                completed_at=now if is_complete else None,
            )
            self.db.add(progress)
        else:
            progress.attempts = (progress.attempts or 0) + 1
            progress.avg_score = avg_score
            if is_complete and not progress.is_complete:
                progress.is_complete = True
                progress.completed_at = now
            progress.updated_at = now

        self.db.flush()
        return progress

    def list_practice_medias(self, practice_id: int) -> list[Media]:
        stmt = (
            select(Media)
            .join(FingerPracticeMedia, FingerPracticeMedia.media_id == Media.id)
            .where(FingerPracticeMedia.practice_id == practice_id, Media.is_active.is_(True))
            .order_by(FingerPracticeMedia.id)
        )
        return list(self.db.scalars(stmt).all())

    def is_practice_complete(self, user_id: uuid.UUID, chapter_id: int) -> bool:
        practice = self.get_practice_by_chapter(chapter_id)
        if practice is None:
            return False
        progress = self.get_user_progress(user_id, practice.id)
        return progress is not None and progress.is_complete

    def list_completed_chapter_ids(self, user_id: uuid.UUID) -> set[int]:
        """Chapters whose practice the user finished."""
        stmt = (
            select(FingerPractice.chapter_id)
            .join(FingerUserPracticeProgress, FingerUserPracticeProgress.finger_practice_id == FingerPractice.id)
            .where(FingerUserPracticeProgress.user_id == user_id, FingerUserPracticeProgress.is_complete.is_(True))
        )
        return set(self.db.scalars(stmt).all())
