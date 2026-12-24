"""FIN-261: отчёт «Структура капитала — круговые диаграммы»."""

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

MOSCOW = ZoneInfo("Europe/Moscow")
TODAY = date(2026, 12, 24)
USER = SimpleNamespace(
    id=1,
    timezone="Europe/Moscow",
    timezone_auto=False,
    accounting_start_date=date(2025, 6, 24),
)


class _Query:
    def __init__(self, items):
        self._items = items

    def filter(self, *args, **kwargs):
        return self

    def all(self):
        return list(self._items)


class _FakeDb:
    def __init__(self, items):
        self._items = items

    def query(self, model):
        return _Query(self._items)


def _item(
    item_id: int,
    kind: str,
    type_code: str,
    name: str,
    *,
    currency_code: str = "RUB",
    open_date: date = date(2025, 7, 1),
    card_account_id: int | None = None,
    card_kind: str | None = None,
    counterparty_id: int | None = None,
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
        card_account_id=card_account_id,
        card_kind=card_kind,
        counterparty_id=counterparty_id,
        closed_at=closed_at,
        archived_at=archived_at,
    )


def _point(balance: int = 0, market: int | None = None):
    return SimpleNamespace(balance_rub=balance, market_rub=market)


def _build(items, points_by_id, rates=None, report_date=TODAY):
    rates = rates or {}

    def fake_cost_history(db, user_id, item, date_from, date_to, zone_name):
        point = points_by_id.get(item.id)
        return [] if point is None else [point]

    def fake_rate(rate_date, currency_code, db):
        return rates.get(currency_code)

    with (
        patch.object(
            main,
            "today_in_timezone",
            return_value=datetime(TODAY.year, TODAY.month, TODAY.day, 12, tzinfo=MOSCOW),
        ),
        patch.object(main, "_build_item_cost_history", side_effect=fake_cost_history),
        patch.object(main, "_get_fx_rate_for_date", side_effect=fake_rate),
    ):
        return main.build_capital_structure(_FakeDb(items), USER, report_date)


class _EmptyQuery:
    def filter(self, *args, **kwargs):
        return self

    def join(self, *args, **kwargs):
        return self

    def outerjoin(self, *args, **kwargs):
        return self

    def order_by(self, *args, **kwargs):
        return self

    def all(self):
        return []


class _EmptyDb:
    def query(self, *args, **kwargs):
        return _EmptyQuery()


class CostHistoryClosedItemsTest(unittest.TestCase):
    def test_closed_item_history_is_zero_from_close_date(self):
        item = SimpleNamespace(
            id=1,
            kind="ASSET",
            type_code="deposit",
            name="Вклад",
            currency_code="RUB",
            open_date=date(2026, 12, 1),
            history_status="HISTORICAL",
            initial_balance_minor=100000,
            current_balance_minor=100000,
            primary_value_kind="BALANCE",
            position_lots=None,
            lot_size=None,
            instrument_id=None,
            instrument_board_id=None,
            quantity_units=None,
            opening_counterparty_item_id=None,
            closed_at=datetime(2026, 12, 10, 0, 0),
            archived_at=None,
        )
        with patch.object(main, "_get_fx_rate_for_date", return_value=1.0):
            points = main._build_item_cost_history(
                _EmptyDb(),
                1,
                item,
                date(2026, 12, 8),
                date(2026, 12, 12),
                "Europe/Moscow",
            )
        by_date = {point.date: point for point in points}
        self.assertEqual(by_date["2026-12-08"].balance_rub, 100000)
        self.assertEqual(by_date["2026-12-09"].balance_rub, 100000)
        for closed_day in ("2026-12-10", "2026-12-11", "2026-12-12"):
            self.assertEqual(by_date[closed_day].balance_rub, 0)
            self.assertEqual(by_date[closed_day].market_rub, 0)
            self.assertEqual(by_date[closed_day].acquisition_rub, 0)
            self.assertEqual(by_date[closed_day].invested_rub, 0)


