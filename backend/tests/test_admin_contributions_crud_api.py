"""Tests for admin contributions CRUD endpoints (list, detail, approve, reject)."""

from __future__ import annotations

import pytest

from src.models.user import User
from src.models.word_detection import (
    WordDetectionChapter,
    WordDetectionContribution,
    WordDetectionLesson,
    WordDetectionLessonWord,
    WordDetectionUnit,
    WordDetectionWord,
)
from tests.helpers import safe_order_index, unique_suffix


def _create_test_word(db):
    """Create a word for testing contributions."""
    suffix = unique_suffix()
    order = safe_order_index(suffix)

    unit = WordDetectionUnit(
        name_en=f"CRUD Unit {suffix}",
        name_kh=f"ឯកតា {suffix}",
        order_index=order,
    )
    db.add(unit)
    db.flush()

    chapter = WordDetectionChapter(
        unit_id=unit.id,
        name_en=f"CRUD Chapter {suffix}",
        name_kh=f"ជំពូក {suffix}",
        order_index=1,
    )
    db.add(chapter)
    db.flush()

    lesson = WordDetectionLesson(
        chapter_id=chapter.id,
        name_en=f"CRUD Lesson {suffix}",
        name_kh=f"មេរៀន {suffix}",
        order_index=1,
    )
    word = WordDetectionWord(
        word_en=f"testword_{suffix}",
        word_kh=f"ពាក្យ{suffix}",
    )
    db.add_all([lesson, word])
    db.flush()

    db.add(WordDetectionLessonWord(lesson_id=lesson.id, word_id=word.id, order_index=1))
    db.flush()

    return word, lesson


def _create_contribution(db, word, lesson, *, status="pending", guest_id=None, user_id=None):
    """Create a single contribution for testing."""
    suffix = unique_suffix()
    contribution = WordDetectionContribution(
        user_id=user_id,
        guest_id=guest_id or f"guest_{suffix}",
        word_id=word.id,
        word_detection_lesson_id=lesson.id,
        filename=f"test_{suffix}.webm",
        status=status,
        consent_version="1.0",
        consent_given=True,
    )
    db.add(contribution)
    db.flush()
    return contribution


class TestListContributions:
    """Tests for GET /api/admin/contributions."""

    def test_list_defaults_to_pending(self, client, db, admin_headers):
        """Default filter returns only pending contributions."""
        word, lesson = _create_test_word(db)
        _create_contribution(db, word, lesson, status="pending")
        _create_contribution(db, word, lesson, status="approved")
        _create_contribution(db, word, lesson, status="rejected")

        response = client.get("/api/admin/contributions", headers=admin_headers)
        assert response.status_code == 200

        data = response.json()["items"]
        assert all(c["status"] == "pending" for c in data)

    def test_list_filter_by_status(self, client, db, admin_headers):
        """Filter by explicit status returns matching contributions."""
        word, lesson = _create_test_word(db)
        _create_contribution(db, word, lesson, status="approved")
        _create_contribution(db, word, lesson, status="pending")

        response = client.get(
            "/api/admin/contributions?status=approved", headers=admin_headers
        )
        assert response.status_code == 200
        data = response.json()["items"]
        assert all(c["status"] == "approved" for c in data)

    def test_list_filter_all_returns_all(self, client, db, admin_headers):
        """Status filter 'all' returns all contributions."""
        word, lesson = _create_test_word(db)
        c1 = _create_contribution(db, word, lesson, status="pending")
        c2 = _create_contribution(db, word, lesson, status="approved")

        response = client.get(
            "/api/admin/contributions?status=all", headers=admin_headers
        )
        assert response.status_code == 200
        data = response.json()["items"]
        ids = {c["id"] for c in data}
        assert str(c1.id) in ids
        assert str(c2.id) in ids

    def test_list_filter_by_word_id(self, client, db, admin_headers):
        """Filter by word_id returns contributions for that word only."""
        word1, lesson1 = _create_test_word(db)
        word2, lesson2 = _create_test_word(db)
        c1 = _create_contribution(db, word1, lesson1, status="pending")
        _create_contribution(db, word2, lesson2, status="pending")

        response = client.get(
            f"/api/admin/contributions?word_id={word1.id}&status=all",
            headers=admin_headers,
        )
        assert response.status_code == 200
        data = response.json()["items"]
        assert len(data) >= 1
        assert [c["id"] for c in data] == [str(c1.id)]

    def test_list_pagination(self, client, db, admin_headers):
        """Pagination via skip and limit works."""
        word, lesson = _create_test_word(db)
        for _ in range(5):
            _create_contribution(db, word, lesson, status="pending")

        response = client.get(
            "/api/admin/contributions?skip=0&limit=2", headers=admin_headers
        )
        assert response.status_code == 200
        assert len(response.json()["items"]) == 2

    def test_list_shows_contributor_name_guest(self, client, db, admin_headers):
        """Contributions with guest_id show 'Guest (id)' as contributor name."""
        word, lesson = _create_test_word(db)
        _create_contribution(db, word, lesson, guest_id="abc123")

        response = client.get("/api/admin/contributions", headers=admin_headers)
        assert response.status_code == 200
        data = response.json()["items"]
        guest_contribs = [c for c in data if "abc123" in c.get("contributor_name", "")]
        assert len(guest_contribs) >= 1
        assert guest_contribs[0]["contributor_name"] == "Guest (abc123)"

    def test_list_requires_admin(self, client):
        """Endpoint returns 401 without authentication."""
        response = client.get("/api/admin/contributions")
        assert response.status_code == 401


