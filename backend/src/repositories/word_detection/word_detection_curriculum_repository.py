"""Data access for word detection curriculum (units -> chapters -> lessons -> words).

Learner-facing queries: ``active_only=True`` restricts results to rows that are
both active (not soft-deleted) and published (confirm-publish workflow).
"""

from __future__ import annotations

from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session, joinedload

from src.models.word_detection import (
    WordDetectionChapter,
    WordDetectionLesson,
    WordDetectionLessonWord,
    WordDetectionWord,
    WordDetectionWordMedia,
    WordDetectionUnit,
)
from src.models.media import Media
from src.models.publishable import live


class WordDetectionCurriculumRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    # --- Units ---

    def list_units(self, *, active_only: bool = True) -> list[WordDetectionUnit]:
        stmt = select(WordDetectionUnit).order_by(WordDetectionUnit.order_index)
        if active_only:
            stmt = stmt.where(live(WordDetectionUnit))
        return list(self.db.scalars(stmt).all())

    def get_unit_by_id(self, unit_id: int, *, active_only: bool = True) -> WordDetectionUnit | None:
        stmt = select(WordDetectionUnit).where(WordDetectionUnit.id == unit_id)
        if active_only:
            stmt = stmt.where(live(WordDetectionUnit))
        return self.db.scalars(stmt).first()

    def count_chapters(self, unit_id: int, *, active_only: bool = True) -> int:
        stmt = select(func.count()).select_from(WordDetectionChapter).where(
            WordDetectionChapter.unit_id == unit_id
        )
        if active_only:
            stmt = stmt.where(live(WordDetectionChapter))
        return int(self.db.scalar(stmt) or 0)

    def count_lessons_in_unit(self, unit_id: int, *, active_only: bool = True) -> int:
        stmt = (
            select(func.count())
            .select_from(WordDetectionLesson)
            .join(WordDetectionChapter, WordDetectionLesson.chapter_id == WordDetectionChapter.id)
            .where(WordDetectionChapter.unit_id == unit_id)
        )
        if active_only:
            stmt = stmt.where(
                live(WordDetectionLesson),
                live(WordDetectionChapter),
            )
        return int(self.db.scalar(stmt) or 0)

    # --- Chapters ---

    def list_chapters_by_unit(
        self, unit_id: int, *, active_only: bool = True
    ) -> list[WordDetectionChapter]:
        stmt = (
            select(WordDetectionChapter)
            .where(WordDetectionChapter.unit_id == unit_id)
            .order_by(WordDetectionChapter.order_index)
        )
        if active_only:
            stmt = stmt.where(live(WordDetectionChapter))
        return list(self.db.scalars(stmt).all())

    def get_chapter_by_id(
        self, chapter_id: int, *, active_only: bool = True
    ) -> WordDetectionChapter | None:
        stmt = select(WordDetectionChapter).where(WordDetectionChapter.id == chapter_id)
        if active_only:
            stmt = stmt.where(live(WordDetectionChapter))
        return self.db.scalars(stmt).first()

    def count_lessons(self, chapter_id: int, *, active_only: bool = True) -> int:
        stmt = select(func.count()).select_from(WordDetectionLesson).where(
            WordDetectionLesson.chapter_id == chapter_id
        )
        if active_only:
            stmt = stmt.where(live(WordDetectionLesson))
        return int(self.db.scalar(stmt) or 0)

    # --- Lessons ---

    def list_lessons_by_chapter(
        self, chapter_id: int, *, active_only: bool = True
    ) -> list[WordDetectionLesson]:
        stmt = (
            select(WordDetectionLesson)
            .where(WordDetectionLesson.chapter_id == chapter_id)
            .order_by(WordDetectionLesson.order_index)
        )
        if active_only:
            stmt = stmt.where(live(WordDetectionLesson))
        return list(self.db.scalars(stmt).all())

    def get_lesson_by_id(
        self, lesson_id: int, *, active_only: bool = True
    ) -> WordDetectionLesson | None:
        stmt = select(WordDetectionLesson).where(WordDetectionLesson.id == lesson_id)
        if active_only:
            stmt = stmt.where(live(WordDetectionLesson))
        return self.db.scalars(stmt).first()

    def get_lesson_in_hierarchy(
        self,
        unit_id: int,
        chapter_id: int,
        lesson_id: int,
        *,
        active_only: bool = True,
    ) -> WordDetectionLesson | None:
        stmt = (
            select(WordDetectionLesson)
            .join(WordDetectionChapter, WordDetectionLesson.chapter_id == WordDetectionChapter.id)
            .where(
                WordDetectionLesson.id == lesson_id,
                WordDetectionLesson.chapter_id == chapter_id,
                WordDetectionChapter.unit_id == unit_id,
            )
        )
        if active_only:
            stmt = stmt.where(
                live(WordDetectionLesson),
                live(WordDetectionChapter),
            )
        return self.db.scalars(stmt).first()

    def get_lesson_with_chapter(
        self, lesson_id: int, *, active_only: bool = True
    ) -> WordDetectionLesson | None:
        stmt = (
            select(WordDetectionLesson)
            .options(
                joinedload(WordDetectionLesson.chapter).joinedload(WordDetectionChapter.unit)
            )
            .where(WordDetectionLesson.id == lesson_id)
        )
        if active_only:
            stmt = stmt.where(live(WordDetectionLesson))
        return self.db.scalars(stmt).first()

    # --- Words ---

    def list_words_for_lesson(
        self, lesson_id: int, *, active_only: bool = True
    ) -> list[tuple[WordDetectionLessonWord, WordDetectionWord]]:
        stmt = (
            select(WordDetectionLessonWord, WordDetectionWord)
            .join(WordDetectionWord, WordDetectionLessonWord.word_id == WordDetectionWord.id)
            .where(WordDetectionLessonWord.lesson_id == lesson_id)
            .order_by(WordDetectionLessonWord.order_index)
        )
        if active_only:
            stmt = stmt.where(WordDetectionWord.is_active.is_(True))
        return list(self.db.execute(stmt).all())

    def get_word_by_id(
        self, word_id: int, *, active_only: bool = True
    ) -> WordDetectionWord | None:
        stmt = select(WordDetectionWord).where(WordDetectionWord.id == word_id)
        if active_only:
            stmt = stmt.where(WordDetectionWord.is_active.is_(True))
        return self.db.scalars(stmt).first()

    def list_all_words(self, *, active_only: bool = True) -> list[WordDetectionWord]:
        stmt = select(WordDetectionWord).order_by(WordDetectionWord.id)
        if active_only:
            stmt = stmt.where(WordDetectionWord.is_active.is_(True))
        return list(self.db.scalars(stmt).all())

    def list_medias_for_word(self, word_id: int) -> list[Media]:
        stmt = (
            select(Media)
            .join(WordDetectionWordMedia, WordDetectionWordMedia.media_id == Media.id)
            .where(WordDetectionWordMedia.word_id == word_id, Media.is_active.is_(True))
            .order_by(WordDetectionWordMedia.id)
        )
        return list(self.db.scalars(stmt).all())

    def list_medias_for_words(self, word_ids: list[int]) -> dict[int, list[Media]]:
        """Batch version of ``list_medias_for_word``-one query instead of N.

        Returns a dict keyed by word_id so callers building a tree can look
        up each word's medias without an extra round-trip per word.
        """
        if not word_ids:
            return {}
        stmt = (
            select(WordDetectionWordMedia.word_id, Media)
            .join(Media, WordDetectionWordMedia.media_id == Media.id)
            .where(WordDetectionWordMedia.word_id.in_(word_ids), Media.is_active.is_(True))
            .order_by(WordDetectionWordMedia.word_id, WordDetectionWordMedia.id)
        )
        result: dict[int, list[Media]] = {word_id: [] for word_id in word_ids}
        for word_id, media in self.db.execute(stmt).all():
            result[word_id].append(media)
        return result

    def get_primary_word_for_lesson(
        self, lesson_id: int, *, active_only: bool = True
    ) -> WordDetectionWord | None:
        """Return the first word linked to a lesson (1:1 in current seed data)."""
        rows = self.list_words_for_lesson(lesson_id, active_only=active_only)
        if not rows:
            return None
        return rows[0][1]

    def get_primary_words_for_lessons(
        self, lesson_ids: list[int], *, active_only: bool = True
    ) -> dict[int, WordDetectionWord]:
        """Batch version of ``get_primary_word_for_lesson``-one query
        instead of N. Returns a dict keyed by lesson_id (lessons with no
        linked word are simply absent from the result)."""
        if not lesson_ids:
            return {}
        stmt = (
            select(WordDetectionLessonWord, WordDetectionWord)
            .join(WordDetectionWord, WordDetectionLessonWord.word_id == WordDetectionWord.id)
            .where(WordDetectionLessonWord.lesson_id.in_(lesson_ids))
            .order_by(WordDetectionLessonWord.lesson_id, WordDetectionLessonWord.order_index)
        )
        if active_only:
            stmt = stmt.where(WordDetectionWord.is_active.is_(True))
        result: dict[int, WordDetectionWord] = {}
        for junction, word in self.db.execute(stmt).all():
            # First row per lesson_id wins (ordered by order_index above),
            # matching get_primary_word_for_lesson's "first word" semantics.
            result.setdefault(junction.lesson_id, word)
        return result

    def list_lesson_paths_for_words(
        self, word_ids: list[int]
    ) -> dict[int, list[tuple[WordDetectionLesson, WordDetectionChapter, WordDetectionUnit]]]:
        """Live lesson paths of many words in one query, keyed by word_id."""
        result: dict[int, list] = {word_id: [] for word_id in word_ids}
        if not word_ids:
            return result
        stmt = (
            select(WordDetectionLessonWord.word_id, WordDetectionLesson, WordDetectionChapter, WordDetectionUnit)
            .join(WordDetectionLesson, WordDetectionLessonWord.lesson_id == WordDetectionLesson.id)
            .join(WordDetectionChapter, WordDetectionLesson.chapter_id == WordDetectionChapter.id)
            .join(WordDetectionUnit, WordDetectionChapter.unit_id == WordDetectionUnit.id)
            .where(
                WordDetectionLessonWord.word_id.in_(word_ids),
                live(WordDetectionLesson),
                live(WordDetectionChapter),
                live(WordDetectionUnit),
            )
            .order_by(WordDetectionUnit.order_index, WordDetectionChapter.order_index, WordDetectionLesson.order_index)
        )
        for word_id, lesson, chapter, unit in self.db.execute(stmt).all():
            result[word_id].append((lesson, chapter, unit))
        return result

    def list_lesson_ids_for_chapter(
        self, chapter_id: int, *, active_only: bool = True
    ) -> list[int]:
        lessons = self.list_lessons_by_chapter(chapter_id, active_only=active_only)
        return [lesson.id for lesson in lessons]

    def list_lesson_ids_for_unit(
        self, unit_id: int, *, active_only: bool = True
    ) -> list[int]:
        stmt = (
            select(WordDetectionLesson.id)
            .join(WordDetectionChapter, WordDetectionLesson.chapter_id == WordDetectionChapter.id)
            .where(WordDetectionChapter.unit_id == unit_id)
            .order_by(WordDetectionChapter.order_index, WordDetectionLesson.order_index)
        )
        if active_only:
            stmt = stmt.where(
                live(WordDetectionLesson),
                live(WordDetectionChapter),
            )
        return list(self.db.scalars(stmt).all())

    def list_outline(self) -> list:
        """Ids of every chapter with its live lessons, in curriculum order.

        Hidden units and chapters are included but marked, and a chapter without
        live lessons has one row with an empty ``lesson_id``.
        """
        stmt = (
            select(
                WordDetectionUnit.id.label("unit_id"),
                live(WordDetectionUnit).label("unit_live"),
                WordDetectionChapter.id.label("chapter_id"),
                live(WordDetectionChapter).label("chapter_live"),
                WordDetectionLesson.id.label("lesson_id"),
            )
            .join(WordDetectionChapter, WordDetectionChapter.unit_id == WordDetectionUnit.id)
            .outerjoin(
                WordDetectionLesson,
                and_(WordDetectionLesson.chapter_id == WordDetectionChapter.id, live(WordDetectionLesson)),
            )
            .order_by(
                WordDetectionUnit.order_index,
                WordDetectionChapter.order_index,
                WordDetectionLesson.order_index,
            )
        )
        return list(self.db.execute(stmt).all())
