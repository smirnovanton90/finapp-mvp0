"""FIN-214: базовая валюта пользователя и пересчёт агрегатов."""

from __future__ import annotations

import unittest
from datetime import date, datetime
from types import SimpleNamespace
from unittest.mock import patch
from zoneinfo import ZoneInfo

from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

import main
from datetime import date as date_type


MOSCOW = ZoneInfo("Europe/Moscow")


def _fx_db(rows: list[tuple[str, str, float]]) -> Session:
    engine = create_engine("sqlite://")
    with engine.begin() as conn:
        conn.exec_driver_sql(
            "CREATE TABLE fx_rates (rate_date DATE, char_code TEXT, rate FLOAT, nominal INTEGER, value FLOAT)"
        )
        for day, code, rate in rows:
            conn.execute(
                text(
                    "INSERT INTO fx_rates (rate_date, char_code, rate, nominal, value) VALUES (:d, :c, :r, 1, :r)"
                ),
                {"d": day, "c": code, "r": rate},
            )
    return Session(engine)


class NearestRateTest(unittest.TestCase):
    def setUp(self):
        self.db = _fx_db(
            [
                ("2026-01-10", "USD", 80.0),
                ("2026-01-20", "USD", 90.0),
                ("2026-01-10", "EUR", 100.0),
            ]
        )

    def tearDown(self):
        self.db.close()

    def test_rate_uses_nearest_date_when_exact_date_missing(self):
        with patch.object(main, "_get_fx_rates", return_value=[]):
            # точная дата
            self.assertEqual(
                main._get_fx_rate_for_date(date(2026, 1, 20), "USD", self.db),
                90.0,
            )
            # ближайшая дата до
            self.assertEqual(
                main._get_fx_rate_for_date(date(2026, 1, 15), "USD", self.db),
                80.0,
            )
            # позже последнего сохранённого курса
            self.assertEqual(
                main._get_fx_rate_for_date(date(2026, 2, 1), "USD", self.db),
                90.0,
            )
            # раньше первого сохранённого курса — ближайшая дата после
            self.assertEqual(
                main._get_fx_rate_for_date(date(2026, 1, 1), "USD", self.db),
                80.0,
            )

    def test_cross_currency_conversion_via_pivot(self):
        with patch.object(main, "_get_fx_rates", return_value=[]):
            # 100 USD -> RUB 80 => 80 EUR (rate EUR 100) => 8000 EUR cents
            self.assertEqual(
                main._convert_amount_strict(
                    10_000, "USD", "EUR", date(2026, 1, 15), self.db
                ),
                8_000,
            )
            # 100 EUR -> 10 000 RUB -> 125 USD = 12500 USD cents
            self.assertEqual(
                main._convert_amount_strict(
                    10_000, "EUR", "USD", date(2026, 1, 15), self.db
                ),
                12_500,
            )


class DashboardCashflowBaseCurrencyTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine("sqlite://")
        with cls.engine.begin() as conn:
            conn.exec_driver_sql(
                "CREATE TABLE categories (id INTEGER PRIMARY KEY, parent_id INTEGER, name TEXT)"
            )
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
            conn.exec_driver_sql(
                "INSERT INTO categories (id, parent_id, name) VALUES (1, NULL, 'Жильё')"
            )
            conn.exec_driver_sql(
                "INSERT INTO items (id, currency_code) VALUES (1, 'RUB'), (2, 'USD')"
            )

    def setUp(self):
        self.db = Session(self.engine)
        self.conn = self.db.connection()
        self.conn.exec_driver_sql("DELETE FROM transactions")
        self.conn.exec_driver_sql("DELETE FROM fx_rates")
        self.conn.exec_driver_sql(
            "INSERT INTO fx_rates (rate_date, char_code, rate, nominal, value) VALUES "
            "('2026-12-05', 'USD', 80.0, 1, 80.0), "
            "('2026-12-10', 'USD', 90.0, 1, 90.0)"
        )

    def tearDown(self):
        self.db.close()

    def test_rub_expense_converted_to_usd_base(self):
        self.conn.execute(
            text(
                """INSERT INTO transactions
                   (id, user_id, deleted_at, is_split_parent, direction, transaction_type, status,
                    transaction_date, timezone, amount_rub, primary_item_id, category_id)
                   VALUES (1, 1, NULL, 0, 'EXPENSE', 'ACTUAL', 'CONFIRMED',
                           '2026-12-06 10:00:00', 'Europe/Moscow', 800000, 1, 1)"""
            )
        )
        user = SimpleNamespace(
            id=1,
            timezone="Europe/Moscow",
            timezone_auto=False,
            base_currency="USD",
        )
        with patch.object(main, "_get_fx_rates", return_value=[]):
            out = main.dashboard_cashflow(
                date_from=date(2026, 12, 1),
                date_to=date(2026, 12, 6),
                include_months=False,
                db=self.db,
                user=user,
            )
        # 8000 RUB по курсу 80 = 100 USD = 10000 центов
        self.assertEqual(out.base_currency, "USD")
        self.assertEqual(out.expense.total_rub_cents, 10_000)
        self.assertEqual(out.expense.categories[0].rub_cents, 10_000)

    def test_usd_transaction_converted_to_usd_base_without_conversion(self):
        self.conn.execute(
            text(
                """INSERT INTO transactions
                   (id, user_id, deleted_at, is_split_parent, direction, transaction_type, status,
                    transaction_date, timezone, amount_rub, primary_item_id, category_id)
                   VALUES (2, 1, NULL, 0, 'EXPENSE', 'ACTUAL', 'CONFIRMED',
                           '2026-12-06 10:00:00', 'Europe/Moscow', 12345, 2, 1)"""
            )
        )
        user = SimpleNamespace(
            id=1,
            timezone="Europe/Moscow",
            timezone_auto=False,
            base_currency="USD",
        )
        with patch.object(main, "_get_fx_rates", return_value=[]):
            out = main.dashboard_cashflow(
                date_from=date(2026, 12, 1),
                date_to=date(2026, 12, 6),
                include_months=False,
                db=self.db,
                user=user,
            )
        self.assertEqual(out.expense.total_rub_cents, 12345)


class _FakeDb:
    def __init__(self, items):
        self._items = items

    def query(self, model):
        class _Q:
            def filter(self, *args, **kwargs):
                return self

            def all(self):
                return list(_items)

        _items = self._items
        return _Q()


def _point(balance: int = 0, market: int | None = None):
    return SimpleNamespace(balance_rub=balance, market_rub=market)


class CapitalStructureBaseCurrencyTest(unittest.TestCase):
    def test_totals_and_conversion_to_user_base_currency(self):
        items = [
            SimpleNamespace(
                id=1,
                kind="ASSET",
                type_code="cash",
                name="Рубли",
                currency_code="RUB",
                open_date=date(2025, 7, 1),
                card_account_id=None,
                card_kind=None,
                counterparty_id=None,
                closed_at=None,
                archived_at=None,
            ),
            SimpleNamespace(
                id=2,
                kind="ASSET",
                type_code="e_wallet",
                name="Евро",
                currency_code="EUR",
                open_date=date(2025, 7, 1),
                card_account_id=None,
                card_kind=None,
                counterparty_id=None,
                closed_at=None,
                archived_at=None,
            ),
        ]
        points = {1: _point(balance=8_000_000), 2: _point(balance=10_000)}
        user = SimpleNamespace(
            id=1,
            timezone="Europe/Moscow",
            timezone_auto=False,
            accounting_start_date=date(2025, 6, 24),
            base_currency="USD",
        )

        def fake_rate(rate_date, code, db):
            return {"RUB": 1.0, "USD": 80.0, "EUR": 90.0}.get(code)

        def fake_cost_history(db, user_id, item, date_from, date_to, zone_name):
            return [points[item.id]]

        with (
            patch.object(
                main,
                "today_in_timezone",
                return_value=datetime(2026, 12, 24, 12, tzinfo=MOSCOW),
            ),
            patch.object(main, "_build_item_cost_history", side_effect=fake_cost_history),
            patch.object(main, "_get_fx_rate_for_date", side_effect=fake_rate),
        ):
            out = main.build_capital_structure(_FakeDb(items), user, date(2026, 12, 24))

        # 80 000 RUB / 80 = 1000 USD = 100 000 центов
        # 100 EUR * (90/80) = 112.5 USD = 11 250 центов
        self.assertEqual(out.base_currency, "USD")
        self.assertEqual(out.assets.total_rub_cents, 111_250)
        self.assertEqual(out.net_rub_cents, 111_250)


