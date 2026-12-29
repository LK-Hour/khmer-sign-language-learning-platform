"""
OAuth User Service
Finds or creates users from OAuth provider data in the database
"""

import uuid
from typing import Optional
from datetime import datetime
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models.user import User
from ..models.user_oauth_provider import UserOAuthProvider
from ..models.finger_spelling import (
    GUEST_IMPORT,
    FingerChapter,
    FingerLesson,
    FingerPractice,
    FingerUnit,
    FingerUserExerciseProgress,
    FingerUserLessonProgress,
    FingerUserPracticeProgress,
)
from ..models.publishable import live
from ..schemas.oauth import MAX_IMPORT_ATTEMPTS, GuestProgressImportRequest
from .finger_spelling.finger_locking_service import FingerLockingService


def _find_user_by_email(db: Session, email: str) -> User | None:
    return db.query(User).filter(func.lower(User.email) == email.strip().lower()).first()


def _may_link_by_email(db: Session, user: User, provider: str) -> bool:
    """Whether a confirmed email is enough to attach ``provider`` to ``user``.

    Admin, password and guest accounts are never linked automatically: a wrong
    link there hands over an account, while a missed one only creates a second.
    """
    if not user.email_verified or user.is_guest or user.password_hash:
        return False
    if user.account_type == "admin":
        return False
    # A second identity at the same provider is a different person (for example
    # a reassigned work address).
    return (
        db.query(UserOAuthProvider.id)
        .filter(UserOAuthProvider.user_id == user.id, UserOAuthProvider.provider == provider)
        .first()
        is None
    )


def _create_oauth_user(
    db: Session,
    *,
    provider: str,
    email: Optional[str],
    email_verified: bool,
    display_name: str,
    picture: Optional[str],
) -> User:
    """Insert a new account; without the email when another account holds it."""

    def insert(address: Optional[str]) -> User:
        user = User(
            # Random on purpose: a name built from the provider id is guessable,
            # so someone else could take it first and block the sign-up.
            username=f"{provider}_{uuid4().hex}",
            email=address,
            email_verified=bool(address) and email_verified,
            display_name=display_name,
            avatar_url=picture,
            account_type="student",
            auth_provider=provider,
        )
        with db.begin_nested():
            db.add(user)
        return user

    if not email or _find_user_by_email(db, email) is not None:
        return insert(None)
    try:
        return insert(email)
    except IntegrityError:
        # A concurrent sign-up took the address after the check above.
        return insert(None)


def find_or_create_oauth_user(
    db: Session,
    provider: str,
    provider_id: str,
    email: Optional[str],
    first_name: str,
    last_name: Optional[str],
    picture: Optional[str],
    email_verified: bool = False,
) -> User:
    """
    Find existing user by OAuth provider+id, or create a new one.
    Also links the OAuth provider record to the user.

    ``email_verified`` must be True only when the provider itself confirmed the
    address. An existing account is reused by email only if both are confirmed.
    """
    # Check if this OAuth provider account is already linked
    oauth_link = (
        db.query(UserOAuthProvider)
        .filter(
            UserOAuthProvider.provider == provider,
            UserOAuthProvider.provider_user_id == provider_id,
        )
        .first()
    )

    if oauth_link:
        user = oauth_link.user
        # Update avatar/email if changed
        if picture:
            user.avatar_url = picture
        if email and not user.email and _find_user_by_email(db, email) is None:
            user.email = email
            user.email_verified = email_verified
        oauth_link.provider_email = email
        oauth_link.provider_avatar_url = picture
        db.commit()
        db.refresh(user)
        return user

    user = _find_user_by_email(db, email) if email and email_verified else None
    if user is None or not _may_link_by_email(db, user, provider):
        user = _create_oauth_user(
            db,
            provider=provider,
            email=email,
            email_verified=email_verified,
            display_name=f"{first_name} {last_name}".strip() if last_name else first_name,
            picture=picture,
        )

    # Create OAuth provider link
    oauth_link = UserOAuthProvider(
        user_id=user.id,
        provider=provider,
        provider_user_id=provider_id,
        provider_email=email,
        provider_avatar_url=picture,
    )
    db.add(oauth_link)
    db.commit()
    db.refresh(user)
    return user


