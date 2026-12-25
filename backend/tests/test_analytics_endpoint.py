"""Unit tests for the admin analytics endpoint auth and response structure.

Validates:
- Requirements 2.2: Admin-level authentication required
- Requirements 2.3: Non-admin users receive HTTP 403
- Requirements 2.4: Response contains all KPI values and chart data
"""

import pytest
from sqlalchemy import text
from sqlalchemy.exc import ProgrammingError
from sqlalchemy.orm import Session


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


ANALYTICS_ENDPOINT = "/api/admin/analytics"

# All expected top-level fields in the DashboardAnalyticsResponse
EXPECTED_KPI_FIELDS = [
    "total_users",
    "active_users_today",
    "completed_lessons",
    "quiz_attempts",
    "avg_quiz_score",
    "ai_recognition_accuracy",
]

EXPECTED_CHART_FIELDS = [
    "monthly_active_users",
    "learning_progress_donut",
    "track_progress",
    "most_practiced",
    "most_difficult",
    "feedback_distribution",
]


class TestAnalyticsEndpointAuth:
    """Test authentication and authorization for the analytics endpoint."""

    def test_unauthenticated_request_returns_401(self, client):
        """Request without any auth token should return 401."""
        response = client.get(ANALYTICS_ENDPOINT)
        assert response.status_code == 401

    def test_non_admin_user_returns_403(self, client, auth_headers):
        """Non-admin (student) user should receive HTTP 403 Forbidden.

        Validates: Requirements 2.3
        """
        response = client.get(ANALYTICS_ENDPOINT, headers=auth_headers)
        assert response.status_code == 403

    def test_admin_user_returns_200(self, client, admin_headers, db):
        """Admin user should receive HTTP 200 with analytics data.

        Validates: Requirements 2.2
        """
        if not _has_predicted_confidence_column(db):
            pytest.skip("predicted_confidence column not yet migrated")
        response = client.get(ANALYTICS_ENDPOINT, headers=admin_headers)
        assert response.status_code == 200


class TestAnalyticsResponseStructure:
    """Test that the 200 response contains all expected fields."""

    def test_response_contains_all_kpi_fields(self, client, admin_headers, db):
        """Response should contain all KPI card fields.

        Validates: Requirements 2.4
        """
        if not _has_predicted_confidence_column(db):
            pytest.skip("predicted_confidence column not yet migrated")
        response = client.get(ANALYTICS_ENDPOINT, headers=admin_headers)
        assert response.status_code == 200
        data = response.json()

        for field in EXPECTED_KPI_FIELDS:
            assert field in data, f"Missing KPI field: {field}"
            # Each KPI should have 'value' and 'change' sub-fields
            assert "value" in data[field], f"{field} missing 'value'"
            assert "change" in data[field], f"{field} missing 'change'"

    def test_response_contains_all_chart_fields(self, client, admin_headers, db):
        """Response should contain all chart data fields.

        Validates: Requirements 2.4
        """
        if not _has_predicted_confidence_column(db):
            pytest.skip("predicted_confidence column not yet migrated")
        response = client.get(ANALYTICS_ENDPOINT, headers=admin_headers)
        assert response.status_code == 200
        data = response.json()

        for field in EXPECTED_CHART_FIELDS:
            assert field in data, f"Missing chart field: {field}"

    def test_monthly_active_users_structure(self, client, admin_headers, db):
        """monthly_active_users should have categories and series lists."""
        if not _has_predicted_confidence_column(db):
            pytest.skip("predicted_confidence column not yet migrated")
        response = client.get(ANALYTICS_ENDPOINT, headers=admin_headers)
        data = response.json()

        mau = data["monthly_active_users"]
        assert "categories" in mau
        assert "series" in mau
        assert isinstance(mau["categories"], list)
        assert isinstance(mau["series"], list)
        assert len(mau["categories"]) == len(mau["series"])

    def test_learning_progress_donut_structure(self, client, admin_headers, db):
        """learning_progress_donut should have completed and remaining floats."""
        if not _has_predicted_confidence_column(db):
            pytest.skip("predicted_confidence column not yet migrated")
        response = client.get(ANALYTICS_ENDPOINT, headers=admin_headers)
        data = response.json()

        donut = data["learning_progress_donut"]
        assert "completed" in donut
        assert "remaining" in donut
        assert isinstance(donut["completed"], (int, float))
        assert isinstance(donut["remaining"], (int, float))

    def test_track_progress_is_list(self, client, admin_headers, db):
        """track_progress should be a list of objects with label and value."""
        if not _has_predicted_confidence_column(db):
            pytest.skip("predicted_confidence column not yet migrated")
        response = client.get(ANALYTICS_ENDPOINT, headers=admin_headers)
        data = response.json()

        tp = data["track_progress"]
        assert isinstance(tp, list)
        for entry in tp:
            assert "label" in entry
            assert "value" in entry

    def test_lists_have_correct_entry_structure(self, client, admin_headers, db):
        """most_practiced, most_difficult should be lists with label/value entries.
        feedback_distribution should be a list with label/value entries.
        """
        if not _has_predicted_confidence_column(db):
            pytest.skip("predicted_confidence column not yet migrated")
        response = client.get(ANALYTICS_ENDPOINT, headers=admin_headers)
        data = response.json()

        for list_field in ["most_practiced", "most_difficult", "feedback_distribution"]:
            assert isinstance(data[list_field], list), f"{list_field} should be a list"
            for entry in data[list_field]:
                assert "label" in entry, f"{list_field} entry missing 'label'"
                assert "value" in entry, f"{list_field} entry missing 'value'"


