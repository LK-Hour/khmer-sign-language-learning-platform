"""Shared FastAPI dependencies for API route modules."""

from fastapi import HTTPException, status

from src.db.session import get_db
from src.dependencies.auth import get_admin_user, get_current_user, get_optional_user
from src.models.user import User
from src.utils.guest_id import GUEST_ID_HEADER, is_valid_guest_id

__all__ = [
    "GUEST_ID_HEADER",
    "get_admin_user",
    "get_current_user",
    "get_db",
    "get_optional_user",
    "require_user_or_guest",
]


def require_user_or_guest(user: User | None, guest_id: str | None) -> str | None:
    """Return the guest id for a guest and ``None`` for a signed-in user, else 401."""
    if user is not None:
        return None
    if is_valid_guest_id(guest_id):
        return guest_id
    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")

