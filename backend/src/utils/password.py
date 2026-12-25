"""
Password Utilities
Hash and verification functions for user passwords
"""

import logging
import secrets

from passlib.context import CryptContext
from passlib.exc import UnknownHashError
from fastapi import HTTPException, status

from src.core.errors import error_detail

logger = logging.getLogger(__name__)

# Password hashing context
pwd_context = CryptContext(
    schemes=["bcrypt"],
    deprecated="auto"
)


def hash_password(password: str) -> str:
    """Hash password using bcrypt"""
    try:
        return pwd_context.hash(password)
    except Exception as e:
        logger.exception("Password hashing failed")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=error_detail(e, "Password hashing failed"),
        ) from e


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify plain password against hashed password.

    Input that cannot be hashed (e.g. a NUL character) is simply wrong. Any other
    answer would tell a stranger that the account exists and has a password.
    """
    try:
        return pwd_context.verify(plain_password, hashed_password)
    except UnknownHashError:
        logger.error("A stored password hash is malformed")
        return False
    except (ValueError, TypeError):
        return False


# Checked when there is no account to check, so both cases take the same time.
_DUMMY_HASH = pwd_context.hash(secrets.token_urlsafe(16))


def verify_password_or_dummy(plain_password: str, hashed_password: str | None) -> bool:
    """Like :func:`verify_password`, and equally slow without a stored hash."""
    matches = verify_password(plain_password, hashed_password or _DUMMY_HASH)
    return matches and hashed_password is not None
