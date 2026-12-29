"""Admin contributions review routes.

Provides endpoints for reviewing, approving, and rejecting user-submitted
word detection video contributions. Includes a curriculum tree view with
pending contribution counts per node.

    /api/admin/contributions/tree          GET
    /api/admin/contributions               GET
    /api/admin/contributions/export        GET   (approved videos as ZIP)
    /api/admin/contributions/{id}          GET
    /api/admin/contributions/{id}/video    GET   (signed link, no login header)
    /api/admin/contributions/{id}/approve  PUT   (from pending)
    /api/admin/contributions/{id}/reject   PUT   (from pending or approved)
    /api/admin/contributions/{id}/restore  PUT   (trash -> pending)

Rejected contributions live in the trash (``status == "rejected"``, list with
``?status=rejected``) and are hard-deleted after the retention window by
``contribution_trash_service.run_trash_purge_loop``.
"""

from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session, joinedload

import redis as redis_lib

from src.api.deps import get_admin_user, get_db
from src.core.cache import cache_get, cache_invalidate, cache_set
from src.core.redis import get_redis
from src.models.user import User
from src.models.word_detection import (
    WordDetectionChapter,
    WordDetectionContribution,
    WordDetectionLesson,
    WordDetectionLessonWord,
    WordDetectionUnit,
    WordDetectionWord,
)
from src.services.word_detection.contribution_export_service import (
    ExportScope,
    ScopeNotFoundError,
    build_contribution_export,
)
from src.services.word_detection.contribution_storage import (
    contribution_video_path,
    is_valid_video_link,
    media_type_for,
    signed_video_url,
)
from src.services.word_detection.contribution_trash_service import purge_at
from src.schemas.admin.contributions import (
    ContributionCounts,
    ContributionDetail,
    ContributionPage,
    ContributionTreeNode,
    RejectContributionRequest,
)

router = APIRouter(
    prefix="/api/admin/contributions",
    tags=["admin-contributions"],
    dependencies=[Depends(get_admin_user)],
)
# Without the admin check: the signature in the link takes its place.
video_router = APIRouter(prefix="/api/admin/contributions", tags=["admin-contributions"])


def _get_contributor_name(contribution: WordDetectionContribution) -> str:
    """Get contributor display name from user or guest_id."""
    if contribution.user is not None:
        return contribution.user.display_name
    if contribution.guest_id:
        return f"Guest ({contribution.guest_id})"
    return "Unknown"


def _build_contribution_detail(contribution: WordDetectionContribution) -> ContributionDetail:
    """Build a ContributionDetail response from a contribution ORM object."""
    return ContributionDetail(
        id=contribution.id,
        contributor_name=_get_contributor_name(contribution),
        word_kh=contribution.word.word_kh if contribution.word else "",
        word_en=contribution.word.word_en if contribution.word else None,
        status=contribution.status,
        created_at=contribution.created_at,
        trashed_at=contribution.trashed_at,
        purge_at=purge_at(contribution),
        video_url=signed_video_url(contribution.id)
        if contribution_video_path(contribution) is not None
        else None,
        word_id=contribution.word_id,
        lesson_id=contribution.word_detection_lesson_id,
        user_id=contribution.user_id,
        guest_id=contribution.guest_id,
        reviewed_by=contribution.reviewed_by,
        reviewer_name=contribution.reviewer.display_name if contribution.reviewer else None,
        reviewed_at=contribution.reviewed_at,
        rejection_reason=contribution.rejection_reason,
    )


