"""Rate limiting with counters in Redis (fixed windows).

A limiter is a FastAPI dependency that answers 429 once a caller is over the
limit. The configured limiters live in ``src.api.rate_limits``:

    @router.post("/endpoint", dependencies=[Depends(feedback_limiter)])

When Redis is down requests are let through, because the limits protect the
server and must not take it down. ``local_fallback`` keeps counting in this
process instead, for the few places where that is not good enough.
"""

from __future__ import annotations

import ipaddress
import logging
import threading
import time
from collections.abc import Callable

import redis as redis_lib
from fastapi import Depends, HTTPException, Request, status

from src.core.redis import get_redis

logger = logging.getLogger(__name__)

KEY_PREFIX = "ksl:rate"
_REDIS_WARNING_INTERVAL_SECONDS = 60


def client_ip(request: Request) -> str:
    """The caller's address. Behind a proxy this needs FORWARDED_ALLOW_IPS."""
    host = request.client.host if request.client else "unknown"
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        return host
    if address.version == 6:
        if address.ipv4_mapped:
            return str(address.ipv4_mapped)
        # One IPv6 user owns a whole /64 and could use a new address every time.
        return str(ipaddress.ip_network((address, 64), strict=False))
    return host


class _LocalCounters:
    """Counts in memory while Redis is away. Bounded, so it cannot be filled up."""

    MAX_KEYS = 10_000

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._counts: dict[str, tuple[int, float]] = {}

    def hit(self, key: str, window_seconds: int) -> tuple[int, int]:
        now = time.monotonic()
        with self._lock:
            count, resets_at = self._counts.get(key, (0, 0.0))
            if now >= resets_at:
                count, resets_at = 0, now + window_seconds
                if len(self._counts) >= self.MAX_KEYS:
                    self._counts = {k: v for k, v in self._counts.items() if v[1] > now}
                    if len(self._counts) >= self.MAX_KEYS:
                        self._counts.pop(next(iter(self._counts)))
            self._counts[key] = (count + 1, resets_at)
            return count + 1, max(1, int(resets_at - now))

    def reset(self, key: str) -> None:
        with self._lock:
            self._counts.pop(key, None)


class RateLimiter:
    """Allow ``max_requests`` per ``window_seconds`` for each caller.

    ``name`` is part of the key. It must not come from the request: a key built
    from the URL can be changed by the caller, who then gets a new counter.

    ``identify`` names the caller; ``None`` means the request is not counted.
    """

    def __init__(
        self,
        name: str,
        max_requests: int,
        window_seconds: int,
        *,
        identify: Callable[[Request], str | None] = client_ip,
        local_fallback: bool = False,
    ) -> None:
        self.name = name
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.identify = identify
        self._local = _LocalCounters() if local_fallback else None
        self._warned_at = 0.0

    def _key(self, identity: str) -> str:
        return f"{KEY_PREFIX}:{self.name}:{identity}"

    def _redis_failed(self, exc: Exception) -> None:
        now = time.monotonic()
        if not self._warned_at or now - self._warned_at > _REDIS_WARNING_INTERVAL_SECONDS:
            self._warned_at = now
            logger.error("Rate limit %r is not enforced through Redis: %s", self.name, exc)

    def hit(self, rc: redis_lib.Redis, identity: str) -> None:
        """Count one request, or raise 429."""
        key = self._key(identity)
        try:
            # One transaction: a counter can never be left without an expiry.
            with rc.pipeline(transaction=True) as pipe:
                pipe.set(key, 0, ex=self.window_seconds, nx=True)
                pipe.incr(key)
                pipe.ttl(key)
                _, count, retry_after = pipe.execute()
        except redis_lib.RedisError as exc:
            self._redis_failed(exc)
            if self._local is None:
                return
            count, retry_after = self._local.hit(key, self.window_seconds)

        if count > self.max_requests:
            if count == self.max_requests + 1:  # once per window, not per request
                logger.warning("Rate limit %r reached by %s", self.name, identity)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many requests. Please try again later.",
                headers={"Retry-After": str(max(1, retry_after))},
            )

    def reset(self, rc: redis_lib.Redis, identity: str) -> None:
        key = self._key(identity)
        if self._local is not None:
            self._local.reset(key)
        try:
            rc.delete(key)
        except redis_lib.RedisError as exc:
            self._redis_failed(exc)

    # Not async: the Redis client blocks, so this belongs in a worker thread.
    def __call__(self, request: Request, rc: redis_lib.Redis = Depends(get_redis)) -> None:
        identity = self.identify(request)
        if identity is not None:
            self.hit(rc, identity)
