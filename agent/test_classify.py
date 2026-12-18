"""Annex 1 boundaries for classify(). No database."""
from agent import classify


def test_ok_below_alert():
    assert classify("A", 1999, 0) == "OK"
    assert classify("A", 100, 28) == "OK"


def test_alert_at_and_above_alert_limit():
    assert classify("A", 2000, 0) == "ALERT"
    assert classify("A", 3519, 28) == "ALERT"


def test_action_at_half_micron_limit():
    assert classify("A", 3520, 0) == "ACTION"
    assert classify("A", 4180, 12) == "ACTION"


def test_action_at_five_micron_limit():
    assert classify("A", 100, 29) == "ACTION"


def test_grade_b_and_c_boundaries():
    assert classify("B", 199_999, 2_929) == "OK"
    assert classify("B", 200_000, 0) == "ALERT"
    assert classify("B", 352_000, 0) == "ACTION"
    assert classify("B", 0, 2_930) == "ACTION"
    assert classify("C", 1_999_999, 29_299) == "OK"
    assert classify("C", 2_000_000, 0) == "ALERT"
    assert classify("C", 3_520_000, 0) == "ACTION"