@router.get("/tree", response_model=list[ContributionTreeNode])
def get_contribution_tree(
    db: Session = Depends(get_db),
    rc: redis_lib.Redis = Depends(get_redis),
):
    """Return curriculum hierarchy (units → chapters → lessons) with pending counts.

    Builds a tree of units → chapters → lessons. For each lesson, counts the
    number of pending contributions linked via word_detection_lesson_id.
    Pending counts aggregate upward: chapter pending_count = sum of its lessons'
    pending counts, unit pending_count = sum of its chapters' pending counts.
    """
    # Check cache first (short TTL since pending counts change on approve/reject)
    cache_key = "ksl:cache:contributions:tree"
    cached = cache_get(rc, cache_key)
    if cached is not None:
        return cached

    # Get pending contribution counts grouped by lesson_id
    pending_counts_query = (
        select(
            WordDetectionContribution.word_detection_lesson_id,
            func.count(WordDetectionContribution.id).label("pending_count"),
        )
        .where(WordDetectionContribution.status == "pending")
        .where(WordDetectionContribution.word_detection_lesson_id.isnot(None))
        .group_by(WordDetectionContribution.word_detection_lesson_id)
    )
    pending_rows = db.execute(pending_counts_query).all()
    lesson_pending_map: dict[int, int] = {
        row.word_detection_lesson_id: row.pending_count for row in pending_rows
    }

    # Fetch all units ordered by order_index
    units = (
        db.execute(
            select(WordDetectionUnit).order_by(WordDetectionUnit.order_index)
        )
        .scalars()
        .all()
    )

    # Fetch all chapters ordered by unit_id, order_index
    chapters = (
        db.execute(
            select(WordDetectionChapter).order_by(
                WordDetectionChapter.unit_id, WordDetectionChapter.order_index
            )
        )
        .scalars()
        .all()
    )

    # Fetch all lessons ordered by chapter_id, order_index
    lessons = (
        db.execute(
            select(WordDetectionLesson).order_by(
                WordDetectionLesson.chapter_id, WordDetectionLesson.order_index
            )
        )
        .scalars()
        .all()
    )

    # Build lesson nodes
    chapter_lessons_map: dict[int, list[ContributionTreeNode]] = {}
    for lesson in lessons:
        pending = lesson_pending_map.get(lesson.id, 0)
        node = ContributionTreeNode(
            id=lesson.id,
            name_en=lesson.name_en,
            name_kh=lesson.name_kh,
            node_type="lesson",
            pending_count=pending,
            children=[],
        )
        chapter_lessons_map.setdefault(lesson.chapter_id, []).append(node)

    # Build chapter nodes with aggregated pending counts
    unit_chapters_map: dict[int, list[ContributionTreeNode]] = {}
    for chapter in chapters:
        chapter_children = chapter_lessons_map.get(chapter.id, [])
        chapter_pending = sum(child.pending_count for child in chapter_children)
        node = ContributionTreeNode(
            id=chapter.id,
            name_en=chapter.name_en,
            name_kh=chapter.name_kh,
            node_type="chapter",
            pending_count=chapter_pending,
            children=chapter_children,
        )
        unit_chapters_map.setdefault(chapter.unit_id, []).append(node)

    # Build unit nodes with aggregated pending counts
    tree: list[ContributionTreeNode] = []
    for unit in units:
        unit_children = unit_chapters_map.get(unit.id, [])
        unit_pending = sum(child.pending_count for child in unit_children)
        node = ContributionTreeNode(
            id=unit.id,
            name_en=unit.name_en,
            name_kh=unit.name_kh,
            node_type="unit",
            pending_count=unit_pending,
            children=unit_children,
        )
        tree.append(node)

    # Cache the tree for 60 seconds
    serialized = [n.model_dump(mode="json") for n in tree]
    cache_set(rc, cache_key, serialized, ttl=60)
    return tree


def _lesson_filter(lesson_id: int):
    """This lesson's contributions, as the export counts them: also the ones
    recorded without a lesson, when the lesson teaches their word."""
    words = select(WordDetectionLessonWord.word_id).where(
        WordDetectionLessonWord.lesson_id == lesson_id
    )
    return or_(
        WordDetectionContribution.word_detection_lesson_id == lesson_id,
        and_(
            WordDetectionContribution.word_detection_lesson_id.is_(None),
            WordDetectionContribution.word_id.in_(words),
        ),
    )


def _search_filter(search: str):
    return or_(
        WordDetectionContribution.guest_id.icontains(search, autoescape=True),
        WordDetectionContribution.user.has(User.display_name.icontains(search, autoescape=True)),
        WordDetectionContribution.word.has(
            or_(
                WordDetectionWord.word_kh.icontains(search, autoescape=True),
                WordDetectionWord.word_en.icontains(search, autoescape=True),
            )
        ),
    )


