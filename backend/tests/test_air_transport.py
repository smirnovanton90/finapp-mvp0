"""FIN-258: тип актива «Воздушный транспорт»."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import main  # noqa: E402
from capital_flow import is_capital_position_type  # noqa: E402
from item_opening_service import ITEM_TYPE_LABELS as OPENING_TYPE_LABELS  # noqa: E402
from mcp_server.images import asset_type_static_image  # noqa: E402
from mcp_server.services import ITEM_TYPE_LABELS as MCP_TYPE_LABELS  # noqa: E402
from mcp_server.services import _normalize_ai_item_payload  # noqa: E402


class AirTransportAssetTypeTest(unittest.TestCase):
    def test_primary_value_kind_defaults_to_market(self):
        self.assertEqual(main._default_primary_value_kind("air_transport", "ASSET"), "MARKET")

    def test_capital_position_type(self):
        self.assertTrue(is_capital_position_type("air_transport"))
        self.assertFalse(is_capital_position_type("electronics"))

    def test_type_labels(self):
        self.assertEqual(OPENING_TYPE_LABELS["air_transport"], "Воздушный транспорт")
        self.assertEqual(MCP_TYPE_LABELS["air_transport"], "Воздушный транспорт")

    def test_ai_aliases_normalize_to_air_transport(self):
        aliases = (
            "air_transport",
            "aircraft",
            "airplane",
            "plane",
            "helicopter",
            "воздушный транспорт",
            "самолет",
            "самолёт",
            "вертолет",
            "вертолёт",
        )
        for raw in aliases:
            with self.subTest(raw=raw):
                out = _normalize_ai_item_payload(
                    None,
                    None,
                    {"type_code": raw, "name": "Самолёт", "kind": "ASSET"},
                )
                self.assertEqual(out["type_code"], "air_transport")

    def test_static_icon_exists(self):
        loaded = asset_type_static_image("air_transport")
        self.assertIsNotNone(loaded)
        data, fmt, mime = loaded
        self.assertTrue(data.startswith(b"\x89PNG"))
        self.assertEqual(fmt, "PNG")
        self.assertEqual(mime, "image/png")


if __name__ == "__main__":
    unittest.main()
