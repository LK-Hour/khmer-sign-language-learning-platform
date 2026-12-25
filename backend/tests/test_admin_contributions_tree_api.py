"""Tests for the GET /api/admin/contributions/tree endpoint."""

from __future__ import annotations

import pytest

from src.models.word_detection import (
    WordDetectionChapter,
    WordDetectionContribution,
    WordDetectionLesson,
    WordDetectionUnit,
    WordDetectionWord,
    WordDetectionLessonWord,
)
from tests.helpers import safe_order_index, unique_suffix


def _create_curriculum_with_contributions(db, *, pending_count=2, approved_count=1):
    """Create a minimal curriculum hierarchy with contributions."""
    suffix = unique_suffix()
    order = safe_order_index(suffix)

    unit = WordDetectionUnit(
        name_en=f"Tree Unit {suffix}",
        name_kh=f"ឯកតា {suffix}",
        order_index=order,
    )
    db.add(unit)
    db.flush()

    chapter = WordDetectionChapter(
        unit_id=unit.id,
        name_en=f"Tree Chapter {suffix}",
        name_kh=f"ជំពូក {suffix}",
        order_index=1,
    )
    db.add(chapter)
    db.flush()

    lesson = WordDetectionLesson(
        chapter_id=chapter.id,
        name_en=f"Tree Lesson {suffix}",
        name_kh=f"មេរៀន {suffix}",
        order_index=1,
    )
    word = WordDetectionWord(
        word_en=f"Tree Word {suffix}",
        word_kh=f"ពាក្យ{suffix}",
    )
    db.add_all([lesson, word])
    db.flush()

    db.add(WordDetectionLessonWord(lesson_id=lesson.id, word_id=word.id, order_index=1))
    db.flush()

    # Add pending contributions
    for i in range(pending_count):
        db.add(WordDetectionContribution(
            guest_id=f"guest_{suffix}_{i}",
            word_id=word.id,
            word_detection_lesson_id=lesson.id,
            filename=f"pending_{i}.webm",
            status="pending",
            consent_version="1.0",
            consent_given=True,
        ))

    # Add approved contributions (should NOT count)
    for i in range(approved_count):
        db.add(WordDetectionContribution(
            guest_id=f"guest_approved_{suffix}_{i}",
            word_id=word.id,
            word_detection_lesson_id=lesson.id,
            filename=f"approved_{i}.webm",
            status="approved",
            consent_version="1.0",
            consent_given=True,
        ))

    db.flush()
    return unit, chapter, lesson, word


def test_contributions_tree_returns_hierarchy(client, db, admin_headers):
    """Tree endpoint returns units with nested chapters and lessons."""
    unit, chapter, lesson, _ = _create_curriculum_with_contributions(db, pending_count=3)

    response = client.get("/api/admin/contributions/tree", headers=admin_headers)
    assert response.status_code == 200

    data = response.json()
    assert isinstance(data, list)

    # Find our unit in the tree
    unit_node = next((n for n in data if n["id"] == unit.id), None)
    assert unit_node is not None
    assert unit_node["node_type"] == "unit"
    assert unit_node["name_en"] == unit.name_en
    assert unit_node["pending_count"] == 3

    # Check chapter node
    assert len(unit_node["children"]) >= 1
    chapter_node = next((c for c in unit_node["children"] if c["id"] == chapter.id), None)
    assert chapter_node is not None
    assert chapter_node["node_type"] == "chapter"
    assert chapter_node["pending_count"] == 3

    # Check lesson node
    assert len(chapter_node["children"]) >= 1
    lesson_node = next((l for l in chapter_node["children"] if l["id"] == lesson.id), None)
    assert lesson_node is not None
    assert lesson_node["node_type"] == "lesson"
    assert lesson_node["pending_count"] == 3


