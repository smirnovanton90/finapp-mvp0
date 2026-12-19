import unittest
from types import SimpleNamespace
from unittest.mock import patch

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from transactions import Transaction, _apply_transaction_list_filters, acquisition_filter


class InvestmentFlowTest(unittest.TestCase):
    def test_incoming_transfer_is_purchase_only_for_traded_instruments(self):
        with Session(create_engine("sqlite://")) as db:
            conn = db.connection()
            conn.exec_driver_sql("""CREATE TABLE transactions (
                id INTEGER, direction TEXT, counterparty_item_id INTEGER,
                related_item_id INTEGER, asset_link_type TEXT, deleted_at TEXT,
                transaction_type TEXT DEFAULT 'ACTUAL', is_split_parent BOOLEAN DEFAULT 0
            )""")
            conn.exec_driver_sql("""INSERT INTO transactions
                (id, direction, counterparty_item_id, related_item_id, asset_link_type) VALUES
                (1, 'TRANSFER', 7, NULL, NULL),
                (2, 'EXPENSE', NULL, 7, 'ASSET_INVESTMENT'),
                (3, 'EXPENSE', NULL, 8, 'ASSET_INVESTMENT'),
                (4, 'EXPENSE', NULL, 7, 'ASSET_PURCHASE'),
                (5, 'TRANSFER', 8, NULL, NULL)""")
            for code, instrument, traded in [
                ("bank_card", None, False), ("bonds", "RU1", True),
                ("securities", "SBER", True), ("crypto", "btc", True),
                ("bonds", None, False),
            ]:
                asset = SimpleNamespace(id=7, type_code=code, instrument_id=instrument)
                with self.subTest(asset=asset), patch("transactions._load_item", return_value=asset):
                    ids = select(Transaction.id).order_by(Transaction.id)
                    purchases = db.scalars(ids.where(acquisition_filter(asset))).all()
                    self.assertEqual(purchases, [1, 4] if traded else [4])
                    flow = _apply_transaction_list_filters(
                        ids, db=db, user=SimpleNamespace(id=1),
                        asset_flow_item_id=7, asset_flow="investment",
                    )
                    self.assertEqual(db.scalars(flow).all(), [1, 2, 4] if traded else [2])
