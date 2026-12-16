"""Покупка и продажа капитальных активов становятся переводами.

Остатки денег не пересчитываются: у расхода и у перевода со счёта оплаты
дельта на денежном счёте одна и та же, а рыночный актив сальдо не ведёт.
Техника остаётся расходом, но в категории, которую отчёт не прячет.

Revision ID: a8b9c0d1e2f3
Revises: z7a8b9c0d1e2
Create Date: 2026-12-16
"""

from __future__ import annotations

from alembic import op

revision = "a8b9c0d1e2f3"
down_revision = "z7a8b9c0d1e2"
branch_labels = None
depends_on = None

_CAPITAL_CODES = (
    "deposit",
    "savings_account",
    "brokerage",
    "securities",
    "bonds",
    "etf",
    "bpif",
    "pif",
    "iis",
    "precious_metals",
    "crypto",
    "loan_to_third_party",
    "counterparty_settlements",
    "real_estate",
    "townhouse",
    "land_plot",
    "garage",
    "commercial_real_estate",
    "real_estate_share",
    "car",
    "motorcycle",
    "boat",
    "trailer",
    "special_vehicle",
    "jewelry",
    "art",
    "collectibles",
    "other_valuables",
    "npf",
    "investment_life_insurance",
    "business_share",
    "sole_proprietor",
    "other_asset",
)
_CAPITAL_SQL = ", ".join(f"'{code}'" for code in _CAPITAL_CODES)

_NOT_COMMISSION = """
    AND COALESCE(t.source, '') <> 'AUTO_ITEM_COMMISSION'
    AND NOT EXISTS (
        SELECT 1 FROM categories c
        WHERE c.id = t.category_id
          AND c.name = 'Комиссии от торговли на финансовом рынке'
    )
"""


def upgrade() -> None:
    op.execute(
        f"""
        UPDATE transactions AS t
        SET
            direction = 'TRANSFER',
            counterparty_item_id = t.related_item_id,
            counterparty_quantity_lots = CASE
                WHEN a.type_code IN ('securities', 'bonds', 'etf', 'bpif', 'pif', 'precious_metals')
                THEN t.primary_quantity_lots ELSE NULL END,
            counterparty_quantity_units = CASE
                WHEN a.type_code = 'crypto' THEN t.primary_quantity_units ELSE NULL END,
            primary_quantity_lots = NULL,
            primary_quantity_units = NULL,
            amount_counterparty = t.amount_rub,
            category_id = NULL,
            counterparty_id = NULL,
            related_item_id = CASE
                WHEN t.source IN ('AUTO_ITEM_OPENING', 'AUTO_ITEM_CLOSING')
                THEN t.related_item_id ELSE NULL END,
            asset_link_type = NULL
        FROM items AS a
        WHERE t.related_item_id = a.id
          AND t.deleted_at IS NULL
          AND t.asset_link_type = 'ASSET_PURCHASE'
          AND t.direction = 'EXPENSE'
          AND t.primary_item_id <> a.id
          AND a.type_code IN ({_CAPITAL_SQL})
          {_NOT_COMMISSION}
        """
    )
    op.execute(
        f"""
        UPDATE transactions AS t
        SET
            direction = 'TRANSFER',
            counterparty_item_id = t.primary_item_id,
            counterparty_card_item_id = t.primary_card_item_id,
            primary_item_id = t.related_item_id,
            primary_card_item_id = NULL,
            primary_quantity_lots = CASE
                WHEN a.type_code IN ('securities', 'bonds', 'etf', 'bpif', 'pif', 'precious_metals')
                THEN t.primary_quantity_lots ELSE NULL END,
            primary_quantity_units = CASE
                WHEN a.type_code = 'crypto' THEN t.primary_quantity_units ELSE NULL END,
            counterparty_quantity_lots = NULL,
            counterparty_quantity_units = NULL,
            amount_counterparty = t.amount_rub,
            category_id = NULL,
            counterparty_id = NULL,
            related_item_id = CASE
                WHEN t.source IN ('AUTO_ITEM_OPENING', 'AUTO_ITEM_CLOSING')
                THEN t.related_item_id ELSE NULL END,
            asset_link_type = NULL
        FROM items AS a
        WHERE t.related_item_id = a.id
          AND t.deleted_at IS NULL
          AND t.asset_link_type = 'ASSET_SALE'
          AND t.direction = 'INCOME'
          AND t.primary_item_id <> a.id
          AND a.type_code IN ({_CAPITAL_SQL})
          {_NOT_COMMISSION}
        """
    )
    op.execute(
        """
        UPDATE transactions AS t
        SET category_id = (
            SELECT c.id FROM categories c
            WHERE c.name = 'Прочие расходы'
              AND c.owner_user_id IS NULL
              AND c.archived_at IS NULL
            ORDER BY c.id
            LIMIT 1
        )
        FROM items AS a
        WHERE t.related_item_id = a.id
          AND t.deleted_at IS NULL
          AND a.type_code = 'electronics'
          AND t.asset_link_type = 'ASSET_PURCHASE'
          AND t.direction = 'EXPENSE'
          AND EXISTS (
              SELECT 1 FROM categories cur
              WHERE cur.id = t.category_id AND cur.name = 'Приобретение активов'
          )
          AND EXISTS (
              SELECT 1 FROM categories c
              WHERE c.name = 'Прочие расходы'
                AND c.owner_user_id IS NULL
                AND c.archived_at IS NULL
          )
        """
    )
    op.execute(
        """
        UPDATE transactions AS t
        SET category_id = (
            SELECT c.id FROM categories c
            WHERE c.name = 'Прочие доходы'
              AND c.owner_user_id IS NULL
              AND c.archived_at IS NULL
            ORDER BY c.id
            LIMIT 1
        )
        FROM items AS a
        WHERE t.related_item_id = a.id
          AND t.deleted_at IS NULL
          AND a.type_code = 'electronics'
          AND t.asset_link_type = 'ASSET_SALE'
          AND t.direction = 'INCOME'
          AND EXISTS (
              SELECT 1 FROM categories cur
              WHERE cur.id = t.category_id AND cur.name = 'Продажа активов'
          )
          AND EXISTS (
              SELECT 1 FROM categories c
              WHERE c.name = 'Прочие доходы'
                AND c.owner_user_id IS NULL
                AND c.archived_at IS NULL
          )
        """
    )


def downgrade() -> None:
    # Обратное восстановление категории и направления по одним полям перевода неоднозначно.
    pass
