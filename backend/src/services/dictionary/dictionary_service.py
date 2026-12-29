"""Business logic for dictionary browse (finger-spelling characters + word detection words)."""

from __future__ import annotations

import redis as redis_lib
from sqlalchemy.orm import Session

from src.core.cache import cache_get, cache_set
from src.repositories.dictionary.dictionary_repository import (
    DictionaryEntryRow,
    DictionaryRepository,
)
from src.schemas.dictionary import DictionaryEntryResponse, DictionaryListResponse

DEFAULT_PAGE_SIZE = 10
MAX_PAGE_SIZE = 500

# One key for the whole dictionary. What a visitor searches for is never part
# of a key, so nobody can fill Redis or force a new read of the database.
# Admin changes clear it with the pattern "ksl:cache:public:dict:*".
_CACHE_KEY = "ksl:cache:public:dict:all"
_CACHE_TTL_SECONDS = 900


class DictionaryService:
    def __init__(self, db: Session, rc: redis_lib.Redis) -> None:
        self.repository = DictionaryRepository(db)
        self.rc = rc

    def _load(self) -> list[dict]:
        """Every entry in dictionary order, with the lowercase texts search looks in."""
        entries = cache_get(self.rc, _CACHE_KEY)
        if entries is None:
            entries = [
                {
                    "entry": self.to_entry_response(row).model_dump(mode="json"),
                    "search": self._search_texts(row),
                }
                for row in self.repository.list_entry_rows()
            ]
            cache_set(self.rc, _CACHE_KEY, entries, ttl=_CACHE_TTL_SECONDS)
        return entries

    def list_entries(
        self,
        search: str | None = None,
        entry_type: str = "all",
        sort: str = "default",
        page: int = 1,
        page_size: int = DEFAULT_PAGE_SIZE,
    ) -> DictionaryListResponse:
        entries = self._load()
        word_count = sum(e["entry"]["entry_type"] == "word" for e in entries)
        character_count = len(entries) - word_count

        query = (search or "").strip().lower()
        found = [
            e["entry"]
            for e in entries
            if (entry_type == "all" or e["entry"]["entry_type"] == entry_type)
            and (not query or any(query in text for text in e["search"]))
        ]
        # "default" and "az" are both the Khmer teaching order, as loaded.
        if sort == "za":
            found.reverse()

        start = (page - 1) * page_size
        return DictionaryListResponse(
            items=found[start : start + page_size],
            total=len(found),
            page=page,
            page_size=page_size,
            character_count=character_count,
            word_count=word_count,
        )

    def get_entry(self, entry_id: int) -> DictionaryEntryResponse | None:
        for e in self._load():
            if e["entry"]["id"] == entry_id:
                return DictionaryEntryResponse(**e["entry"])
        return None

    @staticmethod
    def to_entry_response(row: DictionaryEntryRow) -> DictionaryEntryResponse:
        unit = row.unit

        if row.entry_type == "word" and row.word is not None:
            word = row.word
            text_en = (word.word_en or word.word_kh or "").strip()
            description = word.description_en or word.description_kh
            media = row.media
            video_url = media.file_url if media and media.media_type == "video" else None
            image_url = media.file_url if media and media.media_type != "video" else None

            return DictionaryEntryResponse(
                id=row.dictionary_id,
                text_en=text_en,
                text_kh=word.word_kh,
                entry_type="word",
                media_url=image_url,
                video_url=video_url,
                category=unit.name_en if unit else None,
                description=description,
                lesson_id=row.lesson.id if row.lesson else None,
                level=row.level,
            )

        letter = row.letter
        if letter is None:
            raise ValueError("Character dictionary row is missing letter")

        text_en = (letter.letter_en or letter.letter_kh or "").strip()
        description = (
            letter.description_en
            or letter.description_kh
            or (unit.name_en if unit else None)
        )

        return DictionaryEntryResponse(
            id=row.dictionary_id,
            text_en=text_en,
            text_kh=letter.letter_kh,
            entry_type="character",
            media_url=row.media.file_url if row.media else None,
            video_url=None,
            category=unit.name_en if unit else None,
            description=description,
            lesson_id=row.lesson.id if row.lesson else None,
            level=row.level,
        )

    @staticmethod
    def _search_texts(row: DictionaryEntryRow) -> list[str]:
        unit = (row.unit.name_en, row.unit.name_kh) if row.unit else ()
        if row.word is not None:
            own = (row.word.word_en, row.word.word_kh,
                   row.word.description_en, row.word.description_kh)
        else:
            own = (row.letter.letter_en, row.letter.letter_kh,
                   row.letter.description_en, row.letter.description_kh)
        return [text.lower() for text in (*own, *unit) if text]
