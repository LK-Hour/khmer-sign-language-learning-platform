"""Tests for GET /api/admin/contributions/export (approved videos as ZIP)."""

from __future__ import annotations

import csv
import io
import zipfile

import pytest

from src.core.config import settings
from src.models.word_detection import (
    WordDetectionChapter,
    WordDetectionContribution,
    WordDetectionLesson,
    WordDetectionLessonWord,
    WordDetectionUnit,
    WordDetectionWord,
)
from src.services.word_detection.word_detection_contribution_service import _safe_path_part
from tests.helpers import safe_order_index, unique_suffix


@pytest.fixture(autouse=True)
def _contributions_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "word_detection_contributions_dir", tmp_path)
    return tmp_path


def _unit(db):
    suffix = unique_suffix()
    unit = WordDetectionUnit(
        name_en=f"Export Unit {suffix}", name_kh=f"ឯកតា {suffix}", order_index=safe_order_index(suffix)
    )
    db.add(unit)
    db.flush()
    return unit


def _chapter(db, unit):
    order = len(unit.chapters) + 1
    chapter = WordDetectionChapter(
        unit_id=unit.id, name_en=f"Level {order}", name_kh=f"កម្រិត {order}", order_index=order, level=order
    )
    db.add(chapter)
    db.flush()
    db.refresh(unit)
    return chapter


def _lesson_word(db, chapter):
    suffix = unique_suffix()
    lesson = WordDetectionLesson(
        chapter_id=chapter.id,
        name_en=f"Class {suffix}",
        name_kh=f"មេរៀន {suffix}",
        order_index=len(chapter.lessons) + 1,
    )
    word = WordDetectionWord(word_en=f"export_{suffix}", word_kh=f"ពាក្យ{suffix}")
    db.add_all([lesson, word])
    db.flush()
    db.add(WordDetectionLessonWord(lesson_id=lesson.id, word_id=word.id, order_index=1))
    db.flush()
    db.refresh(chapter)
    return lesson, word


def _contribution(db, root, word, lesson, *, status="approved", write_file=True, link_lesson=True):
    filename = f"clip_{unique_suffix()}.webm"
    if write_file:
        folder = root / _safe_path_part(word.word_kh)
        folder.mkdir(parents=True, exist_ok=True)
        (folder / filename).write_bytes(b"video-bytes")
    c = WordDetectionContribution(
        guest_id=f"guest_{unique_suffix()}",
        word_id=word.id,
        word_detection_lesson_id=lesson.id if link_lesson else None,
        filename=filename,
        status=status,
        consent_version="1.0",
        consent_given=True,
    )
    db.add(c)
    db.flush()
    return c


def _read_zip(response):
    archive = zipfile.ZipFile(io.BytesIO(response.content))
    manifest = archive.read("manifest.csv").decode("utf-8-sig")
    rows = list(csv.DictReader(io.StringIO(manifest)))
    return archive, rows


def test_export_lesson_only_includes_approved_in_that_lesson(client, db, admin_headers, _contributions_dir):
    unit = _unit(db)
    chapter = _chapter(db, unit)
    lesson, word = _lesson_word(db, chapter)
    other_lesson, other_word = _lesson_word(db, chapter)
    approved = _contribution(db, _contributions_dir, word, lesson)
    _contribution(db, _contributions_dir, word, lesson, status="pending")
    _contribution(db, _contributions_dir, word, lesson, status="rejected")
    _contribution(db, _contributions_dir, other_word, other_lesson)

    response = client.get(
        f"/api/admin/contributions/export?scope=lesson&scope_id={lesson.id}", headers=admin_headers
    )

    assert response.status_code == 200
    assert response.headers["content-type"] == "application/zip"
    assert f"lesson-{lesson.id}" in response.headers["content-disposition"]
    archive, rows = _read_zip(response)
    assert [r["contribution_id"] for r in rows] == [str(approved.id)]
    assert rows[0]["file"] == f"{_safe_path_part(word.word_kh)}/{approved.filename}"
    assert rows[0]["file"] in archive.namelist()
    assert rows[0]["level"] == "Level 1"


def test_export_unit_covers_all_levels_and_unlinked_contributions(client, db, admin_headers, _contributions_dir):
    unit = _unit(db)
    lesson_a, word_a = _lesson_word(db, _chapter(db, unit))
    lesson_b, word_b = _lesson_word(db, _chapter(db, unit))
    a = _contribution(db, _contributions_dir, word_a, lesson_a)
    # Recorded without a lesson, but its word is taught in this unit.
    b = _contribution(db, _contributions_dir, word_b, lesson_b, link_lesson=False)
    other_lesson, other_word = _lesson_word(db, _chapter(db, _unit(db)))
    _contribution(db, _contributions_dir, other_word, other_lesson)

    response = client.get(
        f"/api/admin/contributions/export?scope=unit&scope_id={unit.id}", headers=admin_headers
    )

    assert response.status_code == 200
    _, rows = _read_zip(response)
    assert {r["contribution_id"] for r in rows} == {str(a.id), str(b.id)}


def test_export_reports_missing_files(client, db, admin_headers, _contributions_dir):
    unit = _unit(db)
    chapter = _chapter(db, unit)
    lesson, word = _lesson_word(db, chapter)
    _contribution(db, _contributions_dir, word, lesson)
    missing = _contribution(db, _contributions_dir, word, lesson, write_file=False)

    response = client.get(
        f"/api/admin/contributions/export?scope=chapter&scope_id={chapter.id}", headers=admin_headers
    )

    assert response.status_code == 200
    assert response.headers["x-export-video-count"] == "1"
    assert response.headers["x-export-missing-count"] == "1"
    _, rows = _read_zip(response)
    assert next(r for r in rows if r["contribution_id"] == str(missing.id))["file"] == ""


def test_export_empty_scope_returns_404(client, db, admin_headers, _contributions_dir):
    unit = _unit(db)
    lesson, word = _lesson_word(db, _chapter(db, unit))
    _contribution(db, _contributions_dir, word, lesson, status="pending")

    response = client.get(
        f"/api/admin/contributions/export?scope=unit&scope_id={unit.id}", headers=admin_headers
    )

    assert response.status_code == 404
    assert response.json()["detail"] == "No approved contributions to export"


def test_export_unknown_scope_id_returns_404(client, admin_headers):
    response = client.get(
        "/api/admin/contributions/export?scope=chapter&scope_id=999999999", headers=admin_headers
    )
    assert response.status_code == 404


def test_export_requires_scope_id(client, admin_headers):
    response = client.get("/api/admin/contributions/export?scope=unit", headers=admin_headers)
    assert response.status_code == 422


def test_export_requires_admin(client):
    response = client.get("/api/admin/contributions/export")
    assert response.status_code == 401