def test_contributions_tree_only_counts_pending(client, db, admin_headers):
    """Only contributions with status='pending' are counted."""
    unit, chapter, lesson, _ = _create_curriculum_with_contributions(
        db, pending_count=2, approved_count=5
    )

    response = client.get("/api/admin/contributions/tree", headers=admin_headers)
    assert response.status_code == 200

    data = response.json()
    unit_node = next((n for n in data if n["id"] == unit.id), None)
    assert unit_node is not None
    # Only 2 pending, not 7 total
    assert unit_node["pending_count"] == 2


def test_contributions_tree_aggregates_across_lessons(client, db, admin_headers):
    """Pending counts aggregate from lessons up through chapters and units."""
    suffix = unique_suffix()
    order = safe_order_index(suffix)

    unit = WordDetectionUnit(
        name_en=f"Agg Unit {suffix}",
        name_kh=f"ឯកតា {suffix}",
        order_index=order,
    )
    db.add(unit)
    db.flush()

    chapter = WordDetectionChapter(
        unit_id=unit.id,
        name_en=f"Agg Chapter {suffix}",
        name_kh=f"ជំពូក {suffix}",
        order_index=1,
    )
    db.add(chapter)
    db.flush()

    # Create two lessons in same chapter
    lesson1 = WordDetectionLesson(
        chapter_id=chapter.id,
        name_en=f"Agg Lesson1 {suffix}",
        name_kh=f"មេរៀន១ {suffix}",
        order_index=1,
    )
    lesson2 = WordDetectionLesson(
        chapter_id=chapter.id,
        name_en=f"Agg Lesson2 {suffix}",
        name_kh=f"មេរៀន២ {suffix}",
        order_index=2,
    )
    word1 = WordDetectionWord(word_en=f"word1_{suffix}", word_kh=f"ព១{suffix}")
    word2 = WordDetectionWord(word_en=f"word2_{suffix}", word_kh=f"ព២{suffix}")
    db.add_all([lesson1, lesson2, word1, word2])
    db.flush()

    db.add(WordDetectionLessonWord(lesson_id=lesson1.id, word_id=word1.id, order_index=1))
    db.add(WordDetectionLessonWord(lesson_id=lesson2.id, word_id=word2.id, order_index=1))
    db.flush()

    # 2 pending on lesson1, 3 pending on lesson2
    for i in range(2):
        db.add(WordDetectionContribution(
            guest_id=f"g1_{suffix}_{i}",
            word_id=word1.id,
            word_detection_lesson_id=lesson1.id,
            filename=f"l1_{i}.webm",
            status="pending",
            consent_version="1.0",
            consent_given=True,
        ))
    for i in range(3):
        db.add(WordDetectionContribution(
            guest_id=f"g2_{suffix}_{i}",
            word_id=word2.id,
            word_detection_lesson_id=lesson2.id,
            filename=f"l2_{i}.webm",
            status="pending",
            consent_version="1.0",
            consent_given=True,
        ))
    db.flush()

    response = client.get("/api/admin/contributions/tree", headers=admin_headers)
    assert response.status_code == 200

    data = response.json()
    unit_node = next((n for n in data if n["id"] == unit.id), None)
    assert unit_node is not None
    # Chapter should aggregate: 2 + 3 = 5
    assert unit_node["pending_count"] == 5

    chapter_node = unit_node["children"][0]
    assert chapter_node["pending_count"] == 5

    # Individual lessons
    lesson_nodes = {l["id"]: l for l in chapter_node["children"]}
    assert lesson_nodes[lesson1.id]["pending_count"] == 2
    assert lesson_nodes[lesson2.id]["pending_count"] == 3


def test_contributions_tree_requires_admin(client):
    """Tree endpoint returns 401 without authentication."""
    response = client.get("/api/admin/contributions/tree")
    assert response.status_code == 401


def test_contributions_tree_empty_curriculum(client, db, admin_headers):
    """Tree endpoint works even with an empty curriculum (returns empty list or existing units)."""
    response = client.get("/api/admin/contributions/tree", headers=admin_headers)
    assert response.status_code == 200
    data = response.json()
    assert isinstance(data, list)