class TestGetContribution:
    """Tests for GET /api/admin/contributions/{id}."""

    def test_get_detail_success(self, client, db, admin_headers):
        """Get contribution by ID returns full detail."""
        word, lesson = _create_test_word(db)
        contribution = _create_contribution(db, word, lesson, guest_id="detail_guest")

        response = client.get(
            f"/api/admin/contributions/{contribution.id}", headers=admin_headers
        )
        assert response.status_code == 200
        data = response.json()
        assert data["id"] == str(contribution.id)
        assert data["word_kh"] == word.word_kh
        assert data["word_en"] == word.word_en
        assert data["word_id"] == word.id
        assert data["status"] == "pending"
        assert data["contributor_name"] == "Guest (detail_guest)"
        assert data["guest_id"] == "detail_guest"

    def test_get_detail_not_found(self, client, db, admin_headers):
        """Requesting a non-existent contribution returns 404."""
        import uuid
        fake_id = uuid.uuid4()
        response = client.get(
            f"/api/admin/contributions/{fake_id}", headers=admin_headers
        )
        assert response.status_code == 404

    def test_get_detail_video_url_from_filename(self, client, db, admin_headers):
        """Video URL is constructed from filename when no media is linked."""
        word, lesson = _create_test_word(db)
        contribution = _create_contribution(db, word, lesson, guest_id="vid_guest")

        response = client.get(
            f"/api/admin/contributions/{contribution.id}", headers=admin_headers
        )
        assert response.status_code == 200
        data = response.json()
        assert data["video_url"].startswith(f"/api/admin/contributions/{contribution.id}/video?")
        assert contribution.filename not in data["video_url"]


class TestApproveContribution:
    """Tests for PUT /api/admin/contributions/{id}/approve."""

    def test_approve_success(self, client, db, admin_headers, test_admin_data):
        """Approving a pending contribution sets status, reviewed_by, reviewed_at."""
        word, lesson = _create_test_word(db)
        contribution = _create_contribution(db, word, lesson)

        response = client.put(
            f"/api/admin/contributions/{contribution.id}/approve",
            headers=admin_headers,
        )
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "approved"
        assert data["reviewed_by"] is not None
        assert data["reviewed_at"] is not None
        # The reviewer is exposed by name, not just by user id.
        assert data["reviewer_name"] == test_admin_data["display_name"]

        detail = client.get(
            f"/api/admin/contributions/{contribution.id}", headers=admin_headers
        ).json()
        assert detail["reviewer_name"] == test_admin_data["display_name"]

    @pytest.mark.parametrize("status", ["approved", "rejected"])
    def test_approve_non_pending_returns_409(self, client, db, admin_headers, status):
        """Only pending contributions can be approved (rejected ones are restored first)."""
        word, lesson = _create_test_word(db)
        contribution = _create_contribution(db, word, lesson, status=status)

        response = client.put(
            f"/api/admin/contributions/{contribution.id}/approve",
            headers=admin_headers,
        )
        assert response.status_code == 409
        assert "Only pending" in response.json()["detail"]

    def test_approve_not_found(self, client, db, admin_headers):
        """Approving a non-existent contribution returns 404."""
        import uuid
        fake_id = uuid.uuid4()
        response = client.put(
            f"/api/admin/contributions/{fake_id}/approve",
            headers=admin_headers,
        )
        assert response.status_code == 404


