"""Data access for finger spelling curriculum (units -> chapters -> lessons -> letters).

Learner-facing queries: ``active_only=True`` restricts results to rows that are
both active (not soft-deleted) and published (confirm-publish workflow).
"""

from __future__ import annotations

from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session, joinedload

from src.models.finger_spelling import (
    FingerChapter,
    FingerLesson,
    FingerLessonLetter,
    FingerLetter,
    FingerLetterMedia,
    FingerUnit,
)
from src.models.media import Media
from src.models.publishable import live


class FingerCurriculumRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    # --- Units ---

    def list_units(self, *, active_only: bool = True) -> list[FingerUnit]:
        stmt = select(FingerUnit).order_by(FingerUnit.order_index)
        if active_only:
            stmt = stmt.where(live(FingerUnit))
        return list(self.db.scalars(stmt).all())

    def get_unit_by_id(self, unit_id: int, *, active_only: bool = True) -> FingerUnit | None:
        stmt = select(FingerUnit).where(FingerUnit.id == unit_id)
        if active_only:
            stmt = stmt.where(live(FingerUnit))
        return self.db.scalars(stmt).first()

    def count_chapters(self, unit_id: int, *, active_only: bool = True) -> int:
        stmt = select(func.count()).select_from(FingerChapter).where(FingerChapter.unit_id == unit_id)
        if active_only:
            stmt = stmt.where(live(FingerChapter))
        return int(self.db.scalar(stmt) or 0)

    def count_lessons_in_unit(self, unit_id: int, *, active_only: bool = True) -> int:
        stmt = (
            select(func.count())
            .select_from(FingerLesson)
            .join(FingerChapter, FingerLesson.chapter_id == FingerChapter.id)
            .where(FingerChapter.unit_id == unit_id)
        )
        if active_only:
            stmt = stmt.where(live(FingerLesson), live(FingerChapter))
        return int(self.db.scalar(stmt) or 0)

    # --- Chapters ---

    def list_chapters_by_unit(self, unit_id: int, *, active_only: bool = True) -> list[FingerChapter]:
        stmt = (
            select(FingerChapter)
            .where(FingerChapter.unit_id == unit_id)
            .order_by(FingerChapter.order_index)
        )
        if active_only:
            stmt = stmt.where(live(FingerChapter))
        return list(self.db.scalars(stmt).all())

    def get_chapter_by_id(self, chapter_id: int, *, active_only: bool = True) -> FingerChapter | None:
        stmt = select(FingerChapter).where(FingerChapter.id == chapter_id)
        if active_only:
            stmt = stmt.where(live(FingerChapter))
        return self.db.scalars(stmt).first()

    def count_lessons(self, chapter_id: int, *, active_only: bool = True) -> int:
        stmt = select(func.count()).select_from(FingerLesson).where(FingerLesson.chapter_id == chapter_id)
        if active_only:
            stmt = stmt.where(live(FingerLesson))
        return int(self.db.scalar(stmt) or 0)

    # --- Lessons ---

    def list_lessons_by_chapter(self, chapter_id: int, *, active_only: bool = True) -> list[FingerLesson]:
        stmt = (
            select(FingerLesson)
            .where(FingerLesson.chapter_id == chapter_id)
            .order_by(FingerLesson.order_index)
        )
        if active_only:
            stmt = stmt.where(live(FingerLesson))
        return list(self.db.scalars(stmt).all())

    def get_lesson_by_id(self, lesson_id: int, *, active_only: bool = True) -> FingerLesson | None:
        stmt = select(FingerLesson).where(FingerLesson.id == lesson_id)
        if active_only:
            stmt = stmt.where(live(FingerLesson))
        return self.db.scalars(stmt).first()

    def get_lesson_in_hierarchy(
        self,
        unit_id: int,
        chapter_id: int,
        lesson_id: int,
        *,
        active_only: bool = True,
    ) -> FingerLesson | None:
        stmt = (
            select(FingerLesson)
            .join(FingerChapter, FingerLesson.chapter_id == FingerChapter.id)
            .where(
                FingerLesson.id == lesson_id,
                FingerLesson.chapter_id == chapter_id,
                FingerChapter.unit_id == unit_id,
            )
        )
        if active_only:
            stmt = stmt.where(
                live(FingerLesson),
                live(FingerChapter),
            )
        return self.db.scalars(stmt).first()

    def get_lesson_with_chapter(self, lesson_id: int, *, active_only: bool = True) -> FingerLesson | None:
        stmt = (
            select(FingerLesson)
            .options(joinedload(FingerLesson.chapter).joinedload(FingerChapter.unit))
            .where(FingerLesson.id == lesson_id)
        )
        if active_only:
            stmt = stmt.where(live(FingerLesson))
        return self.db.scalars(stmt).first()

    # --- Letters ---

    def list_letters_for_lesson(
        self, lesson_id: int, *, active_only: bool = True
    ) -> list[tuple[FingerLessonLetter, FingerLetter]]:
        stmt = (
            select(FingerLessonLetter, FingerLetter)
            .join(FingerLetter, FingerLessonLetter.letter_id == FingerLetter.id)
            .where(FingerLessonLetter.lesson_id == lesson_id)
            .order_by(FingerLessonLetter.order_index)
        )
        if active_only:
            stmt = stmt.where(FingerLetter.is_active.is_(True))
        return list(self.db.execute(stmt).all())

    def get_letter_by_id(self, letter_id: int, *, active_only: bool = True) -> FingerLetter | None:
        stmt = select(FingerLetter).where(FingerLetter.id == letter_id)
        if active_only:
            stmt = stmt.where(FingerLetter.is_active.is_(True))
        return self.db.scalars(stmt).first()

    def list_medias_for_letter(self, letter_id: int) -> list[Media]:
        stmt = (
            select(Media)
            .join(FingerLetterMedia, FingerLetterMedia.media_id == Media.id)
            .where(FingerLetterMedia.letter_id == letter_id, Media.is_active.is_(True))
            .order_by(FingerLetterMedia.id)
        )
        return list(self.db.scalars(stmt).all())

    def list_medias_for_letters(self, letter_ids: list[int]) -> dict[int, list[Media]]:
        """Batch version of ``list_medias_for_letter``-one query instead of N.

        Returns a dict keyed by letter_id so callers building a tree can look
        up each letter's medias without an extra round-trip per letter.
        """
        if not letter_ids:
            return {}
        stmt = (
            select(FingerLetterMedia.letter_id, Media)
            .join(Media, FingerLetterMedia.media_id == Media.id)
            .where(FingerLetterMedia.letter_id.in_(letter_ids), Media.is_active.is_(True))
            .order_by(FingerLetterMedia.letter_id, FingerLetterMedia.id)
        )
        result: dict[int, list[Media]] = {letter_id: [] for letter_id in letter_ids}
        for letter_id, media in self.db.execute(stmt).all():
            result[letter_id].append(media)
        return result

    def get_primary_letter_for_lesson(
        self, lesson_id: int, *, active_only: bool = True
    ) -> FingerLetter | None:
        """Return the first letter linked to a lesson (1:1 in current seed data)."""
        rows = self.list_letters_for_lesson(lesson_id, active_only=active_only)
        if not rows:
            return None
        return rows[0][1]

    def get_primary_letters_for_lessons(
        self, lesson_ids: list[int], *, active_only: bool = True
    ) -> dict[int, FingerLetter]:
        """Batch version of ``get_primary_letter_for_lesson``-one query
        instead of N. Returns a dict keyed by lesson_id (lessons with no
        linked letter are simply absent from the result)."""
        if not lesson_ids:
            return {}
        stmt = (
            select(FingerLessonLetter, FingerLetter)
            .join(FingerLetter, FingerLessonLetter.letter_id == FingerLetter.id)
            .where(FingerLessonLetter.lesson_id.in_(lesson_ids))
            .order_by(FingerLessonLetter.lesson_id, FingerLessonLetter.order_index)
        )
        if active_only:
            stmt = stmt.where(FingerLetter.is_active.is_(True))
        result: dict[int, FingerLetter] = {}
        for junction, letter in self.db.execute(stmt).all():
            # First row per lesson_id wins (ordered by order_index above),
            # matching get_primary_letter_for_lesson's "first letter" semantics.
            result.setdefault(junction.lesson_id, letter)
        return result

    def get_letter_by_kh(self, letter_kh: str, *, active_only: bool = True) -> FingerLetter | None:
        stmt = select(FingerLetter).where(FingerLetter.letter_kh == letter_kh)
        if active_only:
            stmt = stmt.where(FingerLetter.is_active.is_(True))
        return self.db.scalars(stmt).first()

    def get_letters_by_kh(self, letters_kh: list[str]) -> dict[str, FingerLetter]:
        """Active letters by their Khmer text, in one query."""
        stmt = select(FingerLetter).where(
            FingerLetter.letter_kh.in_(letters_kh), FingerLetter.is_active.is_(True)
        )
        return {letter.letter_kh: letter for letter in self.db.scalars(stmt)}

    def letter_belongs_to_lesson(
        self, lesson_id: int, letter_id: int, *, active_only: bool = True
    ) -> bool:
        stmt = select(FingerLessonLetter.id).where(
            FingerLessonLetter.lesson_id == lesson_id,
            FingerLessonLetter.letter_id == letter_id,
        )
        if active_only:
            stmt = stmt.join(FingerLetter, FingerLessonLetter.letter_id == FingerLetter.id).where(
                FingerLetter.is_active.is_(True)
            )
        return self.db.scalar(stmt) is not None

    def list_lesson_paths_for_letter(
        self, letter_id: int, *, active_only: bool = True
    ) -> list[tuple[FingerLesson, FingerChapter, FingerUnit]]:
        stmt = (
            select(FingerLesson, FingerChapter, FingerUnit)
            .join(FingerLessonLetter, FingerLessonLetter.lesson_id == FingerLesson.id)
            .join(FingerChapter, FingerLesson.chapter_id == FingerChapter.id)
            .join(FingerUnit, FingerChapter.unit_id == FingerUnit.id)
            .where(FingerLessonLetter.letter_id == letter_id)
            .order_by(FingerUnit.order_index, FingerChapter.order_index, FingerLesson.order_index)
        )
        if active_only:
            stmt = stmt.where(
                live(FingerLesson),
                live(FingerChapter),
                live(FingerUnit),
            )
        return list(self.db.execute(stmt).all())

    def list_lesson_paths_for_letters(
        self, letter_ids: list[int]
    ) -> dict[int, list[tuple[FingerLesson, FingerChapter, FingerUnit]]]:
        """Live lesson paths of many letters in one query, keyed by letter_id."""
        result: dict[int, list] = {letter_id: [] for letter_id in letter_ids}
        if not letter_ids:
            return result
        stmt = (
            select(FingerLessonLetter.letter_id, FingerLesson, FingerChapter, FingerUnit)
            .join(FingerLesson, FingerLessonLetter.lesson_id == FingerLesson.id)
            .join(FingerChapter, FingerLesson.chapter_id == FingerChapter.id)
            .join(FingerUnit, FingerChapter.unit_id == FingerUnit.id)
            .where(
                FingerLessonLetter.letter_id.in_(letter_ids),
                live(FingerLesson),
                live(FingerChapter),
                live(FingerUnit),
            )
            .order_by(FingerUnit.order_index, FingerChapter.order_index, FingerLesson.order_index)
        )
        for letter_id, lesson, chapter, unit in self.db.execute(stmt).all():
            result[letter_id].append((lesson, chapter, unit))
        return result

    def list_lesson_ids_for_chapter(self, chapter_id: int, *, active_only: bool = True) -> list[int]:
        lessons = self.list_lessons_by_chapter(chapter_id, active_only=active_only)
        return [lesson.id for lesson in lessons]

    def list_lesson_ids_for_unit(self, unit_id: int, *, active_only: bool = True) -> list[int]:
        stmt = (
            select(FingerLesson.id)
            .join(FingerChapter, FingerLesson.chapter_id == FingerChapter.id)
            .where(FingerChapter.unit_id == unit_id)
            .order_by(FingerChapter.order_index, FingerLesson.order_index)
        )
        if active_only:
            stmt = stmt.where(
                live(FingerLesson),
                live(FingerChapter),
            )
        return list(self.db.scalars(stmt).all())

    def list_lessons_in_curriculum_order(
        self, *, active_only: bool = True
    ) -> list[FingerLesson]:
        """All lessons flattened in unit -> chapter -> lesson order."""
        stmt = (
            select(FingerLesson)
            .join(FingerChapter, FingerLesson.chapter_id == FingerChapter.id)
            .join(FingerUnit, FingerChapter.unit_id == FingerUnit.id)
            .order_by(
                FingerUnit.order_index,
                FingerChapter.order_index,
                FingerLesson.order_index,
            )
        )
        if active_only:
            stmt = stmt.where(
                live(FingerLesson),
                live(FingerChapter),
                live(FingerUnit),
            )
        return list(self.db.scalars(stmt).all())

    def get_first_lesson_in_curriculum(
        self, *, active_only: bool = True
    ) -> FingerLesson | None:
        lessons = self.list_lessons_in_curriculum_order(active_only=active_only)
        return lessons[0] if lessons else None

    def list_outline(self) -> list:
        """Ids of every chapter with its live lessons, in curriculum order.

        Hidden units and chapters are included but marked, and a chapter without
        live lessons has one row with an empty ``lesson_id``.
        """
        stmt = (
            select(
                FingerUnit.id.label("unit_id"),
                live(FingerUnit).label("unit_live"),
                FingerChapter.id.label("chapter_id"),
                live(FingerChapter).label("chapter_live"),
                FingerLesson.id.label("lesson_id"),
            )
            .join(FingerChapter, FingerChapter.unit_id == FingerUnit.id)
            .outerjoin(
                FingerLesson,
                and_(FingerLesson.chapter_id == FingerChapter.id, live(FingerLesson)),
            )
            .order_by(
                FingerUnit.order_index,
                FingerChapter.order_index,
                FingerLesson.order_index,
            )
        )
        return list(self.db.execute(stmt).all())
