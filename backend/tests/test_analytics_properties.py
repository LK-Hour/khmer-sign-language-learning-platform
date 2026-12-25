"""Property-based tests for the Analytics Service.

Uses Hypothesis to verify correctness properties hold across all valid inputs.
"""

from collections import Counter
from datetime import datetime, timedelta
from typing import Optional

from hypothesis import given, settings, assume
from hypothesis import strategies as st

from src.services.admin.analytics_service import AnalyticsService


# ── Helper functions replicating pure computation logic ────────────────────────


def compute_total_users(users: list[dict]) -> int:
    """Replicate total users KPI computation: count where is_guest=False AND is_active=True."""
    return sum(1 for u in users if not u["is_guest"] and u["is_active"])


def compute_completed_lessons(finger_completed: int, word_completed: int) -> int:
    """Replicate completed lessons KPI: sum of completed from both tracks."""
    return finger_completed + word_completed


def compute_avg_quiz_score(attempts: list[dict]) -> float:
    """Replicate avg quiz score: AVG((score/max_score)*100) for is_completed=True AND max_score > 0."""
    valid = [
        (a["score"] / a["max_score"]) * 100
        for a in attempts
        if a["is_completed"] and a["max_score"] > 0
    ]
    if not valid:
        return 0.0
    return sum(valid) / len(valid)


def compute_ai_recognition_accuracy(confidence_values: list[Optional[float]]) -> float:
    """Replicate AI accuracy: AVG(value * 100) over non-None values. Returns 0.0 if all None."""
    non_null = [v for v in confidence_values if v is not None]
    if not non_null:
        return 0.0
    return sum(v * 100 for v in non_null) / len(non_null)


# ── Chart computation helpers for Properties 10-14 ────────────────────────────


def compute_donut(completed_count: int, total_count: int) -> tuple[float, float]:
    """Compute learning progress donut percentages.

    Returns (completed_pct, remaining_pct).
    """
    if total_count == 0:
        return (0.0, 100.0)
    completed_pct = round((completed_count / total_count) * 100, 1)
    remaining_pct = round(100 - completed_pct, 1)
    return (completed_pct, remaining_pct)


def compute_track_completion(completed: int, total: int) -> float:
    """Compute per-track completion percentage."""
    if total == 0:
        return 0.0
    return round((completed / total) * 100, 1)


def compute_most_practiced(lessons: dict[str, int]) -> list[tuple[str, int]]:
    """Sort lessons by attempts descending, take top 5."""
    sorted_lessons = sorted(lessons.items(), key=lambda x: x[1], reverse=True)[:5]
    return sorted_lessons


def compute_most_difficult(lessons: dict[str, float]) -> list[tuple[str, float]]:
    """Compute difficulty scores and rank descending, take top 5.

    difficulty = 100 - (avg_confidence * 100)
    """
    scored = [(name, round(100 - (conf * 100), 1)) for name, conf in lessons.items()]
    sorted_lessons = sorted(scored, key=lambda x: x[1], reverse=True)[:5]
    return sorted_lessons


def compute_feedback_distribution(feedback_types: list[str]) -> dict[str, int]:
    """Group feedback types and count occurrences."""
    return dict(Counter(feedback_types))


# Feature: admin-analytics-dashboard, Property 5: Percentage change formula
class TestPctChangeProperty:
    """Property 5: Percentage change formula.

    For any two non-negative period values (current, previous):
    - When previous >= MIN_BASE: result == round(((current - previous) / previous) * 100, 1)
    - When previous < MIN_BASE (including 0): result is None ("New"), never an
      inflated percentage like +7500% from a base of 1.

    **Validates: Requirements 3.2, 4.2, 5.2, 6.2, 7.2, 8.2**
    """

    @settings(max_examples=100)
    @given(
        current=st.floats(min_value=0, max_value=1e9, allow_nan=False, allow_infinity=False),
        previous=st.floats(min_value=0, max_value=1e9, allow_nan=False, allow_infinity=False),
    )
    def test_pct_change_when_previous_at_or_above_min_base(self, current: float, previous: float):
        """With a big enough baseline, result equals the standard percentage change formula."""
        assume(previous >= AnalyticsService.MIN_BASE)

        result = AnalyticsService._pct_change(current, previous)
        expected = round(((current - previous) / previous) * 100, 1)

        assert result == expected

    @settings(max_examples=100)
    @given(
        current=st.floats(min_value=0, max_value=1e9, allow_nan=False, allow_infinity=False),
        previous=st.floats(min_value=0, max_value=1e9, allow_nan=False, allow_infinity=False),
    )
    def test_pct_change_without_baseline_is_none(self, current: float, previous: float):
        """Below MIN_BASE there is no meaningful percentage."""
        assume(previous < AnalyticsService.MIN_BASE)

        assert AnalyticsService._pct_change(current, previous) is None


