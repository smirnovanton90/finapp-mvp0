"""FIN-264: уведомление «Посмотрите ваши итоги месяца» 1-го числа."""

from __future__ import annotations

import sys
import unittest
from datetime import date, datetime
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import monthly_summary_reminders as reminders  # noqa: E402

MOSCOW = ZoneInfo("Europe/Moscow")


class _FakeDb:
    def __init__(self):
        self.added = []
        self.commits = 0

    def add(self, obj):
        self.added.append(obj)

    def commit(self):
        self.commits += 1


def _user(**kwargs):
    base = dict(
        id=1,
        timezone="Europe/Moscow",
        accounting_start_date=date(2025, 1, 1),
        monthly_summary_reminders_enabled=True,
        monthly_summary_reminder_sent_on=None,
    )
    base.update(kwargs)
    return SimpleNamespace(**base)


class MonthlySummaryReminderTest(unittest.TestCase):
    def test_sends_on_first_day_for_previous_month_with_report_deep_link(self):
        db = _FakeDb()
        user = _user()
        now = datetime(2027, 1, 1, 9, 0, tzinfo=MOSCOW)
        with patch.object(reminders, "deliver_user_reminder") as deliver:
            result = reminders.send_monthly_summary_reminder(db, user, now)

        self.assertTrue(result)
        self.assertEqual(user.monthly_summary_reminder_sent_on, date(2027, 1, 1))
        self.assertEqual(db.commits, 1)
        deliver.assert_called_once()
        kwargs = deliver.call_args.kwargs
        self.assertEqual(
            kwargs["push_text"], "Посмотрите ваши итоги месяца"
        )
        self.assertEqual(
            kwargs["chat_content"], "Посмотрите ваши итоги месяца"
        )
        self.assertEqual(
            kwargs["push_url"], "/reports/monthly-summary?month=2026-12"
        )
        self.assertEqual(
            kwargs["fallback_url"], "/reports/monthly-summary?month=2026-12"
        )

    def test_does_not_send_on_other_days(self):
        db = _FakeDb()
        user = _user()
        now = datetime(2027, 1, 2, 9, 0, tzinfo=MOSCOW)
        with patch.object(reminders, "deliver_user_reminder") as deliver:
            self.assertFalse(reminders.send_monthly_summary_reminder(db, user, now))
        deliver.assert_not_called()
        self.assertIsNone(user.monthly_summary_reminder_sent_on)

    def test_deduplicates_same_day_and_respects_toggle(self):
        db = _FakeDb()
        now = datetime(2027, 1, 1, 9, 0, tzinfo=MOSCOW)
        user = _user(monthly_summary_reminder_sent_on=date(2027, 1, 1))
        disabled = _user(monthly_summary_reminders_enabled=False)
        with patch.object(reminders, "deliver_user_reminder") as deliver:
            self.assertFalse(reminders.send_monthly_summary_reminder(db, user, now))
            self.assertFalse(
                reminders.send_monthly_summary_reminder(db, disabled, now)
            )
        deliver.assert_not_called()

    def test_skips_when_previous_month_before_accounting_start(self):
        db = _FakeDb()
        user = _user(accounting_start_date=date(2027, 1, 1))
        now = datetime(2027, 1, 1, 9, 0, tzinfo=MOSCOW)
        with patch.object(reminders, "deliver_user_reminder") as deliver:
            self.assertFalse(reminders.send_monthly_summary_reminder(db, user, now))
        deliver.assert_not_called()


if __name__ == "__main__":
    unittest.main()
