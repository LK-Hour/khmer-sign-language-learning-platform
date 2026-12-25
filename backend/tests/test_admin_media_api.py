"""Tests for admin media CRUD endpoints (/api/admin/media)."""

from __future__ import annotations

from io import BytesIO

import pytest

from src.core.config import settings
from src.models.finger_spelling import FingerLetter, FingerLetterMedia
from src.models.media import Media, MediaType
from src.models.word_detection import WordDetectionWord, WordDetectionWordMedia
from tests.helpers import unique_suffix


@pytest.fixture(autouse=True)
def _media_upload_tmpdir(tmp_path, monkeypatch):
    """Use a temp directory for media uploads during tests."""
    monkeypatch.setattr(settings, "media_upload_dir", tmp_path)


def _create_media(db, media_type="image", file_url="/data_set/media_uploads/test.png"):
    """Create a media record in the database."""
    media = Media(media_type=media_type, file_url=file_url)
    db.add(media)
    db.flush()
    return media


def _png_file():
    """Create a fake PNG file for upload tests."""
    return {"file": ("test.png", BytesIO(b"fake-png-data"), "image/png")}


def _jpeg_file():
    """Create a fake JPEG file for upload tests."""
    return {"file": ("photo.jpg", BytesIO(b"fake-jpeg-data"), "image/jpeg")}


def _gif_file():
    """Create a fake GIF file for upload tests."""
    return {"file": ("anim.gif", BytesIO(b"fake-gif-data"), "image/gif")}


def _mp4_file():
    """Create a fake MP4 file for upload tests."""
    return {"file": ("video.mp4", BytesIO(b"fake-mp4-data"), "video/mp4")}


def _webm_file():
    """Create a fake WebM file for upload tests."""
    return {"file": ("video.webm", BytesIO(b"fake-webm-data"), "video/webm")}


def _invalid_file():
    """Create a file with invalid MIME type."""
    return {"file": ("doc.pdf", BytesIO(b"fake-pdf-data"), "application/pdf")}


class TestListMedia:
    """Tests for GET /api/admin/media."""

    def test_list_media_requires_admin(self, client, auth_headers):
        response = client.get("/api/admin/media", headers=auth_headers)
        assert response.status_code == 403

    def test_list_media_returns_paginated_response(self, client, admin_headers):
        response = client.get("/api/admin/media", headers=admin_headers)
        assert response.status_code == 200
        data = response.json()
        assert "items" in data
        assert "total" in data
        assert "page" in data
        assert "size" in data
        assert "pages" in data
        assert data["page"] == 1

    def test_list_media_items_have_correct_shape(self, client, admin_headers, db):
        media = _create_media(db, media_type="image", file_url="/data_set/media_uploads/shape_test.png")
        db.flush()

        response = client.get("/api/admin/media", headers=admin_headers)
        assert response.status_code == 200
        data = response.json()
        assert data["total"] >= 1
        # Find our item in the results (it should be the most recent)
        found = any(item["id"] == media.id for item in data["items"])
        # If page is large enough, it should be there
        if data["total"] <= data["size"]:
            assert found

    def test_list_media_filter_by_type(self, client, admin_headers, db):
        response_all = client.get("/api/admin/media", params={"size": 1}, headers=admin_headers)
        total_all = response_all.json()["total"]

        response_image = client.get(
            "/api/admin/media", params={"media_type": "image", "size": 1}, headers=admin_headers
        )
        assert response_image.status_code == 200
        image_data = response_image.json()

        response_video = client.get(
            "/api/admin/media", params={"media_type": "video", "size": 1}, headers=admin_headers
        )
        video_data = response_video.json()

        # Filter totals should be less than or equal to total
        assert image_data["total"] <= total_all
        assert video_data["total"] <= total_all
        # At least one type should have items if total > 0
        if total_all > 0:
            assert image_data["total"] > 0 or video_data["total"] > 0

    def test_list_media_filter_returns_only_matching_type(self, client, admin_headers, db):
        """When filtering by media_type, all returned items should match that type."""
        response = client.get(
            "/api/admin/media", params={"media_type": "video"}, headers=admin_headers
        )
        assert response.status_code == 200
        data = response.json()
        for item in data["items"]:
            assert item["media_type"] == "video"

    def test_list_media_pagination_params(self, client, admin_headers):
        response = client.get(
            "/api/admin/media", params={"page": 1, "size": 2}, headers=admin_headers
        )
        assert response.status_code == 200
        data = response.json()
        assert data["page"] == 1
        assert data["size"] == 2
        assert len(data["items"]) <= 2
        # pages should be ceil(total / size)
        import math
        expected_pages = math.ceil(data["total"] / 2) if data["total"] > 0 else 1
        assert data["pages"] == expected_pages