@router.get("", response_model=ContributionPage)
def list_contributions(
    status_filter: Literal["all", "pending", "approved", "rejected"] = Query(
        "pending", alias="status"
    ),
    lesson_id: int | None = Query(None),
    word_id: int | None = Query(None),
    search: str | None = Query(None, max_length=100),
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
):
    """One page of contributions, newest first, pending ones by default.

    ``counts`` covers every status, so the tabs are right whichever is open.
    """
    filters = []
    if lesson_id is not None:
        filters.append(_lesson_filter(lesson_id))
    if word_id is not None:
        filters.append(WordDetectionContribution.word_id == word_id)
    term = (search or "").replace("\x00", "").strip()
    if term:
        filters.append(_search_filter(term))

    rows = db.execute(
        select(WordDetectionContribution.status, func.count(WordDetectionContribution.id))
        .where(*filters)
        .group_by(WordDetectionContribution.status)
    ).all()
    counts = ContributionCounts(**{name: count for name, count in rows})
    counts.all = counts.pending + counts.approved + counts.rejected

    query = (
        select(WordDetectionContribution)
        .options(
            joinedload(WordDetectionContribution.user),
            joinedload(WordDetectionContribution.word),
            joinedload(WordDetectionContribution.contribution_media),
            joinedload(WordDetectionContribution.reviewer),
        )
        .where(*filters)
        # The id settles ties, so that no row shows up on two pages.
        .order_by(WordDetectionContribution.created_at.desc(), WordDetectionContribution.id)
        .offset(skip)
        .limit(limit)
    )
    if status_filter != "all":
        query = query.where(WordDetectionContribution.status == status_filter)

    return ContributionPage(
        items=[_build_contribution_detail(c) for c in db.execute(query).unique().scalars()],
        total=getattr(counts, status_filter),
        counts=counts,
    )


@router.get("/export", response_class=FileResponse)
def export_contributions(
    scope: ExportScope = Query(ExportScope.ALL),
    scope_id: int | None = Query(None, ge=1),
    db: Session = Depends(get_db),
):
    """Download approved contribution videos in scope as a ZIP (one folder per word).

    ``scope`` is ``all``, ``unit``, ``chapter`` (level) or ``lesson`` (class);
    every scope but ``all`` needs ``scope_id``.
    """
    if scope is not ExportScope.ALL and scope_id is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="scope_id is required for this scope",
        )
    try:
        export = build_contribution_export(db, scope, scope_id)
    except ScopeNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"{scope.value.capitalize()} not found",
        )
    if export is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No approved contributions to export",
        )

    suffix = scope.value if scope_id is None else f"{scope.value}-{scope_id}"
    filename = f"contributions-approved-{suffix}-{date.today().isoformat()}.zip"
    return FileResponse(
        export.path,
        media_type="application/zip",
        filename=filename,
        headers={
            "X-Export-Video-Count": str(export.video_count),
            "X-Export-Missing-Count": str(export.missing_count),
        },
        background=BackgroundTask(export.path.unlink, missing_ok=True),
    )


@router.get("/{contribution_id}", response_model=ContributionDetail)
def get_contribution(
    contribution_id: UUID,
    db: Session = Depends(get_db),
):
    """Get full contribution detail including video URL, word info, and review metadata."""
    contribution = (
        db.execute(
            select(WordDetectionContribution)
            .options(
                joinedload(WordDetectionContribution.user),
                joinedload(WordDetectionContribution.word),
                joinedload(WordDetectionContribution.contribution_media),
                joinedload(WordDetectionContribution.reviewer),
            )
            .where(WordDetectionContribution.id == contribution_id)
        )
        .unique()
        .scalar_one_or_none()
    )

    if contribution is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Contribution not found",
        )

    return _build_contribution_detail(contribution)


