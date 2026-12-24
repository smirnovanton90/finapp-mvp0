"""FIN-263: отчёт «Факторы изменения капитала»."""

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

import main  # noqa: E402
from models import Category, Item, Transaction  # noqa: E402

MOSCOW = ZoneInfo("Europe/Moscow")
TODAY = date(2026, 12, 24)
D0 = date(2026, 11, 30)
D1 = date(2026, 12, 24)
USER = SimpleNamespace(
    id=1,
    timezone="Europe/Moscow",
    timezone_auto=False,
    accounting_start_date=date(2025, 6, 24),
)


class _Query:
    def __init__(self, rows):
        self._rows = rows

    def filter(self, *args, **kwargs):
        return self

    def all(self):
        return list(self._rows)


class _FakeDb:
    def __init__(self, items, transactions=None, categories=None):
        self._map = {
            Item: items,
            Transaction: transactions or [],
            Category: categories or [],
        }

    def query(self, model):
        return _Query(self._map.get(model, []))


def _item(
    item_id: int,
    kind: str,
    type_code: str,
    name: str,
    *,
    currency_code: str = "RUB",
    open_date: date = date(2025, 7, 1),
    initial_balance_minor: int = 0,
    history_status: str = "HISTORICAL",
    instrument_id: str | None = None,
    card_account_id: int | None = None,
    closed_at: datetime | None = None,
    archived_at: datetime | None = None,
):
    return SimpleNamespace(
        id=item_id,
        kind=kind,
        type_code=type_code,
        name=name,
        currency_code=currency_code,
        open_date=open_date,
        initial_balance_minor=initial_balance_minor,
        history_status=history_status,
        instrument_id=instrument_id,
        card_account_id=card_account_id,
        start_date=USER.accounting_start_date,
        closed_at=closed_at,
        archived_at=archived_at,
    )


def _tx(
    tx_id: int,
    direction: str,
    primary_item_id: int,
    amount: int,
    on_date: date,
    *,
    counterparty_item_id: int | None = None,
    category_id: int | None = None,
    related_item_id: int | None = None,
    asset_link_type: str | None = None,
    source: str | None = None,
    amount_counterparty: int | None = None,
):
    return SimpleNamespace(
        id=tx_id,
        direction=direction,
        transaction_type="ACTUAL",
        deleted_at=None,
        is_split_parent=False,
        primary_item_id=primary_item_id,
        counterparty_item_id=counterparty_item_id,
        primary_item_currency=None,
        amount_primary_minor=amount,
        amount_counterparty=amount_counterparty,
        transaction_date=datetime(on_date.year, on_date.month, on_date.day, 12, 0),
        timezone="Europe/Moscow",
        category_id=category_id,
        related_item_id=related_item_id,
        asset_link_type=asset_link_type,
        source=source,
        comment=None,
    )


def _cat(cat_id: int, name: str, parent_id: int | None = None):
    return SimpleNamespace(id=cat_id, name=name, parent_id=parent_id)


def _point(
    on_date: date,
    *,
    balance: int = 0,
    market: int | None = None,
):
    return SimpleNamespace(
        date=on_date.isoformat(),
        balance_rub=balance,
        market_rub=market,
    )


def _build(
    items,
    transactions=None,
    categories=None,
    points=None,
    rates=None,
    date_from=D0,
    date_to=D1,
    selected_item_ids=None,
):
    points = points or {}
    rates = rates or {}

    def fake_cost_history(db, user_id, item, date_from_arg, date_to_arg, zone_name):
        item_points = points.get(item.id)
        if item_points is None:
            return [_point(date_from_arg, balance=0, market=None)]
        if date_from_arg in item_points:
            value = item_points[date_from_arg]
            if value is None:
                return []
            return [value]
        # По умолчанию для балансовых объектов стоимость не важна — остаток
        # переигрывается по операциям.
        return [_point(date_from_arg, balance=0, market=None)]

    def fake_rate(rate_date, currency_code, db):
        value = rates.get((rate_date, currency_code))
        if value is None:
            value = rates.get(currency_code)
        return value

    with (
        patch.object(
            main,
            "today_in_timezone",
            return_value=datetime(
                TODAY.year, TODAY.month, TODAY.day, 12, tzinfo=MOSCOW
            ),
        ),
        patch.object(main, "_build_item_cost_history", side_effect=fake_cost_history),
        patch.object(main, "_get_fx_rate_for_date", side_effect=fake_rate),
    ):
        return main.build_capital_change_factors(
            _FakeDb(items, transactions, categories),
            USER,
            date_from,
            date_to,
            selected_item_ids=selected_item_ids,
        )