class TestUploadMedia:
    """Tests for POST /api/admin/media."""

    def test_upload_requires_admin(self, client, auth_headers):
        response = client.post("/api/admin/media", headers=auth_headers, files=_png_file())
        assert response.status_code == 403

    def test_upload_png(self, client, admin_headers):
        response = client.post("/api/admin/media", headers=admin_headers, files=_png_file())
        assert response.status_code == 201
        data = response.json()
        assert data["media_type"] == "image"
        assert data["file_url"].endswith(".png")
        assert data["id"] > 0

    def test_upload_jpeg(self, client, admin_headers):
        response = client.post("/api/admin/media", headers=admin_headers, files=_jpeg_file())
        assert response.status_code == 201
        data = response.json()
        assert data["media_type"] == "image"
        assert data["file_url"].endswith(".jpg")

    def test_upload_gif(self, client, admin_headers):
        response = client.post("/api/admin/media", headers=admin_headers, files=_gif_file())
        assert response.status_code == 201
        data = response.json()
        assert data["media_type"] == "gif"
        assert data["file_url"].endswith(".gif")

    def test_upload_mp4(self, client, admin_headers):
        response = client.post("/api/admin/media", headers=admin_headers, files=_mp4_file())
        assert response.status_code == 201
        data = response.json()
        assert data["media_type"] == "video"
        assert data["file_url"].endswith(".mp4")

    def test_upload_webm(self, client, admin_headers):
        response = client.post("/api/admin/media", headers=admin_headers, files=_webm_file())
        assert response.status_code == 201
        data = response.json()
        assert data["media_type"] == "video"
        assert data["file_url"].endswith(".webm")

    def test_upload_rejects_invalid_mime(self, client, admin_headers):
        response = client.post(
            "/api/admin/media", headers=admin_headers, files=_invalid_file()
        )
        assert response.status_code == 422
        assert "Unsupported file type" in response.json()["detail"]

    def test_upload_rejects_text_file(self, client, admin_headers):
        files = {"file": ("notes.txt", BytesIO(b"text content"), "text/plain")}
        response = client.post("/api/admin/media", headers=admin_headers, files=files)
        assert response.status_code == 422


class TestGetMediaDetail:
    """Tests for GET /api/admin/media/{id}."""

    def test_get_detail_requires_admin(self, client, auth_headers, db):
        media = _create_media(db)
        db.flush()
        response = client.get(f"/api/admin/media/{media.id}", headers=auth_headers)
        assert response.status_code == 403

    def test_get_detail_returns_media(self, client, admin_headers, db):
        media = _create_media(db, media_type="video", file_url="/data_set/media_uploads/v.mp4")
        db.flush()

        response = client.get(f"/api/admin/media/{media.id}", headers=admin_headers)
        assert response.status_code == 200
        data = response.json()
        assert data["id"] == media.id
        assert data["media_type"] == "video"
        assert data["file_url"] == "/data_set/media_uploads/v.mp4"
        assert data["associations"] == []

    def test_get_detail_not_found(self, client, admin_headers):
        response = client.get("/api/admin/media/999999", headers=admin_headers)
        assert response.status_code == 404

    def test_get_detail_with_letter_association(self, client, admin_headers, db):
        suffix = unique_suffix()
        media = _create_media(db, media_type="image", file_url="/data_set/media_uploads/letter.png")
        letter = FingerLetter(letter_kh=f"ក{suffix}", letter_en=f"K{suffix}")
        db.add(letter)
        db.flush()

        link = FingerLetterMedia(letter_id=letter.id, media_id=media.id)
        db.add(link)
        db.flush()

        response = client.get(f"/api/admin/media/{media.id}", headers=admin_headers)
        assert response.status_code == 200
        data = response.json()
        assert len(data["associations"]) == 1
        assoc = data["associations"][0]
        assert assoc["target_type"] == "letter"
        assert assoc["target_id"] == letter.id
        assert assoc["target_name"] == letter.letter_kh

    def test_get_detail_with_word_association(self, client, admin_headers, db):
        suffix = unique_suffix()
        media = _create_media(db, media_type="video", file_url="/data_set/media_uploads/word.mp4")
        word = WordDetectionWord(word_kh=f"ពាក្យ{suffix}", word_en=f"word{suffix}")
        db.add(word)
        db.flush()

        link = WordDetectionWordMedia(word_id=word.id, media_id=media.id)
        db.add(link)
        db.flush()

        response = client.get(f"/api/admin/media/{media.id}", headers=admin_headers)
        assert response.status_code == 200
        data = response.json()
        assert len(data["associations"]) == 1
        assoc = data["associations"][0]
        assert assoc["target_type"] == "word"
        assert assoc["target_id"] == word.id
        assert assoc["target_name"] == word.word_kh


