"""Every rate limit of the API in one place.

A whole class often shares one public address, so the limits per address are
much higher than the limits per person.
"""

from __future__ import annotations

import hashlib

import redis as redis_lib
from fastapi import Depends, Header, Request

from src.api.deps import GUEST_ID_HEADER, get_optional_user
from src.core.rate_limit import RateLimiter, client_ip
from src.core.redis import get_redis
from src.models.user import User
from src.utils.cookies import REFRESH_COOKIE_NAME
from src.utils.guest_id import is_valid_guest_id

MINUTE = 60
HOUR = 60 * MINUTE


def _digest(value: str) -> str:
    """Keeps emails and tokens out of Redis and the logs."""
    return hashlib.sha256(value.encode("utf-8", "replace")).hexdigest()[:32]


class PersonRateLimiter(RateLimiter):
    """Counts per account, or per guest id for a guest.

    A guest chooses that id, so always combine this with a limit per address.
    """

    def __call__(
        self,
        user: User | None = Depends(get_optional_user),
        guest_id: str | None = Header(default=None, alias=GUEST_ID_HEADER),
        rc: redis_lib.Redis = Depends(get_redis),
    ) -> None:
        if user is not None:
            self.hit(rc, f"user:{user.id}")
        elif is_valid_guest_id(guest_id):
            self.hit(rc, guest_id)


def _refresh_token_identity(request: Request) -> str | None:
    token = request.cookies.get(REFRESH_COOKIE_NAME)
    return _digest(token) if token else None


# Login. There is no password to guess with Google, Facebook and Telegram.
email_login_limiter = RateLimiter("login-email", 10, MINUTE, local_fallback=True)
oauth_login_limiter = RateLimiter("login-oauth", 60, MINUTE)
refresh_limiters = [
    Depends(RateLimiter("refresh-ip", 120, MINUTE)),
    Depends(RateLimiter("refresh-token", 10, MINUTE, identify=_refresh_token_identity)),
]

# Wrong passwords for one account. The strict limit counts per address, so that
# a stranger cannot lock the owner out by failing on purpose; the second one
# stops guessing that is spread over many addresses.
_account_from_one_address = RateLimiter(
    "login-account-ip", 10, 15 * MINUTE, local_fallback=True
)
_account_from_anywhere = RateLimiter("login-account", 100, 15 * MINUTE, local_fallback=True)


class PasswordAttempt:
    """Counts a password check before it runs; a success clears the count."""

    def __init__(self, rc: redis_lib.Redis, request: Request, email: str) -> None:
        account = _digest(email.strip().lower())
        self._rc = rc
        self._per_address = f"{account}:{client_ip(request)}"
        self._account = account
        _account_from_one_address.hit(rc, self._per_address)
        _account_from_anywhere.hit(rc, account)

    def succeeded(self) -> None:
        _account_from_one_address.reset(self._rc, self._per_address)
        _account_from_anywhere.reset(self._rc, self._account)


# Public pages. One page makes several of these requests.
public_read_limiter = RateLimiter("public-read", 1200, MINUTE)
feedback_limiter = RateLimiter("feedback", 120, HOUR)
guest_grading_limiter = RateLimiter("guest-grading", 60, MINUTE)

prediction_limiters = [
    Depends(RateLimiter("predict-ip", 600, MINUTE)),
    Depends(PersonRateLimiter("predict-person", 60, MINUTE)),
]
contribution_limiters = [
    Depends(RateLimiter("contribute-ip", 60, HOUR)),
    Depends(PersonRateLimiter("contribute-person", 10, HOUR)),
]
progress_import_limiter = PersonRateLimiter("progress-import", 5, HOUR)
practice_attempt_limiter = PersonRateLimiter("practice-attempt", 60, MINUTE)
