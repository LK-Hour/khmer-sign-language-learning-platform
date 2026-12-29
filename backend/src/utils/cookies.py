"""Cookie helpers for refresh-token sessions."""

from __future__ import annotations

import math
from datetime import datetime, timezone

from fastapi import Response

from src.core.config import settings
from src.models.refresh_token import RefreshToken

REFRESH_COOKIE_NAME = "refresh_token"
REFRESH_COOKIE_PATH = "/api/auth"

TELEGRAM_STATE_COOKIE_NAME = "telegram_login_state"
TELEGRAM_STATE_COOKIE_PATH = "/api/auth/login/telegram"
# How long the login page may stay open before its Telegram button stops working.
TELEGRAM_STATE_MAX_AGE_SECONDS = 60 * 60


def set_session_cookie(response: Response, record: RefreshToken, refresh_token: str) -> None:
    """Send a refresh token to the browser, for as long as its record is valid."""
    max_age = None  # the cookie ends with the browser session
    if record.persistent:
        remaining = (record.expires_at - datetime.now(timezone.utc)).total_seconds()
        max_age = max(0, math.ceil(remaining))
    # SameSite=None requires Secure=true in production (HTTPS); config.py checks it.
    # For local dev (cookie_secure=False), Chrome still allows SameSite=None
    # on localhost without Secure. Firefox may not-developers using Firefox
    # locally should set COOKIE_SECURE=true and use HTTPS or a tunnel.
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        max_age=max_age,
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        domain=settings.cookie_domain,
        path=REFRESH_COOKIE_PATH,
    )


def clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        domain=settings.cookie_domain,
        path=REFRESH_COOKIE_PATH,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
    )


def set_telegram_state_cookie(response: Response, state: str) -> None:
    response.set_cookie(
        key=TELEGRAM_STATE_COOKIE_NAME,
        value=state,
        max_age=TELEGRAM_STATE_MAX_AGE_SECONDS,
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        domain=settings.cookie_domain,
        path=TELEGRAM_STATE_COOKIE_PATH,
    )


def clear_telegram_state_cookie(response: Response) -> None:
    response.delete_cookie(
        key=TELEGRAM_STATE_COOKIE_NAME,
        domain=settings.cookie_domain,
        path=TELEGRAM_STATE_COOKIE_PATH,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        httponly=True,
    )
