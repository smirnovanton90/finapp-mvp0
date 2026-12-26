"""Проверки поддержки экспорта/восстановления данных на бэкенде."""

from __future__ import annotations

import sys
import unittest
from datetime import date, datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from sqlalchemy import BigInteger, create_engine, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session

from models import (
    BudgetReminderSend,
    Category,
    Counterparty,
    DepositReminderSend,
    Goal,
    Item,
    NetWorthSnapshot,
    Plan,
    PlanSnapshot,
    User,
    UserCategoryState,
    UserCounterpartyState,
)
from plan_snapshots import hash_payload, import_plan_snapshots
from schemas import PlanSnapshotImportIn
from pydantic import ValidationError


@compiles(JSONB, "sqlite")
def _jsonb_sqlite(type_, compiler, **kw):
    return "JSON"


@compiles(BigInteger, "sqlite")
def _bigint_sqlite(type_, compiler, **kw):
    return "INTEGER"


class _SqliteBase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from db import Base

        cls.engine = create_engine("sqlite://")
        Base.metadata.create_all(cls.engine)

    def setUp(self):
        self.db = Session(self.engine)
        self.user = User(id=1, login="export-user", first_name="Тест")
        self.db.add(self.user)
        self.db.commit()

    def tearDown(self):
        self.db.rollback()
        self.db.close()
        from db import Base

        with self.engine.begin() as conn:
            for table in reversed(Base.metadata.sorted_tables):
                conn.execute(table.delete())


class PlanSnapshotImportTest(_SqliteBase):
    def test_import_manual_and_period_start_snapshots(self):
        payload = {
            "sections": {
                "plans": [{"id": 10, "name": "План", "direction": "EXPENSE"}],
                "planned_transactions": [],
                "budgets": [],
            },
            "summary": {"plans_count": 1, "planned_count": 0},
        }
        data = PlanSnapshotImportIn.model_validate(
            {
                "snapshots": [
                    {
                        "as_of": "2026-01-01T00:00:00Z",
                        "reason": "manual",
                        "label": " Ручной ",
                        "comment": " Комментарий ",
                        "payload": payload,
                    },
                    {
                        "as_of": "2026-02-01T00:00:00Z",
                        "reason": "period_start",
                        "period_type": "MONTHLY",
                        "period_key": "2026-02",
                        "label": "Начало месяца",
                        "payload": payload,
                    },
                ]
            }
        )
        out = import_plan_snapshots(data, self.db, self.user)
        self.assertEqual(out.imported, 2)
        rows = list(
            self.db.execute(
                select(PlanSnapshot)
                .where(PlanSnapshot.user_id == self.user.id)
                .order_by(PlanSnapshot.as_of.asc())
            ).scalars()
        )
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0].reason, "manual")
        self.assertEqual(rows[0].label, "Ручной")
        self.assertEqual(rows[0].comment, "Комментарий")
        self.assertEqual(rows[0].content_hash, hash_payload(payload))
        self.assertEqual(rows[0].as_of.replace(tzinfo=None), datetime(2026, 1, 1, 0, 0))
        self.assertEqual(rows[1].reason, "period_start")
        self.assertEqual(rows[1].period_type, "MONTHLY")
        self.assertEqual(rows[1].period_key, "2026-02")

        # Повторный импорт period_start обновляет существующий baseline, не плодит дубль.
        payload2 = {**payload, "summary": {"plans_count": 2, "planned_count": 0}}
        data2 = PlanSnapshotImportIn.model_validate(
            {
                "snapshots": [
                    {
                        "as_of": "2026-02-02T00:00:00Z",
                        "reason": "period_start",
                        "period_type": "MONTHLY",
                        "period_key": "2026-02",
                        "label": "Обновлено",
                        "payload": payload2,
                    }
                ]
            }
        )
        out2 = import_plan_snapshots(data2, self.db, self.user)
        self.assertEqual(out2.imported, 1)
        rows = list(
            self.db.execute(
                select(PlanSnapshot).where(PlanSnapshot.user_id == self.user.id)
            ).scalars()
        )
        self.assertEqual(len(rows), 2)
        baseline = next(r for r in rows if r.reason == "period_start")
        self.assertEqual(baseline.label, "Обновлено")
        self.assertEqual(baseline.content_hash, hash_payload(payload2))

    def test_period_fields_are_validated(self):
        with self.assertRaises(ValidationError):
            PlanSnapshotImportIn.model_validate(
                {
                    "snapshots": [
                        {
                            "as_of": "2026-02-01T00:00:00Z",
                            "reason": "period_start",
                            "payload": {},
                        }
                    ]
                }
            )
        with self.assertRaises(ValidationError):
            PlanSnapshotImportIn.model_validate(
                {
                    "snapshots": [
                        {
                            "as_of": "2026-02-01T00:00:00Z",
                            "reason": "manual",
                            "period_type": "MONTHLY",
                            "period_key": "2026-02",
                            "payload": {},
                        }
                    ]
                }
            )


