"""Transaction amounts must never be multiplied by 100 when already in minor units."""

from __future__ import annotations

import sys
import unittest
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ai_chat import orchestrator, tool_bridge  # noqa: E402
from mcp_server import services  # noqa: E402


class CoerceAmountMinorTests(unittest.TestCase):
    def test_integer_minor_units_are_kept_as_is(self) -> None:
        self.assertEqual(services.coerce_amount_minor(212), 212)  # $2.12
        self.assertEqual(services.coerce_amount_minor(250), 250)  # 2.50 RUB
        self.assertEqual(services.coerce_amount_minor(21200), 21200)  # $212.00
        self.assertEqual(services.coerce_amount_minor("212"), 212)

    def test_fractional_major_units_are_converted_once(self) -> None:
        self.assertEqual(services.coerce_amount_minor(2.12), 212)
        self.assertEqual(services.coerce_amount_minor(Decimal("2.12")), 212)
        self.assertEqual(services.coerce_amount_minor("2.12"), 212)
        self.assertEqual(services.coerce_amount_minor("2,12"), 212)
        self.assertEqual(services.coerce_amount_minor("1 234,56"), 123456)


class TransactionPayloadNormalizationTests(unittest.TestCase):
    def test_service_payload_does_not_inflate_small_amounts(self) -> None:
        self.assertEqual(services._coerce_ai_transaction_payload({"amount": 212})["amount"], 212)
        self.assertEqual(
            services._coerce_ai_transaction_payload({"amount_minor": 212})["amount"], 212
        )
        self.assertEqual(services._coerce_ai_transaction_payload({"amount_rub": 212})["amount"], 212)
        self.assertEqual(
            services._coerce_ai_transaction_payload({"amount_primary_minor": 212})["amount"], 212
        )
        self.assertEqual(services._coerce_ai_transaction_payload({"amount": 2.12})["amount"], 212)

    def test_chat_payload_double_normalization_is_idempotent(self) -> None:
        for raw in ({"amount": 212}, {"amount": 2.12}, {"amount_minor": 212}):
            bridge_out = tool_bridge._normalize_tx_payload(dict(raw))
            service_out = services._coerce_ai_transaction_payload(dict(bridge_out))
            self.assertEqual(bridge_out["amount"], 212)
            self.assertEqual(service_out["amount"], 212)

    def test_parts_amounts_are_normalized(self) -> None:
        minor_parts = services._parse_parts([{"amount": 212, "category_id": 1}])
        major_parts = services._parse_parts([{"amount": 2.12, "category_id": 1}])
        assert minor_parts is not None and major_parts is not None
        self.assertEqual(minor_parts[0].amount_rub, 212)
        self.assertEqual(major_parts[0].amount_rub, 212)

    def test_debt_payload_fractional_amount_is_converted(self) -> None:
        self.assertEqual(services._coerce_amount_fields({"amount": 2.12})["amount"], 212)
        self.assertEqual(services._coerce_amount_fields({"amount": 212})["amount"], 212)

    def test_system_prompt_has_explicit_minor_units_example(self) -> None:
        self.assertIn("2.12 USD = 212", orchestrator.SYSTEM_PROMPT)


if __name__ == "__main__":
    unittest.main()