class TestRejectContribution:
    """Tests for PUT /api/admin/contributions/{id}/reject."""

    def test_reject_success(self, client, db, admin_headers):
        """Rejecting a pending contribution with a reason succeeds."""
        word, lesson = _create_test_word(db)
        contribution = _create_contribution(db, word, lesson)

        response = client.put(
            f"/api/admin/contributions/{contribution.id}/reject",
            headers=admin_headers,
            json={"rejection_reason": "Poor video quality"},
        )
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "rejected"
        assert data["rejection_reason"] == "Poor video quality"
        assert data["reviewed_by"] is not None
        assert data["reviewed_at"] is not None
        assert data["trashed_at"] is not None
        assert data["purge_at"] is not None

    def test_reject_without_reason_returns_422(self, client, db, admin_headers):
        """Rejecting without a rejection_reason returns 422."""
        word, lesson = _create_test_word(db)
        contribution = _create_contribution(db, word, lesson)

        response = client.put(
            f"/api/admin/contributions/{contribution.id}/reject",
            headers=admin_headers,
            json={},
        )
        assert response.status_code == 422

    def test_reject_with_empty_reason_returns_422(self, client, db, admin_headers):
        """Rejecting with an empty rejection_reason returns 422."""
        word, lesson = _create_test_word(db)
        contribution = _create_contribution(db, word, lesson)

        response = client.put(
            f"/api/admin/contributions/{contribution.id}/reject",
            headers=admin_headers,
            json={"rejection_reason": ""},
        )
        assert response.status_code == 422

    def test_reject_approved_changes_decision(self, client, db, admin_headers):
        """An approved contribution can be rejected, starting its auto-delete countdown."""
        word, lesson = _create_test_word(db)
        contribution = _create_contribution(db, word, lesson, status="approved")

        response = client.put(
            f"/api/admin/contributions/{contribution.id}/reject",
            headers=admin_headers,
            json={"rejection_reason": "Changed my mind"},
        )
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "rejected"
        assert data["trashed_at"] is not None

    def test_reject_already_rejected_returns_409(self, client, db, admin_headers):
        """Rejecting an already-rejected contribution returns 409 Conflict."""
        word, lesson = _create_test_word(db)
        contribution = _create_contribution(db, word, lesson, status="rejected")

        response = client.put(
            f"/api/admin/contributions/{contribution.id}/reject",
            headers=admin_headers,
            json={"rejection_reason": "Some reason"},
        )
        assert response.status_code == 409
        assert "already rejected" in response.json()["detail"]

    def test_reject_not_found(self, client, db, admin_headers):
        """Rejecting a non-existent contribution returns 404."""
        import uuid
        fake_id = uuid.uuid4()
        response = client.put(
            f"/api/admin/contributions/{fake_id}/reject",
            headers=admin_headers,
            json={"rejection_reason": "Some reason"},
        )
        assert response.status_code == 404