class GoalsBaseCurrencyTest(unittest.TestCase):
    def test_goal_amount_base_converts_from_stored_currency(self):
        db = _fx_db([("2026-12-20", "USD", 80.0)])
        try:
            user = SimpleNamespace(
                id=1,
                timezone="Europe/Moscow",
                timezone_auto=False,
                base_currency="USD",
            )
            from goals import _goal_amount_base

            with patch.object(main, "_get_fx_rates", return_value=[]):
                # 80 000 RUB -> 1000 USD = 100 000 центов
                self.assertEqual(
                    _goal_amount_base(
                        db, user, 8_000_000, "RUB", date(2026, 12, 21)
                    ),
                    100_000,
                )
        finally:
            db.close()


class GoalOutBaseCurrencyTest(unittest.TestCase):
    def test_goal_out_exposes_base_amount_and_currency(self):
        db = _fx_db([("2026-12-20", "USD", 80.0)])
        try:
            from goals import _goal_out

            goal = SimpleNamespace(
                id=1,
                name="Бюджет",
                period="MONTHLY",
                category_id=1,
                amount_rub=8_000_000,
                currency_code="RUB",
                custom_start_date=None,
                custom_end_date=None,
                created_at=datetime(2026, 1, 1),
                deleted_at=None,
                source="MANUAL",
                status_reminders_enabled=True,
            )
            user = SimpleNamespace(
                id=1,
                timezone="Europe/Moscow",
                timezone_auto=False,
                base_currency="USD",
            )
            with patch.object(main, "_get_fx_rates", return_value=[]):
                out = _goal_out(db, user, goal)
            self.assertEqual(out.amount_base, 100_000)
            self.assertEqual(out.base_currency, "USD")
            self.assertEqual(out.currency_code, "RUB")
            self.assertEqual(out.amount_rub, 8_000_000)
        finally:
            db.close()


class PlansBaseCurrencyTest(unittest.TestCase):
    def test_plan_metrics_are_converted_to_base_currency(self):
        engine = create_engine("sqlite://")
        with engine.begin() as conn:
            conn.exec_driver_sql("CREATE TABLE items (id INTEGER PRIMARY KEY, currency_code TEXT)")
            conn.exec_driver_sql(
                "CREATE TABLE fx_rates (rate_date DATE, char_code TEXT, rate FLOAT, nominal INTEGER, value FLOAT)"
            )
            conn.exec_driver_sql("INSERT INTO items (id, currency_code) VALUES (1, 'RUB'), (2, 'USD')")
            conn.exec_driver_sql(
                "INSERT INTO fx_rates (rate_date, char_code, rate, nominal, value) VALUES "
                "('2026-12-01', 'USD', 80.0, 1, 80.0)"
            )
        db = Session(engine)
        try:
            user = SimpleNamespace(
                id=1,
                timezone="Europe/Moscow",
                timezone_auto=False,
                base_currency="USD",
            )
            tx_rub = SimpleNamespace(
                id=1,
                primary_item_id=1,
                primary_item=SimpleNamespace(currency_code="RUB"),
                transaction_date=datetime(2027, 1, 2, 10, 0),
                transaction_type="PLANNED",
                status="CONFIRMED",
                direction="EXPENSE",
                amount_primary_minor=8_000_000,  # 80 000 RUB -> 1000 USD
                amount_rub=8_000_000,
                deleted_at=None,
                parent_transaction_id=None,
                realizes_planned_id=None,
            )
            tx_usd = SimpleNamespace(
                id=2,
                primary_item_id=2,
                primary_item=SimpleNamespace(currency_code="USD"),
                transaction_date=datetime(2027, 1, 3, 10, 0),
                transaction_type="PLANNED",
                status="CONFIRMED",
                direction="EXPENSE",
                amount_primary_minor=10_000,  # 100 USD
                amount_rub=10_000,
                deleted_at=None,
                parent_transaction_id=None,
                realizes_planned_id=None,
            )
            from plans import _plan_metrics

            with patch.object(main, "_get_fx_rates", return_value=[]):
                metrics = _plan_metrics(db, user, [tx_rub, tx_usd])
            self.assertEqual(metrics["currency_code"], "USD")
            self.assertEqual(metrics["planned_amount_minor"], 110_000)
            self.assertEqual(metrics["upcoming_count"], 2)
        finally:
            db.close()
        engine.dispose()


