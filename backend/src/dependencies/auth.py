"""Optional and required JWT authentication dependencies."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from src.db.session import get_db
from src.models.user import User
from src.utils.jwt_utils import verify_token

_bearer = HTTPBearer(auto_error=False)


def user_from_access_token(db: Session, token: str) -> User | None:
    """The active account behind a valid access token (REST and WebSockets)."""
    try:
        payload = verify_token(token)
        uid = uuid.UUID(str(payload.get("sub")))
    except (HTTPException, ValueError):
        return None
    user = db.query(User).filter(User.id == uid, User.is_active.is_(True)).first()
    if user is None or user.tokens_valid_after is None:
        return user
    # Tokens from before this check existed have no issue time: refuse them too.
    issued_at = payload.get("iat") or 0
    return user if issued_at >= user.tokens_valid_after.timestamp() else None


def get_optional_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    db: Annotated[Session, Depends(get_db)],
) -> User | None:
    if credentials is None or not credentials.credentials:
        return None
    return user_from_access_token(db, credentials.credentials)


def get_current_user(
    user: Annotated[User | None, Depends(get_optional_user)],
) -> User:
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )
    return user


def get_admin_user(
    user: Annotated[User, Depends(get_current_user)],
) -> User:
    if user.account_type != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin access required",
        )
    return user