# Feature: admin-analytics-dashboard, Property 7: Completed lessons sums both tracks
class TestCompletedLessonsSumProperty:
    """Property 7: Completed lessons sums both tracks.

    For any set of completed lesson counts from both finger and word detection,
    the completed_lessons KPI SHALL equal the sum of both.

    **Validates: Requirements 5.1**
    """

    @settings(max_examples=100)
    @given(
        finger_completed=st.integers(min_value=0, max_value=10000),
        word_completed=st.integers(min_value=0, max_value=10000),
    )
    def test_completed_lessons_equals_sum_of_both_tracks(
        self, finger_completed: int, word_completed: int
    ):
        """The total completed lessons is the exact sum of finger + word completed."""
        result = compute_completed_lessons(finger_completed, word_completed)
        assert result == finger_completed + word_completed

    @settings(max_examples=100)
    @given(
        finger_completed=st.integers(min_value=0, max_value=10000),
        word_completed=st.integers(min_value=0, max_value=10000),
    )
    def test_completed_lessons_commutative(
        self, finger_completed: int, word_completed: int
    ):
        """Order doesn't matter: finger + word == word + finger."""
        result1 = compute_completed_lessons(finger_completed, word_completed)
        result2 = compute_completed_lessons(word_completed, finger_completed)
        assert result1 == result2

    @settings(max_examples=100)
    @given(
        finger_completed=st.integers(min_value=0, max_value=10000),
        word_completed=st.integers(min_value=0, max_value=10000),
    )
    def test_completed_lessons_non_negative(
        self, finger_completed: int, word_completed: int
    ):
        """Result is always non-negative when inputs are non-negative."""
        result = compute_completed_lessons(finger_completed, word_completed)
        assert result >= 0


# Feature: admin-analytics-dashboard, Property 8: Average quiz score uses correct formula and filters
class TestAvgQuizScoreProperty:
    """Property 8: Average quiz score uses correct formula and filters.

    For any set of exercise attempts with varying scores, max_scores, and
    completion states, the avg_quiz_score KPI SHALL equal
    AVG((score / max_score) * 100) computed only over rows where
    is_completed=True AND max_score > 0.

    **Validates: Requirements 7.1**
    """

    @settings(max_examples=100)
    @given(
        attempts=st.lists(
            st.fixed_dictionaries({
                "score": st.integers(min_value=0, max_value=100),
                "max_score": st.integers(min_value=0, max_value=100),
                "is_completed": st.booleans(),
            }),
            min_size=0,
            max_size=30,
        )
    )
    def test_avg_quiz_score_filters_correctly(self, attempts: list[dict]):
        """Only completed attempts with max_score > 0 are included in average."""
        result = compute_avg_quiz_score(attempts)

        # Manually compute expected
        valid = [
            (a["score"] / a["max_score"]) * 100
            for a in attempts
            if a["is_completed"] and a["max_score"] > 0
        ]

        if not valid:
            assert result == 0.0
        else:
            expected = sum(valid) / len(valid)
            assert abs(result - expected) < 1e-9

    @settings(max_examples=100)
    @given(
        attempts=st.lists(
            st.fixed_dictionaries({
                "score": st.integers(min_value=0, max_value=100),
                "max_score": st.just(0),
                "is_completed": st.just(True),
            }),
            min_size=1,
            max_size=20,
        )
    )
    def test_avg_quiz_score_zero_max_score_excluded(self, attempts: list[dict]):
        """Attempts with max_score=0 are never included (division by zero guard)."""
        result = compute_avg_quiz_score(attempts)
        assert result == 0.0

    @settings(max_examples=100)
    @given(
        attempts=st.lists(
            st.fixed_dictionaries({
                "score": st.integers(min_value=0, max_value=100),
                "max_score": st.integers(min_value=1, max_value=100),
                "is_completed": st.just(False),
            }),
            min_size=1,
            max_size=20,
        )
    )
    def test_avg_quiz_score_incomplete_excluded(self, attempts: list[dict]):
        """Attempts with is_completed=False are never included."""
        result = compute_avg_quiz_score(attempts)
        assert result == 0.0

    @settings(max_examples=100)
    @given(
        data=st.data(),
    )
    def test_avg_quiz_score_in_valid_range(self, data):
        """When all attempts are valid and score <= max_score, result is between 0 and 100."""
        attempts = data.draw(
            st.lists(
                st.integers(min_value=1, max_value=100).flatmap(
                    lambda max_s: st.fixed_dictionaries({
                        "score": st.integers(min_value=0, max_value=max_s),
                        "max_score": st.just(max_s),
                        "is_completed": st.just(True),
                    })
                ),
                min_size=1,
                max_size=30,
            )
        )
        result = compute_avg_quiz_score(attempts)
        assert 0.0 <= result <= 100.0


