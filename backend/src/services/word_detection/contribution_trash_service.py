"""Automatic deletion of old word-detection contributions.

Rejecting a contribution moves it to the trash (``trashed_at`` is stamped).
Trashed contributions can be restored to ``pending`` by an admin; otherwise
they are hard-deleted — DB row, orphaned ``contribution_medias`` row and the
video file on disk — once they are older than the retention window.

Pending contributions that nobody reviews are deleted the same way, after a
longer time. That time restarts when a contribution is restored from the trash.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta

from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.orm import Session, joinedload

from src.core.config import settings
from src.db.session import SessionLocal
from src.models.contribution_media import ContributionMedia
from src.models.word_detection import WordDetectionContribution
from src.services.word_detection.contribution_storage import contribution_video_path

logger = logging.getLogger(__name__)

def purge_at(contribution: WordDetectionContribution) -> datetime | None:
    """When this contribution will be hard-deleted, if nobody acts before."""
    if contribution.status == "rejected" and contribution.trashed_at is not None:
        return contribution.trashed_at + timedelta(
            days=settings.contribution_trash_retention_days
        )
    if contribution.status == "pending":
        # updated_at: the last status change, so a restored one gets full time.
        return contribution.updated_at + timedelta(
            days=settings.contribution_pending_retention_days
        )
    return None


def purge_expired_trash(db: Session) -> int:
    """Hard-delete trashed and never-reviewed contributions past their time.

    Returns the number of contributions deleted. Files are removed only after
    the DB transaction commits, so a failed commit never loses a video whose
    row still exists.
    """
    trash_cutoff = func.now() - timedelta(days=settings.contribution_trash_retention_days)
    pending_cutoff = func.now() - timedelta(days=settings.contribution_pending_retention_days)
    expired = (
        db.execute(
            select(WordDetectionContribution)
            .options(
                joinedload(WordDetectionContribution.contribution_media),
                joinedload(WordDetectionContribution.word),
            )
            .where(
                or_(
                    and_(
                        WordDetectionContribution.status == "rejected",
                        WordDetectionContribution.trashed_at < trash_cutoff,
                    ),
                    and_(
                        WordDetectionContribution.status == "pending",
                        WordDetectionContribution.updated_at < pending_cutoff,
                    ),
                )
            )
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

    logger.info("Purged %d expired contribution(s)", len(expired_ids))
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
