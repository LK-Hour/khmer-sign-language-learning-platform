"""Tests for src.ml.label_match_filter."""

from src.ml.label_match_filter import filter_by_label_match, normalize_label_for_match


def test_normalize_label_for_match_handles_none_action_variants():
    assert normalize_label_for_match("No_Action") == "No Action"
    assert normalize_label_for_match("no action") == "No Action"
    assert normalize_label_for_match(None) is None
    assert normalize_label_for_match("  ") is None


def test_filter_by_label_match_exact_match():
    result = filter_by_label_match("អ", "អ")
    assert result.label_matches is True
    assert result.predicted_label == "អ"
    assert result.target_label == "អ"


def test_filter_by_label_match_no_match():
    result = filter_by_label_match("អ", "ក")
    assert result.label_matches is False


def test_filter_by_label_match_none_inputs_never_match():
    assert filter_by_label_match(None, "អ").label_matches is False
    assert filter_by_label_match("អ", None).label_matches is False
    assert filter_by_label_match(None, None).label_matches is False


def test_filter_by_label_match_alias_letter_matches_canonical_prediction():
    """ឣ (id=114) has the same hand shape as អ (id=56); the model can only
    ever predict "អ", so a lesson targeting ឣ must still accept it."""
    result = filter_by_label_match(predicted_label="អ", target_label="ឣ")

    assert result.label_matches is True
    # The displayed target label stays the letter the lesson actually asked
    # for, not the canonical alias used internally for comparison.
    assert result.target_label == "ឣ"
    assert result.predicted_label == "អ"


def test_filter_by_label_match_alias_does_not_match_unrelated_letter():
    result = filter_by_label_match(predicted_label="ក", target_label="ឣ")

    assert result.label_matches is False
    assert result.target_label == "ឣ"