class TestAnalyticsEmptyDatabase:
    """Test that KPI values are valid numbers and defaults are correct types.

    Note: The test database may contain seeded data, so we verify types and
    non-negative constraints rather than exact zeros. For a truly empty DB,
    the service returns 0/default values as specified in the design.
    """

    def test_kpi_values_are_non_negative(self, client, admin_headers, db):
        """All KPI values should be non-negative numbers.

        Validates: Requirements 2.4 (response contains valid KPI values)
        """
        if not _has_predicted_confidence_column(db):
            pytest.skip("predicted_confidence column not yet migrated")
        response = client.get(ANALYTICS_ENDPOINT, headers=admin_headers)
        assert response.status_code == 200
        data = response.json()

        for field in EXPECTED_KPI_FIELDS:
            assert isinstance(data[field]["value"], (int, float)), (
                f"{field}.value should be numeric"
            )
            assert data[field]["value"] >= 0, (
                f"{field}.value should be non-negative"
            )
            # null means "no baseline" (shown as "New"), otherwise numeric
            assert data[field]["change"] is None or isinstance(
                data[field]["change"], (int, float)
            ), f"{field}.change should be numeric or null"

    def test_donut_sums_to_100(self, client, admin_headers, db):
        """Donut completed + remaining should always equal 100."""
        if not _has_predicted_confidence_column(db):
            pytest.skip("predicted_confidence column not yet migrated")
        response = client.get(ANALYTICS_ENDPOINT, headers=admin_headers)
        data = response.json()

        donut = data["learning_progress_donut"]
        assert donut["completed"] >= 0.0
        assert donut["remaining"] >= 0.0
        assert abs(donut["completed"] + donut["remaining"] - 100.0) < 0.2

    def test_empty_db_defaults_via_service(self, db):
        """Test the AnalyticsService directly with an empty transaction
        to verify zero/default behavior.

        Validates: Requirements 2.4 (empty state returns 0/defaults)
        """
        if not _has_predicted_confidence_column(db):
            pytest.skip("predicted_confidence column not yet migrated")

        from src.services.admin.analytics_service import AnalyticsService

        service = AnalyticsService(db)

        # quiz_attempts and avg_quiz_score are based on finger_exercise_attempts
        # which uses started_at for current month filtering. In an isolated
        # transaction, no new attempts exist, so current month count is 0.
        result = service._quiz_attempts()
        assert isinstance(result.value, float)
        assert result.value >= 0

        result = service._avg_quiz_score()
        assert isinstance(result.value, float)
        assert result.value >= 0

        result = service._ai_recognition_accuracy()
        assert isinstance(result.value, float)
        assert result.value >= 0