class TestDeleteMedia:
    """Tests for DELETE /api/admin/media/{id} (soft delete) and restore."""

    def test_delete_requires_admin(self, client, auth_headers, db):
        media = _create_media(db)
        db.flush()
        response = client.delete(f"/api/admin/media/{media.id}", headers=auth_headers)
        assert response.status_code == 403

    def test_delete_media_soft_deletes_and_keeps_file(self, client, admin_headers, db, tmp_path, monkeypatch):
        monkeypatch.setattr(settings, "media_upload_dir", tmp_path)
        test_file = tmp_path / "to_delete.png"
        test_file.write_bytes(b"fake data")

        media = _create_media(
            db,
            media_type="image",
            file_url="/data_set/media_uploads/to_delete.png",
        )
        db.flush()

        response = client.delete(f"/api/admin/media/{media.id}", headers=admin_headers)
        assert response.status_code == 204

        # File stays on disk and the row stays in the database, just inactive
        assert test_file.exists()
        db.expire_all()
        row = db.get(Media, media.id)
        assert row is not None
        assert row.is_active is False

    def test_delete_media_keeps_associations(self, client, admin_headers, db):
        suffix = unique_suffix()
        media = _create_media(db, file_url=f"/data_set/media_uploads/linked-{suffix}.png")
        letter = FingerLetter(letter_kh=f"ក{suffix}", letter_en=f"K{suffix}")
        db.add(letter)
        db.flush()
        db.add(FingerLetterMedia(letter_id=letter.id, media_id=media.id))
        db.flush()

        response = client.delete(f"/api/admin/media/{media.id}", headers=admin_headers)
        assert response.status_code == 204

        db.expire_all()
        assert (
            db.query(FingerLetterMedia)
            .filter(FingerLetterMedia.media_id == media.id)
            .count()
            == 1
        )

    def test_deleted_media_hidden_from_list_by_default(self, client, admin_headers, db):
        suffix = unique_suffix()
        media = _create_media(db, file_url=f"/data_set/media_uploads/hidden-{suffix}.png")
        db.flush()
        client.delete(f"/api/admin/media/{media.id}", headers=admin_headers)

        response = client.get(f"/api/admin/media?search=hidden-{suffix}", headers=admin_headers)
        assert response.json()["total"] == 0

        response = client.get(
            f"/api/admin/media?search=hidden-{suffix}&include_inactive=true",
            headers=admin_headers,
        )
        items = response.json()["items"]
        assert len(items) == 1
        assert items[0]["is_active"] is False

    def test_restore_media(self, client, admin_headers, db):
        media = _create_media(db)
        db.flush()
        client.delete(f"/api/admin/media/{media.id}", headers=admin_headers)

        response = client.post(f"/api/admin/media/{media.id}/restore", headers=admin_headers)
        assert response.status_code == 200
        assert response.json()["is_active"] is True

    def test_restore_media_not_found(self, client, admin_headers):
        response = client.post("/api/admin/media/999999/restore", headers=admin_headers)
        assert response.status_code == 404

    def test_associate_deleted_media_returns_409(self, client, admin_headers, db):
        suffix = unique_suffix()
        media = _create_media(db)
        letter = FingerLetter(letter_kh=f"ក{suffix}", letter_en=f"K{suffix}")
        db.add(letter)
        db.flush()
        client.delete(f"/api/admin/media/{media.id}", headers=admin_headers)

        response = client.post(
            f"/api/admin/media/{media.id}/associate",
            json={"target_type": "letter", "target_id": letter.id},
            headers=admin_headers,
        )
        assert response.status_code == 409

    def test_delete_media_not_found(self, client, admin_headers):
        response = client.delete("/api/admin/media/999999", headers=admin_headers)
        assert response.status_code == 404


