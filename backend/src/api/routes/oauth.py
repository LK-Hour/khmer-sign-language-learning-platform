"""
OAuth Routes
Handles authentication endpoints for Google, Facebook, and Telegram
"""

import json
import logging
import secrets
import uuid
from datetime import datetime, timezone
from urllib.parse import urlencode, urlparse

import redis as redis_lib
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from src.api.deps import get_db
from src.api.deps import get_current_user
from src.core.config import settings
from src.core.errors import (
    DATABASE_UNAVAILABLE_DETAIL,
    DATABASE_UNAVAILABLE_ERRORS,
    error_detail,
)
from src.core.rate_limit import auth_rate_limiter
from src.core.redis import get_redis
from src.schemas.oauth import OAuthLoginRequest, AuthTokenResponse, EmailLoginRequest
from src.schemas.user import UserResponse
from src.services.google_oauth_service import google_oauth_service
from src.services.facebook_oauth_service import facebook_oauth_service
from src.services.telegram_oauth_service import telegram_oauth_service
from src.services.oauth_user_service import find_or_create_oauth_user, migrate_guest_progress_to_user
from src.services.user_service import UserService
from src.models.user import User
from src.utils.cookies import set_refresh_cookie
from src.utils.jwt_utils import create_access_token, verify_token
from src.utils.password import verify_password
from src.utils.refresh_tokens import create_refresh_token

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/auth/login", tags=["auth"])

# "Remember me" refresh-token lifetime. Admin sessions get a much shorter window than
# student sessions: an admin account can change curriculum content and other users'
# accounts, so a stolen/forgotten session on a shared device is higher-stakes.
REMEMBER_ME_REFRESH_DAYS = 30
REMEMBER_ME_REFRESH_DAYS_ADMIN = 3
FRONTEND_URL = settings.frontend_url
TELEGRAM_REDIRECT_PARAM = "redirect_to"

# Short-lived, single-use exchange codes for the Telegram widget redirect flow.
# Avoids putting the real access token in the URL (browser history, referrer
# headers, server logs, etc). The code is opaque and expires quickly; the
# frontend immediately exchanges it for the real token via POST.
_TELEGRAM_EXCHANGE_PREFIX = "ksl:auth:telegram_exchange:"
_TELEGRAM_EXCHANGE_TTL_SECONDS = 60


class TelegramExchangeRequest(BaseModel):
    code: str


def _store_telegram_exchange_code(
    rc: redis_lib.Redis, *, access_token: str, user: dict
) -> str:
    code = secrets.token_urlsafe(32)
    payload = json.dumps({"access_token": access_token, "user": user})
    rc.set(
        f"{_TELEGRAM_EXCHANGE_PREFIX}{code}",
        payload,
        ex=_TELEGRAM_EXCHANGE_TTL_SECONDS,
    )
    return code


def _consume_telegram_exchange_code(rc: redis_lib.Redis, code: str) -> dict | None:
    """Fetch and immediately delete the exchange payload (single use)."""
    key = f"{_TELEGRAM_EXCHANGE_PREFIX}{code}"
    raw = rc.get(key)
    if raw is None:
        return None
    rc.delete(key)
    try:
        return json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        return None


def _user_response(user) -> dict:
    """Convert User model to OAuth response dict."""
    name_parts = user.display_name.split(" ", 1)
    return {
        "id": str(user.id),
        "provider": user.auth_provider,
        "provider_id": str(user.id),
        "email": user.email,
        "first_name": name_parts[0],
        "last_name": name_parts[1] if len(name_parts) > 1 else None,
        "picture": user.avatar_url,
        "account_type": user.account_type,
        "is_guest": user.is_guest,
    }


def _extract_guest_user_id_from_token(guest_token: str | None) -> uuid.UUID | None:
    if not guest_token:
        return None
    try:
        payload = verify_token(guest_token)
    except HTTPException:
        return None

    provider = payload.get("provider")
    sub = payload.get("sub")
    if provider != "guest" or not sub:
        return None
    try:
        return uuid.UUID(str(sub))
    except ValueError:
        return None


def _origin(url: str) -> str:
    parsed = urlparse(url)
    return f"{parsed.scheme}://{parsed.netloc}"


def _telegram_redirect_url(request: Request) -> str:
    redirect_to = request.query_params.get(TELEGRAM_REDIRECT_PARAM)
    if not redirect_to:
        return FRONTEND_URL

    allowed_origins = set(settings.allowed_origins)
    allowed_origins.add(_origin(FRONTEND_URL))

    try:
        if _origin(redirect_to) in allowed_origins:
            return redirect_to
    except ValueError:
        logger.warning("Rejected malformed Telegram redirect_to: %r", redirect_to)

    return FRONTEND_URL