class TestRestoreContribution:
    """Tests for PUT /api/admin/contributions/{id}/restore."""

    def test_restore_moves_trashed_back_to_pending(self, client, db, admin_headers):
        word, lesson = _create_test_word(db)
        contribution = _create_contribution(db, word, lesson)
        client.put(
            f"/api/admin/contributions/{contribution.id}/reject",
            headers=admin_headers,
            json={"rejection_reason": "Blurry"},
        )

        response = client.put(
            f"/api/admin/contributions/{contribution.id}/restore",
            headers=admin_headers,
        )
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "pending"
        assert data["trashed_at"] is None
        assert data["purge_at"] is not None  # pending again: the 90 days start now
        assert data["rejection_reason"] is None
        assert data["reviewed_by"] is None
        assert data["reviewed_at"] is None

    @pytest.mark.parametrize("status", ["pending", "approved"])
    def test_restore_non_trashed_returns_409(self, client, db, admin_headers, status):
        word, lesson = _create_test_word(db)
        contribution = _create_contribution(db, word, lesson, status=status)

        response = client.put(
            f"/api/admin/contributions/{contribution.id}/restore",
            headers=admin_headers,
        )
        assert response.status_code == 409

    def test_restore_not_found(self, client, db, admin_headers):
        import uuid

        response = client.put(
            f"/api/admin/contributions/{uuid.uuid4()}/restore",
            headers=admin_headers,
        )
        assert response.status_code == 404

    def test_restore_requires_admin(self, client, db):
        import uuid

        response = client.put(f"/api/admin/contributions/{uuid.uuid4()}/restore")
        assert response.status_code in (401, 403)


class TestPurgeExpiredTrash:
    """Tests for the automatic hard-delete of trashed contributions."""

    def _trashed(self, db, word, lesson, *, age_days, media=None):
        from datetime import timedelta

        from sqlalchemy import func

        c = _create_contribution(db, word, lesson, status="rejected")
        c.trashed_at = func.now() - timedelta(days=age_days)
        if media is not None:
            c.contribution_media_id = media.id
        db.flush()
        return c.id

    def test_purges_only_expired_trash(self, db):
        from src.services.word_detection.contribution_trash_service import (
            purge_expired_trash,
        )

        word, lesson = _create_test_word(db)
        expired_id = self._trashed(db, word, lesson, age_days=31)
        fresh_id = self._trashed(db, word, lesson, age_days=1)
        pending_id = _create_contribution(db, word, lesson, status="pending").id

        assert purge_expired_trash(db) >= 1
        db.expire_all()

        assert db.get(WordDetectionContribution, expired_id) is None
        assert db.get(WordDetectionContribution, fresh_id) is not None
        assert db.get(WordDetectionContribution, pending_id) is not None

    def test_purge_deletes_video_file_and_media_row(self, db, tmp_path, monkeypatch):
        from src.core.config import settings
        from src.models.contribution_media import ContributionMedia
        from src.services.word_detection.contribution_trash_service import (
            purge_expired_trash,
        )

        monkeypatch.setattr(settings, "word_detection_contributions_dir", tmp_path)
        word, lesson = _create_test_word(db)
        video = tmp_path / "word" / "clip.webm"
        video.parent.mkdir()
        video.write_bytes(b"video")
        media = ContributionMedia(
            media_type="video",
            file_url="/data_set/word_detection_contributions/word/clip.webm",
        )
        db.add(media)
        db.flush()
        media_id = media.id
        self._trashed(db, word, lesson, age_days=45, media=media)

        purge_expired_trash(db)
        db.expire_all()

        assert not video.exists()
        assert db.get(ContributionMedia, media_id) is None

    def test_purge_never_deletes_outside_contributions_dir(self, db, tmp_path, monkeypatch):
        from src.core.config import settings
        from src.models.contribution_media import ContributionMedia
        from src.services.word_detection.contribution_trash_service import (
            purge_expired_trash,
        )

        root = tmp_path / "contribs"
        root.mkdir()
        outside = tmp_path / "secret.txt"
        outside.write_text("keep me")
        monkeypatch.setattr(settings, "word_detection_contributions_dir", root)
        word, lesson = _create_test_word(db)
        media = ContributionMedia(
            media_type="video",
            file_url="/data_set/word_detection_contributions/../secret.txt",
        )
        db.add(media)
        db.flush()
        self._trashed(db, word, lesson, age_days=45, media=media)

        purge_expired_trash(db)

        assert outside.exists()