class TestAssociateMedia:
    """Tests for POST /api/admin/media/{id}/associate."""

    def test_associate_requires_admin(self, client, auth_headers, db):
        media = _create_media(db)
        db.flush()
        response = client.post(
            f"/api/admin/media/{media.id}/associate",
            headers=auth_headers,
            json={"target_type": "letter", "target_id": 1},
        )
        assert response.status_code == 403

    def test_associate_media_to_letter(self, client, admin_headers, db):
        suffix = unique_suffix()
        media = _create_media(db)
        letter = FingerLetter(letter_kh=f"អ{suffix}", letter_en=f"A{suffix}")
        db.add(letter)
        db.flush()

        response = client.post(
            f"/api/admin/media/{media.id}/associate",
            headers=admin_headers,
            json={"target_type": "letter", "target_id": letter.id},
        )
        assert response.status_code == 200
        data = response.json()
        assert len(data["associations"]) == 1
        assert data["associations"][0]["target_type"] == "letter"
        assert data["associations"][0]["target_id"] == letter.id
        assert data["associations"][0]["target_name"] == letter.letter_kh

    def test_associate_media_to_word(self, client, admin_headers, db):
        suffix = unique_suffix()
        media = _create_media(db)
        word = WordDetectionWord(word_kh=f"សាលា{suffix}", word_en=f"school{suffix}")
        db.add(word)
        db.flush()

        response = client.post(
            f"/api/admin/media/{media.id}/associate",
            headers=admin_headers,
            json={"target_type": "word", "target_id": word.id},
        )
        assert response.status_code == 200
        data = response.json()
        assert len(data["associations"]) == 1
        assert data["associations"][0]["target_type"] == "word"
        assert data["associations"][0]["target_id"] == word.id
        assert data["associations"][0]["target_name"] == word.word_kh

    def test_associate_media_not_found(self, client, admin_headers):
        response = client.post(
            "/api/admin/media/999999/associate",
            headers=admin_headers,
            json={"target_type": "letter", "target_id": 1},
        )
        assert response.status_code == 404
        assert "Media not found" in response.json()["detail"]

    def test_associate_letter_not_found(self, client, admin_headers, db):
        media = _create_media(db)
        db.flush()

        response = client.post(
            f"/api/admin/media/{media.id}/associate",
            headers=admin_headers,
            json={"target_type": "letter", "target_id": 999999},
        )
        assert response.status_code == 404
        assert "Letter not found" in response.json()["detail"]

    def test_associate_word_not_found(self, client, admin_headers, db):
        media = _create_media(db)
        db.flush()

        response = client.post(
            f"/api/admin/media/{media.id}/associate",
            headers=admin_headers,
            json={"target_type": "word", "target_id": 999999},
        )
        assert response.status_code == 404
        assert "Word not found" in response.json()["detail"]

    def test_associate_duplicate_letter_returns_409(self, client, admin_headers, db):
        suffix = unique_suffix()
        media = _create_media(db)
        letter = FingerLetter(letter_kh=f"ខ{suffix}", letter_en=f"K{suffix}")
        db.add(letter)
        db.flush()

        # First association should succeed
        response = client.post(
            f"/api/admin/media/{media.id}/associate",
            headers=admin_headers,
            json={"target_type": "letter", "target_id": letter.id},
        )
        assert response.status_code == 200

        # Duplicate association should return 409
        response = client.post(
            f"/api/admin/media/{media.id}/associate",
            headers=admin_headers,
            json={"target_type": "letter", "target_id": letter.id},
        )
        assert response.status_code == 409
        assert "Already associated" in response.json()["detail"]

    def test_associate_duplicate_word_returns_409(self, client, admin_headers, db):
        suffix = unique_suffix()
        media = _create_media(db)
        word = WordDetectionWord(word_kh=f"គេហ{suffix}", word_en=f"home{suffix}")
        db.add(word)
        db.flush()

        # First association should succeed
        response = client.post(
            f"/api/admin/media/{media.id}/associate",
            headers=admin_headers,
            json={"target_type": "word", "target_id": word.id},
        )
        assert response.status_code == 200

        # Duplicate association should return 409
        response = client.post(
            f"/api/admin/media/{media.id}/associate",
            headers=admin_headers,
            json={"target_type": "word", "target_id": word.id},
        )
        assert response.status_code == 409
        assert "Already associated" in response.json()["detail"]

    def test_associate_invalid_target_type(self, client, admin_headers, db):
        media = _create_media(db)
        db.flush()

        response = client.post(
            f"/api/admin/media/{media.id}/associate",
            headers=admin_headers,
            json={"target_type": "chapter", "target_id": 1},
        )
        assert response.status_code == 422