class BuildCapitalStructureTest(unittest.TestCase):
    def test_groups_by_type_and_reconciles_totals(self):
        items = [
            _item(1, "ASSET", "bank_account", "Основной счёт"),
            _item(2, "ASSET", "cash", "Наличные"),
            _item(3, "ASSET", "car", "Машина"),
            _item(4, "ASSET", "e_wallet", "Доллары", currency_code="USD"),
            _item(5, "ASSET", "bank_card", "Кредитка", card_kind="CREDIT"),
            _item(6, "ASSET", "counterparty_settlements", "Взаиморасчёты"),
            _item(7, "LIABILITY", "mortgage", "Ипотека"),
            _item(8, "LIABILITY", "consumer_loan", "Кредит"),
            # Привязанная к счёту карта не должна дублировать капитал.
            _item(
                9,
                "ASSET",
                "bank_card",
                "Карта к счёту",
                card_account_id=1,
                card_kind="DEBIT",
            ),
            # Нулевой остаток не попадает в круги.
            _item(10, "ASSET", "cash", "Пустой кошелёк"),
        ]
        points = {
            1: _point(balance=10_000_000),
            2: _point(balance=5_000_000),
            3: _point(balance=0, market=30_000_000),
            4: _point(balance=10_000),  # 100 USD * 80 = 8 000 RUB
            5: _point(balance=-2_000_000),
            6: _point(balance=-500_000),
            7: _point(balance=15_000_000),
            8: _point(balance=3_000_000),
            9: _point(balance=999_000_000),
            10: _point(balance=0),
        }

        out = _build(items, points, rates={"USD": 80.0})

        self.assertEqual(out.assets.total_rub_cents, 45_800_000)
        self.assertEqual(out.liabilities.total_rub_cents, 20_500_000)
        self.assertEqual(out.net_rub_cents, 25_300_000)
        self.assertEqual(out.unvalued_items, [])

        # Сумма итогов групп совпадает с итогом стороны.
        for side in (out.assets, out.liabilities):
            self.assertEqual(
                sum(group.total_rub_cents for group in side.groups),
                side.total_rub_cents,
            )
            for group in side.groups:
                self.assertEqual(
                    sum(item.value_rub_cents or 0 for item in group.items),
                    group.total_rub_cents,
                )

        self.assertEqual(
            [group.type_code for group in out.assets.groups],
            ["car", "bank_account", "cash", "e_wallet"],
        )
        self.assertEqual(
            [group.type_code for group in out.liabilities.groups],
            ["mortgage", "consumer_loan", "bank_card_credit", "counterparty_settlements"],
        )
        self.assertEqual(out.assets.groups[0].items[0].name, "Машина")
        self.assertEqual(out.assets.groups[0].items[0].value_rub_cents, 30_000_000)

        liability_types = {
            group.type_code: group for group in out.liabilities.groups
        }
        credit_card = liability_types["bank_card_credit"]
        self.assertEqual(credit_card.kind, "LIABILITY")
        self.assertEqual(credit_card.items[0].card_kind, "CREDIT")
        self.assertEqual(credit_card.items[0].value_rub_cents, 2_000_000)
        self.assertEqual(credit_card.items[0].value_currency_cents, 2_000_000)

        # У валютного объекта сумма в валюте актива не равна рублёвой оценке.
        usd_wallet = next(
            group for group in out.assets.groups if group.type_code == "e_wallet"
        ).items[0]
        self.assertEqual(usd_wallet.currency_code, "USD")
        self.assertEqual(usd_wallet.value_currency_cents, 10_000)
        self.assertEqual(usd_wallet.value_rub_cents, 800_000)

        # Привязанная карта и нулевой кошелёк отсутствуют в группах.
        all_item_ids = {
            item.id
            for side in (out.assets, out.liabilities)
            for group in side.groups
            for item in group.items
        }
        self.assertNotIn(9, all_item_ids)
        self.assertNotIn(10, all_item_ids)

    def test_negative_net_worth_still_splits_shares_within_each_side(self):
        items = [
            _item(1, "ASSET", "cash", "Наличные"),
            _item(2, "LIABILITY", "mortgage", "Ипотека"),
        ]
        points = {
            1: _point(balance=1_000_000),
            2: _point(balance=5_000_000),
        }

        out = _build(items, points)

        self.assertEqual(out.assets.total_rub_cents, 1_000_000)
        self.assertEqual(out.liabilities.total_rub_cents, 5_000_000)
        self.assertEqual(out.net_rub_cents, -4_000_000)
        self.assertEqual(out.liabilities.groups[0].type_code, "mortgage")

    def test_negative_liability_and_negative_asset_are_placed_by_net_sign(self):
        items = [
            _item(1, "LIABILITY", "private_loan", "Переплата по займу"),
            _item(2, "ASSET", "bank_account", "Овердрафт"),
        ]
        points = {
            1: _point(balance=-700_000),
            2: _point(balance=-300_000),
        }

        out = _build(items, points)

        self.assertEqual(out.assets.total_rub_cents, 700_000)
        self.assertEqual(out.liabilities.total_rub_cents, 300_000)
        self.assertEqual(out.net_rub_cents, 400_000)
        self.assertEqual(out.assets.groups[0].type_code, "private_loan")
        self.assertEqual(out.liabilities.groups[0].type_code, "bank_account")

    def test_period_before_accounting_start_is_empty(self):
        items = [_item(1, "ASSET", "cash", "Наличные")]
        points = {1: _point(balance=1_000_000)}

        out = _build(items, points, report_date=date(2025, 1, 1))

        self.assertEqual(out.assets.total_rub_cents, 0)
        self.assertEqual(out.liabilities.total_rub_cents, 0)
        self.assertEqual(out.net_rub_cents, 0)
        self.assertEqual(out.assets.groups, [])
        self.assertEqual(out.liabilities.groups, [])

    def test_future_date_uses_today_valuation(self):
        items = [_item(1, "ASSET", "bank_account", "Счёт")]
        points = {1: _point(balance=1_000_000)}
        seen_dates: list[date] = []

        def fake_cost_history(db, user_id, item, date_from, date_to, zone_name):
            seen_dates.append(date_from)
            return [points[item.id]]

        with (
            patch.object(
                main,
                "today_in_timezone",
                return_value=datetime(TODAY.year, TODAY.month, TODAY.day, 12, tzinfo=MOSCOW),
            ),
            patch.object(main, "_build_item_cost_history", side_effect=fake_cost_history),
        ):
            out = main.build_capital_structure(
                _FakeDb(items), USER, date(2027, 1, 15)
            )

        self.assertEqual(out.date, date(2027, 1, 15))
        self.assertEqual(seen_dates, [TODAY])
        self.assertEqual(out.assets.total_rub_cents, 1_000_000)

    def test_closed_and_archived_items_are_excluded_from_current_structure(self):
        items = [
            _item(1, "ASSET", "bank_account", "Активный счёт"),
            _item(
                2,
                "ASSET",
                "deposit",
                "Закрытый вклад",
                closed_at=datetime(2026, 12, 1, 0, 0),
            ),
            _item(
                3,
                "ASSET",
                "deposit",
                "Удалённый вклад",
                archived_at=datetime(2026, 12, 1, 0, 0),
            ),
        ]
        points = {
            1: _point(balance=1_000_000),
            2: _point(balance=5_000_000),
            3: _point(balance=7_000_000),
        }

        out = _build(items, points, report_date=TODAY)

        self.assertEqual(out.assets.total_rub_cents, 1_000_000)
        self.assertEqual(out.net_rub_cents, 1_000_000)
        names = [
            item.name
            for group in out.assets.groups
            for item in group.items
        ]
        self.assertEqual(names, ["Активный счёт"])

        # До даты закрытия вклад ещё входит в историческую структуру.
        historical = _build(items, points, report_date=date(2026, 11, 30))
        historical_names = {
            item.name
            for group in historical.assets.groups
            for item in group.items
        }
        self.assertIn("Закрытый вклад", historical_names)
        self.assertNotIn("Удалённый вклад", historical_names)

    def test_missing_rate_puts_item_into_unvalued_without_breaking_totals(self):
        items = [
            _item(1, "ASSET", "cash", "Наличные"),
            _item(2, "ASSET", "e_wallet", "Евро", currency_code="EUR"),
        ]
        points = {
            1: _point(balance=1_000_000),
            2: _point(balance=500_000),
        }

        out = _build(items, points, rates={})

        self.assertEqual(out.assets.total_rub_cents, 1_000_000)
        self.assertEqual(out.net_rub_cents, 1_000_000)
        self.assertEqual([item.id for item in out.unvalued_items], [2])
        self.assertIsNone(out.unvalued_items[0].value_rub_cents)


if __name__ == "__main__":
    unittest.main()