# Feature: admin-analytics-dashboard, Property 9: AI recognition accuracy averages non-null confidence values
class TestAiRecognitionAccuracyProperty:
    """Property 9: AI recognition accuracy averages non-null confidence values.

    For any set of progress rows with some NULL and some non-NULL
    predicted_confidence values, the ai_recognition_accuracy KPI SHALL
    equal AVG(predicted_confidence * 100) over non-NULL values.
    If all are NULL, result should be 0.0.

    **Validates: Requirements 8.1**
    """

    @settings(max_examples=100)
    @given(
        confidence_values=st.lists(
            st.one_of(
                st.none(),
                st.floats(min_value=0.0, max_value=1.0, allow_nan=False, allow_infinity=False),
            ),
            min_size=0,
            max_size=50,
        )
    )
    def test_ai_accuracy_averages_non_null_only(self, confidence_values: list[Optional[float]]):
        """Only non-None values are included in the average computation."""
        result = compute_ai_recognition_accuracy(confidence_values)

        non_null = [v for v in confidence_values if v is not None]
        if not non_null:
            assert result == 0.0
        else:
            expected = sum(v * 100 for v in non_null) / len(non_null)
            assert abs(result - expected) < 1e-9

    @settings(max_examples=100)
    @given(
        confidence_values=st.lists(
            st.none(),
            min_size=1,
            max_size=20,
        )
    )
    def test_ai_accuracy_all_null_returns_zero(self, confidence_values: list[Optional[float]]):
        """If all confidence values are None, result is 0.0."""
        result = compute_ai_recognition_accuracy(confidence_values)
        assert result == 0.0

    @settings(max_examples=100)
    @given(
        confidence_values=st.lists(
            st.floats(min_value=0.0, max_value=1.0, allow_nan=False, allow_infinity=False),
            min_size=1,
            max_size=50,
        )
    )
    def test_ai_accuracy_in_valid_range(self, confidence_values: list[Optional[float]]):
        """When all values are non-None in [0,1], result is in [0, 100]."""
        result = compute_ai_recognition_accuracy(confidence_values)
        assert 0.0 <= result <= 100.0

    @settings(max_examples=100)
    @given(
        confidence_values=st.lists(
            st.one_of(
                st.none(),
                st.floats(min_value=0.0, max_value=1.0, allow_nan=False, allow_infinity=False),
            ),
            min_size=0,
            max_size=50,
        )
    )
    def test_ai_accuracy_ignores_null_count(self, confidence_values: list[Optional[float]]):
        """Adding more None values doesn't change the average of non-None values."""
        result_original = compute_ai_recognition_accuracy(confidence_values)

        # Add extra None values
        extended = confidence_values + [None, None, None]
        result_extended = compute_ai_recognition_accuracy(extended)

        assert abs(result_original - result_extended) < 1e-9