def _redirect_with_params(url: str, params: dict[str, str]) -> RedirectResponse:
    separator = "&" if "?" in url else "?"
    return RedirectResponse(url=f"{url}{separator}{urlencode(params)}", status_code=302)


def _client_ip(request: Request) -> str | None:
    if request.client is None:
        return None
    return request.client.host


def _auth_response_for_user(
    *,
    db: Session,
    user: User,
    provider: str,
    response: Response,
    request: Request,
    refresh_days: int | None = None,
) -> AuthTokenResponse:
    user.last_login_at = datetime.now(timezone.utc)
    access_token = create_access_token(data={"sub": str(user.id), "provider": provider})
    refresh_token = create_refresh_token(
        db,
        user_id=user.id,
        expires_in_days=refresh_days,
        user_agent=request.headers.get("user-agent"),
        last_ip=_client_ip(request),
    )
    set_refresh_cookie(response, refresh_token, settings, max_age_days=refresh_days)
    db.commit()
    return AuthTokenResponse(access_token=access_token, token_type="bearer", user=_user_response(user))


@router.get("/telegram")
def telegram_widget_redirect(
    request: Request,
    db: Session = Depends(get_db),
    rc: redis_lib.Redis = Depends(get_redis),
):
    """
    Telegram Login Widget redirect endpoint.
    Telegram sends user data as query params with HMAC hash.
    We verify, create/find user, mint JWT, and redirect to frontend with a
    short-lived one-time exchange code (never the raw access token)-the
    frontend immediately exchanges it via POST /api/auth/login/telegram/exchange.
    """
    redirect_url = _telegram_redirect_url(request)

    try:
        query_data = {
            key: value
            for key, value in dict(request.query_params).items()
            if key != TELEGRAM_REDIRECT_PARAM
        }
        verified_data = telegram_oauth_service.verify_widget_auth(query_data)
        user_info = telegram_oauth_service.extract_user_info(verified_data)

        user = find_or_create_oauth_user(
            db=db,
            provider="telegram",
            provider_id=user_info["provider_id"],
            email=user_info["email"],
            email_verified=user_info["email_verified"],
            first_name=user_info["first_name"],
            last_name=user_info["last_name"],
            picture=user_info["picture"],
        )

        user.last_login_at = datetime.now(timezone.utc)
        access_token = create_access_token(data={"sub": str(user.id), "provider": "telegram"})
        refresh_token = create_refresh_token(
            db,
            user_id=user.id,
            user_agent=request.headers.get("user-agent"),
            last_ip=_client_ip(request),
        )
        db.commit()

        exchange_code = _store_telegram_exchange_code(
            rc, access_token=access_token, user=_user_response(user)
        )

        redirect_params = {
            "exchange_code": exchange_code,
            "provider": "telegram",
        }
        response = _redirect_with_params(redirect_url, redirect_params)
        set_refresh_cookie(response, refresh_token, settings)
        return response
    except ValueError as e:
        return _redirect_with_params(redirect_url, {"error": str(e)})
    except DATABASE_UNAVAILABLE_ERRORS:
        return _redirect_with_params(redirect_url, {"error": DATABASE_UNAVAILABLE_DETAIL})
    except Exception as exc:
        logger.exception("Telegram redirect login failed")
        return _redirect_with_params(
            redirect_url, {"error": error_detail(exc, "Telegram login failed")}
        )


@router.post("/telegram/exchange", response_model=AuthTokenResponse)
def telegram_exchange(
    body: TelegramExchangeRequest,
    rc: redis_lib.Redis = Depends(get_redis),
):
    """
    Exchange a short-lived, single-use code (from the widget redirect) for the
    real access token. Keeps the access token out of the URL/browser history.
    """
    payload = _consume_telegram_exchange_code(rc, body.code)
    if payload is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired exchange code",
        )
    return AuthTokenResponse(
        access_token=payload["access_token"],
        token_type="bearer",
        user=payload["user"],
    )


@router.post("/google", response_model=AuthTokenResponse)
def google_login(
    body: OAuthLoginRequest,
    response: Response,
    request: Request,
    db: Session = Depends(get_db),
):
    """Google OAuth login-verifies ID token, creates/finds user, returns JWT."""
    try:
        token_info = google_oauth_service.verify_token(body.code)
        user_info = google_oauth_service.extract_user_info(token_info)

        user = find_or_create_oauth_user(
            db=db,
            provider="google",
            provider_id=user_info["provider_id"],
            email=user_info["email"],
            email_verified=user_info["email_verified"],
            first_name=user_info["first_name"],
            last_name=user_info["last_name"],
            picture=user_info["picture"],
        )
        guest_user_id = _extract_guest_user_id_from_token(body.guest_token)
        if guest_user_id is not None:
            migrate_guest_progress_to_user(
                db,
                guest_user_id=guest_user_id,
                target_user_id=user.id,
            )

        return _auth_response_for_user(
            db=db,
            user=user,
            provider="google",
            response=response,
            request=request,
        )
    except HTTPException:
        raise
    except DATABASE_UNAVAILABLE_ERRORS:
        raise
    except Exception as exc:
        logger.exception("Google login failed")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=error_detail(exc, "Google login failed"),
        ) from exc


