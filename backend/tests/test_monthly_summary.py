"""FIN-264: отчёт «Итоги месяца»."""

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

import monthly_summary  # noqa: E402
from monthly_summary import (  # noqa: E402
    build_monthly_summary,
    build_monthly_summary_status,
    mark_month_viewed,
)

MOSCOW = ZoneInfo("Europe/Moscow")
TODAY = date(2026, 12, 24)


class _Query:
    def __init__(self, rows):
        self._rows = rows

    def join(self, *args, **kwargs):
        return self

    def filter(self, *args, **kwargs):
        return self

    def order_by(self, *args, **kwargs):
        return self

    def all(self):
        return list(self._rows)


class _FakeDb:
    def __init__(self, *, categories, transactions, goals, snapshots=None, fx=None):
        self.categories = categories
        self.transactions = transactions
        self.goals = goals
        self.snapshots = snapshots or []
        self.fx = fx or []
        self.added = []
        self.committed = False

    def query(self, *columns):
        first = columns[0]
        table = getattr(getattr(first, "table", None), "name", None)
        if table is None and isinstance(first, type):
            table = getattr(first, "__tablename__", None)
        if table == "categories":
            return _Query(self.categories)
        if table == "transactions":
            return _Query(self.transactions)
        if table == "fx_rates":
            return _Query(self.fx)
        if table in ("goals", "limits"):
            return _Query(self.goals)
        if table == "plan_snapshots":
            return _Query(self.snapshots)
        return _Query([])

    def add(self, obj):
        self.added.append(obj)

    def commit(self):
        self.committed = True

    def refresh(self, obj):
        pass


def _cat_row(cid: int, name: str, parent_id: int | None, scope: str = "EXPENSE"):
    return SimpleNamespace(id=cid, name=name, parent_id=parent_id, scope=scope)


def _tx(
    tx_id: int,
    direction: str,
    amount: int,
    on_date: date,
    *,
    category_id: int | None = None,
    comment: str | None = None,
    item_id: int = 1,
    item_name: str = "Основной счёт",
    currency_code: str = "RUB",
):
    tx = SimpleNamespace(
        id=tx_id,
        direction=direction,
        transaction_type="ACTUAL",
        deleted_at=None,
        is_split_parent=False,
        primary_item_id=item_id,
        amount_primary_minor=amount,
        transaction_date=datetime(on_date.year, on_date.month, on_date.day, 12, 0),
        timezone="Europe/Moscow",
        category_id=category_id,
        comment=comment,
    )
    return (tx, currency_code, item_name)


class _CapitalReport:
    def __init__(self, opening: int, closing: int):
        self.opening_rub_cents = opening
        self.closing_rub_cents = closing
        self.change_rub_cents = closing - opening
        self.opening_assets_rub_cents = max(opening, 0)
        self.opening_liabilities_rub_cents = max(-opening, 0)
        self.closing_assets_rub_cents = max(closing, 0)
        self.closing_liabilities_rub_cents = max(-closing, 0)
        self.unvalued_items = []
        self.factors = [SimpleNamespace(amount_rub_cents=self.change_rub_cents)]


def _base_categories():
    return [
        _cat_row(1, "Доходы", None, "INCOME"),
        _cat_row(2, "Зарплата", 1, "INCOME"),
        _cat_row(3, "Расходы", None, "EXPENSE"),
        _cat_row(4, "Еда", 3, "EXPENSE"),
        _cat_row(5, "Кафе", 4, "EXPENSE"),
        _cat_row(6, "Транспорт", 3, "EXPENSE"),
    ]


def _build(db, month, today=TODAY, reports=None):
    reports = reports or [
        _CapitalReport(1_000_000_00, 1_055_000_00),
        _CapitalReport(900_000_00, 950_000_00),
    ]
    user = SimpleNamespace(
        id=1,
        timezone="Europe/Moscow",
        timezone_auto=False,
        accounting_start_date=date(2025, 1, 1),
        monthly_summary_last_viewed_month=None,
    )
    with patch.object(
        monthly_summary,
        "build_capital_change_factors",
        side_effect=reports,
    ):
        return build_monthly_summary(
            db,
            user,
            month,
            cost_history_fn=lambda *a, **k: [],
            fx_rate_fn=lambda *a, **k: 1.0,
            today=today,
        )