class GoalCurrencyValidationTest(unittest.TestCase):
    def test_validate_goal_currency_normalizes_and_checks_db(self):
        from fastapi import HTTPException
        from goals import _validate_goal_currency
        from schemas import GoalCreate

        class _Query:
            def __init__(self, exists: bool):
                self.exists = exists

            def filter(self, *_args):
                return self

            def first(self):
                return object() if self.exists else None

        class _Db:
            def __init__(self, exists: bool):
                self.exists = exists

            def query(self, *_args):
                return _Query(self.exists)

        self.assertEqual(_validate_goal_currency(_Db(False), "rub"), "RUB")
        self.assertEqual(_validate_goal_currency(_Db(True), "usd"), "USD")
        with self.assertRaises(HTTPException):
            _validate_goal_currency(_Db(False), "ZZZ")

        data = GoalCreate(
            name="Бюджет",
            period="MONTHLY",
            category_id=1,
            amount_rub=100,
            currency_code="usd",
        )
        self.assertEqual(data.currency_code, "USD")


class GoalProgressBaseCurrencyTest(unittest.TestCase):
    def test_progress_returns_goal_currency_and_base_currency(self):
        import goals as goals_module

        goal = SimpleNamespace(
            id=5,
            user_id=1,
            name="Бюджет",
            period="MONTHLY",
            category_id=1,
            amount_rub=100_000,
            currency_code="USD",
            created_at=datetime(2026, 1, 1),
            deleted_at=None,
            custom_start_date=None,
            custom_end_date=None,
        )

        class _FakeScalars:
            def scalars(self):
                return [goal]

        class _FakeQuery:
            def __init__(self, rows):
                self._rows = rows

            def all(self):
                return self._rows

            def __iter__(self):
                return iter(self._rows)

        class _FakeDb:
            def execute(self, _stmt):
                return _FakeScalars()

            def query(self, *cols):
                if len(cols) == 2:
                    return _FakeQuery(
                        [SimpleNamespace(id=1, scope="EXPENSE")]
                    )
                return _FakeQuery([])

        user = SimpleNamespace(
            id=1,
            timezone="Europe/Moscow",
            timezone_auto=False,
            base_currency="RUB",
        )

        def fake_buckets(_db, _user, _zone, _start, _end, target_currency, _cats=None):
            if target_currency == "USD":
                return {1: {date(2026, 12, 10): {"EXPENSE": 100_000}}}
            return {1: {date(2026, 12, 10): {"EXPENSE": 800_000}}}

        class _FixedDatetime(datetime):
            @classmethod
            def now(cls, tz=None):
                return datetime(2026, 12, 20, 12, tzinfo=tz)

        with (
            patch.object(
                goals_module, "_category_descendants", return_value={1: {1}}
            ),
            patch.object(
                goals_module, "_load_buckets_in_currency", side_effect=fake_buckets
            ),
            patch.object(goals_module, "datetime", _FixedDatetime),
        ):
            rows = goals_module.goal_progress(
                include_deleted=False,
                include_history=False,
                db=_FakeDb(),
                user=user,
            )

        self.assertEqual(len(rows), 1)
        row = rows[0]
        self.assertEqual(row.currency_code, "USD")
        self.assertEqual(row.base_currency, "RUB")
        self.assertEqual(row.amount_cents, 100_000)
        self.assertEqual(row.rub_cents, 800_000)