class TestDisassociateMedia:
    """Tests for DELETE /api/admin/media/{id}/associate."""

    def test_disassociate_requires_admin(self, client, auth_headers, db):
        media = _create_media(db)
        db.flush()
        response = client.request(
            "DELETE",
            f"/api/admin/media/{media.id}/associate",
            headers=auth_headers,
            json={"target_type": "letter", "target_id": 1},
        )
        assert response.status_code == 403

    def test_disassociate_letter_success(self, client, admin_headers, db):
        suffix = unique_suffix()
        media = _create_media(db)
        letter = FingerLetter(letter_kh=f"គ{suffix}", letter_en=f"G{suffix}")
        db.add(letter)
        db.flush()

        # Create the association
        link = FingerLetterMedia(letter_id=letter.id, media_id=media.id)
        db.add(link)
        db.flush()

        response = client.request(
            "DELETE",
            f"/api/admin/media/{media.id}/associate",
            headers=admin_headers,
            json={"target_type": "letter", "target_id": letter.id},
        )
        assert response.status_code == 200
        data = response.json()
        assert data["associations"] == []

    def test_disassociate_word_success(self, client, admin_headers, db):
        suffix = unique_suffix()
        media = _create_media(db)
        word = WordDetectionWord(word_kh=f"មេរៀន{suffix}", word_en=f"lesson{suffix}")
        db.add(word)
        db.flush()

        # Create the association
        link = WordDetectionWordMedia(word_id=word.id, media_id=media.id)
        db.add(link)
        db.flush()

        response = client.request(
            "DELETE",
            f"/api/admin/media/{media.id}/associate",
            headers=admin_headers,
            json={"target_type": "word", "target_id": word.id},
        )
        assert response.status_code == 200
        data = response.json()
        assert data["associations"] == []

    def test_disassociate_media_not_found(self, client, admin_headers):
        response = client.request(
            "DELETE",
            "/api/admin/media/999999/associate",
            headers=admin_headers,
            json={"target_type": "letter", "target_id": 1},
        )
        assert response.status_code == 404
        assert "Media not found" in response.json()["detail"]

    def test_disassociate_letter_not_linked(self, client, admin_headers, db):
        suffix = unique_suffix()
        media = _create_media(db)
        letter = FingerLetter(letter_kh=f"ឃ{suffix}", letter_en=f"KH{suffix}")
        db.add(letter)
        db.flush()

        response = client.request(
            "DELETE",
            f"/api/admin/media/{media.id}/associate",
            headers=admin_headers,
            json={"target_type": "letter", "target_id": letter.id},
        )
        assert response.status_code == 404
        assert "Association not found" in response.json()["detail"]

    def test_disassociate_word_not_linked(self, client, admin_headers, db):
        suffix = unique_suffix()
        media = _create_media(db)
        word = WordDetectionWord(word_kh=f"ពាក្យថ{suffix}", word_en=f"wordX{suffix}")
        db.add(word)
        db.flush()

        response = client.request(
            "DELETE",
            f"/api/admin/media/{media.id}/associate",
            headers=admin_headers,
            json={"target_type": "word", "target_id": word.id},
        )
        assert response.status_code == 404
        assert "Association not found" in response.json()["detail"]

    def test_disassociate_invalid_target_type(self, client, admin_headers, db):
        media = _create_media(db)
        db.flush()

        response = client.request(
            "DELETE",
            f"/api/admin/media/{media.id}/associate",
            headers=admin_headers,
            json={"target_type": "chapter", "target_id": 1},
        )
        assert response.status_code == 422
