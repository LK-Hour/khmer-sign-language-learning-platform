"""
Preservation Property Tests — Legitimate Security and Session Behavior (Backend)

These property-based tests are written BEFORE implementing the fix.
They MUST PASS on unfixed code — passing confirms baseline behavior to preserve.

**Validates: Requirements 3.1, 3.2, 3.3, 3.6**

Property 2: Preservation — Legitimate Security and Session Behavior

- Property: For all token ages > 7 days, auth state is cleared (token rejected)
- Property: For all revoked tokens presented > grace period after rotation, all sessions revoked
- Property: For all successful single-caller refreshes, rotation occurs correctly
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
    REVOKED_ROTATED,
    create_refresh_token,
    token_hash,
    validate_refresh_token,
    revoke_refresh_token,
    revoke_all_user_refresh_tokens,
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


# ---------------------------------------------------------------------------
# Property: For all token ages > 7 days, auth state is cleared
# **Validates: Requirements 3.1**
# ---------------------------------------------------------------------------

class TestGenuineTokenExpiryPreservation:
    """
    **Validates: Requirements 3.1**

    Preservation: When the refresh token has genuinely expired (past 7-day TTL),
    the system must reject it with a 401 error.

    This behavior MUST remain unchanged after the fix.
    """

    @given(
        # Generate days past expiry (1 to 30 days expired)
        days_past_expiry=st.integers(min_value=1, max_value=30),
    )
    @settings(
        max_examples=25,
        deadline=None,
        suppress_health_check=[HealthCheck.function_scoped_fixture],
    )
    def test_expired_refresh_token_is_rejected(self, db, days_past_expiry: int):
        """
        For all refresh tokens older than their TTL (7 days), validate_refresh_token
        must raise an HTTPException with 401 status and revoke the token.

        This confirms the baseline: genuine expiry → auth cleared.
        """
        try:
            db.rollback()
        except Exception:
            pass

        user = _create_test_user(db)

        # Create a token that is already expired
        plain_token = "expired-token-" + uuid.uuid4().hex
        expired_record = RefreshToken(
            user_id=user.id,
            token_hash=token_hash(plain_token),
            lifetime_days=7,
            # Token expired `days_past_expiry` days ago
            expires_at=datetime.now(timezone.utc) - timedelta(days=days_past_expiry),
            revoked=False,
            created_at=datetime.now(timezone.utc) - timedelta(days=7 + days_past_expiry),
        )
        db.add(expired_record)
        db.flush()

        # PROPERTY: Expired tokens must be rejected with 401
        with pytest.raises(HTTPException) as exc_info:
            validate_refresh_token(db, plain_token)

        assert exc_info.value.status_code == 401
        assert "expired" in exc_info.value.detail.lower()

        # Verify the token is now marked as revoked
        db.refresh(expired_record)
        assert expired_record.revoked is True


# ---------------------------------------------------------------------------
# Property: For all revoked tokens presented > grace period after rotation,
#           all sessions revoked
# **Validates: Requirements 3.2**
# ---------------------------------------------------------------------------

class TestActualReuseDetectionPreservation:
    """
    **Validates: Requirements 3.2**

    Preservation: When a revoked refresh token is presented well outside the
    grace period (genuine reuse attack), all user sessions must be revoked.

    This behavior MUST remain unchanged after the fix.
    """

    @given(
        # Time well outside grace period (from 5 minutes to 1 hour after rotation)
        seconds_after_grace=st.integers(min_value=300, max_value=3600),
    )
    @settings(
        max_examples=25,
        deadline=None,
        suppress_health_check=[HealthCheck.function_scoped_fixture],
    )
    def test_revoked_token_outside_grace_period_revokes_all(
        self, db, seconds_after_grace: int
    ):
        """
        For all revoked tokens presented well outside the grace period,
        validate_refresh_token must raise HTTPException with "reuse detected"
        and revoke all user sessions.

        This confirms the baseline: genuine reuse attack → all sessions revoked.
        """
        try:
            db.rollback()
        except Exception:
            pass

        user = _create_test_user(db)

        # Create the original token (now revoked — simulating completed rotation)
        original_plain = "original-token-" + uuid.uuid4().hex
        original_record = RefreshToken(
            user_id=user.id,
            token_hash=token_hash(original_plain),
            lifetime_days=7,
            expires_at=datetime.now(timezone.utc) + timedelta(days=6),
            revoked=True,  # Already rotated
            revoked_reason=REVOKED_ROTATED,
            revoked_at=datetime.now(timezone.utc) - timedelta(seconds=seconds_after_grace),
            created_at=datetime.now(timezone.utc) - timedelta(seconds=seconds_after_grace + 60),
            last_used_at=datetime.now(timezone.utc) - timedelta(seconds=seconds_after_grace),
        )
        db.add(original_record)
        db.flush()

        # Create a successor token (the one issued during rotation)
        successor_plain = "successor-token-" + uuid.uuid4().hex
        successor_record = RefreshToken(
            user_id=user.id,
            token_hash=token_hash(successor_plain),
            session_id=original_record.session_id,
            lifetime_days=7,
            expires_at=datetime.now(timezone.utc) + timedelta(days=6),
            revoked=False,
            created_at=datetime.now(timezone.utc) - timedelta(seconds=seconds_after_grace),
        )
        db.add(successor_record)
        db.flush()

        # PROPERTY: Presenting a revoked token well outside grace period
        # must trigger reuse detection and revoke all sessions
        with pytest.raises(HTTPException) as exc_info:
            validate_refresh_token(db, original_plain)

        assert exc_info.value.status_code == 401
        assert "reuse detected" in exc_info.value.detail.lower()

        # Verify all tokens for this user are now revoked
        db.refresh(successor_record)
        assert successor_record.revoked is True


# ---------------------------------------------------------------------------
# Property: For all explicit logout calls, token is revoked
# **Validates: Requirements 3.3**
# ---------------------------------------------------------------------------

class TestExplicitLogoutPreservation:
    """
    **Validates: Requirements 3.3**

    Preservation: When the user explicitly logs out, the refresh token
    is revoked.

    This behavior MUST remain unchanged after the fix.
    """

    @given(
        # Generate different token ages (minutes old)
        token_age_minutes=st.integers(min_value=1, max_value=10000),
    )
    @settings(
        max_examples=25,
        deadline=None,
        suppress_health_check=[HealthCheck.function_scoped_fixture],
    )
    def test_logout_revokes_refresh_token(self, db, token_age_minutes: int):
        """
        For all explicit logout calls, the refresh token must be revoked.

        This confirms the baseline: explicit logout → token revoked.
        """
        try:
            db.rollback()
        except Exception:
            pass

        user = _create_test_user(db)

        # Create an active refresh token
        plain_token = "active-token-" + uuid.uuid4().hex
        record = RefreshToken(
            user_id=user.id,
            token_hash=token_hash(plain_token),
            lifetime_days=7,
            expires_at=datetime.now(timezone.utc) + timedelta(days=7),
            revoked=False,
            created_at=datetime.now(timezone.utc) - timedelta(minutes=token_age_minutes),
        )
        db.add(record)
        db.flush()

        # Simulate logout: revoke the token
        revoke_refresh_token(db, plain_token)

        # PROPERTY: After logout, the token must be revoked
        db.refresh(record)
        assert record.revoked is True

        # And subsequent validation must fail
        with pytest.raises(HTTPException) as exc_info:
            validate_refresh_token(db, plain_token)

        assert exc_info.value.status_code == 401


# ---------------------------------------------------------------------------
# Property: For all successful single-caller refreshes, rotation occurs correctly
# **Validates: Requirements 3.6**
# ---------------------------------------------------------------------------

class TestSuccessfulRefreshRotationPreservation:
    """
    **Validates: Requirements 3.6**

    Preservation: When a single caller successfully refreshes, the old token
    is validated, and the system allows creating a new token (rotation pattern).

    This behavior MUST remain unchanged after the fix.
    """

    @given(
        # Generate different token lifetimes
        lifetime_days=st.integers(min_value=1, max_value=30),
    )
    @settings(
        max_examples=25,
        deadline=None,
        suppress_health_check=[HealthCheck.function_scoped_fixture],
    )
    def test_single_caller_refresh_validates_and_allows_rotation(
        self, db, lifetime_days: int
    ):
        """
        For all valid, non-revoked, non-expired tokens presented by a single
        caller, validate_refresh_token must return the record successfully,
        allowing the caller to perform rotation (revoke old, issue new).

        This confirms the baseline: successful refresh → rotation occurs.
        """
        try:
            db.rollback()
        except Exception:
            pass

        user = _create_test_user(db)

        # Create a valid, non-expired, non-revoked token
        plain_token = "valid-token-" + uuid.uuid4().hex
        record = RefreshToken(
            user_id=user.id,
            token_hash=token_hash(plain_token),
            lifetime_days=lifetime_days,
            expires_at=datetime.now(timezone.utc) + timedelta(days=lifetime_days),
            revoked=False,
            created_at=datetime.now(timezone.utc) - timedelta(hours=1),
        )
        db.add(record)
        db.flush()

        # PROPERTY: Valid token is accepted by validate_refresh_token
        result = validate_refresh_token(db, plain_token)
        assert result is not None
        assert result.user_id == user.id
        assert result.revoked is False

        # Simulate rotation: revoke old, create new
        result.revoked = True
        result.last_used_at = datetime.now(timezone.utc)
        db.flush()

        _, new_plain = create_refresh_token(
            db,
            user_id=user.id,
            expires_in_days=lifetime_days,
        )

        # PROPERTY: New token was created and is valid
        assert new_plain is not None
        new_result = validate_refresh_token(db, new_plain)
        assert new_result is not None
        assert new_result.user_id == user.id
        assert new_result.revoked is False

        # Old token is now revoked
        db.refresh(record)
        assert record.revoked is True