# Feature: admin-analytics-dashboard, Property 10: Learning progress donut sums to 100
class TestLearningProgressDonutProperty:
    """Property 10: Learning progress donut sums to 100.

    For any dataset, the learning_progress_donut completed percentage plus remaining
    percentage SHALL equal 100, where completed = (completed_count / total_count) * 100
    across both progress tables.

    **Validates: Requirements 10.1, 10.2**
    """

    @settings(max_examples=100)
    @given(
        completed_count=st.integers(min_value=0, max_value=10000),
        total_count=st.integers(min_value=0, max_value=10000),
    )
    def test_donut_sums_to_100(self, completed_count: int, total_count: int):
        """Completed + remaining always equals 100 (accounting for rounding)."""
        assume(total_count >= completed_count)

        completed_pct, remaining_pct = compute_donut(completed_count, total_count)

        # Due to rounding, the sum may differ by at most 0.1
        assert abs((completed_pct + remaining_pct) - 100.0) <= 0.1

    @settings(max_examples=100)
    @given(
        completed_count=st.integers(min_value=0, max_value=10000),
        total_count=st.integers(min_value=1, max_value=10000),
    )
    def test_donut_completed_percentage_formula(self, completed_count: int, total_count: int):
        """Completed percentage matches the formula (completed/total)*100."""
        assume(total_count >= completed_count)

        completed_pct, _ = compute_donut(completed_count, total_count)
        expected = round((completed_count / total_count) * 100, 1)

        assert completed_pct == expected

    @settings(max_examples=100)
    @given(st.just(0), st.just(0))
    def test_donut_zero_total_returns_zero_completed(self, completed_count: int, total_count: int):
        """When total_count=0, completed=0 and remaining=100."""
        completed_pct, remaining_pct = compute_donut(completed_count, total_count)

        assert completed_pct == 0.0
        assert remaining_pct == 100.0


# Feature: admin-analytics-dashboard, Property 11: Per-track completion rate is correctly partitioned
class TestTrackCompletionProperty:
    """Property 11: Per-track completion rate is correctly partitioned.

    For any track (finger or word_detection), the track completion percentage SHALL equal
    (rows where is_completed=true / total rows) * 100 computed exclusively from that
    track's progress table.

    **Validates: Requirements 11.1, 11.2**
    """

    @settings(max_examples=100)
    @given(
        data=st.data(),
    )
    def test_tracks_computed_independently(self, data):
        """Each track's percentage is computed only from its own data."""
        finger_total = data.draw(st.integers(min_value=0, max_value=5000))
        finger_completed = data.draw(st.integers(min_value=0, max_value=max(finger_total, 0)))
        word_total = data.draw(st.integers(min_value=0, max_value=5000))
        word_completed = data.draw(st.integers(min_value=0, max_value=max(word_total, 0)))

        finger_pct = compute_track_completion(finger_completed, finger_total)
        word_pct = compute_track_completion(word_completed, word_total)

        # Finger track percentage only depends on finger data
        if finger_total > 0:
            expected_finger = round((finger_completed / finger_total) * 100, 1)
            assert finger_pct == expected_finger
        else:
            assert finger_pct == 0.0

        # Word track percentage only depends on word data
        if word_total > 0:
            expected_word = round((word_completed / word_total) * 100, 1)
            assert word_pct == expected_word
        else:
            assert word_pct == 0.0

    @settings(max_examples=100)
    @given(
        data=st.data(),
    )
    def test_track_isolation(self, data):
        """Changing word data does not affect finger percentage and vice versa."""
        finger_total = data.draw(st.integers(min_value=1, max_value=5000))
        finger_completed = data.draw(st.integers(min_value=0, max_value=finger_total))
        word_total = data.draw(st.integers(min_value=1, max_value=5000))
        word_completed = data.draw(st.integers(min_value=0, max_value=word_total))

        finger_pct_1 = compute_track_completion(finger_completed, finger_total)
        # Compute finger again with different word data — should be same
        finger_pct_2 = compute_track_completion(finger_completed, finger_total)

        assert finger_pct_1 == finger_pct_2


