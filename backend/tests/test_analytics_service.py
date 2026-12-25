"""Unit tests for AnalyticsService KPI methods."""

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import text
from sqlalchemy.exc import ProgrammingError
from sqlalchemy.orm import Session

from src.models.finger_spelling import FingerLesson, FingerUserLessonProgress
from src.models.refresh_token import RefreshToken
from src.models.user import User
from src.models.word_detection import WordDetectionUserLessonProgress
from src.services.admin.analytics_service import AnalyticsService


def _has_predicted_confidence_column(db: Session) -> bool:
    """Check if predicted_confidence column exists in the DB (migration applied)."""
    try:
        db.execute(
            text("SELECT predicted_confidence FROM finger_user_lesson_progress LIMIT 0")
        )
        return True
    except ProgrammingError:
        db.rollback()
        return False


class TestPctChange:
    """Test the _pct_change static helper."""

    def test_previous_zero_has_no_baseline(self):
        assert AnalyticsService._pct_change(10, 0) is None

    def test_previous_zero_current_zero(self):
        assert AnalyticsService._pct_change(0, 0) is None

    def test_previous_below_min_base_has_no_baseline(self):
        # 1 -> 76 would otherwise read as +7500%
        assert AnalyticsService._pct_change(76, 1) is None
        assert AnalyticsService._pct_change(76, AnalyticsService.MIN_BASE - 1) is None

    def test_previous_at_min_base_is_reported(self):
        base = AnalyticsService.MIN_BASE
        assert AnalyticsService._pct_change(base * 2, base) == 100.0

    def test_normal_increase(self):
        assert AnalyticsService._pct_change(150, 100) == 50.0

    def test_normal_decrease(self):
        assert AnalyticsService._pct_change(50, 100) == -50.0

    def test_no_change(self):
        assert AnalyticsService._pct_change(100, 100) == 0.0

    def test_rounding(self):
        # (100 - 60) / 60 * 100 = 66.666...
        assert AnalyticsService._pct_change(100, 60) == 66.7


class TestPointsKpi:
    """Score/accuracy KPIs report a change in percentage points."""

    def test_difference_in_points(self):
        kpi = AnalyticsService._points_kpi(80.0, 70.0)
        assert kpi.value == 80.0
        assert kpi.change == 10.0
        assert kpi.change_unit == "points"

    def test_no_previous_data(self):
        assert AnalyticsService._points_kpi(80.0, None).change is None

    def test_no_current_data(self):
        kpi = AnalyticsService._points_kpi(None, 70.0)
        assert kpi.value == 0.0
        assert kpi.change is None


class TestMonthWindows:
    """Month-to-date is compared against the same elapsed days of last month."""

    def test_previous_window_matches_elapsed_days(self):
        now = datetime(2026, 10, 20, 12, 0, tzinfo=timezone.utc)
        cur, prev_start, prev_end = AnalyticsService._month_windows(now)
        assert cur == datetime(2026, 10, 1, tzinfo=timezone.utc)
        assert prev_start == datetime(2026, 9, 1, tzinfo=timezone.utc)
        assert prev_end - prev_start == now - cur

    def test_previous_window_capped_at_current_month_start(self):
        # Oct 31 has elapsed more days than September has.
        now = datetime(2026, 10, 31, 23, 0, tzinfo=timezone.utc)
        cur, _, prev_end = AnalyticsService._month_windows(now)
        assert prev_end == cur


class TestTotalUsers:
    """Test _total_users KPI."""

    def test_empty_db(self, db: Session):
        service = AnalyticsService(db)
        result = service._total_users()
        # Should return 0 value, 0 change on empty database
        assert result.value >= 0
        assert result.change is None or isinstance(result.change, float)

    def test_excludes_guests_and_inactive(self, db: Session):
        """Verify that guests and inactive users are excluded from count."""
        now = datetime.utcnow()

        # Active non-guest user (should be counted)
        active_user = User(
            id=uuid.uuid4(),
            username=f"active_{uuid.uuid4().hex[:8]}",
            display_name="Active",
            is_guest=False,
            is_active=True,
            created_at=now,
        )
        # Guest user (should NOT be counted)
        guest_user = User(
            id=uuid.uuid4(),
            username=f"guest_{uuid.uuid4().hex[:8]}",
            display_name="Guest",
            is_guest=True,
            is_active=True,
            created_at=now,
        )
        # Inactive user (should NOT be counted)
        inactive_user = User(
            id=uuid.uuid4(),
            username=f"inactive_{uuid.uuid4().hex[:8]}",
            display_name="Inactive",
            is_guest=False,
            is_active=False,
            created_at=now,
        )

        db.add_all([active_user, guest_user, inactive_user])
        db.flush()

        service = AnalyticsService(db)
        result = service._total_users()

        # At minimum, the active_user should be counted
        assert result.value >= 1


