"""Data access for dictionary entries (finger-spelling characters + word detection words)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from src.models.finger_spelling import FingerLesson, FingerLetter, FingerUnit
from src.models.media import Media
from src.models.word_detection import WordDetectionLesson, WordDetectionUnit, WordDetectionWord
from src.repositories.finger_spelling.finger_curriculum_repository import (
    FingerCurriculumRepository,
)
from src.repositories.word_detection.word_detection_curriculum_repository import (
    WordDetectionCurriculumRepository,
)
from src.repositories.dictionary.dictionary_order import (
    dictionary_unit_rank,
    pick_primary_lesson_path,
    pick_primary_word_lesson_path,
    sort_dictionary_rows,
    word_detection_unit_rank,
)


@dataclass
class DictionaryEntryRow:
    entry_type: Literal["character", "word"]
    dictionary_id: int
    letter: FingerLetter | None = None
    word: WordDetectionWord | None = None
    media: Media | None = None
    unit: FingerUnit | WordDetectionUnit | None = None
    lesson: FingerLesson | WordDetectionLesson | None = None
    lesson_order: int = 9999
    level: int | None = None


class DictionaryRepository:
    def __init__(self, db: Session) -> None:
        self.db = db
        self._finger = FingerCurriculumRepository(db)
        self._word_detection = WordDetectionCurriculumRepository(db)

    def list_entry_rows(self) -> list[DictionaryEntryRow]:
        """Every active letter and word in dictionary order, in six queries."""
        letters = list(
            self.db.scalars(select(FingerLetter).where(FingerLetter.is_active.is_(True)))
        )
        letter_ids = [letter.id for letter in letters]
        medias = self._finger.list_medias_for_letters(letter_ids)
        paths = self._finger.list_lesson_paths_for_letters(letter_ids)
        character_rows = [
            self._build_character_entry_row(letter, medias.get(letter.id, []), paths[letter.id])
            for letter in letters
        ]

        words = self._word_detection.list_all_words()
        word_ids = [word.id for word in words]
        medias = self._word_detection.list_medias_for_words(word_ids)
        paths = self._word_detection.list_lesson_paths_for_words(word_ids)
        word_rows = sort_dictionary_rows([
            self._build_word_entry_row(word, medias.get(word.id, []), paths[word.id])
            for word in words
        ])
        # Word ids continue right after the highest letter id.
        for dictionary_id, row in enumerate(word_rows, start=max(letter_ids, default=0) + 1):
            row.dictionary_id = dictionary_id

        return sort_dictionary_rows(character_rows + word_rows)

    @staticmethod
    def _build_character_entry_row(
        letter: FingerLetter, medias: list[Media], paths: list
    ) -> DictionaryEntryRow:
        lesson, unit = pick_primary_lesson_path(paths)
        level = None
        if paths:
            _, chapter, _ = min(
                paths,
                key=lambda path: (dictionary_unit_rank(path[2]), path[0].order_index),
            )
            level = int(chapter.order_index)
        return DictionaryEntryRow(
            entry_type="character",
            dictionary_id=letter.id,
            letter=letter,
            media=medias[0] if medias else None,
            unit=unit,
            lesson=lesson,
            level=level,
        )

    @staticmethod
    def _build_word_entry_row(
        word: WordDetectionWord, medias: list[Media], paths: list
    ) -> DictionaryEntryRow:
        lesson, unit, lesson_order = pick_primary_word_lesson_path(paths)
        level = None
        if paths:
            _, chapter, _ = min(
                paths,
                key=lambda path: (
                    word_detection_unit_rank(path[2]),
                    path[1].order_index,
                    path[0].order_index,
                ),
            )
            level = int(chapter.level)
        return DictionaryEntryRow(
            entry_type="word",
            dictionary_id=0,
            word=word,
            media=medias[0] if medias else None,
            unit=unit,
            lesson=lesson,
            lesson_order=lesson_order,
            level=level,
        )
