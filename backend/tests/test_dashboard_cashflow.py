"""FIN-242: просроченные открытые планы в прогнозе доходов и расходов."""

from __future__ import annotations

import unittest
from datetime import date, datetime
from types import SimpleNamespace
from unittest.mock import patch
from zoneinfo import ZoneInfo

from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

import main
from cashflow_forecast import classify_open_plan_for_period

MOSCOW = ZoneInfo("Europe/Moscow")
USER = SimpleNamespace(id=1, timezone="Europe/Moscow", timezone_auto=False)


def _schema(conn) -> None:
    conn.exec_driver_sql("CREATE TABLE categories (id INTEGER PRIMARY KEY, parent_id INTEGER, name TEXT)")
    conn.exec_driver_sql("CREATE TABLE items (id INTEGER PRIMARY KEY, currency_code TEXT)")
    conn.exec_driver_sql(
        "CREATE TABLE fx_rates (rate_date DATE, char_code TEXT, rate FLOAT, nominal INTEGER, value FLOAT)"
    )
    conn.exec_driver_sql(
        """CREATE TABLE transactions (
            id INTEGER PRIMARY KEY,
            user_id INTEGER,
            deleted_at DATETIME,
            is_split_parent BOOLEAN DEFAULT 0,
            direction TEXT,
            transaction_type TEXT,
            status TEXT,
            transaction_date DATETIME,
            timezone TEXT,
            amount_rub INTEGER,
            primary_item_id INTEGER,
            category_id INTEGER
        )"""
    )
    conn.exec_driver_sql("INSERT INTO categories (id, parent_id, name) VALUES (1, NULL, 'Жильё'), (2, NULL, 'Зарплата')")
    conn.exec_driver_sql("INSERT INTO items (id, currency_code) VALUES (1, 'RUB'), (2, 'USD')")


def _add_tx(
    conn,
    tx_id: int,
    *,
    direction: str,
    tx_type: str,
    status: str,
    when: str,
    amount: int,
    category_id: int | None = 1,
    tx_timezone: str = "Europe/Moscow",
    item_id: int = 1,
    deleted: bool = False,
) -> None:
    conn.execute(
        text(
            """INSERT INTO transactions
               (id, user_id, deleted_at, is_split_parent, direction, transaction_type, status,
                transaction_date, timezone, amount_rub, primary_item_id, category_id)
               VALUES (:id, 1, :deleted, 0, :direction, :tx_type, :status,
                       :when, :tz, :amount, :item_id, :category_id)"""
        ),
        {
            "id": tx_id,
            "deleted": "2026-01-01 00:00:00" if deleted else None,
            "direction": direction,
            "tx_type": tx_type,
            "status": status,
            "when": when,
            "tz": tx_timezone,
            "amount": amount,
            "item_id": item_id,
            "category_id": category_id,
        },
    )


def _add_rate(conn, day: str, code: str, rate: float) -> None:
    conn.execute(
        text("INSERT INTO fx_rates (rate_date, char_code, rate, nominal, value) VALUES (:d, :c, :r, 1, :r)"),
        {"d": day, "c": code, "r": rate},
    )


class ClassifyOpenPlanTest(unittest.TestCase):
    TODAY = date(2026, 12, 23)

    def _classify(self, local_day: date, start: date, end: date):
        return classify_open_plan_for_period(
            local_day, period_start=start, period_end=end, today=self.TODAY
        )

    def test_previous_month_overdue_counts_in_current_period(self):
        self.assertEqual(self._classify(date(2026, 11, 10), date(2026, 12, 1), date(2026, 12, 31)), "overdue")

    def test_previous_month_overdue_counts_in_future_period(self):
        self.assertEqual(self._classify(date(2026, 11, 10), date(2027, 1, 1), date(2027, 1, 31)), "overdue")

    def test_overdue_does_not_leak_into_past_period(self):
        self.assertIsNone(self._classify(date(2026, 11, 10), date(2026, 11, 1), date(2026, 11, 30)))
        self.assertIsNone(self._classify(date(2026, 11, 10), date(2026, 12, 1), date(2026, 12, 22)))

    def test_in_period_plan_is_planned_not_overdue(self):
        self.assertEqual(self._classify(date(2026, 12, 23), date(2026, 12, 1), date(2026, 12, 31)), "planned")
        self.assertEqual(self._classify(date(2026, 12, 31), date(2026, 12, 1), date(2026, 12, 31)), "planned")

    def test_plan_outside_future_period_is_not_counted(self):
        # Запланировано на завтра (в текущем периоде) — в прогноз следующего месяца не попадает.
        self.assertIsNone(self._classify(date(2026, 12, 24), date(2027, 1, 1), date(2027, 1, 31)))
        # План позже конца периода — не учитывается.
        self.assertIsNone(self._classify(date(2027, 2, 1), date(2027, 1, 1), date(2027, 1, 31)))


class DashboardCashflowTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine("sqlite://")
        with cls.engine.begin() as conn:
            _schema(conn)

    def setUp(self):
        self.db = Session(self.engine)
        self.conn = self.db.connection()
        self.conn.exec_driver_sql("DELETE FROM transactions")
        self.conn.exec_driver_sql("DELETE FROM fx_rates")

    def tearDown(self):
        self.db.close()

    def _call(self, date_from: date, date_to: date, today: date):
        with patch("main.today_in_timezone", return_value=datetime(today.year, today.month, today.day, 12, tzinfo=MOSCOW)):
            return main.dashboard_cashflow(
                date_from=date_from, date_to=date_to, include_months=False, db=self.db, user=USER
            )

    @staticmethod
    def _category(direction, name: str):
        return next(c for c in direction.categories if c.name == name)

    def test_previous_month_overdue_expense_and_income_count_in_current_period(self):
        today = date(2026, 12, 23)
        _add_tx(self.conn, 1, direction="EXPENSE", tx_type="ACTUAL", status="CONFIRMED", when="2026-12-05 10:00:00", amount=10_000)
        # Просрочены с ноября: расход и доход.
        _add_tx(self.conn, 2, direction="EXPENSE", tx_type="PLANNED", status="CONFIRMED", when="2026-11-10 09:00:00", amount=50_000)
        _add_tx(self.conn, 3, direction="INCOME", tx_type="PLANNED", status="UNCONFIRMED", when="2026-11-15 09:00:00", amount=200_000, category_id=2)
        # План на сегодня — ещё не просрочен.
        _add_tx(self.conn, 4, direction="EXPENSE", tx_type="PLANNED", status="CONFIRMED", when="2026-12-23 09:00:00", amount=7_000)
        # Будущий план в периоде.
        _add_tx(self.conn, 5, direction="EXPENSE", tx_type="PLANNED", status="CONFIRMED", when="2026-12-28 09:00:00", amount=3_000)
        # Закрытые и удалённые планы не учитываются.
        _add_tx(self.conn, 6, direction="EXPENSE", tx_type="PLANNED", status="REALIZED", when="2026-11-11 09:00:00", amount=111_000)
        _add_tx(self.conn, 7, direction="EXPENSE", tx_type="PLANNED", status="SKIPPED", when="2026-11-12 09:00:00", amount=222_000)
        _add_tx(self.conn, 8, direction="EXPENSE", tx_type="PLANNED", status="CONFIRMED", when="2026-11-13 09:00:00", amount=333_000, deleted=True)

        out = self._call(date(2026, 12, 1), date(2026, 12, 31), today)

        self.assertEqual(out.expense.total_rub_cents, 10_000)
        self.assertEqual(out.planned_expense_rub_cents, 50_000 + 7_000 + 3_000)
        self.assertEqual(out.overdue_planned_expense_rub_cents, 50_000)
        self.assertEqual(out.projected_expense_rub_cents, 10_000 + 50_000 + 7_000 + 3_000)

        self.assertEqual(out.planned_income_rub_cents, 200_000)
        self.assertEqual(out.overdue_planned_income_rub_cents, 200_000)
        self.assertEqual(out.projected_income_rub_cents, 200_000)

        housing = self._category(out.expense, "Жильё")
        self.assertEqual(housing.rub_cents, 10_000)
        self.assertEqual(housing.planned_rub_cents, 60_000)
        self.assertEqual(housing.overdue_planned_rub_cents, 50_000)
        salary = self._category(out.income, "Зарплата")
        self.assertEqual(salary.rub_cents, 0)
        self.assertEqual(salary.planned_rub_cents, 200_000)
        self.assertEqual(salary.overdue_planned_rub_cents, 200_000)

    def test_previous_month_overdue_counts_once_in_future_period_without_current_month_plans(self):
        today = date(2026, 12, 23)
        _add_tx(self.conn, 1, direction="EXPENSE", tx_type="PLANNED", status="CONFIRMED", when="2026-11-10 09:00:00", amount=50_000)
        # План на завтра — он в текущем периоде, в прогноз января не входит.
        _add_tx(self.conn, 2, direction="EXPENSE", tx_type="PLANNED", status="CONFIRMED", when="2026-12-24 09:00:00", amount=9_000)
        _add_tx(self.conn, 3, direction="EXPENSE", tx_type="PLANNED", status="CONFIRMED", when="2027-01-15 09:00:00", amount=20_000)
        _add_tx(self.conn, 4, direction="EXPENSE", tx_type="PLANNED", status="CONFIRMED", when="2027-02-15 09:00:00", amount=40_000)

        out = self._call(date(2027, 1, 1), date(2027, 1, 31), today)

        self.assertEqual(out.expense.total_rub_cents, 0)
        self.assertEqual(out.planned_expense_rub_cents, 50_000 + 20_000)
        self.assertEqual(out.overdue_planned_expense_rub_cents, 50_000)
        self.assertEqual(out.projected_expense_rub_cents, 70_000)

    def test_past_period_has_no_plans(self):
        today = date(2026, 12, 23)
        _add_tx(self.conn, 1, direction="EXPENSE", tx_type="ACTUAL", status="CONFIRMED", when="2026-11-05 10:00:00", amount=10_000)
        _add_tx(self.conn, 2, direction="EXPENSE", tx_type="PLANNED", status="CONFIRMED", when="2026-11-10 09:00:00", amount=50_000)
        _add_tx(self.conn, 3, direction="INCOME", tx_type="PLANNED", status="CONFIRMED", when="2026-10-31 09:00:00", amount=70_000, category_id=2)

        out = self._call(date(2026, 11, 1), date(2026, 11, 30), today)

        self.assertEqual(out.expense.total_rub_cents, 10_000)
        self.assertEqual(out.planned_expense_rub_cents, 0)
        self.assertEqual(out.overdue_planned_expense_rub_cents, 0)
        self.assertEqual(out.planned_income_rub_cents, 0)
        self.assertEqual(out.overdue_planned_income_rub_cents, 0)
        self.assertEqual(out.projected_expense_rub_cents, 10_000)
        self.assertEqual(out.projected_income_rub_cents, 0)
        # В прошлом периоде у категории только факт.
        self.assertTrue(all(c.planned_rub_cents == 0 for c in out.expense.categories))
        self.assertTrue(all(c.planned_rub_cents == 0 for c in out.income.categories))

    def test_realized_and_skipped_plans_do_not_add_to_projected(self):
        today = date(2026, 12, 23)
        # Ноябрьский план реализован: остаётся только связанный факт (он в ноябре, не в прогнозе декабря).
        _add_tx(self.conn, 1, direction="EXPENSE", tx_type="PLANNED", status="REALIZED", when="2026-11-10 09:00:00", amount=50_000)
        _add_tx(self.conn, 2, direction="EXPENSE", tx_type="ACTUAL", status="CONFIRMED", when="2026-11-10 09:05:00", amount=50_000)
        # Декабрьский план реализован: в прогнозе декабря только факт, без плана.
        _add_tx(self.conn, 3, direction="EXPENSE", tx_type="PLANNED", status="REALIZED", when="2026-12-10 09:00:00", amount=70_000)
        _add_tx(self.conn, 4, direction="EXPENSE", tx_type="ACTUAL", status="CONFIRMED", when="2026-12-10 09:05:00", amount=70_000)
        # План закрыт без платежа (пропуск): не входит ни в план, ни в итог.
        _add_tx(self.conn, 5, direction="EXPENSE", tx_type="PLANNED", status="SKIPPED", when="2026-12-12 09:00:00", amount=30_000)

        out = self._call(date(2026, 12, 1), date(2026, 12, 31), today)

        self.assertEqual(out.expense.total_rub_cents, 70_000)
        self.assertEqual(out.planned_expense_rub_cents, 0)
        self.assertEqual(out.overdue_planned_expense_rub_cents, 0)
        self.assertEqual(out.projected_expense_rub_cents, 70_000)

    def test_today_uses_user_timezone_day_boundaries(self):
        # today по Москве = 1 января 2027, 00:00–24:00.
        today = date(2027, 1, 1)
        # 00:30 1 января по Камчатке — это ещё 31 декабря по Москве: просрочен.
        _add_tx(self.conn, 1, direction="EXPENSE", tx_type="PLANNED", status="CONFIRMED", when="2027-01-01 00:30:00", amount=10_000, tx_timezone="Asia/Kamchatka")
        # 23:30 31 декабря по Нью-Йорку — это уже 1 января по Москве: план на сегодня.
        _add_tx(self.conn, 2, direction="EXPENSE", tx_type="PLANNED", status="CONFIRMED", when="2026-12-31 23:30:00", amount=20_000, tx_timezone="America/New_York")
        # 12:00 1 января по Москве — план на сегодня.
        _add_tx(self.conn, 3, direction="EXPENSE", tx_type="PLANNED", status="CONFIRMED", when="2027-01-01 12:00:00", amount=40_000)

        out = self._call(date(2027, 1, 1), date(2027, 1, 31), today)

        self.assertEqual(out.planned_expense_rub_cents, 70_000)
        self.assertEqual(out.overdue_planned_expense_rub_cents, 10_000)

    def test_old_overdue_foreign_currency_plan_uses_rate_on_its_day(self):
        today = date(2026, 12, 23)
        _add_rate(self.conn, "2026-06-10", "USD", 80.0)
        _add_rate(self.conn, "2026-12-01", "USD", 100.0)
        # Просрочен с июня: 100 USD по курсу на 15 июня (последний до даты — 10 июня, 80).
        _add_tx(self.conn, 1, direction="EXPENSE", tx_type="PLANNED", status="CONFIRMED", when="2026-06-15 09:00:00", amount=10_000, item_id=2)

        out = self._call(date(2026, 12, 1), date(2026, 12, 31), today)

        self.assertEqual(out.overdue_planned_expense_rub_cents, 800_000)
        self.assertEqual(out.planned_expense_rub_cents, 800_000)

    def test_overdue_plan_older_than_range_start_is_included(self):
        today = date(2026, 12, 23)
        _add_tx(self.conn, 1, direction="EXPENSE", tx_type="PLANNED", status="CONFIRMED", when="2026-08-01 09:00:00", amount=5_000)
        _add_tx(self.conn, 2, direction="INCOME", tx_type="PLANNED", status="CONFIRMED", when="2026-08-02 09:00:00", amount=6_000, category_id=2)

        out = self._call(date(2026, 12, 1), date(2026, 12, 31), today)

        self.assertEqual(out.overdue_planned_expense_rub_cents, 5_000)
        self.assertEqual(out.overdue_planned_income_rub_cents, 6_000)
        # Категория только с планом всё равно попадает в разрез.
        self.assertEqual(self._category(out.expense, "Жильё").planned_rub_cents, 5_000)
        self.assertEqual(self._category(out.income, "Зарплата").planned_rub_cents, 6_000)


if __name__ == "__main__":
    unittest.main()
