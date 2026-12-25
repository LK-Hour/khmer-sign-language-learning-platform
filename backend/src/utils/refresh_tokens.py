"""Browser sessions: refresh-token issue, rotation and revocation.

One login is one *session*: every token it produces shares ``session_id`` and
``session_started_at``. Refreshing replaces the token; logging out ends the
whole session, whichever of its tokens the browser happens to present.
"""

from __future__ import annotations

import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from src.core.config import settings
from src.models.refresh_token import RefreshToken
from src.models.user import User

REFRESH_TOKEN_BYTES = 32

# Two browser tabs can refresh at the same moment with the same cookie. The
# slower one then presents a token that was replaced an instant ago; for this
# long that counts as a race and not as theft.
REUSE_GRACE_PERIOD_SECONDS = 30

# An admin can change lessons and other people's accounts, so a stolen or
# forgotten admin session must end sooner.
ADMIN_SESSION_DAYS = 3
REMEMBER_ME_DAYS = 30
MAX_SESSION_DAYS = 90

REVOKED_ROTATED = "rotated"
REVOKED_LOGOUT = "logout"
REVOKED_EXPIRED = "expired"
REVOKED_REUSED = "reused"
REVOKED_ACCOUNT_CHANGED = "account_changed"


def _now() -> datetime:
    return datetime.now(timezone.utc)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def idle_days(account_type: str, *, remember_me: bool | None = None) -> int:
    """Days a session survives without being used. ``None``: the login had no checkbox."""
    days = REMEMBER_ME_DAYS if remember_me else settings.refresh_token_expire_days
    return min(days, ADMIN_SESSION_DAYS) if account_type == "admin" else days


def _session_deadline(started_at: datetime, account_type: str) -> datetime:
    """When a session ends however often it is refreshed."""
    days = ADMIN_SESSION_DAYS if account_type == "admin" else MAX_SESSION_DAYS
    return started_at + timedelta(days=days)


def create_refresh_token(
    db: Session,
    *,
    user_id: uuid.UUID,
    expires_in_days: int | None = None,
    expires_no_later_than: datetime | None = None,
    session_id: uuid.UUID | None = None,
    session_started_at: datetime | None = None,
    persistent: bool = True,
    user_agent: str | None = None,
    last_ip: str | None = None,
) -> tuple[RefreshToken, str]:
    """Store a new token and return its record with the plain value for the cookie."""
    now = _now()
    plain = secrets.token_urlsafe(REFRESH_TOKEN_BYTES)
    lifetime_days = expires_in_days or settings.refresh_token_expire_days
    expires_at = now + timedelta(days=lifetime_days)
    if expires_no_later_than is not None:
        expires_at = min(expires_at, expires_no_later_than)
    record = RefreshToken(
        user_id=user_id,
        token_hash=token_hash(plain),
        lifetime_days=lifetime_days,
        expires_at=expires_at,
        session_id=session_id or uuid.uuid4(),
        session_started_at=session_started_at or now,
        persistent=persistent,
        user_agent=user_agent,
        last_ip=last_ip,
    )
    db.add(record)
    db.flush()
    return record, plain


def start_session(
    db: Session,
    user: User,
    *,
    remember_me: bool | None = None,
    user_agent: str | None = None,
    last_ip: str | None = None,
) -> tuple[RefreshToken, str]:
    """The first token of a new login, with the limits for this kind of account."""
    now = _now()
    return create_refresh_token(
        db,
        user_id=user.id,
        expires_in_days=idle_days(user.account_type, remember_me=remember_me),
        expires_no_later_than=_session_deadline(now, user.account_type),
        session_started_at=now,
        persistent=remember_me is not False,
        user_agent=user_agent,
        last_ip=last_ip,
    )


def get_refresh_token_record(db: Session, plain_token: str) -> RefreshToken | None:
    return db.query(RefreshToken).filter(RefreshToken.token_hash == token_hash(plain_token)).first()


def _lock_session_owner(db: Session, record: RefreshToken) -> User:
    """Make refresh and logout of one user take turns.

    Without this, a logout that runs during a refresh could miss the token the
    refresh is about to add. ``record`` is re-read, as it may have just changed.
    """
    db.flush()
    user = (
        db.query(User)
        .filter(User.id == record.user_id)
        .with_for_update(key_share=True)
        .populate_existing()
        .one()
    )
    db.refresh(record)
    return user


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=detail)


