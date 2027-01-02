"""FIN-270: бейдж актуализации только для активов, которым пора обновить данные."""

from __future__ import annotations

import unittest
from datetime import date, datetime, timezone
from types import SimpleNamespace

from actualization import item_actualization_due, item_actualization_state

MOSCOW = "Europe/Moscow"


def make_item(**overrides):
    values = {
        "archived_at": None,
        "closed_at": None,
        "type_code": "bank_account",
        "card_account_id": None,
        "actualization_frequency": "MONTHLY",
        "last_actualized_at": datetime(2026, 1, 15, 12, 0, tzinfo=timezone.utc),
    }
    values.update(overrides)
    return SimpleNamespace(**values)


class ActualizationDueTest(unittest.TestCase):
    def test_monthly_due_on_boundary_and_overdue_after(self):
        item = make_item()
        self.assertEqual(
            item_actualization_state(item, MOSCOW, date(2026, 2, 14)),
            (False, False),
        )
        self.assertEqual(
            item_actualization_state(item, MOSCOW, date(2026, 2, 15)),
            (True, False),
        )
        self.assertEqual(
            item_actualization_state(item, MOSCOW, date(2026, 2, 16)),
            (True, True),
        )

    def test_frequency_never_is_not_due(self):
        item = make_item(actualization_frequency="NEVER")
        self.assertFalse(
            item_actualization_due(item, MOSCOW, date(2027, 1, 1))
        )

    def test_daily_and_weekly_frequencies(self):
        daily = make_item(
            actualization_frequency="DAILY",
            last_actualized_at=datetime(2026, 1, 15, 12, 0, tzinfo=timezone.utc),
        )
        self.assertFalse(item_actualization_due(daily, MOSCOW, date(2026, 1, 15)))
        self.assertTrue(item_actualization_due(daily, MOSCOW, date(2026, 1, 16)))

        weekly = make_item(
            actualization_frequency="WEEKLY",
            last_actualized_at=datetime(2026, 1, 15, 12, 0, tzinfo=timezone.utc),
        )
        self.assertFalse(item_actualization_due(weekly, MOSCOW, date(2026, 1, 21)))
        self.assertTrue(item_actualization_due(weekly, MOSCOW, date(2026, 1, 22)))

    def test_excluded_items_are_not_due(self):
        today = date(2027, 1, 1)
        self.assertFalse(
            item_actualization_due(make_item(archived_at=datetime(2026, 1, 1)), MOSCOW, today)
        )
        self.assertFalse(
            item_actualization_due(make_item(closed_at=datetime(2026, 1, 1)), MOSCOW, today)
        )
        self.assertFalse(
            item_actualization_due(
                make_item(type_code="counterparty_settlements"), MOSCOW, today
            )
        )
        self.assertFalse(
            item_actualization_due(make_item(card_account_id=10), MOSCOW, today)
        )

    def test_due_date_uses_user_timezone_day(self):
        # 31 января 23:30 UTC — в Москве уже 1 февраля, значит месячный срок до 1 марта.
        item = make_item(
            last_actualized_at=datetime(2026, 1, 31, 23, 30, tzinfo=timezone.utc),
        )
        self.assertFalse(item_actualization_due(item, MOSCOW, date(2026, 2, 28)))
        self.assertTrue(item_actualization_due(item, MOSCOW, date(2026, 3, 1)))


if __name__ == "__main__":
    unittest.main()