def _factor(report, key: str):
    return next(factor for factor in report.factors if factor.key == key)


class BuildCapitalChangeFactorsTest(unittest.TestCase):
    def test_income_expense_and_carveouts_without_double_counting(self):
        items = [
            _item(1, "ASSET", "bank_account", "Счёт", initial_balance_minor=1_000_000)
        ]
        categories = [
            _cat(1, "Доходы"),
            _cat(2, "Зарплата", 1),
            _cat(3, "Купонный доход от облигаций", 1),
            _cat(4, "Дивиденды", 1),
            _cat(5, "Расходы"),
            _cat(6, "Питание", 5),
            _cat(7, "Кредиты"),
            _cat(8, "Оплата плановых процентов по кредитам", 7),
        ]
        transactions = [
            _tx(1, "INCOME", 1, 50_000, date(2026, 12, 1), category_id=2),
            _tx(2, "INCOME", 1, 20_000, date(2026, 12, 2), category_id=3),
            _tx(3, "INCOME", 1, 10_000, date(2026, 12, 3), category_id=4),
            _tx(4, "EXPENSE", 1, 30_000, date(2026, 12, 4), category_id=6),
            _tx(5, "EXPENSE", 1, 5_000, date(2026, 12, 5), category_id=8),
        ]

        report = _build(items, transactions, categories)

        self.assertEqual(report.opening_rub_cents, 1_000_000)
        self.assertEqual(report.change_rub_cents, 45_000)
        self.assertEqual(report.closing_rub_cents, 1_045_000)
        self.assertEqual(_factor(report, "income").amount_rub_cents, 50_000)
        self.assertEqual(_factor(report, "expenses").amount_rub_cents, -30_000)
        self.assertEqual(_factor(report, "coupons").amount_rub_cents, 20_000)
        self.assertEqual(_factor(report, "dividends").amount_rub_cents, 10_000)
        self.assertEqual(_factor(report, "debt_interest").amount_rub_cents, -5_000)
        self.assertEqual(_factor(report, "unexplained").amount_rub_cents, 0)
        self.assertEqual(
            report.opening_rub_cents
            + sum(f.amount_rub_cents for f in report.factors),
            report.closing_rub_cents,
        )
        self.assertTrue(report.reconciled)
        self.assertEqual(len(_factor(report, "coupons").objects[0].operations), 1)

    def test_closed_before_period_and_archived_items_are_excluded(self):
        items = [
            _item(1, "ASSET", "bank_account", "Счёт", initial_balance_minor=1_000_000),
            _item(
                2,
                "ASSET",
                "deposit",
                "Закрытый вклад",
                initial_balance_minor=5_000_000,
                closed_at=datetime(2026, 11, 1, 0, 0),
            ),
            _item(
                3,
                "ASSET",
                "deposit",
                "Удалённый вклад",
                initial_balance_minor=7_000_000,
                archived_at=datetime(2026, 11, 1, 0, 0),
            ),
        ]
        transactions = [
            _tx(1, "INCOME", 1, 50_000, date(2026, 12, 1)),
        ]

        report = _build(items, transactions)

        self.assertEqual(report.opening_rub_cents, 1_000_000)
        self.assertEqual(report.closing_rub_cents, 1_050_000)
        object_names = {
            obj.name
            for factor in report.factors
            for obj in factor.objects
        }
        self.assertNotIn("Закрытый вклад", object_names)
        self.assertNotIn("Удалённый вклад", object_names)

    def test_deposit_closed_during_period_has_zero_closing_value(self):
        items = [
            _item(
                1,
                "ASSET",
                "deposit",
                "Вклад",
                initial_balance_minor=5_000_000,
                closed_at=datetime(2026, 12, 10, 0, 0),
            ),
        ]

        report = _build(items, [])

        self.assertEqual(report.opening_rub_cents, 5_000_000)
        self.assertEqual(report.closing_rub_cents, 0)
        self.assertEqual(report.change_rub_cents, -5_000_000)
        self.assertTrue(report.reconciled)

    def test_consumption_asset_purchase_revalues_to_first_market_value(self):
        items = [
            _item(1, "ASSET", "bank_account", "Счёт", initial_balance_minor=1_000_000),
            _item(
                2,
                "ASSET",
                "electronics",
                "Ноутбук",
                open_date=date(2026, 12, 1),
                history_status="NEW",
                initial_balance_minor=0,
            ),
        ]
        categories = [_cat(10, "Прочие расходы")]
        transactions = [
            _tx(
                1,
                "EXPENSE",
                1,
                100_000,
                date(2026, 12, 1),
                category_id=10,
                related_item_id=2,
                asset_link_type="ASSET_PURCHASE",
                source="AUTO_ITEM_OPENING",
            )
        ]
        points = {2: {D1: _point(D1, balance=0, market=70_000)}}

        report = _build(items, transactions, categories, points=points)

        self.assertEqual(report.opening_rub_cents, 1_000_000)
        self.assertEqual(report.closing_rub_cents, 970_000)
        self.assertEqual(report.change_rub_cents, 70_000 - 100_000)
        self.assertEqual(
            _factor(report, "market_revaluation").amount_rub_cents,
            -30_000,
        )
        self.assertEqual(
            _factor(report, "accounting_composition").amount_rub_cents,
            0,
        )
        self.assertEqual(_factor(report, "expenses").amount_rub_cents, 0)
        self.assertEqual(_factor(report, "unexplained").amount_rub_cents, 0)
        self.assertTrue(report.reconciled)

    def test_first_market_value_without_inflow_is_accounting_composition(self):
        items = [
            _item(1, "ASSET", "bank_account", "Счёт", initial_balance_minor=1_000_000),
            _item(
                2,
                "ASSET",
                "electronics",
                "Ноутбук",
                open_date=date(2026, 12, 5),
                history_status="NEW",
                initial_balance_minor=0,
            ),
        ]
        points = {2: {D1: _point(D1, balance=0, market=70_000)}}

        report = _build(items, [], points=points)

        self.assertEqual(report.opening_rub_cents, 1_000_000)
        self.assertEqual(report.closing_rub_cents, 1_070_000)
        self.assertEqual(report.change_rub_cents, 70_000)
        self.assertEqual(
            _factor(report, "accounting_composition").amount_rub_cents,
            70_000,
        )
        self.assertEqual(_factor(report, "market_revaluation").amount_rub_cents, 0)
        self.assertEqual(_factor(report, "unexplained").amount_rub_cents, 0)
        self.assertTrue(report.reconciled)

    def test_consumption_asset_sale_revalues_to_sale_proceeds(self):
        items = [
            _item(1, "ASSET", "bank_account", "Счёт", initial_balance_minor=1_000_000),
            _item(
                2,
                "ASSET",
                "electronics",
                "Ноутбук",
                initial_balance_minor=0,
            ),
        ]
        categories = [_cat(10, "Прочие доходы")]
        transactions = [
            _tx(
                1,
                "INCOME",
                1,
                50_000,
                date(2026, 12, 5),
                category_id=10,
                related_item_id=2,
                asset_link_type="ASSET_SALE",
            )
        ]
        points = {
            2: {
                D0: _point(D0, balance=0, market=70_000),
                D1: _point(D1, balance=0, market=0),
            }
        }

        report = _build(items, transactions, categories, points=points)

        self.assertEqual(report.opening_rub_cents, 1_070_000)
        self.assertEqual(report.closing_rub_cents, 1_050_000)
        self.assertEqual(report.change_rub_cents, -20_000)
        self.assertEqual(
            _factor(report, "market_revaluation").amount_rub_cents,
            -20_000,
        )
        self.assertEqual(_factor(report, "income").amount_rub_cents, 0)
        self.assertEqual(_factor(report, "unexplained").amount_rub_cents, 0)
        self.assertTrue(report.reconciled)

    def test_purchase_with_market_difference_creates_market_revaluation(self):
        items = [
            _item(1, "ASSET", "bank_account", "Счёт", initial_balance_minor=1_000_000),
            _item(
                2,
                "ASSET",
                "securities",
                "Акции",
                open_date=date(2026, 12, 1),
                history_status="NEW",
                instrument_id="SBER",
            ),
        ]
        transactions = [
            _tx(
                1,
                "TRANSFER",
                1,
                100_000,
                date(2026, 12, 1),
                counterparty_item_id=2,
                amount_counterparty=100_000,
            )
        ]
        points = {2: {D1: _point(D1, balance=0, market=120_000)}}

        report = _build(items, transactions, points=points)

        self.assertEqual(report.opening_rub_cents, 1_000_000)
        self.assertEqual(report.closing_rub_cents, 1_020_000)
        self.assertEqual(_factor(report, "market_revaluation").amount_rub_cents, 20_000)
        self.assertEqual(_factor(report, "expenses").amount_rub_cents, 0)
        self.assertEqual(_factor(report, "income").amount_rub_cents, 0)
        self.assertEqual(_factor(report, "unexplained").amount_rub_cents, 0)
        self.assertTrue(report.reconciled)

    def test_equal_value_purchase_and_principal_repayment_have_zero_effect(self):
        items = [
            _item(1, "ASSET", "bank_account", "Счёт", initial_balance_minor=1_000_000),
            _item(
                2,
                "ASSET",
                "securities",
                "Акции",
                open_date=date(2026, 12, 1),
                history_status="NEW",
                instrument_id="SBER",
            ),
            _item(
                3,
                "LIABILITY",
                "consumer_loan",
                "Кредит",
                initial_balance_minor=300_000,
            ),
        ]
        transactions = [
            _tx(
                1,
                "TRANSFER",
                1,
                100_000,
                date(2026, 12, 1),
                counterparty_item_id=2,
                amount_counterparty=100_000,
            ),
            _tx(
                2,
                "TRANSFER",
                1,
                50_000,
                date(2026, 12, 2),
                counterparty_item_id=3,
                amount_counterparty=50_000,
            ),
        ]
        points = {2: {D1: _point(D1, balance=0, market=100_000)}}

        report = _build(items, transactions, points=points)

        self.assertEqual(report.opening_rub_cents, 700_000)
        self.assertEqual(report.closing_rub_cents, 700_000)
        self.assertEqual(report.change_rub_cents, 0)
        for factor in report.factors:
            self.assertEqual(factor.amount_rub_cents, 0, factor.key)
        self.assertTrue(report.reconciled)

    def test_currency_revaluation(self):
        items = [
            _item(
                1,
                "ASSET",
                "bank_account",
                "Валютный счёт",
                currency_code="USD",
                initial_balance_minor=10_000,
            )
        ]
        rates = {(D0, "USD"): 80.0, (D1, "USD"): 90.0}

        report = _build(items, rates=rates)

        self.assertEqual(report.opening_rub_cents, 800_000)
        self.assertEqual(report.closing_rub_cents, 900_000)
        self.assertEqual(
            _factor(report, "currency_revaluation").amount_rub_cents, 100_000
        )
        self.assertEqual(_factor(report, "market_revaluation").amount_rub_cents, 0)
        self.assertEqual(_factor(report, "unexplained").amount_rub_cents, 0)
        self.assertTrue(report.reconciled)

    def test_new_item_opening_is_accounting_composition(self):
        items = [
            _item(1, "ASSET", "bank_account", "Старый счёт", initial_balance_minor=100_000),
            _item(
                2,
                "ASSET",
                "cash",
                "Наличные",
                open_date=date(2026, 12, 2),
                history_status="NEW",
                initial_balance_minor=50_000,
            ),
        ]
        categories = [_cat(10, "Прочие доходы")]
        transactions = [
            _tx(
                1,
                "INCOME",
                2,
                50_000,
                date(2026, 12, 2),
                category_id=10,
                source="AUTO_ITEM_OPENING",
            )
        ]

        report = _build(items, transactions, categories)

        self.assertEqual(report.opening_rub_cents, 100_000)
        self.assertEqual(report.closing_rub_cents, 150_000)
        self.assertEqual(
            _factor(report, "accounting_composition").amount_rub_cents, 50_000
        )
        self.assertEqual(_factor(report, "income").amount_rub_cents, 0)
        self.assertEqual(_factor(report, "unexplained").amount_rub_cents, 0)
        self.assertTrue(report.reconciled)

    def test_actualization_category_is_adjustment_not_income(self):
        items = [
            _item(1, "ASSET", "bank_account", "Счёт", initial_balance_minor=100_000)
        ]
        categories = [_cat(11, "Доходы от актуализации счетов")]
        transactions = [
            _tx(
                1,
                "INCOME",
                1,
                30_000,
                date(2026, 12, 5),
                category_id=11,
            )
        ]

        report = _build(items, transactions, categories)

        self.assertEqual(_factor(report, "adjustments").amount_rub_cents, 30_000)
        self.assertEqual(_factor(report, "income").amount_rub_cents, 0)
        self.assertEqual(report.closing_rub_cents, 130_000)

    def test_empty_period_before_accounting_start(self):
        items = [_item(1, "ASSET", "cash", "Наличные", initial_balance_minor=100_000)]

        report = _build(
            items,
            date_from=date(2025, 1, 1),
            date_to=date(2025, 1, 31),
        )

        self.assertEqual(report.opening_rub_cents, 0)
        self.assertEqual(report.closing_rub_cents, 0)
        self.assertFalse(report.has_data)
        self.assertTrue(report.reconciled)
        self.assertEqual(len(report.factors), 11)

    def test_missing_rate_lists_unvalued_without_breaking_reconciliation(self):
        items = [
            _item(1, "ASSET", "cash", "Наличные", initial_balance_minor=100_000),
            _item(
                2,
                "ASSET",
                "bank_account",
                "Евро",
                currency_code="EUR",
                initial_balance_minor=10_000,
            ),
        ]

        report = _build(items, rates={})

        self.assertEqual(report.opening_rub_cents, 100_000)
        self.assertEqual(report.closing_rub_cents, 100_000)
        self.assertEqual([entry.id for entry in report.unvalued_items], [2, 2])
        self.assertTrue(report.reconciled)

    def test_item_filter_limits_report_to_selected_objects(self):
        items = [
            _item(1, "ASSET", "bank_account", "Счёт 1", initial_balance_minor=1_000_000),
            _item(2, "ASSET", "bank_account", "Счёт 2", initial_balance_minor=500_000),
        ]
        categories = [_cat(1, "Питание")]
        transactions = [
            _tx(1, "EXPENSE", 1, 100_000, date(2026, 12, 2), category_id=1),
            _tx(2, "EXPENSE", 2, 50_000, date(2026, 12, 3), category_id=1),
        ]

        report = _build(
            items,
            transactions,
            categories,
            selected_item_ids=[1],
        )

        self.assertEqual(report.opening_rub_cents, 1_000_000)
        self.assertEqual(report.closing_rub_cents, 900_000)
        self.assertEqual(_factor(report, "expenses").amount_rub_cents, -100_000)
        self.assertEqual(_factor(report, "expenses").objects[0].item_id, 1)
        self.assertTrue(report.reconciled)

    def test_filter_boundary_transfer_is_transfers_factor(self):
        items = [
            _item(1, "ASSET", "bank_account", "Счёт 1", initial_balance_minor=1_000_000),
            _item(2, "ASSET", "bank_account", "Счёт 2", initial_balance_minor=0),
        ]
        transactions = [
            _tx(
                1,
                "TRANSFER",
                1,
                100_000,
                date(2026, 12, 2),
                counterparty_item_id=2,
                amount_counterparty=100_000,
            )
        ]

        only_first = _build(
            items,
            transactions,
            selected_item_ids=[1],
        )
        self.assertEqual(only_first.opening_rub_cents, 1_000_000)
        self.assertEqual(only_first.closing_rub_cents, 900_000)
        self.assertEqual(
            _factor(only_first, "transfers").amount_rub_cents,
            -100_000,
        )
        self.assertEqual(
            _factor(only_first, "accounting_composition").amount_rub_cents,
            0,
        )
        self.assertEqual(_factor(only_first, "unexplained").amount_rub_cents, 0)
        self.assertTrue(only_first.reconciled)

        only_second = _build(
            items,
            transactions,
            selected_item_ids=[2],
        )
        self.assertEqual(only_second.opening_rub_cents, 0)
        self.assertEqual(only_second.closing_rub_cents, 100_000)
        self.assertEqual(
            _factor(only_second, "transfers").amount_rub_cents,
            100_000,
        )
        self.assertEqual(
            _factor(only_second, "accounting_composition").amount_rub_cents,
            0,
        )
        transfer_objects = _factor(
            only_second, "transfers"
        ).objects
        self.assertEqual(len(transfer_objects), 1)
        self.assertEqual(transfer_objects[0].amount_rub_cents, 100_000)
        self.assertEqual(
            [op.transaction_id for op in transfer_objects[0].operations],
            [1],
        )
        self.assertTrue(only_second.reconciled)

        both = _build(items, transactions, selected_item_ids=[1, 2])
        self.assertEqual(both.opening_rub_cents, 1_000_000)
        self.assertEqual(both.closing_rub_cents, 1_000_000)
        self.assertEqual(_factor(both, "transfers").amount_rub_cents, 0)
        for factor in both.factors:
            self.assertEqual(factor.amount_rub_cents, 0, factor.key)
        self.assertTrue(both.reconciled)


if __name__ == "__main__":
    unittest.main()
