"""Shared business logic for linear curriculum locking (unit -> chapter -> lesson).

Both the finger-spelling and word-detection tracks unlock content linearly along
the full curriculum tree. Each track subclasses :class:`LinearLockingService` and
wires in its own repositories.
"""

from __future__ import annotations

import uuid
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from typing import ClassVar, Protocol

from sqlalchemy.orm import Session


class CurriculumLockingRepository(Protocol):
    def list_outline(self) -> Sequence: ...


class ProgressLockingRepository(Protocol):
    def list_lesson_states(self, user_id: uuid.UUID) -> Sequence: ...


@dataclass
class _Outline:
    # Lesson id -> the lesson before it (None for the very first one). Lessons
    # that learners cannot reach are left out.
    prior: dict[int, int | None] = field(default_factory=dict)
    chapter_lessons: dict[int, list[int]] = field(default_factory=dict)
    unit_chapters: dict[int, list[int]] = field(default_factory=dict)


class LinearLockingService:
    """
    Linear unlock along the full curriculum tree.

    Only the first lesson (unit 1, chapter 1, lesson 1 by ``order_index``) starts
    unlocked. Each next lesson unlocks when the immediately prior lesson in global
    order is completed.

    A chapter is locked when every lesson inside it is locked.
    A unit is locked when every chapter inside it is locked.

    One instance serves one request. It reads the curriculum once and each
    learner's progress once, then answers everything from memory. Nothing is
    shared between requests, so an answer is never out of date.
    """

    curriculum_repository_cls: ClassVar[type[CurriculumLockingRepository]]
    progress_repository_cls: ClassVar[type[ProgressLockingRepository]]

    def __init__(self, db: Session) -> None:
        self.curriculum = self.curriculum_repository_cls(db)
        self.progress = self.progress_repository_cls(db)
        self._outline: _Outline | None = None
        self._statuses: dict[uuid.UUID, dict[int, str]] = {}

    def forget_progress(self) -> None:
        """Call after writing progress, so the next answer reads it again."""
        self._statuses.clear()

    # ── What is loaded once ──────────────────────────────────────────────────

    def _get_outline(self) -> _Outline:
        if self._outline is None:
            outline = _Outline()
            previous: int | None = None
            for row in self.curriculum.list_outline():
                lessons = outline.chapter_lessons.setdefault(row.chapter_id, [])
                if row.lesson_id is not None:
                    lessons.append(row.lesson_id)
                    if row.unit_live and row.chapter_live:
                        outline.prior[row.lesson_id] = previous
                        previous = row.lesson_id
                if row.chapter_live:
                    chapters = outline.unit_chapters.setdefault(row.unit_id, [])
                    if row.chapter_id not in chapters:
                        chapters.append(row.chapter_id)
            self._outline = outline
        return self._outline

    def _get_statuses(self, user_id: uuid.UUID) -> dict[int, str]:
        if user_id not in self._statuses:
            self._statuses[user_id] = {
                row.lesson_id: (
                    "COMPLETED" if row.is_completed
                    else "IN_PROGRESS" if row.last_practiced_at is not None or row.attempts
                    else "NOT_STARTED"
                )
                for row in self.progress.list_lesson_states(user_id)
            }
        return self._statuses[user_id]

    # ── Locks ────────────────────────────────────────────────────────────────

    def is_lesson_locked(
        self, lesson_id: int, user_id: uuid.UUID | None, is_admin: bool = False
    ) -> bool:
        if is_admin:
            return False
        prior = self._get_outline().prior
        if lesson_id not in prior:
            return True
        prior_id = prior[lesson_id]
        return prior_id is not None and self.lesson_status(user_id, prior_id) != "COMPLETED"

    def is_chapter_locked(
        self, chapter_id: int, user_id: uuid.UUID | None, is_admin: bool = False
    ) -> bool:
        if is_admin:
            return False
        lessons = self._get_outline().chapter_lessons.get(chapter_id)
        # An empty chapter is not locked.
        return bool(lessons) and all(
            self.is_lesson_locked(lesson_id, user_id) for lesson_id in lessons
        )

    def is_unit_locked(
        self, unit_id: int, user_id: uuid.UUID | None, is_admin: bool = False
    ) -> bool:
        if is_admin:
            return False
        chapters = self._get_outline().unit_chapters.get(unit_id)
        return bool(chapters) and all(
            self.is_chapter_locked(chapter_id, user_id) for chapter_id in chapters
        )

    # ── Progress ─────────────────────────────────────────────────────────────

    def lesson_status(self, user_id: uuid.UUID | None, lesson_id: int) -> str:
        if user_id is None:
            return "NOT_STARTED"
        return self._get_statuses(user_id).get(lesson_id, "NOT_STARTED")

    def count_completed(self, user_id: uuid.UUID | None, lesson_ids: Iterable[int]) -> int:
        return sum(self.lesson_status(user_id, i) == "COMPLETED" for i in lesson_ids)

    def is_chapter_completed(
        self, user_id: uuid.UUID | None, chapter_id: int, is_admin: bool = False
    ) -> bool:
        """Every lesson is done, which unlocks the chapter's exercise and practice."""
        return is_admin or self._all_completed(
            user_id, self._get_outline().chapter_lessons.get(chapter_id, [])
        )

    def is_unit_completed(
        self, user_id: uuid.UUID | None, unit_id: int, is_admin: bool = False
    ) -> bool:
        """Every lesson is done, which unlocks the unit's exercise."""
        if is_admin:
            return True
        outline = self._get_outline()
        return self._all_completed(user_id, [
            lesson_id
            for chapter_id in outline.unit_chapters.get(unit_id, [])
            for lesson_id in outline.chapter_lessons[chapter_id]
        ])

    def _all_completed(self, user_id: uuid.UUID | None, lesson_ids: list[int]) -> bool:
        return bool(lesson_ids) and self.count_completed(user_id, lesson_ids) == len(lesson_ids)