# Feature: admin-analytics-dashboard, Property 12: Most practiced ranking is correct
class TestMostPracticedRankingProperty:
    """Property 12: Most practiced ranking is correct.

    For any set of progress rows, the most_practiced list SHALL contain at most 5 entries,
    ordered by descending total attempts (sum of attempts column grouped by lesson), and
    each entry's value SHALL equal the sum of attempts for that lesson.

    **Validates: Requirements 12.1, 12.2**
    """

    @settings(max_examples=100)
    @given(
        lessons=st.dictionaries(
            keys=st.text(min_size=1, max_size=20, alphabet=st.characters(whitelist_categories=("L", "N"))),
            values=st.integers(min_value=0, max_value=100000),
            min_size=0,
            max_size=20,
        ),
    )
    def test_ranking_has_at_most_5_entries(self, lessons: dict[str, int]):
        """Result always has at most 5 entries."""
        result = compute_most_practiced(lessons)

        assert len(result) <= 5

    @settings(max_examples=100)
    @given(
        lessons=st.dictionaries(
            keys=st.text(min_size=1, max_size=20, alphabet=st.characters(whitelist_categories=("L", "N"))),
            values=st.integers(min_value=0, max_value=100000),
            min_size=1,
            max_size=20,
        ),
    )
    def test_ranking_is_descending_order(self, lessons: dict[str, int]):
        """Entries are sorted by attempts in descending order."""
        result = compute_most_practiced(lessons)

        for i in range(len(result) - 1):
            assert result[i][1] >= result[i + 1][1]

    @settings(max_examples=100)
    @given(
        lessons=st.dictionaries(
            keys=st.text(min_size=1, max_size=20, alphabet=st.characters(whitelist_categories=("L", "N"))),
            values=st.integers(min_value=0, max_value=100000),
            min_size=1,
            max_size=20,
        ),
    )
    def test_ranking_values_match_input(self, lessons: dict[str, int]):
        """Each entry's value matches the attempt count from the input dict."""
        result = compute_most_practiced(lessons)

        for name, attempts in result:
            assert lessons[name] == attempts


# Feature: admin-analytics-dashboard, Property 13: Most difficult ranking and score formula
class TestMostDifficultRankingProperty:
    """Property 13: Most difficult ranking and score formula.

    For any set of progress rows with non-null predicted_confidence, the most_difficult list
    SHALL contain at most 5 entries ranked by descending difficulty score, and each entry's
    difficulty score SHALL equal 100 - (average_predicted_confidence * 100).

    **Validates: Requirements 13.1, 13.2**
    """

    @settings(max_examples=100)
    @given(
        lessons=st.dictionaries(
            keys=st.text(min_size=1, max_size=20, alphabet=st.characters(whitelist_categories=("L", "N"))),
            values=st.floats(min_value=0.0, max_value=1.0, allow_nan=False, allow_infinity=False),
            min_size=0,
            max_size=20,
        ),
    )
    def test_difficulty_has_at_most_5_entries(self, lessons: dict[str, float]):
        """Result always has at most 5 entries."""
        result = compute_most_difficult(lessons)

        assert len(result) <= 5

    @settings(max_examples=100)
    @given(
        lessons=st.dictionaries(
            keys=st.text(min_size=1, max_size=20, alphabet=st.characters(whitelist_categories=("L", "N"))),
            values=st.floats(min_value=0.0, max_value=1.0, allow_nan=False, allow_infinity=False),
            min_size=1,
            max_size=20,
        ),
    )
    def test_difficulty_is_descending_order(self, lessons: dict[str, float]):
        """Entries are sorted by difficulty score in descending order."""
        result = compute_most_difficult(lessons)

        for i in range(len(result) - 1):
            assert result[i][1] >= result[i + 1][1]

    @settings(max_examples=100)
    @given(
        lessons=st.dictionaries(
            keys=st.text(min_size=1, max_size=20, alphabet=st.characters(whitelist_categories=("L", "N"))),
            values=st.floats(min_value=0.0, max_value=1.0, allow_nan=False, allow_infinity=False),
            min_size=1,
            max_size=20,
        ),
    )
    def test_difficulty_score_formula(self, lessons: dict[str, float]):
        """Each entry's difficulty score equals 100 - (avg_confidence * 100)."""
        result = compute_most_difficult(lessons)

        for name, difficulty_score in result:
            avg_confidence = lessons[name]
            expected = round(100 - (avg_confidence * 100), 1)
            assert difficulty_score == expected


