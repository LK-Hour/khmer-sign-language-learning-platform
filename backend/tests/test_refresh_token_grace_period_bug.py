"""
Bug Condition Exploration Tests — Backend Grace Period Miss

These property-based tests are written BEFORE implementing the fix.
They are EXPECTED TO FAIL on unfixed code — failure confirms the bug exists.

**Validates: Requirements 1.1, 1.4**

Property 1: Bug Condition — Session Refresh Race Condition and Premature Logout

Test Case D — Backend Grace Period Miss:
  Simulate two refresh requests with the same token arriving within grace period.
  Assert that revoke_all_user_refresh_tokens() is NOT called when a successor
  token exists within the grace window.

  On UNFIXED code: expect FAILURE because `last_used_at` is set AFTER validation,
  creating a timing gap where the second request can't see the first's timestamp.
"""

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from hypothesis import given, settings, HealthCheck
from hypothesis import strategies as st
from fastapi import HTTPException

from src.models.refresh_token import RefreshToken
from src.models.user import User
from src.utils.refresh_tokens import (
    REUSE_GRACE_PERIOD_SECONDS,
    token_hash,
    validate_refresh_token,
)


def _create_test_user(db) -> User:
    """Create a minimal test user for refresh token tests."""
    user = User(
        id=uuid.uuid4(),
        username=f"test_{uuid.uuid4().hex[:8]}",
        email=f"test_{uuid.uuid4().hex[:8]}@example.com",
        display_name="Test User",
        account_type="student",
        auth_provider="email",
        is_guest=False,
        is_active=True,
    )
    db.add(user)
    db.flush()
    return user


class TestGracePeriodMissBugExploration:
    """
    **Validates: Requirements 1.1, 1.4**

    Bug Condition: When two refresh requests with the same token arrive within
    the grace period, the second request should NOT trigger
    revoke_all_user_refresh_tokens() if a valid successor token exists.

    On UNFIXED code: This FAILS because last_used_at is set AFTER validation
    in the router (auth_session.py), meaning when the second concurrent request
    calls validate_refresh_token(), it sees last_used_at=None on the revoked
    token, causing _is_within_reuse_grace_period() to return False, and thus
    triggering mass revocation.
    """

    @given(
        # Time between the first rotation and the second request (within grace period)
        seconds_between_requests=st.integers(min_value=0, max_value=REUSE_GRACE_PERIOD_SECONDS - 1),
    )
    @settings(
        max_examples=30,
        deadline=None,
        suppress_health_check=[HealthCheck.function_scoped_fixture],
    )
    def test_concurrent_refresh_within_grace_period_should_not_revoke_all(
        self, db, seconds_between_requests: int
    ):
        """
        Simulate the race condition:
        1. First request arrives, validates and rotates the token (revokes old, creates new)
        2. Second request arrives with the SAME old token within the grace period
        3. The old token is now revoked, but a successor exists

        Expected: Second request should return the latest active token (grace period)
        Actual on unfixed code: last_used_at is None → grace period check fails → mass revocation

        Document counterexample: "concurrent request at t+{seconds_between_requests}s →
        last_used_at not yet committed → reuse detection triggered"
        """
        # Rollback any pending transaction state from previous hypothesis examples
        try:
            db.rollback()
        except Exception:
            pass

        # Create a test user
        user = _create_test_user(db)

        # Create the original refresh token (simulating what exists before the race)
        original_plain = "original-token-" + uuid.uuid4().hex
        original_record = RefreshToken(
            user_id=user.id,
            token_hash=token_hash(original_plain),
            lifetime_days=7,
            expires_at=datetime.now(timezone.utc) + timedelta(days=7),
            revoked=False,
            created_at=datetime.now(timezone.utc) - timedelta(hours=1),
        )
        db.add(original_record)
        db.flush()

        # --- Simulate FIRST request completing rotation ---
        # The first request: validates, revokes old token, creates successor
        original_record.revoked = True
        # NOTE: In the BUGGY code, last_used_at is set in the ROUTER after
        # validate_refresh_token returns. This means during the second concurrent
        # request, last_used_at is still None.
        # We intentionally do NOT set last_used_at here to simulate the race condition.
        # original_record.last_used_at = datetime.now(timezone.utc)  # <-- NOT SET (bug!)
        db.flush()

        # Create successor token (as the first request's rotation would)
        successor_plain = "successor-token-" + uuid.uuid4().hex
        successor_record = RefreshToken(
            user_id=user.id,
            token_hash=token_hash(successor_plain),
            lifetime_days=7,
            expires_at=datetime.now(timezone.utc) + timedelta(days=7),
            revoked=False,
            created_at=datetime.now(timezone.utc) - timedelta(seconds=seconds_between_requests),
        )
        db.add(successor_record)
        db.flush()

        # --- Simulate SECOND concurrent request arriving ---
        # The second request presents the same (now-revoked) original token.
        # It should see that a successor exists within the grace period and
        # return the latest active token instead of revoking everything.

        # This should NOT raise an HTTPException for reuse detection
        # because the token was rotated within the grace period.
        try:
            result = validate_refresh_token(db, original_plain)
            # If we get here, the grace period logic worked correctly
            # The result should be the successor token
            assert result.token_hash == token_hash(successor_plain), (
                f"Expected to get successor token, got token with hash {result.token_hash}"
            )
        except HTTPException as e:
            # If validate_refresh_token raises "Refresh token reuse detected",
            # that means the grace period check FAILED — confirming the bug.
            if "reuse detected" in str(e.detail).lower():
                # BUG CONFIRMED: Grace period missed because last_used_at was None
                pytest.fail(
                    f"BUG CONFIRMED: concurrent request at t+{seconds_between_requests}s → "
                    f"last_used_at not yet committed → reuse detection triggered. "
                    f"Expected grace period to allow this legitimate race condition."
                )
            else:
                raise