class MonthlySummaryTest(unittest.TestCase):
    def test_closed_month_compares_with_previous_full_month(self):
        categories = _base_categories()
        transactions = [
            # Ноябрь
            _tx(1, "INCOME", 10_000_000, date(2026, 11, 5), category_id=2),
            _tx(2, "EXPENSE", 4_000_000, date(2026, 11, 7), category_id=4, comment="Продукты"),
            _tx(3, "EXPENSE", 500_000, date(2026, 11, 8), category_id=5),
            # Октябрь
            _tx(4, "INCOME", 8_000_000, date(2026, 10, 5), category_id=2),
            _tx(5, "EXPENSE", 3_000_000, date(2026, 10, 7), category_id=4),
        ]
        goal = SimpleNamespace(
            id=10,
            name="Еда",
            period="MONTHLY",
            category_id=4,
            amount_rub=4_200_000,
            created_at=datetime(2025, 1, 1, 0, 0),
            deleted_at=None,
        )
        db = _FakeDb(categories=categories, transactions=transactions, goals=[goal])

        report = _build(db, "2026-11")

        self.assertEqual(report.start_date, date(2026, 11, 1))
        self.assertEqual(report.end_date, date(2026, 11, 30))
        self.assertEqual(report.comparison_start_date, date(2026, 10, 1))
        self.assertEqual(report.comparison_end_date, date(2026, 10, 31))
        self.assertFalse(report.comparison_is_partial)
        self.assertFalse(report.is_current)

        self.assertEqual(report.income_rub_cents, 10_000_000)
        self.assertEqual(report.expense_rub_cents, 4_500_000)
        self.assertEqual(report.savings_rub_cents, 5_500_000)
        self.assertEqual(report.savings_rate_percent, 55.0)
        self.assertEqual(report.previous_income_rub_cents, 8_000_000)
        self.assertEqual(report.previous_expense_rub_cents, 3_000_000)
        self.assertEqual(report.income_delta_rub_cents, 2_000_000)
        self.assertEqual(report.expense_delta_rub_cents, 1_500_000)

        self.assertEqual(report.net_worth_opening_rub_cents, 1_000_000_00)
        self.assertEqual(report.net_worth_closing_rub_cents, 1_055_000_00)
        self.assertEqual(report.net_worth_change_rub_cents, 5_500_000)
        self.assertEqual(report.previous_net_worth_change_rub_cents, 5_000_000)

        self.assertEqual(len(report.category_changes), 2)
        top = report.category_changes[0]
        self.assertEqual(top.category_name, "Доходы")
        self.assertEqual(top.direction, "INCOME")
        self.assertEqual(top.delta_rub_cents, 2_000_000)
        expense_change = next(
            item for item in report.category_changes if item.direction == "EXPENSE"
        )
        self.assertEqual(expense_change.category_id, 3)
        self.assertEqual(expense_change.current_rub_cents, 4_500_000)
        self.assertEqual(expense_change.previous_rub_cents, 3_000_000)
        self.assertEqual(expense_change.delta_rub_cents, 1_500_000)

        self.assertIsNotNone(report.largest_purchase)
        self.assertEqual(report.largest_purchase.transaction_id, 2)
        self.assertEqual(report.largest_purchase.amount_rub_cents, 4_000_000)
        self.assertEqual(report.largest_purchase.comment, "Продукты")

        self.assertEqual(len(report.budgets), 1)
        budget = report.budgets[0]
        self.assertEqual(budget.plan_rub_cents, 4_200_000)
        self.assertEqual(budget.fact_rub_cents, 4_500_000)
        self.assertEqual(budget.overrun_rub_cents, 300_000)
        self.assertTrue(budget.is_overrun)
        self.assertEqual(report.budgets_overrun_count, 1)
        self.assertEqual(report.budgets_overrun_total_rub_cents, 300_000)

        self.assertTrue(report.has_data)
        text = " ".join(report.summary_lines)
        self.assertIn("Накопления", text)
        self.assertIn("55% доходов", text)
        self.assertIn("превышение в 1 из 1", text)

    def test_current_month_uses_same_days_of_previous_month(self):
        categories = _base_categories()
        transactions = [
            # Декабрь: только расходы, дохода нет — процент накоплений не считаем.
            _tx(1, "EXPENSE", 1_000_000, date(2026, 12, 10), category_id=4),
            # Ноябрь: в сравнение попадают 1–24 ноября, а 25 ноября — нет.
            _tx(2, "INCOME", 5_000_000, date(2026, 11, 1), category_id=2),
            _tx(3, "EXPENSE", 500_000, date(2026, 11, 24), category_id=4),
            _tx(4, "EXPENSE", 9_000_000, date(2026, 11, 25), category_id=4),
        ]
        db = _FakeDb(categories=categories, transactions=transactions, goals=[])

        report = _build(db, "2026-12", today=TODAY)

        self.assertTrue(report.is_current)
        self.assertEqual(report.start_date, date(2026, 12, 1))
        self.assertEqual(report.end_date, date(2026, 12, 24))
        self.assertEqual(report.comparison_start_date, date(2026, 11, 1))
        self.assertEqual(report.comparison_end_date, date(2026, 11, 24))
        self.assertTrue(report.comparison_is_partial)
        self.assertEqual(report.income_rub_cents, 0)
        self.assertEqual(report.expense_rub_cents, 1_000_000)
        self.assertEqual(report.savings_rub_cents, -1_000_000)
        self.assertIsNone(report.savings_rate_percent)
        self.assertEqual(report.previous_income_rub_cents, 5_000_000)
        self.assertEqual(report.previous_expense_rub_cents, 500_000)
        self.assertEqual(report.previous_savings_rate_percent, 90.0)
        text = " ".join(report.summary_lines)
        self.assertIn("доля в доходах не рассчитывается", text)

    def test_month_without_data_has_empty_state_and_zero_savings_rate(self):
        db = _FakeDb(categories=_base_categories(), transactions=[], goals=[])
        report = _build(
            db,
            "2026-10",
            reports=[_CapitalReport(0, 0), _CapitalReport(0, 0)],
        )

        self.assertFalse(report.has_data)
        self.assertEqual(report.income_rub_cents, 0)
        self.assertEqual(report.expense_rub_cents, 0)
        self.assertIsNone(report.savings_rate_percent)
        self.assertIsNone(report.largest_purchase)
        self.assertEqual(report.category_changes, [])
        self.assertEqual(report.budgets, [])
        self.assertEqual(len(report.summary_lines), 1)
        self.assertIn("нет данных", report.summary_lines[0])

    def test_future_month_is_rejected(self):
        db = _FakeDb(categories=_base_categories(), transactions=[], goals=[])
        with self.assertRaises(ValueError):
            _build(db, "2027-01", today=TODAY)


