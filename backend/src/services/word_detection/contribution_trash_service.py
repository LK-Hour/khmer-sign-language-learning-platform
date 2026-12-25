"""Trash lifecycle for rejected word-detection contributions.

Rejecting a contribution moves it to the trash (``trashed_at`` is stamped).
Trashed contributions can be restored to ``pending`` by an admin; otherwise
they are hard-deleted — DB row, orphaned ``contribution_medias`` row and the
video file on disk — once they are older than the retention window.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta
from pathlib import Path

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, joinedload

from src.core.config import settings
from src.db.session import SessionLocal
from src.models.contribution_media import ContributionMedia
from src.models.word_detection import WordDetectionContribution

logger = logging.getLogger(__name__)

_CONTRIBUTIONS_URL_PREFIX = "/data_set/word_detection_contributions/"


def purge_at(trashed_at: datetime | None) -> datetime | None:
    """When a contribution trashed at ``trashed_at`` will be hard-deleted."""
    if trashed_at is None:
        return None
    return trashed_at + timedelta(days=settings.contribution_trash_retention_days)


def contribution_video_path(contribution: WordDetectionContribution) -> Path | None:
    """Resolve the contribution's video file on disk, confined to the contributions dir."""
    root = settings.word_detection_contributions_dir.resolve()
    relative: str | None = None

    media = contribution.contribution_media
    if media is not None and media.file_url.startswith(_CONTRIBUTIONS_URL_PREFIX):
        relative = media.file_url[len(_CONTRIBUTIONS_URL_PREFIX):]
    elif contribution.filename and contribution.word is not None:
        from src.services.word_detection.word_detection_contribution_service import (
            _safe_path_part,
        )

        relative = f"{_safe_path_part(contribution.word.word_kh)}/{contribution.filename}"

    if not relative:
        return None
    path = (root / relative).resolve()
    # Never touch anything outside the contributions directory.
    if not path.is_relative_to(root):
        logger.warning("Refusing contribution file outside root: %s", path)
        return None
    return path


def purge_expired_trash(db: Session) -> int:
    """Hard-delete trashed contributions past the retention window.

    Returns the number of contributions deleted. Files are removed only after
    the DB transaction commits, so a failed commit never loses a video whose
    row still exists.
    """
    cutoff = func.now() - timedelta(days=settings.contribution_trash_retention_days)
    expired = (
        db.execute(
            select(WordDetectionContribution)
            .options(
                joinedload(WordDetectionContribution.contribution_media),
                joinedload(WordDetectionContribution.word),
            )
            .where(WordDetectionContribution.status == "rejected")
            .where(WordDetectionContribution.trashed_at.isnot(None))
            .where(WordDetectionContribution.trashed_at < cutoff)
        )
        .unique()
        .scalars()
        .all()
    )
    if not expired:
        return 0

    files = [p for p in (contribution_video_path(c) for c in expired) if p is not None]
    media_ids = {c.contribution_media_id for c in expired if c.contribution_media_id}
    expired_ids = [c.id for c in expired]

    db.execute(
        delete(WordDetectionContribution).where(WordDetectionContribution.id.in_(expired_ids))
    )
    if media_ids:
        # Only drop media rows no surviving contribution still points at.
        still_used = select(WordDetectionContribution.contribution_media_id).where(
            WordDetectionContribution.contribution_media_id.in_(media_ids)
        )
        db.execute(
            delete(ContributionMedia)
            .where(ContributionMedia.id.in_(media_ids))
            .where(ContributionMedia.id.not_in(still_used))
        )
    db.commit()

    for path in files:
        try:
            path.unlink(missing_ok=True)
        except OSError:
            logger.exception("Failed to delete purged contribution video %s", path)

    logger.info("Purged %d expired trashed contribution(s)", len(expired_ids))
    return len(expired_ids)


def _purge_once() -> None:
    db = SessionLocal()
    try:
        purge_expired_trash(db)
    except Exception:
        db.rollback()
        logger.exception("Contribution trash purge failed")
    finally:
        db.close()


async def run_trash_purge_loop(initial_delay_seconds: float = 30.0) -> None:
    """Periodically purge expired trash until cancelled (started from app lifespan)."""
    await asyncio.sleep(initial_delay_seconds)
    while True:
        await asyncio.to_thread(_purge_once)
        await asyncio.sleep(settings.contribution_trash_purge_interval_seconds)
