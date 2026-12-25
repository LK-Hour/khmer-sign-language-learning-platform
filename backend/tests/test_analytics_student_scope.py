"""Regression tests: admin accounts must never count toward the analytics dashboard.

Every KPI on the Analytics tab is meant to describe learners, not the admins who
manage the content. These tests create an admin account alongside a student account
and assert the admin never moves the numbers.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from src.models.refresh_token import RefreshToken
from src.models.user import User
from src.services.admin.analytics_service import AnalyticsService


def _make_user(db: Session, *, account_type: str, **overrides) -> User:
    suffix = uuid.uuid4().hex[:10]
    user = User(
        id=uuid.uuid4(),
        username=f"{account_type}_{suffix}",
        email=f"{account_type}_{suffix}@example.com",
        display_name=account_type.title(),
        account_type=account_type,
        auth_provider="email",
        is_guest=False,
        is_active=True,
        created_at=datetime.now(timezone.utc),
        **overrides,
    )
    db.add(user)
    db.flush()
    return user


class TestTotalUsersExcludesAdmins:
    def test_admin_account_does_not_count(self, db: Session):
        service = AnalyticsService(db)
        before = service._total_users().value

        _make_user(db, account_type="admin")
        after_admin = service._total_users().value
        assert after_admin == before, "an admin account must not move Total Users"

        _make_user(db, account_type="student")
        after_student = service._total_users().value
        assert after_student == before + 1, "a student account must still be counted"


class TestActiveUsersExcludesAdmins:
    def test_admin_with_valid_refresh_token_is_not_active(self, db: Session):
        service = AnalyticsService(db)
        before = service._active_users().value

        admin = _make_user(db, account_type="admin")
        db.add(
            RefreshToken(
                id=uuid.uuid4(),
                user_id=admin.id,
                token_hash=uuid.uuid4().hex,
                expires_at=datetime.now(timezone.utc) + timedelta(days=7),
                revoked=False,
            )
        )
        db.flush()

        after_admin = service._active_users().value
        assert after_admin == before, "a logged-in admin must not count as an active user"

    def test_admin_who_logged_in_recently_is_not_active(self, db: Session):
        service = AnalyticsService(db)
        before = service._active_users().value

        _make_user(
            db,
            account_type="admin",
            last_login_at=datetime.now(timezone.utc) - timedelta(days=1),
        )

        after_admin = service._active_users().value
        assert after_admin == before

    def test_student_who_logged_in_recently_is_active(self, db: Session):
        service = AnalyticsService(db)
        before = service._active_users().value

        _make_user(
            db,
            account_type="student",
            last_login_at=datetime.now(timezone.utc) - timedelta(days=1),
        )

        after_student = service._active_users().value
        assert after_student == before + 1


class TestMonthlyActiveUsersExcludesAdmins:
    def test_admin_logged_in_this_month_is_not_counted(self, db: Session):
        service = AnalyticsService(db)
        before = service._monthly_active_users().series[-1]

        _make_user(
            db,
            account_type="admin",
            last_login_at=datetime.now(timezone.utc),
        )

        after_admin = service._monthly_active_users().series[-1]
        assert after_admin == before


class TestLegacyOverviewEndpointExcludesAdmins:
    """``/overview`` isn't called by the current Analytics tab (it only uses the
    unified dashboard endpoint), but it's still live and must apply the same
    student-only scoping. The test client's `get_db` override hands every
    request the same `db` session as this test, so a plain `flush()`
    (no commit) is enough for the route to see the new row."""

    def test_second_admin_does_not_move_total_users(self, client, admin_headers, db):
        before = client.get("/api/admin/analytics/overview", headers=admin_headers).json()
        total_before = before["total_users"]

        _make_user(db, account_type="admin")

        after = client.get("/api/admin/analytics/overview", headers=admin_headers).json()
        assert after["total_users"] == total_before

    def test_student_increases_total_users(self, client, admin_headers, db):
        before = client.get("/api/admin/analytics/overview", headers=admin_headers).json()
        total_before = before["total_users"]

        _make_user(db, account_type="student")

        after = client.get("/api/admin/analytics/overview", headers=admin_headers).json()
        assert after["total_users"] == total_before + 1