class GoalHistoryBaseCurrencyTest(unittest.TestCase):
    def test_history_returns_native_and_base_plan_and_fact(self):
        import goals as goals_module
        from models import Goal

        goal = SimpleNamespace(
            id=5,
            user_id=1,
            name="Бюджет",
            period="MONTHLY",
            category_id=1,
            amount_rub=100_000,
            currency_code="USD",
            created_at=datetime(2026, 12, 1),
            deleted_at=None,
            custom_start_date=None,
            custom_end_date=None,
        )

        class _GoalQuery:
            def filter(self, *_args):
                return self

            def first(self):
                return goal

        class _ScopeQuery:
            def filter(self, *_args):
                return self

            def scalar(self):
                return "EXPENSE"

        class _FakeDb:
            def query(self, *cols):
                if cols and cols[0] is Goal:
                    return _GoalQuery()
                return _ScopeQuery()

        user = SimpleNamespace(
            id=1,
            timezone="Europe/Moscow",
            timezone_auto=False,
            base_currency="RUB",
        )

        def fake_buckets(_db, _user, _zone, _start, _end, target_currency, _cats=None):
            if target_currency == "USD":
                return {1: {date(2026, 12, 10): {"EXPENSE": 100_000}}}
            return {1: {date(2026, 12, 10): {"EXPENSE": 800_000}}}

        class _FixedDatetime(datetime):
            @classmethod
            def now(cls, tz=None):
                return datetime(2026, 12, 20, 12, tzinfo=tz)

        with (
            patch.object(
                goals_module, "_category_descendants", return_value={1: {1}}
            ),
            patch.object(goals_module, "_budget_amount_timeline", return_value=[]),
            patch.object(
                goals_module, "_load_buckets_in_currency", side_effect=fake_buckets
            ),
            patch.object(goals_module, "_goal_amount_base", return_value=800_000),
            patch.object(goals_module, "datetime", _FixedDatetime),
        ):
            out = goals_module.goal_history(goal_id=5, db=_FakeDb(), user=user)

        self.assertEqual(out.currency_code, "USD")
        self.assertEqual(out.base_currency, "RUB")
        self.assertEqual(len(out.periods), 1)
        period = out.periods[0]
        self.assertEqual(period.start_date, date(2026, 12, 1))
        self.assertEqual(period.end_date, date(2026, 12, 31))
        self.assertEqual(period.plan_amount, 100_000)
        self.assertEqual(period.plan_rub, 800_000)
        self.assertEqual(period.amount_cents, 100_000)
        self.assertEqual(period.rub_cents, 800_000)
        self.assertTrue(period.is_current)


class PlanSnapshotCompareBaseCurrencyTest(unittest.TestCase):
    def test_compare_plans_section_reports_base_currency_totals(self):
        db = _fx_db([("2026-12-02", "USD", 80.0), ("2026-12-03", "USD", 80.0)])
        try:
            from plan_snapshots import _compare_plans_section

            user = SimpleNamespace(
                id=1,
                timezone="Europe/Moscow",
                timezone_auto=False,
                base_currency="USD",
            )
            payload = {
                "sections": {
                    "plans": [{"id": 1, "name": "План", "direction": "EXPENSE"}],
                    "planned_transactions": [
                        {
                            "id": 10,
                            "plan_id": 1,
                            "date": "2026-12-02",
                            "amount_minor": 8_000_000,
                            "currency": "RUB",
                            "direction": "EXPENSE",
                            "category_id": 1,
                        }
                    ],
                }
            }
            actual = SimpleNamespace(
                id=11,
                transaction_date=datetime(2026, 12, 3, 10, 0),
                timezone="Europe/Moscow",
                realizes_planned_id=10,
                plan_id=1,
                amount_primary_minor=8_000_000,
                direction="EXPENSE",
                category_id=1,
                comment=None,
            )
            with patch.object(main, "_get_fx_rates", return_value=[]):
                out = _compare_plans_section(
                    db,
                    user,
                    payload,
                    [(actual, "RUB")],
                    date(2026, 12, 1),
                    date(2026, 12, 31),
                )
            # 80 000 RUB -> 1000 USD = 100 000 центов.
            self.assertEqual(out.planned_amount_by_currency, {"USD": 100_000})
            self.assertEqual(out.actual_amount_by_currency, {"USD": 100_000})
            self.assertEqual(out.amounts[0].currency, "USD")
            self.assertEqual(out.amounts[0].delta_minor, 0)
            self.assertEqual(
                out.planned_transactions[0]["amount_base_minor"], 100_000
            )
            self.assertEqual(out.realizing_actuals[0]["amount_base_minor"], 100_000)
        finally:
            db.close()


if __name__ == "__main__":
    unittest.main()