def migrate_guest_progress_to_user(
    db: Session,
    *,
    guest_user_id: uuid.UUID,
    target_user_id: uuid.UUID,
) -> bool:
    """
    Move guest learning progress to a signed-in user.

    Returns True when migration was applied, False when skipped.
    """
    if guest_user_id == target_user_id:
        return False

    guest_user = db.query(User).filter(User.id == guest_user_id).first()
    target_user = db.query(User).filter(User.id == target_user_id).first()
    if guest_user is None or target_user is None:
        return False
    if not guest_user.is_guest:
        return False

    # Merge lesson progress first because exercise results reference progress_id.
    guest_progress_rows = (
        db.query(FingerUserLessonProgress)
        .filter(FingerUserLessonProgress.user_id == guest_user_id)
        .all()
    )
    target_progress_map = {
        row.finger_lesson_id: row
        for row in db.query(FingerUserLessonProgress)
        .filter(FingerUserLessonProgress.user_id == target_user_id)
        .all()
    }

    progress_id_remap: dict[uuid.UUID, uuid.UUID] = {}
    for guest_progress in guest_progress_rows:
        existing_target = target_progress_map.get(guest_progress.finger_lesson_id)
        if existing_target is None:
            guest_progress.user_id = target_user_id
            target_progress_map[guest_progress.finger_lesson_id] = guest_progress
            progress_id_remap[guest_progress.id] = guest_progress.id
            continue

        # Merge into existing target row.
        existing_target.is_completed = bool(existing_target.is_completed or guest_progress.is_completed)
        if existing_target.completed_at is None or (
            guest_progress.completed_at is not None
            and guest_progress.completed_at < existing_target.completed_at
        ):
            existing_target.completed_at = guest_progress.completed_at

        existing_target.attempts = (existing_target.attempts or 0) + (guest_progress.attempts or 0)

        if existing_target.last_practiced_at is None or (
            guest_progress.last_practiced_at is not None
            and guest_progress.last_practiced_at > existing_target.last_practiced_at
        ):
            existing_target.last_practiced_at = guest_progress.last_practiced_at

        progress_id_remap[guest_progress.id] = existing_target.id
        db.delete(guest_progress)

    # Repoint unit exercise history and normalize user ownership.
    guest_results = (
        db.query(FingerUserExerciseProgress)
        .filter(FingerUserExerciseProgress.user_id == guest_user_id)
        .all()
    )
    for result in guest_results:
        result.user_id = target_user_id

    db.commit()
    return True


def _best_by(items: list, key, rank) -> dict:
    """One item per key: the one with the highest rank."""
    best: dict = {}
    for item in items:
        k = key(item)
        if k not in best or rank(item) > rank(best[k]):
            best[k] = item
    return best


def _earliest(*dates: datetime | None) -> datetime | None:
    return min((d for d in dates if d), default=None)


def _latest(*dates: datetime | None) -> datetime | None:
    return max((d for d in dates if d), default=None)


def _existing_ids(db: Session, model, ids: set[int]) -> set[int]:
    return set(db.scalars(select(model.id).where(model.id.in_(ids)))) if ids else set()


def import_local_guest_progress(
    db: Session,
    *,
    target_user_id: uuid.UUID,
    payload: GuestProgressImportRequest,
) -> tuple[int, int, int, int]:
    """Merge browser-local guest progress into a signed-in user.

    The numbers come from the browser, so they only fill gaps: progress made
    while signed in is never changed. Importing the same data again changes
    nothing.

    Returns (imported_lessons, skipped_lessons, imported_chapter_practices, imported_unit_exercises).
    """
    # One import at a time per person, so two tabs cannot both add the same rows.
    db.execute(select(User.id).where(User.id == target_user_id).with_for_update())

    imported, skipped = _import_lessons(db, target_user_id, payload)
    chapters = _import_chapter_practices(db, target_user_id, payload)
    units = _import_unit_exercises(db, target_user_id, payload)
    db.commit()
    # Imported lessons can unlock the next ones.
    FingerLockingService.clear_cache()
    return imported, skipped, chapters, units


