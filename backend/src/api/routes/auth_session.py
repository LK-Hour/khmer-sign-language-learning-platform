"""Refresh-token session routes."""

from __future__ import annotations

import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from src.api.deps import get_current_user, get_db
from src.api.rate_limits import progress_import_limiter, refresh_limiters
from src.api.routes.oauth import _user_response
from src.core.config import settings
from src.models.user import User
from src.schemas.oauth import AccessTokenResponse, GuestProgressImportRequest, GuestProgressImportResponse
from src.services.oauth_user_service import import_local_guest_progress
from src.utils.cookies import REFRESH_COOKIE_NAME, clear_refresh_cookie, set_session_cookie
from src.utils.jwt_utils import create_access_token
from src.utils.refresh_tokens import (
    REVOKED_LOGOUT,
    end_all_sessions,
    revoke_refresh_token,
    rotate_refresh_token,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/auth", tags=["auth"])
CSRF_HEADER = "X-Requested-With"


def _require_csrf(value: str | None) -> None:
    if value != settings.csrf_header_value:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Missing CSRF header")


def _client_ip(request: Request) -> str | None:
    if request.client is None:
        return None
    return request.client.host


@router.post("/refresh", response_model=AccessTokenResponse, dependencies=refresh_limiters)
def refresh_access_token(
    request: Request,
    response: Response,
    x_requested_with: str | None = Header(default=None, alias=CSRF_HEADER),
    db: Session = Depends(get_db),
) -> AccessTokenResponse:
    _require_csrf(x_requested_with)
    refresh_token = request.cookies.get(REFRESH_COOKIE_NAME)
    if not refresh_token:
        logger.warning("REFRESH 401: No refresh token cookie present")
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="No refresh token cookie")

    try:
        user, record, new_refresh_token = rotate_refresh_token(
            db,
            refresh_token,
            user_agent=request.headers.get("user-agent"),
            last_ip=_client_ip(request),
        )
    except HTTPException as exc:
        logger.warning("REFRESH 401: %s", exc.detail)
        db.commit()  # keep what the check recorded, e.g. sessions ended after reuse
        raise

    user.last_login_at = datetime.now(timezone.utc)
    access_token = create_access_token(data={"sub": str(user.id), "provider": user.auth_provider})
    set_session_cookie(response, record, new_refresh_token)
    db.commit()

    # Return user data so the frontend can update cached role/profile.
    # Uses the same shape as the OAuth login responses (account_type,
    # is_guest, etc.) so the frontend doesn't get stale/missing fields
    # after a token refresh.
    return AccessTokenResponse(
        access_token=access_token,
        token_type="bearer",
        user=_user_response(user),
    )


@router.post("/logout")
def logout(
    request: Request,
    response: Response,
    x_requested_with: str | None = Header(default=None, alias=CSRF_HEADER),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    _require_csrf(x_requested_with)
    refresh_token = request.cookies.get(REFRESH_COOKIE_NAME)
    if refresh_token:
        revoke_refresh_token(db, refresh_token)
        db.commit()
    clear_refresh_cookie(response)
    return {"detail": "Logged out successfully"}


@router.post("/logout-all")
def logout_all_devices(
    x_requested_with: str | None = Header(default=None, alias=CSRF_HEADER),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    _require_csrf(x_requested_with)
    end_all_sessions(db, user, reason=REVOKED_LOGOUT)
    db.commit()
    return {"detail": "All sessions revoked"}


@router.post(
    "/import-guest-progress",
    response_model=GuestProgressImportResponse,
    dependencies=[Depends(progress_import_limiter)],
)
def import_guest_progress(
    payload: GuestProgressImportRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GuestProgressImportResponse:
    imported, skipped, imported_chapter_practices, imported_unit_exercises = (
        import_local_guest_progress(db, target_user_id=user.id, payload=payload)
    )
    return GuestProgressImportResponse(
        imported_lessons=imported,
        skipped_lessons=skipped,
        imported_chapter_practices=imported_chapter_practices,
        imported_unit_exercises=imported_unit_exercises,
    )
