"""Where contributed videos live on disk, and the links that may show them.

The recordings show real people, so no public folder serves them. Admins get
signed links that expire: a ``<video>`` tag cannot send a login header.
"""

from __future__ import annotations

import hashlib
import hmac
import logging
import os
import re
import time
from pathlib import Path
from uuid import UUID

from src.core.config import settings
from src.models.word_detection import WordDetectionContribution

logger = logging.getLogger(__name__)

# What ``contribution_medias.file_url`` starts with. Older rows hold the public
# address the file used to have; the rest of the path is the same.
STORAGE_PREFIX = "word_detection_contributions/"
_LEGACY_PREFIX = "/data_set/word_detection_contributions/"

LINK_LIFETIME_SECONDS = 10 * 60

_SAFE_PART_RE = re.compile(r"[^a-zA-Z0-9._\-\u1780-\u17ff]+")
_MEDIA_TYPES = {
    ".webm": "video/webm",
    ".mp4": "video/mp4",
    ".m4v": "video/mp4",
    ".mov": "video/quicktime",
}


def safe_path_part(value: str) -> str:
    cleaned = _SAFE_PART_RE.sub("_", value.strip()).strip("._")
    return cleaned or "unknown"


def detect_video_extension(head: bytes) -> str | None:
    """The file extension for what these first bytes are, or None if not a video.

    The type and name a browser sends are only claims.
    """
    if head.startswith(b"\x1a\x45\xdf\xa3"):  # WebM / Matroska
        return ".webm"
    if head[4:8] == b"ftyp":  # MP4 family
        return ".mov" if head[8:12] == b"qt  " else ".mp4"
    return None


def media_type_for(path: Path) -> str:
    return _MEDIA_TYPES.get(path.suffix.lower(), "application/octet-stream")


def contribution_video_path(contribution: WordDetectionContribution) -> Path | None:
    """The contribution's video file, confined to the contributions folder."""
    root = settings.word_detection_contributions_dir.resolve()
    relative: str | None = None

    media = contribution.contribution_media
    if media is not None:
        for prefix in (STORAGE_PREFIX, _LEGACY_PREFIX):
            if media.file_url.startswith(prefix):
                relative = media.file_url[len(prefix):]
                break
    if relative is None and contribution.filename and contribution.word is not None:
        relative = f"{safe_path_part(contribution.word.word_kh)}/{contribution.filename}"

    if not relative:
        return None
    path = (root / relative).resolve()
    # Never touch anything outside the contributions directory.
    if not path.is_relative_to(root):
        logger.warning("Refusing contribution file outside root: %s", path)
        return None
    return path


def storage_used_bytes() -> int:
    total = 0
    for folder, _, names in os.walk(settings.word_detection_contributions_dir):
        for name in names:
            try:
                total += os.stat(os.path.join(folder, name)).st_size
            except FileNotFoundError:
                pass  # deleted meanwhile
    return total


def _signature(contribution_id: UUID, expires: int) -> str:
    # A key of its own, so a link can never pass for a login token or vice versa.
    key = hmac.new(
        settings.jwt_secret_key.encode(), b"contribution-video-link", hashlib.sha256
    ).digest()
    return hmac.new(key, f"{contribution_id}:{expires}".encode(), hashlib.sha256).hexdigest()


def signed_video_url(contribution_id: UUID) -> str:
    expires = int(time.time()) + LINK_LIFETIME_SECONDS
    return (
        f"/api/admin/contributions/{contribution_id}/video"
        f"?expires={expires}&signature={_signature(contribution_id, expires)}"
    )


def is_valid_video_link(contribution_id: UUID, expires: int, signature: str) -> bool:
    expected = _signature(contribution_id, expires)
    return hmac.compare_digest(expected.encode(), signature.encode()) and expires > time.time()