def _import_lessons(
    db: Session, user_id: uuid.UUID, payload: GuestProgressImportRequest
) -> tuple[int, int]:
    lessons = _best_by(
        payload.lessons, lambda i: i.lesson_id, lambda i: (i.is_completed, i.attempt_count)
    )
    summaries = _best_by(
        payload.practice_summaries, lambda i: i.lesson_id, lambda i: i.attempt_count
    )
    wanted = lessons.keys() | summaries.keys()
    if payload.last_accessed_lesson_id is not None:
        wanted = wanted | {payload.last_accessed_lesson_id}
    valid = _existing_ids(db, FingerLesson, wanted)
    rows = {
        row.finger_lesson_id: row
        for row in db.scalars(
            select(FingerUserLessonProgress).where(
                FingerUserLessonProgress.user_id == user_id,
                FingerUserLessonProgress.finger_lesson_id.in_(valid),
            )
        )
    } if valid else {}

    for lesson_id in valid:
        lesson, summary = lessons.get(lesson_id), summaries.get(lesson_id)
        completed = lesson is not None and lesson.is_completed
        row = rows.get(lesson_id)
        if row is None:
            row = FingerUserLessonProgress(
                user_id=user_id,
                finger_lesson_id=lesson_id,
                is_completed=False,
                attempts=0,
                source=GUEST_IMPORT,
            )
            db.add(row)
        elif row.source is None:
            if row.is_completed or not completed:
                continue
            # Started while signed in, finished as a guest.
            row.source = GUEST_IMPORT

        attempts = sum(item.attempt_count for item in (lesson, summary) if item)
        lesson_date = lesson.completed_at if lesson else None
        row.is_completed = bool(row.is_completed or completed)
        row.attempts = max(row.attempts or 0, min(attempts, MAX_IMPORT_ATTEMPTS))
        row.completed_at = _earliest(row.completed_at, lesson_date)
        if row.is_completed and row.completed_at is None:
            row.completed_at = datetime.now()
        practiced_at = _latest(
            row.last_practiced_at, lesson_date, summary.completed_at if summary else None
        )
        if practiced_at is not None:
            row.last_practiced_at = practiced_at

    return len(valid & lessons.keys()) + len(valid & summaries.keys()), len(wanted - valid)


def _import_chapter_practices(
    db: Session, user_id: uuid.UUID, payload: GuestProgressImportRequest
) -> int:
    items = _best_by(payload.chapter_practices, lambda i: i.chapter_id, lambda i: i.avg_score)
    valid = _existing_ids(db, FingerChapter, set(items))
    if not valid:
        return 0

    practices = {
        row.chapter_id: row
        for row in db.scalars(select(FingerPractice).where(FingerPractice.chapter_id.in_(valid)))
    }
    missing = valid - practices.keys()
    if missing:
        lesson_counts = dict(
            db.execute(
                select(FingerLesson.chapter_id, func.count())
                .where(FingerLesson.chapter_id.in_(missing), live(FingerLesson))
                .group_by(FingerLesson.chapter_id)
            ).all()
        )
        for chapter_id in missing:
            practices[chapter_id] = FingerPractice(
                chapter_id=chapter_id,
                lesson_count=lesson_counts.get(chapter_id, 0),
                is_active=True,
            )
        db.add_all(practices[chapter_id] for chapter_id in missing)
        db.flush()

    rows = {
        row.finger_practice_id: row
        for row in db.scalars(
            select(FingerUserPracticeProgress).where(
                FingerUserPracticeProgress.user_id == user_id,
                FingerUserPracticeProgress.finger_practice_id.in_(
                    [practice.id for practice in practices.values()]
                ),
            )
        )
    }
    for chapter_id in valid:
        item, practice = items[chapter_id], practices[chapter_id]
        row = rows.get(practice.id)
        if row is None:
            row = FingerUserPracticeProgress(
                user_id=user_id, finger_practice_id=practice.id, attempts=1, is_locked=False
            )
            db.add(row)
        elif row.is_complete:
            continue
        row.is_complete = True
        row.avg_score = item.avg_score
        row.completed_at = item.completed_at or datetime.now()
    return len(valid)


def _import_unit_exercises(
    db: Session, user_id: uuid.UUID, payload: GuestProgressImportRequest
) -> int:
    def result(item) -> tuple[int, int]:
        max_score = max(item.max_score, len(item.question_ids), 1)
        return min(item.score, max_score), max_score

    def rank(item) -> float:
        score, max_score = result(item)
        return score / max_score

    items = _best_by(payload.unit_exercises, lambda i: i.unit_id, rank)
    valid = _existing_ids(db, FingerUnit, set(items))
    if not valid:
        return 0

    # At most one imported result per unit. Quizzes taken while signed in stay
    # as they are, next to it.
    rows = {
        row.unit_id: row
        for row in db.scalars(
            select(FingerUserExerciseProgress).where(
                FingerUserExerciseProgress.user_id == user_id,
                FingerUserExerciseProgress.unit_id.in_(valid),
                FingerUserExerciseProgress.source == GUEST_IMPORT,
            )
        )
    }
    for unit_id in valid:
        item = items[unit_id]
        row = rows.get(unit_id)
        if row is None:
            row = FingerUserExerciseProgress(
                user_id=user_id, unit_id=unit_id, is_completed=True, source=GUEST_IMPORT
            )
            db.add(row)
        elif rank(item) <= row.score / max(row.max_score, 1):
            continue
        row.score, row.max_score = result(item)
        row.completed_at = item.completed_at or datetime.now()
    return len(valid)