class CategoryIconOverrideTest(_SqliteBase):
    def test_default_category_icon_override_is_exposed(self):
        from categories import build_category_out

        category = Category(
            id=50,
            name="Еда",
            scope="EXPENSE",
            parent_id=None,
            owner_user_id=None,
            icon_name="base-icon",
            synonyms=[],
            source="MANUAL",
        )
        state = UserCategoryState(
            user_id=self.user.id,
            category_id=50,
            enabled=False,
            icon_override="user-icon",
        )
        out = build_category_out(category, state)
        self.assertEqual(out.icon_name, "user-icon")
        self.assertEqual(out.icon_override, "user-icon")
        self.assertFalse(out.enabled)
        owned = Category(
            id=51,
            name="Своя",
            scope="EXPENSE",
            parent_id=None,
            owner_user_id=self.user.id,
            icon_name="own-icon",
            synonyms=[],
            source="MANUAL",
        )
        out_owned = build_category_out(owned, None)
        self.assertEqual(out_owned.icon_name, "own-icon")
        self.assertIsNone(out_owned.icon_override)


class ResetAllUserDataCleanupTest(_SqliteBase):
    def test_reset_removes_profile_entities_and_keeps_global_catalog(self):
        import main

        self.user.accounting_start_date = date(2025, 1, 1)
        default_cp = Counterparty(
            id=700, entity_type="LEGAL", name="Сбер", is_bank=True, synonyms=["base"]
        )
        owned_cp = Counterparty(
            id=701,
            entity_type="LEGAL",
            name="Своя",
            synonyms=[],
            owner_user_id=self.user.id,
        )
        default_cat = Category(
            id=710, name="Еда", scope="EXPENSE", synonyms=["baseCat"]
        )
        owned_cat = Category(
            id=711,
            name="Своя категория",
            scope="EXPENSE",
            synonyms=[],
            owner_user_id=self.user.id,
        )
        item = Item(
            id=720,
            user_id=self.user.id,
            kind="ASSET",
            type_code="cash",
            name="Наличные",
            currency_code="RUB",
            initial_balance_minor=0,
            current_balance_minor=0,
            current_value_rub=0,
            open_date=date(2025, 1, 1),
            history_status="HISTORICAL",
        )
        goal = Goal(
            id=730,
            user_id=self.user.id,
            name="Бюджет",
            period="MONTHLY",
            category_id=710,
            amount_rub=1000,
            currency_code="RUB",
        )
        plan = Plan(id=740, user_id=self.user.id, name="План")
        snap = PlanSnapshot(
            user_id=self.user.id,
            as_of=datetime(2026, 1, 1, tzinfo=timezone.utc),
            reason="manual",
            content_hash="h",
            payload={},
        )
        self.db.add_all(
            [
                default_cp,
                owned_cp,
                default_cat,
                owned_cat,
                item,
                goal,
                plan,
                snap,
                UserCounterpartyState(
                    user_id=self.user.id, counterparty_id=700, synonyms=["mine"]
                ),
                UserCategoryState(
                    user_id=self.user.id,
                    category_id=710,
                    enabled=False,
                    icon_override="x",
                ),
                BudgetReminderSend(
                    user_id=self.user.id,
                    goal_id=730,
                    period_start=date(2026, 1, 1),
                    threshold=80,
                ),
                DepositReminderSend(
                    user_id=self.user.id,
                    item_id=720,
                    end_date=date(2026, 6, 1),
                    kind="END",
                ),
                NetWorthSnapshot(
                    user_id=self.user.id,
                    as_of=date(2026, 1, 1),
                    net_worth_rub=0,
                ),
            ]
        )
        self.db.commit()

        main.reset_all_user_data(db=self.db, user=self.user)

        self.assertIsNone(self.user.accounting_start_date)
        self.assertEqual(
            self.db.query(PlanSnapshot)
            .filter(PlanSnapshot.user_id == self.user.id)
            .count(),
            0,
        )
        self.assertEqual(
            self.db.query(NetWorthSnapshot)
            .filter(NetWorthSnapshot.user_id == self.user.id)
            .count(),
            0,
        )
        self.assertEqual(
            self.db.query(BudgetReminderSend)
            .filter(BudgetReminderSend.user_id == self.user.id)
            .count(),
            0,
        )
        self.assertEqual(
            self.db.query(DepositReminderSend)
            .filter(DepositReminderSend.user_id == self.user.id)
            .count(),
            0,
        )
        self.assertEqual(
            self.db.query(UserCounterpartyState)
            .filter(UserCounterpartyState.user_id == self.user.id)
            .count(),
            0,
        )
        self.assertEqual(
            self.db.query(UserCategoryState)
            .filter(UserCategoryState.user_id == self.user.id)
            .count(),
            0,
        )
        self.assertEqual(
            self.db.query(Item).filter(Item.user_id == self.user.id).count(), 0
        )
        self.assertEqual(
            self.db.query(Goal).filter(Goal.user_id == self.user.id).count(), 0
        )
        self.assertEqual(
            self.db.query(Plan).filter(Plan.user_id == self.user.id).count(), 0
        )
        self.assertEqual(
            self.db.query(Counterparty)
            .filter(Counterparty.owner_user_id == self.user.id)
            .count(),
            0,
        )
        self.assertEqual(
            self.db.query(Category)
            .filter(Category.owner_user_id == self.user.id)
            .count(),
            0,
        )
        # Глобальные справочники не должны меняться при сбросе одного профиля.
        default_cp_db = self.db.get(Counterparty, 700)
        default_cat_db = self.db.get(Category, 710)
        self.assertEqual(default_cp_db.synonyms, ["base"])
        self.assertEqual(default_cat_db.synonyms, ["baseCat"])


if __name__ == "__main__":
    unittest.main()
