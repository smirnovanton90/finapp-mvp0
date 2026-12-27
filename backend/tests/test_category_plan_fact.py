"""Отчёт «План-факт по категории»."""

from __future__ import annotations

import sys
import unittest
from datetime import date, datetime
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from sqlalchemy import BigInteger, create_engine
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session

from category_plan_fact import build_category_plan_fact_report
from db import Base
from models import Category, Goal, Item, Transaction, User


@compiles(JSONB, "sqlite")
def _jsonb_sqlite(type_, compiler, **kw):
    return "JSON"


@compiles(BigInteger, "sqlite")
def _bigint_sqlite(type_, compiler, **kw):
    return "INTEGER"


class CategoryPlanFactReportTest(unittest.TestCase):
    TODAY = date(2026, 12, 27)

    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine("sqlite://")
        Base.metadata.create_all(cls.engine)

    def setUp(self):
        self.db = Session(self.engine)
        self.user = User(
            id=1,
            login="plan-fact-user",
            first_name="Тест",
            timezone="Europe/Moscow",
            timezone_auto=False,
            base_currency="RUB",
        )
        self.db.add(self.user)
        self.db.flush()

        self.db.add_all(
            [
                Category(
                    id=10, name="Питание", scope="EXPENSE", parent_id=None, synonyms=[]
                ),
                Category(
                    id=11,
                    name="Кафе",
                    scope="EXPENSE",
                    parent_id=10,
                    synonyms=[],
                ),
                Category(
                    id=20,
                    name="Транспорт",
                    scope="EXPENSE",
                    parent_id=None,
                    synonyms=[],
                ),
                Item(
                    id=1,
                    user_id=1,
                    kind="ASSET",
                    type_code="cash",
                    name="Наличные",
                    currency_code="RUB",
                    initial_balance_minor=0,
                    current_balance_minor=0,
                    current_value_rub=0,
                    open_date=date(2025, 1, 1),
                    history_status="HISTORICAL",
                ),
            ]
        )
        self.db.flush()

        self._add_tx(
            1,
            tx_type="PLANNED",
            direction="EXPENSE",
            status="REALIZED",
            when=datetime(2026, 12, 5, 10, 0),
            amount=10_000,
            category_id=10,
        )
        self._add_tx(
            101,
            tx_type="ACTUAL",
            direction="EXPENSE",
            status="CONFIRMED",
            when=datetime(2026, 12, 6, 10, 0),
            amount=12_000,
            category_id=10,
            realizes_planned_id=1,
        )
        self._add_tx(
            2,
            tx_type="PLANNED",
            direction="EXPENSE",
            status="CONFIRMED",
            when=datetime(2026, 11, 20, 10, 0),
            amount=7_000,
            category_id=11,
        )
        self._add_tx(
            3,
            tx_type="PLANNED",
            direction="EXPENSE",
            status="CONFIRMED",
            when=datetime(2026, 12, 10, 10, 0),
            amount=5_000,
            category_id=10,
        )
        self._add_tx(
            4,
            tx_type="PLANNED",
            direction="EXPENSE",
            status="CONFIRMED",
            when=datetime(2026, 12, 30, 10, 0),
            amount=3_000,
            category_id=11,
        )
        self._add_tx(
            5,
            tx_type="PLANNED",
            direction="EXPENSE",
            status="SKIPPED",
            when=datetime(2026, 12, 15, 10, 0),
            amount=4_000,
            category_id=10,
        )
        self._add_tx(
            6,
            tx_type="PLANNED",
            direction="EXPENSE",
            status="REALIZED",
            when=datetime(2026, 12, 12, 10, 0),
            amount=2_000,
            category_id=10,
        )
        self._add_tx(
            102,
            tx_type="ACTUAL",
            direction="EXPENSE",
            status="CONFIRMED",
            when=datetime(2026, 12, 12, 10, 0),
            amount=2_000,
            category_id=10,
            realizes_planned_id=6,
        )
        self._add_tx(
            7,
            tx_type="PLANNED",
            direction="EXPENSE",
            status="CONFIRMED",
            when=datetime(2027, 1, 5, 10, 0),
            amount=9_000,
            category_id=10,
        )
        self._add_tx(
            8,
            tx_type="PLANNED",
            direction="EXPENSE",
            status="REALIZED",
            when=datetime(2026, 11, 25, 10, 0),
            amount=6_000,
            category_id=11,
        )
        self._add_tx(
            103,
            tx_type="ACTUAL",
            direction="EXPENSE",
            status="CONFIRMED",
            when=datetime(2026, 12, 8, 10, 0),
            amount=6_500,
            category_id=11,
            realizes_planned_id=8,
        )
        self._add_tx(
            104,
            tx_type="ACTUAL",
            direction="EXPENSE",
            status="CONFIRMED",
            when=datetime(2026, 12, 21, 10, 0),
            amount=8_000,
            category_id=11,
        )
        # Другая категория и другой месяц не должны попадать в отчёт.
        self._add_tx(
            105,
            tx_type="ACTUAL",
            direction="EXPENSE",
            status="CONFIRMED",
            when=datetime(2026, 12, 21, 10, 0),
            amount=50_000,
            category_id=20,
        )
        self._add_tx(
            106,
            tx_type="ACTUAL",
            direction="EXPENSE",
            status="CONFIRMED",
            when=datetime(2026, 11, 10, 10, 0),
            amount=40_000,
            category_id=10,
        )
        self.db.add_all(
            [
                Goal(
                    id=1,
                    user_id=1,
                    name="Питание на месяц",
                    period="MONTHLY",
                    category_id=10,
                    amount_rub=20_000,
                    currency_code="RUB",
                ),
                Goal(
                    id=2,
                    user_id=1,
                    name="Питание на год",
                    period="YEARLY",
                    category_id=10,
                    amount_rub=100_000,
                    currency_code="RUB",
                ),
                Goal(
                    id=3,
                    user_id=1,
                    name="Кафе на неделю",
                    period="WEEKLY",
                    category_id=11,
                    amount_rub=1_000,
                    currency_code="RUB",
                ),
            ]
        )
        self.db.commit()

    def tearDown(self):
        self.db.rollback()
        self.db.close()
        with self.engine.begin() as conn:
            for table in reversed(Base.metadata.sorted_tables):
                conn.execute(table.delete())

    def _add_tx(
        self,
        tx_id: int,
        *,
        tx_type: str,
        direction: str,
        status: str,
        when: datetime,
        amount: int,
        category_id: int,
        realizes_planned_id: int | None = None,
    ) -> None:
        self.db.add(
            Transaction(
                id=tx_id,
                user_id=1,
                transaction_date=when,
                timezone="Europe/Moscow",
                primary_item_id=1,
                amount_primary_minor=amount,
                direction=direction,
                transaction_type=tx_type,
                status=status,
                category_id=category_id,
                realizes_planned_id=realizes_planned_id,
                is_split_parent=False,
            )
        )

    def _build(self):
        with patch(
            "category_plan_fact._today_in_zone", return_value=self.TODAY
        ):
            return build_category_plan_fact_report(
                self.db,
                self.user,
                10,
                period_type="MONTHLY",
                period_key="2026-12",
                start=date(2026, 12, 1),
                end=date(2026, 12, 31),
            )

    def test_planned_breakdown_and_overdue(self):
        report = self._build()
        planned = report.planned
        self.assertEqual(planned.scheduled_count, 5)
        self.assertEqual(planned.scheduled_amount_rub, 24_000)
        self.assertEqual(planned.realized_count, 2)
        self.assertEqual(planned.realized_planned_amount_rub, 12_000)
        self.assertEqual(planned.realized_actual_amount_rub, 14_000)
        self.assertEqual(planned.skipped_count, 1)
        self.assertEqual(planned.skipped_amount_rub, 4_000)
        self.assertEqual(planned.overdue_in_period_count, 1)
        self.assertEqual(planned.overdue_in_period_amount_rub, 5_000)
        self.assertEqual(planned.upcoming_count, 1)
        self.assertEqual(planned.upcoming_amount_rub, 3_000)
        self.assertEqual(planned.overdue_total_count, 2)
        self.assertEqual(planned.overdue_total_amount_rub, 12_000)
        self.assertEqual(planned.overdue_before_period_count, 1)
        self.assertEqual(planned.overdue_before_period_amount_rub, 7_000)

        self.assertEqual(len(report.planned_items), 5)
        self.assertEqual(
            {item.state for item in report.planned_items},
            {"realized", "skipped", "overdue", "upcoming"},
        )
        self.assertEqual(len(report.overdue_items), 2)
        self.assertEqual(
            [item.id for item in report.overdue_items], [2, 3]
        )

    def test_actual_links_total_and_overdue(self):
        report = self._build()
        actual = report.actual
        self.assertEqual(actual.total_count, 4)
        self.assertEqual(actual.total_amount_rub, 28_500)
        self.assertEqual(actual.linked_count, 3)
        self.assertEqual(actual.linked_amount_rub, 20_500)
        self.assertEqual(actual.linked_to_period_planned_count, 2)
        self.assertEqual(actual.linked_to_period_planned_amount_rub, 14_000)
        self.assertEqual(actual.linked_to_overdue_planned_count, 1)
        self.assertEqual(actual.linked_to_overdue_planned_amount_rub, 6_500)
        self.assertEqual(actual.linked_to_other_planned_count, 0)
        self.assertEqual(actual.linked_late_count, 2)
        self.assertEqual(actual.linked_late_amount_rub, 18_500)
        self.assertEqual(actual.unlinked_count, 1)
        self.assertEqual(actual.unlinked_amount_rub, 8_000)

        by_id = {item.id: item for item in report.actual_items}
        self.assertEqual(by_id[101].link_kind, "period")
        self.assertTrue(by_id[101].is_late)
        self.assertEqual(by_id[103].link_kind, "overdue")
        self.assertEqual(by_id[104].link_kind, "unlinked")
        self.assertEqual(by_id[103].linked_planned_id, 8)

    def test_budgets_period_and_longer(self):
        report = self._build()
        period_budgets = {
            item.id: item for item in report.budgets.period_budgets
        }
        self.assertEqual(set(period_budgets), {1, 3})
        self.assertEqual(period_budgets[1].target_rub, 20_000)
        self.assertEqual(period_budgets[1].actual_rub, 28_500)
        self.assertEqual(period_budgets[1].excess_rub, 8_500)
        self.assertEqual(period_budgets[1].remaining_rub, -8_500)
        self.assertEqual(period_budgets[1].execution_percent, 142.5)

        # Недельный бюджет умножается на число недель месяца.
        self.assertEqual(period_budgets[3].target_rub, 5_000)
        self.assertEqual(period_budgets[3].actual_rub, 14_500)

        longer = {item.id: item for item in report.budgets.longer_budgets}
        self.assertEqual(set(longer), {2})
        yearly = longer[2]
        self.assertTrue(yearly.is_longer_period)
        self.assertEqual(yearly.period_start, date(2026, 1, 1))
        self.assertEqual(yearly.period_end, date(2026, 12, 31))
        self.assertEqual(yearly.target_rub, 100_000)
        # Годовой бюджет считает факт за весь свой период (включая ноябрь).
        self.assertEqual(yearly.actual_rub, 68_500)
        self.assertEqual(yearly.remaining_rub, 31_500)


if __name__ == "__main__":
    unittest.main()