def validate_refresh_token(db: Session, plain_token: str) -> RefreshToken:
    """Return the live token to continue from, or raise 401.

    That is the presented token itself or, when another tab replaced it a moment
    ago, its successor in the same session.
    """
    record = get_refresh_token_record(db, plain_token)
    if record is None:
        raise _unauthorized("Invalid refresh token")
    user = _lock_session_owner(db, record)
    now = _now()

    # Expiry comes first: an expired token gets no grace and proves nothing.
    deadline = _session_deadline(record.session_started_at, user.account_type)
    if now >= min(record.expires_at, deadline):
        if not record.revoked:
            _revoke(record, REVOKED_EXPIRED)
            db.flush()
        raise _unauthorized("Expired refresh token")

    if user.tokens_valid_after is not None and record.session_started_at < user.tokens_valid_after:
        raise _unauthorized("Invalid refresh token")

    if not record.revoked:
        return record

    successor = (
        db.query(RefreshToken)
        .filter(
            RefreshToken.session_id == record.session_id,
            RefreshToken.revoked.is_(False),
            RefreshToken.expires_at > now,
        )
        .order_by(RefreshToken.created_at.desc())
        .first()
    )
    # After a logout the session has no live token, so an old one is simply
    # invalid. It must not end the owner's *other* sessions either, or whoever
    # holds it could keep logging the owner out.
    if record.revoked_reason != REVOKED_ROTATED or record.revoked_at is None or successor is None:
        raise _unauthorized("Invalid refresh token")

    if (now - record.revoked_at).total_seconds() <= REUSE_GRACE_PERIOD_SECONDS:
        return successor

    # A replaced token comes back while its session is still in use: two
    # parties hold it, and there is no way to tell which one is the owner.
    end_all_sessions(db, user, reason=REVOKED_REUSED)
    raise _unauthorized("Refresh token reuse detected")


def rotate_refresh_token(
    db: Session,
    plain_token: str,
    *,
    user_agent: str | None = None,
    last_ip: str | None = None,
) -> tuple[User, RefreshToken, str]:
    """Exchange a refresh token for the next one in its session."""
    current = validate_refresh_token(db, plain_token)
    user = current.user
    if not user.is_active:
        end_all_sessions(db, user, reason=REVOKED_ACCOUNT_CHANGED)
        raise _unauthorized("Inactive user")

    # In a race between tabs the successor stays valid: the browser keeps
    # whichever cookie arrives last, and both must work.
    if current.token_hash == token_hash(plain_token):
        _revoke(current, REVOKED_ROTATED)
    current.last_used_at = _now()

    # The limits follow the account's role now, not the one at login.
    record, plain = create_refresh_token(
        db,
        user_id=user.id,
        expires_in_days=(
            min(current.lifetime_days, ADMIN_SESSION_DAYS)
            if user.account_type == "admin"
            else current.lifetime_days
        ),
        expires_no_later_than=_session_deadline(current.session_started_at, user.account_type),
        session_id=current.session_id,
        session_started_at=current.session_started_at,
        persistent=current.persistent,
        user_agent=user_agent or current.user_agent,
        last_ip=last_ip or current.last_ip,
    )
    return user, record, plain


def _revoke(record: RefreshToken, reason: str) -> None:
    record.revoked = True
    record.revoked_at = _now()
    record.revoked_reason = reason


def revoke_refresh_token(db: Session, plain_token: str) -> None:
    """Log out: end the whole session this token belongs to."""
    record = get_refresh_token_record(db, plain_token)
    if record is None:
        return
    _lock_session_owner(db, record)
    _revoke_where(db, RefreshToken.session_id == record.session_id, REVOKED_LOGOUT)


def revoke_all_user_refresh_tokens(
    db: Session, user_id: uuid.UUID, *, reason: str = REVOKED_LOGOUT
) -> None:
    _revoke_where(db, RefreshToken.user_id == user_id, reason)


def _revoke_where(db: Session, condition, reason: str) -> None:
    (
        db.query(RefreshToken)
        .filter(condition, RefreshToken.revoked.is_(False))
        .update(
            {"revoked": True, "revoked_at": _now(), "revoked_reason": reason},
            synchronize_session="fetch",
        )
    )
    db.flush()


def end_all_sessions(db: Session, user: User, *, reason: str) -> None:
    """Sign the user out everywhere, including access tokens already handed out."""
    user.tokens_valid_after = _now()
    db.flush()  # locks the user row first, like refresh and logout do
    revoke_all_user_refresh_tokens(db, user.id, reason=reason)