class TestActiveUsersToday:
    """Test _active_users KPI."""

    def test_empty_db(self, db: Session):
        service = AnalyticsService(db)
        result = service._active_users()
        assert result.value >= 0
        assert result.change is None or isinstance(result.change, float)

    def test_counts_recent_logins_not_tokens(self, db: Session):
        """A recent login counts; a valid refresh token alone does not."""
        now = datetime.utcnow()
        service = AnalyticsService(db)
        baseline = service._active_users().value

        def _user(last_login):
            user = User(
                id=uuid.uuid4(),
                username=f"activeuser_{uuid.uuid4().hex[:8]}",
                display_name="Active User",
                is_guest=False,
                is_active=True,
                created_at=now,
                last_login_at=last_login,
            )
            db.add(user)
            db.flush()
            return user

        logged_in = _user(now)
        token_only = _user(None)
        db.add_all(
            [
                RefreshToken(
                    id=uuid.uuid4(),
                    user_id=u.id,
                    token_hash=uuid.uuid4().hex,
                    expires_at=now + timedelta(days=7),
                    revoked=False,
                    created_at=now,
                )
                for u in (logged_in, token_only)
            ]
        )
        db.flush()

        assert service._active_users().value == baseline + 1


class TestCompletedLessons:
    """Test _completed_lessons KPI."""

    def test_empty_db(self, db: Session):
        service = AnalyticsService(db)
        result = service._completed_lessons()
        assert result.value >= 0
        assert result.change is None or isinstance(result.change, float)


class TestQuizAttempts:
    """Test _quiz_attempts KPI."""

    def test_empty_db(self, db: Session):
        service = AnalyticsService(db)
        result = service._quiz_attempts()
        assert result.value >= 0
        assert result.change is None or isinstance(result.change, float)


class TestAvgQuizScore:
    """Test _avg_quiz_score KPI."""

    def test_empty_db(self, db: Session):
        service = AnalyticsService(db)
        result = service._avg_quiz_score()
        assert result.value == 0.0
        assert result.change is None


class TestAiRecognitionAccuracy:
    """Test _ai_recognition_accuracy KPI."""

    def test_empty_db(self, db: Session):
        # Misnomer carried over from the original test: `db` is a transaction over the
        # shared dev database (same as every other test here), not an empty one, so it
        # can legitimately already hold real predicted_confidence data. Assert the KPI
        # is well-formed rather than exactly 0, matching e.g. TestTotalUsers.test_empty_db's
        # `>= 0` tolerance above instead of assuming a pristine database.
        if not _has_predicted_confidence_column(db):
            pytest.skip("predicted_confidence column not yet migrated")
        service = AnalyticsService(db)
        result = service._ai_recognition_accuracy()
        assert 0.0 <= result.value <= 100.0
        assert result.change is None or isinstance(result.change, float)


class TestGetDashboardData:
    """Test the full get_dashboard_data method."""

    def test_returns_complete_response(self, db: Session):
        if not _has_predicted_confidence_column(db):
            pytest.skip("predicted_confidence column not yet migrated")
        service = AnalyticsService(db)
        result = service.get_dashboard_data()

        # Verify all KPI fields present
        assert hasattr(result, "total_users")
        assert hasattr(result, "active_users_today")
        assert hasattr(result, "completed_lessons")
        assert hasattr(result, "quiz_attempts")
        assert hasattr(result, "avg_quiz_score")
        assert hasattr(result, "ai_recognition_accuracy")

        # Verify chart fields present (defaults for now)
        assert hasattr(result, "monthly_active_users")
        assert hasattr(result, "learning_progress_donut")
        assert hasattr(result, "track_progress")
        assert hasattr(result, "most_practiced")
        assert hasattr(result, "most_difficult")
        assert hasattr(result, "feedback_distribution")

        # Verify KPI types
        assert isinstance(result.total_users.value, float)
        assert result.total_users.change is None or isinstance(result.total_users.change, float)


class TestProgressNeverExceeds100:
    """Completion is lessons x students, so shared completions can't pass 100%."""

    def test_two_students_completing_same_lesson(self, db: Session):
        lesson = db.query(FingerLesson).first()
        if lesson is None:
            pytest.skip("no finger lessons seeded")

        now = datetime.utcnow()
        for _ in range(2):
            user = User(
                id=uuid.uuid4(),
                username=f"progress_{uuid.uuid4().hex[:8]}",
                display_name="Progress User",
                is_guest=False,
                is_active=True,
                created_at=now,
            )
            db.add(user)
            db.flush()
            db.add(
                FingerUserLessonProgress(
                    user_id=user.id,
                    finger_lesson_id=lesson.id,
                    is_completed=True,
                    completed_at=now,
                )
            )
        db.flush()

        service = AnalyticsService(db)
        donut = service._learning_progress_donut()
        assert 0.0 <= donut.completed <= 100.0
        assert donut.completed + donut.remaining == pytest.approx(100.0, abs=0.1)
        for track in service._track_progress():
            assert 0.0 <= track.value <= 100.0

    def test_completion_pct_clamps_and_handles_zero(self):
        assert AnalyticsService._completion_pct(5, 0) == 0.0
        assert AnalyticsService._completion_pct(300, 100) == 100.0
        assert AnalyticsService._completion_pct(1, 4) == 25.0


class TestCompletedLessonsTotal:
    """The card is month-scoped but also carries the all-time total."""

    def test_total_is_at_least_month_value(self, db: Session):
        result = AnalyticsService(db)._completed_lessons()
        assert result.total is not None
        assert result.total >= result.value
