"""Soft-delete behaviour for admin sentence and feedback endpoints.

DELETE must only flip ``is_active`` to false and keep the row; restore flips
it back.
"""

from __future__ import annotations

import pytest

from src.models.feedback import FeedbackMood, FeedbackType, LessonFeedback
from src.models.finger_spelling import FingerLesson
from src.models.sentence_spelling import SentenceSpellingSentence
from tests.helpers import unique_suffix


def _create_sentence(db) -> SentenceSpellingSentence:
    sentence = SentenceSpellingSentence(text_kh=f"សួស្តី{unique_suffix()}", text_en="hello")
    db.add(sentence)
    db.flush()
    return sentence


def _create_feedback(db) -> LessonFeedback:
    lesson = db.query(FingerLesson).first()
    if lesson is None:
        pytest.skip("No finger lesson available to attach feedback to")
    fb = LessonFeedback(
        type=FeedbackType.FINGER_SPELLING,
        category="content",
        lesson_id=lesson.id,
        characteristic="clarity",
        mood=FeedbackMood.GOOD,
        comment=f"soft-delete-{unique_suffix()}",
    )
    db.add(fb)
    db.flush()
    return fb


class TestSentenceSoftDelete:
    def test_delete_keeps_row_inactive(self, client, admin_headers, db):
        sentence = _create_sentence(db)

        response = client.delete(
            f"/api/admin/sentence_spelling/sentences/{sentence.id}", headers=admin_headers
        )
        assert response.status_code == 204

        db.expire_all()
        row = db.get(SentenceSpellingSentence, sentence.id)
        assert row is not None
        assert row.is_active is False

    def test_restore(self, client, admin_headers, db):
        sentence = _create_sentence(db)
        client.delete(f"/api/admin/sentence_spelling/sentences/{sentence.id}", headers=admin_headers)

        response = client.post(
            f"/api/admin/sentence_spelling/sentences/{sentence.id}/restore", headers=admin_headers
        )
        assert response.status_code == 200
        assert response.json()["is_active"] is True

    def test_delete_not_found(self, client, admin_headers):
        response = client.delete("/api/admin/sentence_spelling/sentences/999999", headers=admin_headers)
        assert response.status_code == 404


class TestFeedbackSoftDelete:
    def test_delete_keeps_row_inactive(self, client, admin_headers, db):
        fb = _create_feedback(db)

        response = client.delete(f"/api/admin/feedback/{fb.id}", headers=admin_headers)
        assert response.status_code == 204

        db.expire_all()
        row = db.get(LessonFeedback, fb.id)
        assert row is not None
        assert row.is_active is False

    def test_deleted_hidden_from_list_by_default(self, client, admin_headers, db):
        fb = _create_feedback(db)
        client.delete(f"/api/admin/feedback/{fb.id}", headers=admin_headers)

        response = client.get(f"/api/admin/feedback?search={fb.comment}", headers=admin_headers)
        assert response.json()["total"] == 0

        response = client.get(
            f"/api/admin/feedback?search={fb.comment}&include_inactive=true", headers=admin_headers
        )
        items = response.json()["items"]
        assert len(items) == 1
        assert items[0]["is_active"] is False

    def test_restore(self, client, admin_headers, db):
        fb = _create_feedback(db)
        client.delete(f"/api/admin/feedback/{fb.id}", headers=admin_headers)

        response = client.post(f"/api/admin/feedback/{fb.id}/restore", headers=admin_headers)
        assert response.status_code == 200
        assert response.json()["is_active"] is True

    def test_delete_not_found(self, client, admin_headers):
        response = client.delete("/api/admin/feedback/999999", headers=admin_headers)
        assert response.status_code == 404
