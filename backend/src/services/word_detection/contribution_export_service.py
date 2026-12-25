"""Bulk export of approved word-detection contribution videos as a ZIP archive.

The archive is laid out as a training dataset — one folder per class (word):

    <word_kh>/<video file>
    manifest.csv

``manifest.csv`` holds one row per approved contribution in scope, including
any whose video file is missing on disk (``file`` is empty for those), so the
admin can see what was left out.

Scope narrows the export to one branch of the curriculum tree:
``all`` | ``unit`` | ``chapter`` (level) | ``lesson`` (class).
"""

from __future__ import annotations

import csv
import io
import tempfile
import zipfile
from dataclasses import dataclass
from enum import Enum
from pathlib import Path

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session, joinedload

from src.models.word_detection import (
    WordDetectionChapter,
    WordDetectionContribution,
    WordDetectionLesson,
    WordDetectionLessonWord,
    WordDetectionUnit,
)
from src.services.word_detection.contribution_trash_service import contribution_video_path
from src.services.word_detection.word_detection_contribution_service import _safe_path_part

MANIFEST_COLUMNS = [
    "contribution_id",
    "file",
    "word_kh",
    "word_en",
    "word_id",
    "unit",
    "level",
    "class",
    "contributor",
    "submitted_at",
    "reviewed_by",
    "reviewed_at",
]


class ExportScope(str, Enum):
    ALL = "all"
    UNIT = "unit"
    CHAPTER = "chapter"
    LESSON = "lesson"


class ScopeNotFoundError(LookupError):
    """The requested unit/chapter/lesson does not exist."""


@dataclass
class ContributionExport:
    path: Path
    """Temporary ZIP file; the caller must delete it once sent."""
    video_count: int
    missing_count: int


def _scope_lesson_ids(db: Session, scope: ExportScope, scope_id: int | None) -> list[int] | None:
    """Lesson ids covered by the scope, or ``None`` for no restriction."""
    if scope is ExportScope.ALL:
        return None
    if scope_id is None:
        raise ValueError("scope_id is required for this scope")

    model = {
        ExportScope.UNIT: WordDetectionUnit,
        ExportScope.CHAPTER: WordDetectionChapter,
        ExportScope.LESSON: WordDetectionLesson,
    }[scope]
    if db.get(model, scope_id) is None:
        raise ScopeNotFoundError(f"{scope.value} {scope_id} not found")

    if scope is ExportScope.LESSON:
        return [scope_id]
    query = select(WordDetectionLesson.id).join(WordDetectionChapter)
    if scope is ExportScope.CHAPTER:
        query = query.where(WordDetectionChapter.id == scope_id)
    else:
        query = query.where(WordDetectionChapter.unit_id == scope_id)
    return list(db.execute(query).scalars().all())


def _load_approved(db: Session, lesson_ids: list[int] | None) -> list[WordDetectionContribution]:
    query = (
        select(WordDetectionContribution)
        .options(
            joinedload(WordDetectionContribution.user),
            joinedload(WordDetectionContribution.reviewer),
            joinedload(WordDetectionContribution.contribution_media),
            joinedload(WordDetectionContribution.word),
            joinedload(WordDetectionContribution.lesson)
            .joinedload(WordDetectionLesson.chapter)
            .joinedload(WordDetectionChapter.unit),
        )
        .where(WordDetectionContribution.status == "approved")
        .order_by(WordDetectionContribution.word_id, WordDetectionContribution.created_at)
    )
    if lesson_ids is not None:
        # Contributions recorded without a lesson still count when their word
        # is taught in one of the scoped lessons.
        words_in_scope = select(WordDetectionLessonWord.word_id).where(
            WordDetectionLessonWord.lesson_id.in_(lesson_ids)
        )
        query = query.where(
            or_(
                WordDetectionContribution.word_detection_lesson_id.in_(lesson_ids),
                and_(
                    WordDetectionContribution.word_detection_lesson_id.is_(None),
                    WordDetectionContribution.word_id.in_(words_in_scope),
                ),
            )
        )
    return list(db.execute(query).unique().scalars().all())


def _manifest_row(c: WordDetectionContribution, archive_name: str) -> list[str]:
    lesson = c.lesson
    chapter = lesson.chapter if lesson else None
    unit = chapter.unit if chapter else None
    if c.user is not None:
        contributor = c.user.display_name
    elif c.guest_id:
        contributor = f"Guest ({c.guest_id})"
    else:
        contributor = ""
    return [
        str(c.id),
        archive_name,
        c.word.word_kh if c.word else "",
        (c.word.word_en or "") if c.word else "",
        str(c.word_id),
        unit.name_en if unit else "",
        chapter.name_en if chapter else "",
        lesson.name_en if lesson else "",
        contributor,
        c.created_at.isoformat() if c.created_at else "",
        c.reviewer.display_name if c.reviewer else "",
        c.reviewed_at.isoformat() if c.reviewed_at else "",
    ]


def build_contribution_export(
    db: Session,
    scope: ExportScope,
    scope_id: int | None = None,
) -> ContributionExport | None:
    """Write approved videos in scope to a temporary ZIP.

    Returns ``None`` when the scope has no approved contributions.
    Raises ``ScopeNotFoundError`` for an unknown unit/chapter/lesson.
    """
    contributions = _load_approved(db, _scope_lesson_ids(db, scope, scope_id))
    if not contributions:
        return None

    manifest = io.StringIO()
    writer = csv.writer(manifest)
    writer.writerow(MANIFEST_COLUMNS)
    video_count = missing_count = 0

    tmp = tempfile.NamedTemporaryFile(prefix="contrib-export-", suffix=".zip", delete=False)
    tmp.close()
    path = Path(tmp.name)
    try:
        # Videos are already compressed; storing them avoids wasted CPU.
        with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_STORED) as archive:
            for c in contributions:
                source = contribution_video_path(c)
                archive_name = ""
                if source is not None and source.is_file():
                    folder = _safe_path_part(c.word.word_kh) if c.word else "unknown"
                    archive_name = f"{folder}/{source.name}"
                    archive.write(source, archive_name)
                    video_count += 1
                else:
                    missing_count += 1
                writer.writerow(_manifest_row(c, archive_name))
            # BOM so Excel opens the Khmer text as UTF-8.
            archive.writestr(
                "manifest.csv",
                ("﻿" + manifest.getvalue()).encode("utf-8"),
                compress_type=zipfile.ZIP_DEFLATED,
            )
    except BaseException:
        path.unlink(missing_ok=True)
        raise

    return ContributionExport(path=path, video_count=video_count, missing_count=missing_count)