class MonthlySummaryStatusTest(unittest.TestCase):
    def _user(self, **kwargs):
        base = dict(
            accounting_start_date=date(2026, 1, 1),
            monthly_summary_last_viewed_month=None,
        )
        base.update(kwargs)
        return SimpleNamespace(**base)

    def test_widget_shows_for_previous_month_until_viewed(self):
        user = self._user()
        status = build_monthly_summary_status(user, TODAY)
        self.assertEqual(status.target_month, "2026-11")
        self.assertTrue(status.show_widget)
        self.assertEqual(status.months[0].month, "2026-11")

        self.assertTrue(mark_month_viewed(user, "2026-11", TODAY))
        status_after = build_monthly_summary_status(user, TODAY)
        self.assertFalse(status_after.show_widget)
        self.assertEqual(status_after.viewed_through_month, "2026-11")

        # В следующем месяце показываем итоги декабря, несмотря на просмотр ноября.
        next_month = build_monthly_summary_status(user, date(2027, 1, 1))
        self.assertEqual(next_month.target_month, "2026-12")
        self.assertTrue(next_month.show_widget)

    def test_viewing_older_month_does_not_hide_latest_widget(self):
        user = self._user()
        self.assertTrue(mark_month_viewed(user, "2026-10", TODAY))
        status = build_monthly_summary_status(user, TODAY)
        self.assertTrue(status.show_widget)
        # Повторный просмотр более старого месяца не откатывает просмотр вперёд.
        mark_month_viewed(user, "2026-11", TODAY)
        self.assertFalse(mark_month_viewed(user, "2026-10", TODAY))
        self.assertEqual(user.monthly_summary_last_viewed_month, "2026-11")

    def test_current_month_view_is_ignored_for_widget(self):
        user = self._user()
        self.assertFalse(mark_month_viewed(user, "2026-12", TODAY))
        self.assertIsNone(user.monthly_summary_last_viewed_month)

    def test_widget_hidden_when_no_accounting_period_in_target_month(self):
        user = self._user(accounting_start_date=date(2026, 12, 24))
        status = build_monthly_summary_status(user, TODAY)
        self.assertFalse(status.show_widget)


if __name__ == "__main__":
    unittest.main()