@router.put("/{contribution_id}/approve", response_model=ContributionDetail)
def approve_contribution(
    contribution_id: UUID,
    db: Session = Depends(get_db),
    admin: User = Depends(get_admin_user),
    rc: redis_lib.Redis = Depends(get_redis),
):
    """Approve a pending contribution."""
    contribution = (
        db.execute(
            select(WordDetectionContribution)
            .options(
                joinedload(WordDetectionContribution.user),
                joinedload(WordDetectionContribution.word),
                joinedload(WordDetectionContribution.contribution_media),
                joinedload(WordDetectionContribution.reviewer),
            )
            .where(WordDetectionContribution.id == contribution_id)
        )
        .unique()
        .scalar_one_or_none()
    )

    if contribution is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Contribution not found",
        )

    # Rejected contributions go back through /restore (-> pending) first.
    if contribution.status != "pending":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only pending contributions can be approved",
        )

    contribution.status = "approved"
    contribution.reviewed_by = admin.id
    contribution.reviewed_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(contribution)

    cache_invalidate(rc, "ksl:cache:contributions:tree")
    return _build_contribution_detail(contribution)


@router.put("/{contribution_id}/restore", response_model=ContributionDetail)
def restore_contribution(
    contribution_id: UUID,
    db: Session = Depends(get_db),
    rc: redis_lib.Redis = Depends(get_redis),
):
    """Restore a trashed (rejected) contribution back to pending review."""
    contribution = (
        db.execute(
            select(WordDetectionContribution)
            .options(
                joinedload(WordDetectionContribution.user),
                joinedload(WordDetectionContribution.word),
                joinedload(WordDetectionContribution.contribution_media),
                joinedload(WordDetectionContribution.reviewer),
            )
            .where(WordDetectionContribution.id == contribution_id)
        )
        .unique()
        .scalar_one_or_none()
    )

    if contribution is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Contribution not found",
        )

    if contribution.status != "rejected":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only contributions in the trash can be restored",
        )

    contribution.status = "pending"
    contribution.rejection_reason = None
    contribution.reviewed_by = None
    contribution.reviewed_at = None
    contribution.trashed_at = None
    db.commit()
    db.refresh(contribution)

    cache_invalidate(rc, "ksl:cache:contributions:tree")
    return _build_contribution_detail(contribution)


@router.put("/{contribution_id}/reject", response_model=ContributionDetail)
def reject_contribution(
    contribution_id: UUID,
    body: RejectContributionRequest,
    db: Session = Depends(get_db),
    admin: User = Depends(get_admin_user),
    rc: redis_lib.Redis = Depends(get_redis),
):
    """Reject a pending or previously approved contribution (starts auto-delete countdown)."""
    contribution = (
        db.execute(
            select(WordDetectionContribution)
            .options(
                joinedload(WordDetectionContribution.user),
                joinedload(WordDetectionContribution.word),
                joinedload(WordDetectionContribution.contribution_media),
                joinedload(WordDetectionContribution.reviewer),
            )
            .where(WordDetectionContribution.id == contribution_id)
        )
        .unique()
        .scalar_one_or_none()
    )

    if contribution is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Contribution not found",
        )

    # Admins may change their decision: pending or approved -> rejected.
    if contribution.status == "rejected":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Contribution is already rejected",
        )

    contribution.status = "rejected"
    contribution.rejection_reason = body.rejection_reason
    contribution.reviewed_by = admin.id
    contribution.reviewed_at = datetime.now(timezone.utc)
    contribution.trashed_at = func.now()  # starts the auto-delete countdown
    db.commit()
    db.refresh(contribution)

    cache_invalidate(rc, "ksl:cache:contributions:tree")
    return _build_contribution_detail(contribution)


@video_router.get("/{contribution_id}/video", response_class=FileResponse)
def stream_contribution_video(
    contribution_id: UUID,
    expires: int = Query(...),
    signature: str = Query(..., max_length=64),
    db: Session = Depends(get_db),
):
    """The recording itself, for a signed link from the endpoints above."""
    if not is_valid_video_link(contribution_id, expires, signature):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="This link is invalid or has expired"
        )
    contribution = db.get(WordDetectionContribution, contribution_id)
    path = contribution_video_path(contribution) if contribution is not None else None
    if path is None or not path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video not found")
    return FileResponse(
        path,
        media_type=media_type_for(path),
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )
