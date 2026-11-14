"""
Password Utilities
Hash and verification functions for user passwords
"""

import logging

from passlib.context import CryptContext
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
    """Verify plain password against hashed password"""
    try:
        return pwd_context.verify(plain_password, hashed_password)
    except Exception as e:
        # A malformed stored hash, not a wrong password (that returns False).
        logger.exception("Password verification failed")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=error_detail(e, "Password verification failed"),
        ) from e
