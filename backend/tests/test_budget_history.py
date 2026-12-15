from datetime import date

from budget_history import plan_amount_for_period, ranges_since_creation


def test_monthly_ranges_include_creation_month_and_current():
    ranges = ranges_since_creation(
        "MONTHLY",
        created=date(2026, 10, 18),
        until=date(2026, 12, 16),
    )
    assert ranges == [
        (date(2026, 12, 1), date(2026, 12, 31)),
        (date(2026, 11, 1), date(2026, 11, 30)),
        (date(2026, 10, 1), date(2026, 10, 31)),
    ]


def test_weekly_range_includes_partial_creation_week():
    ranges = ranges_since_creation(
        "WEEKLY",
        created=date(2026, 12, 10),  # четверг
        until=date(2026, 12, 16),
    )
    assert ranges == [
        (date(2026, 12, 14), date(2026, 12, 20)),
        (date(2026, 12, 7), date(2026, 12, 13)),
    ]


def test_weekly_stops_before_creation():
    ranges = ranges_since_creation(
        "WEEKLY",
        created=date(2026, 12, 10),
        until=date(2026, 12, 16),
    )
    assert all(end >= date(2026, 12, 10) for _start, end in ranges)


def test_yearly_ranges_from_creation_year():
    ranges = ranges_since_creation(
        "YEARLY",
        created=date(2024, 6, 1),
        until=date(2026, 1, 2),
    )
    assert ranges == [
        (date(2026, 1, 1), date(2026, 12, 31)),
        (date(2025, 1, 1), date(2025, 12, 31)),
        (date(2024, 1, 1), date(2024, 12, 31)),
    ]


def test_custom_period_is_a_single_range():
    ranges = ranges_since_creation(
        "CUSTOM",
        created=date(2026, 1, 1),
        until=date(2026, 12, 16),
        custom_start=date(2026, 3, 1),
        custom_end=date(2026, 3, 31),
    )
    assert ranges == [(date(2026, 3, 1), date(2026, 3, 31))]


def test_plan_uses_snapshot_before_period_end():
    timeline = [
        (date(2026, 1, 5), 10_000),
        (date(2026, 6, 2), 20_000),
    ]
    today = date(2026, 12, 16)
    may = plan_amount_for_period(
        timeline,
        date(2026, 5, 1),
        date(2026, 5, 31),
        today,
        current_amount=20_000,
    )
    june = plan_amount_for_period(
        timeline,
        date(2026, 6, 1),
        date(2026, 6, 30),
        today,
        current_amount=20_000,
    )
    assert may == 10_000
    assert june == 20_000


def test_current_period_uses_live_amount():
    timeline = [(date(2026, 1, 5), 10_000)]
    amount = plan_amount_for_period(
        timeline,
        date(2026, 12, 1),
        date(2026, 12, 31),
        date(2026, 12, 16),
        current_amount=25_000,
    )
    assert amount == 25_000


def test_period_before_first_snapshot_uses_earliest_known_plan():
    timeline = [(date(2026, 6, 2), 20_000)]
    amount = plan_amount_for_period(
        timeline,
        date(2026, 3, 1),
        date(2026, 3, 31),
        date(2026, 12, 16),
        current_amount=99_000,
    )
    assert amount == 20_000