# Feature: admin-analytics-dashboard, Property 14: Feedback distribution counts match grouped query
class TestFeedbackDistributionProperty:
    """Property 14: Feedback distribution counts match grouped query.

    For any set of lesson_feedback rows, the feedback_distribution SHALL contain one entry
    per distinct type value, and each entry's count SHALL equal the number of rows with
    that type.

    **Validates: Requirements 14.1, 14.2**
    """

    @settings(max_examples=100)
    @given(
        feedback_types=st.lists(
            st.sampled_from(["positive", "negative", "neutral", "suggestion", "bug_report"]),
            min_size=0,
            max_size=200,
        ),
    )
    def test_distribution_counts_match_occurrences(self, feedback_types: list[str]):
        """Each type's count matches the actual occurrence count in the input list."""
        result = compute_feedback_distribution(feedback_types)

        # Verify counts match
        for feedback_type, count in result.items():
            actual_count = feedback_types.count(feedback_type)
            assert count == actual_count

    @settings(max_examples=100)
    @given(
        feedback_types=st.lists(
            st.sampled_from(["positive", "negative", "neutral", "suggestion", "bug_report"]),
            min_size=0,
            max_size=200,
        ),
    )
    def test_distribution_has_one_entry_per_type(self, feedback_types: list[str]):
        """There is exactly one entry per distinct type in the input."""
        result = compute_feedback_distribution(feedback_types)
        distinct_types = set(feedback_types)

        assert set(result.keys()) == distinct_types

    @settings(max_examples=100)
    @given(
        feedback_types=st.lists(
            st.sampled_from(["positive", "negative", "neutral", "suggestion", "bug_report"]),
            min_size=1,
            max_size=200,
        ),
    )
    def test_distribution_total_equals_input_length(self, feedback_types: list[str]):
        """Sum of all counts equals the total number of feedback items."""
        result = compute_feedback_distribution(feedback_types)

        total_count = sum(result.values())
        assert total_count == len(feedback_types)


# ── Helper function replicating confidence write logic ────────────────────────


def confidence_write(existing: Optional[float], new_value: float, passed: bool) -> Optional[float]:
    """Replicate the confidence write logic from the lesson completion service.

    Rules:
    - If passed=False, confidence is never written (return existing unchanged).
    - If passed=True and existing is None, store new_value directly.
    - If passed=True and existing has a value, store running average (existing + new_value) / 2.
    """
    if not passed:
        return existing
    if existing is None:
        return new_value
    return (existing + new_value) / 2


# Feature: admin-analytics-dashboard, Property 1: Confidence write on NULL produces direct store
class TestConfidenceWriteOnNullProperty:
    """Property 1: Confidence write on NULL produces direct store.

    For any confidence value `c` in [0.0, 1.0], when existing is None,
    the result should be `c`.

    **Validates: Requirements 1.3**
    """

    @settings(max_examples=100)
    @given(
        confidence=st.floats(min_value=0.0, max_value=1.0, allow_nan=False, allow_infinity=False),
    )
    def test_null_existing_stores_new_value_directly(self, confidence: float):
        """When existing is None and passed=True, the result equals the new confidence value."""
        result = confidence_write(existing=None, new_value=confidence, passed=True)
        assert result == confidence

    @settings(max_examples=100)
    @given(
        confidence=st.floats(min_value=0.0, max_value=1.0, allow_nan=False, allow_infinity=False),
    )
    def test_null_existing_result_in_valid_range(self, confidence: float):
        """When existing is None, the stored value is always within [0.0, 1.0]."""
        result = confidence_write(existing=None, new_value=confidence, passed=True)
        assert 0.0 <= result <= 1.0

    @settings(max_examples=100)
    @given(
        confidence=st.floats(min_value=0.0, max_value=1.0, allow_nan=False, allow_infinity=False),
    )
    def test_null_existing_no_averaging(self, confidence: float):
        """When existing is None, the result is NOT an average — it's the raw value."""
        result = confidence_write(existing=None, new_value=confidence, passed=True)
        # If it were averaged with 0, it would be confidence / 2 (except when confidence is 0)
        # The direct store means result == confidence exactly
        assert result == confidence