@router.post("/facebook", response_model=AuthTokenResponse)
def facebook_login(
    body: OAuthLoginRequest,
    response: Response,
    request: Request,
    db: Session = Depends(get_db),
):
    """Facebook OAuth login-verifies access token, creates/finds user, returns JWT."""
    try:
        user_data = facebook_oauth_service.verify_token(body.code)
        user_info = facebook_oauth_service.extract_user_info(user_data)

        user = find_or_create_oauth_user(
            db=db,
            provider="facebook",
            provider_id=user_info["provider_id"],
            email=user_info["email"],
            email_verified=user_info["email_verified"],
            first_name=user_info["first_name"],
            last_name=user_info["last_name"],
            picture=user_info["picture"],
        )
        guest_user_id = _extract_guest_user_id_from_token(body.guest_token)
        if guest_user_id is not None:
            migrate_guest_progress_to_user(
                db,
                guest_user_id=guest_user_id,
                target_user_id=user.id,
            )

        return _auth_response_for_user(
            db=db,
            user=user,
            provider="facebook",
            response=response,
            request=request,
        )
    except HTTPException:
        raise
    except DATABASE_UNAVAILABLE_ERRORS:
        raise
    except Exception as exc:
        logger.exception("Facebook login failed")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=error_detail(exc, "Facebook login failed"),
        ) from exc


@router.post("/telegram", response_model=AuthTokenResponse)
def telegram_login(
    body: OAuthLoginRequest,
    response: Response,
    request: Request,
    db: Session = Depends(get_db),
):
    """
    Telegram OIDC login.
    Accepts the id_token JWT from Telegram's login library, validates it
    per https://core.telegram.org/bots/telegram-login#validating-id-tokens
    """
    try:
        claims = telegram_oauth_service.verify_id_token(body.code)
        user_info = telegram_oauth_service.extract_user_info(claims)

        user = find_or_create_oauth_user(
            db=db,
            provider="telegram",
            provider_id=user_info["provider_id"],
            email=user_info["email"],
            email_verified=user_info["email_verified"],
            first_name=user_info["first_name"],
            last_name=user_info["last_name"],
            picture=user_info["picture"],
        )
        guest_user_id = _extract_guest_user_id_from_token(body.guest_token)
        if guest_user_id is not None:
            migrate_guest_progress_to_user(
                db,
                guest_user_id=guest_user_id,
                target_user_id=user.id,
            )

        return _auth_response_for_user(
            db=db,
            user=user,
            provider="telegram",
            response=response,
            request=request,
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(e))
    except HTTPException:
        raise
    except DATABASE_UNAVAILABLE_ERRORS:
        raise
    except Exception as exc:
        logger.exception("Telegram login failed")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=error_detail(exc, "Telegram login failed"),
        ) from exc


@router.post("/guest", response_model=AuthTokenResponse)
def guest_login(db: Session = Depends(get_db)):
    """Create a guest user and return JWT. Persisted in database."""
    svc = UserService(db)
    user = svc.create_guest()

    access_token = create_access_token(
        data={"sub": str(user.id), "provider": "guest"}
    )
    return AuthTokenResponse(access_token=access_token, token_type="bearer", user=_user_response(user))


@router.post("/email", response_model=AuthTokenResponse, dependencies=[Depends(auth_rate_limiter)])
def email_login(
    body: EmailLoginRequest,
    response: Response,
    request: Request,
    db: Session = Depends(get_db),
):
    """Email/password login. Body: {"email": "...", "password": "..."}"""
    svc = UserService(db)
    user = svc.get_by_email(body.email, active_only=True)
    if not user or not user.password_hash:
        raise HTTPException(status_code=401, detail="Invalid credentials")

    if not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid credentials")

    refresh_days = None
    if body.remember_me:
        refresh_days = (
            REMEMBER_ME_REFRESH_DAYS_ADMIN
            if user.account_type == "admin"
            else REMEMBER_ME_REFRESH_DAYS
        )
    return _auth_response_for_user(
        db=db,
        user=user,
        provider="email",
        response=response,
        request=request,
        refresh_days=refresh_days,
    )


@router.get("/me", response_model=UserResponse)
def get_current_user_profile(
    current_user: User = Depends(get_current_user),
) -> UserResponse:
    """Get current authenticated user's profile."""
    return UserResponse.model_validate(current_user)