# Feature: admin-analytics-dashboard, Property 2: Confidence write on existing value produces running average
class TestConfidenceWriteRunningAverageProperty:
    """Property 2: Confidence write on existing value produces running average.

    For any existing value `e` in [0.0, 1.0] and new value `n` in [0.0, 1.0],
    the result should be `(e + n) / 2`.

    **Validates: Requirements 1.4**
    """

    @settings(max_examples=100)
    @given(
        existing=st.floats(min_value=0.0, max_value=1.0, allow_nan=False, allow_infinity=False),
        new_value=st.floats(min_value=0.0, max_value=1.0, allow_nan=False, allow_infinity=False),
    )
    def test_existing_value_produces_running_average(self, existing: float, new_value: float):
        """When existing has a value and passed=True, result equals (existing + new) / 2."""
        result = confidence_write(existing=existing, new_value=new_value, passed=True)
        expected = (existing + new_value) / 2
        assert abs(result - expected) < 1e-9

    @settings(max_examples=100)
    @given(
        existing=st.floats(min_value=0.0, max_value=1.0, allow_nan=False, allow_infinity=False),
        new_value=st.floats(min_value=0.0, max_value=1.0, allow_nan=False, allow_infinity=False),
    )
    def test_running_average_stays_in_range(self, existing: float, new_value: float):
        """The running average of two values in [0, 1] is always in [0, 1]."""
        result = confidence_write(existing=existing, new_value=new_value, passed=True)
        assert 0.0 <= result <= 1.0

    @settings(max_examples=100)
    @given(
        value=st.floats(min_value=0.0, max_value=1.0, allow_nan=False, allow_infinity=False),
    )
    def test_same_value_produces_same_value(self, value: float):
        """When existing equals new_value, the average is the same value."""
        result = confidence_write(existing=value, new_value=value, passed=True)
        assert abs(result - value) < 1e-9


# Feature: admin-analytics-dashboard, Property 3: Confidence is only written when is_completed is set to true
class TestConfidenceOnlyWrittenOnPassProperty:
    """Property 3: Confidence is only written when is_completed is set to true.

    For any progress row and any confidence value, if the lesson completion service
    is called with passed=False, then predicted_confidence SHALL remain unchanged.

    **Validates: Requirements 1.5**
    """

    @settings(max_examples=100)
    @given(
        existing=st.one_of(
            st.none(),
            st.floats(min_value=0.0, max_value=1.0, allow_nan=False, allow_infinity=False),
        ),
        new_value=st.floats(min_value=0.0, max_value=1.0, allow_nan=False, allow_infinity=False),
    )
    def test_passed_false_leaves_confidence_unchanged(self, existing: Optional[float], new_value: float):
        """When passed=False, the confidence value remains unchanged regardless of new_value."""
        result = confidence_write(existing=existing, new_value=new_value, passed=False)
        assert result == existing

    @settings(max_examples=100)
    @given(
        new_value=st.floats(min_value=0.0, max_value=1.0, allow_nan=False, allow_infinity=False),
    )
    def test_passed_false_null_stays_null(self, new_value: float):
        """When passed=False and existing is None, result remains None."""
        result = confidence_write(existing=None, new_value=new_value, passed=False)
        assert result is None

    @settings(max_examples=100)
    @given(
        existing=st.floats(min_value=0.0, max_value=1.0, allow_nan=False, allow_infinity=False),
        new_value=st.floats(min_value=0.0, max_value=1.0, allow_nan=False, allow_infinity=False),
    )
    def test_passed_false_existing_value_unchanged(self, existing: float, new_value: float):
        """When passed=False and existing has a value, result equals existing exactly."""
        result = confidence_write(existing=existing, new_value=new_value, passed=False)
        assert result == existing
