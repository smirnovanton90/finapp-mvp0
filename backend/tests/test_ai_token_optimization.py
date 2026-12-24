"""Unit tests for AI chat token usage breakdown and credits."""

from __future__ import annotations

import sys
import unittest
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ai_chat import credits, exchange_rate, orchestrator, widgets  # noqa: E402
from ai_chat.usage import (  # noqa: E402
    estimate_prompt_tokens,
    extract_usage_details,
    month_bounds_msk,
)


class CreditsTests(unittest.TestCase):
    def setUp(self) -> None:
        exchange_rate.set_cached_cbr_rate(
            Decimal("82.3316"),
            fetched_at=datetime.now(timezone.utc),
            cbr_date="24.12.2026",
        )

    def test_monthly_limit_is_5000_credits(self) -> None:
        self.assertEqual(credits.monthly_credit_limit_micro(), 5_000_000_000)
        self.assertEqual(credits.credit_rub(), Decimal("0.01"))
        self.assertEqual(credits.monthly_limit_rub(), Decimal("50.0"))

    def test_effective_rate_is_cbr_plus_margin(self) -> None:
        self.assertEqual(
            exchange_rate.effective_usd_rub_rate(),
            Decimal("84.3316"),  # 82.3316 CBR + 2.0 env margin
        )
        info = exchange_rate.get_rate_info()
        self.assertEqual(info["margin_rub"], 2.0)
        self.assertEqual(info["source"], "cbr")

    def test_rate_refresh_changes_credit_cost(self) -> None:
        at = datetime(2026, 12, 24, 2, 0, tzinfo=timezone.utc)
        low = credits.credits_micro_for_usage(
            "deepseek", "deepseek-flash", cache_miss_tokens=1_000_000, at=at
        )
        exchange_rate.set_cached_cbr_rate(
            Decimal("92.3316"), fetched_at=datetime.now(timezone.utc)
        )
        high = credits.credits_micro_for_usage(
            "deepseek", "deepseek-flash", cache_miss_tokens=1_000_000, at=at
        )
        self.assertGreater(high, low)

    def test_parse_cbr_xml(self) -> None:
        xml = (
            '<?xml version="1.0" encoding="windows-1251"?>'
            '<ValCurs Date="24.12.2026">'
            '<Valute><CharCode>USD</CharCode><Value>82,3316</Value></Valute>'
            '<Valute><CharCode>EUR</CharCode><Value>88,0125</Value></Valute>'
            "</ValCurs>"
        ).encode("windows-1251")
        rate, cbr_date = exchange_rate.parse_cbr_usd_rate(xml)
        self.assertEqual(rate, Decimal("82.3316"))
        self.assertEqual(cbr_date, "24.12.2026")

    def test_fallback_rate_when_cbr_unavailable(self) -> None:
        exchange_rate.reset_rate_cache_for_tests()
        with mock.patch.object(
            exchange_rate, "fetch_cbr_usd_rate", side_effect=RuntimeError("offline")
        ):
            rate = exchange_rate.get_cbr_usd_rate()
            self.assertEqual(rate, Decimal("82.3316"))
            self.assertEqual(
                exchange_rate.effective_usd_rub_rate(), Decimal("84.3316")
            )
        exchange_rate.set_cached_cbr_rate(
            Decimal("82.3316"), fetched_at=datetime.now(timezone.utc)
        )

    def test_peak_hours(self) -> None:
        # Thursday 2026-12-24 02:00 UTC is peak; 10:30 UTC is off-peak.
        self.assertTrue(credits.is_peak_utc(datetime(2026, 12, 24, 2, 0, tzinfo=timezone.utc)))
        self.assertFalse(credits.is_peak_utc(datetime(2026, 12, 24, 10, 30, tzinfo=timezone.utc)))
        # Saturday is always off-peak.
        self.assertFalse(credits.is_peak_utc(datetime(2026, 12, 26, 2, 0, tzinfo=timezone.utc)))
        # Monday 01:00-04:00 and 06:00-10:00 UTC are peak.
        self.assertTrue(credits.is_peak_utc(datetime(2026, 12, 21, 1, 0, tzinfo=timezone.utc)))
        self.assertFalse(credits.is_peak_utc(datetime(2026, 12, 21, 5, 0, tzinfo=timezone.utc)))

    def test_flash_peak_cost_with_vat_cbr_and_margin(self) -> None:
        # 425,600 cache hit + 38,594 cache miss + 6,661 output = 470,855 tokens.
        micro = credits.credits_micro_for_usage(
            "deepseek",
            "deepseek-flash",
            cache_hit_tokens=425_600,
            cache_miss_tokens=38_594,
            output_tokens=6_661,
            at=datetime(2026, 12, 24, 2, 0, tzinfo=timezone.utc),
        )
        # $0.022125... * (82.3316 + 2.0) * 1.06 / 0.01 ≈ 197.78 credits
        self.assertAlmostEqual(credits.credits_from_micro(micro), 197.78, places=1)

    def test_off_peak_is_half_of_peak(self) -> None:
        kwargs = dict(
            cache_hit_tokens=100_000,
            cache_miss_tokens=20_000,
            output_tokens=5_000,
        )
        peak = credits.credits_micro_for_usage(
            "deepseek",
            "deepseek-flash",
            at=datetime(2026, 12, 24, 2, 0, tzinfo=timezone.utc),
            **kwargs,
        )
        off = credits.credits_micro_for_usage(
            "deepseek",
            "deepseek-flash",
            at=datetime(2026, 12, 24, 12, 0, tzinfo=timezone.utc),
            **kwargs,
        )
        self.assertAlmostEqual(off / peak, 0.5, places=4)

    def test_pro_tier_is_more_expensive(self) -> None:
        kw = dict(cache_miss_tokens=100_000, at=datetime(2026, 12, 24, 2, 0, tzinfo=timezone.utc))
        flash = credits.credits_micro_for_usage("deepseek", "deepseek-flash", **kw)
        pro = credits.credits_micro_for_usage("deepseek", "deepseek-v4-pro", **kw)
        self.assertGreater(pro, flash * 4)

    def test_yandex_prices_are_rub_with_vat_included(self) -> None:
        prices = credits.prices_for("yandex", "yandexgpt/latest")
        self.assertEqual(prices.currency, "RUB")
        self.assertTrue(prices.vat_included)
        self.assertEqual(prices.period, "flat")
        self.assertEqual(prices.cache_miss, Decimal("800"))  # 0.8 RUB / 1000 * 1000
        self.assertEqual(prices.output, Decimal("800"))

    def test_yandex_does_not_depend_on_cbr_rate_or_margin(self) -> None:
        at = datetime(2026, 12, 24, 2, 0, tzinfo=timezone.utc)
        kwargs = dict(
            provider="yandex",
            model="deepseek-v4.1-flash/latest",
            cache_hit_tokens=1_000_000,
            cache_miss_tokens=1_000_000,
            output_tokens=1_000_000,
            at=at,
        )
        base = credits.credits_from_micro(credits.credits_micro_for_usage(**kwargs))
        exchange_rate.set_cached_cbr_rate(
            Decimal("120.0"), fetched_at=datetime.now(timezone.utc)
        )
        changed = credits.credits_from_micro(credits.credits_micro_for_usage(**kwargs))
        self.assertEqual(base, changed)
        # cache 0.075 -> 75 RUB, input 0.3 -> 300 RUB, output 0.5 -> 500 RUB
        self.assertAlmostEqual(base, 7_500 + 30_000 + 50_000, places=2)

    def test_yandex_model_mapping(self) -> None:
        def million_prices(model: str) -> tuple[float, float, float]:
            p = credits.prices_for("yandex", model)
            return float(p.cache_hit), float(p.cache_miss), float(p.output)

        self.assertEqual(
            million_prices("qwen3.5-35b/latest"),
            (50.0, 200.0, 300.0),
        )
        self.assertEqual(
            million_prices("qwen4-35b/latest"),
            (25.0, 100.0, 300.0),
        )
        self.assertEqual(
            million_prices("alice-ai-llm-flash/latest"),
            (25.0, 100.0, 200.0),
        )
        self.assertEqual(
            million_prices("gpt-oss-120b/latest"),
            (75.0, 600.0, 1200.0),
        )
        # Unknown Yandex model -> conservative maximum tariff.
        self.assertEqual(
            million_prices("some-new-model/latest"),
            (1200.0, 1200.0, 1200.0),
        )


class UsageBreakdownTests(unittest.TestCase):
    def test_deepseek_cache_breakdown(self) -> None:
        raw = {
            "usage": {
                "prompt_tokens": 1000,
                "completion_tokens": 200,
                "total_tokens": 1200,
                "prompt_cache_hit_tokens": 700,
                "prompt_cache_miss_tokens": 300,
                "completion_tokens_details": {"reasoning_tokens": 50},
            }
        }
        u = extract_usage_details(raw)
        self.assertEqual(u.prompt_tokens, 1000)
        self.assertEqual(u.completion_tokens, 200)
        self.assertEqual(u.total_tokens, 1200)
        self.assertEqual(u.cache_hit_tokens, 700)
        self.assertEqual(u.cache_miss_tokens, 300)
        self.assertEqual(u.reasoning_tokens, 50)
        self.assertEqual(
            u.as_message_usage(),
            {
                "input_cache_tokens": 700,
                "input_cache_miss_tokens": 300,
                "output_tokens": 200,
                "total_tokens": 1200,
                "credits_micro": 0,
                "calls": 1,
            },
        )

    def test_openai_cached_details_fallback_miss(self) -> None:
        u = extract_usage_details(
            {
                "usage": {
                    "prompt_tokens": 500,
                    "completion_tokens": 100,
                    "prompt_tokens_details": {"cached_tokens": 400},
                }
            }
        )
        self.assertEqual(u.cache_hit_tokens, 400)
        self.assertEqual(u.cache_miss_tokens, 100)
        self.assertEqual(u.total_tokens, 600)

    def test_estimate_prompt_tokens_counts_tools(self) -> None:
        msgs = [{"role": "user", "content": "x" * 3000}]
        tools = [{"type": "function", "function": {"name": "t"}}]
        self.assertGreater(
            estimate_prompt_tokens(msgs, tools), estimate_prompt_tokens(msgs)
        )


class MonthlyLimitMoscowTests(unittest.TestCase):
    def test_month_resets_at_midnight_moscow(self) -> None:
        # 2026-12-31 20:59 UTC = 23:59 MSK on Dec 31 -> still December.
        start, end = month_bounds_msk(
            datetime(2026, 12, 31, 20, 59, tzinfo=timezone.utc)
        )
        self.assertEqual(start, datetime(2026, 11, 30, 21, 0, tzinfo=timezone.utc))
        self.assertEqual(end, datetime(2026, 12, 31, 21, 0, tzinfo=timezone.utc))

        # 2026-12-31 21:00 UTC = 00:00 MSK on Jan 1 -> new month.
        start, end = month_bounds_msk(
            datetime(2026, 12, 31, 21, 0, tzinfo=timezone.utc)
        )
        self.assertEqual(start, datetime(2026, 12, 31, 21, 0, tzinfo=timezone.utc))
        self.assertEqual(end, datetime(2027, 1, 31, 21, 0, tzinfo=timezone.utc))

    def test_month_bounds_moscow_february(self) -> None:
        start, end = month_bounds_msk(
            datetime(2027, 1, 31, 21, 0, tzinfo=timezone.utc)
        )
        self.assertEqual(start, datetime(2027, 1, 31, 21, 0, tzinfo=timezone.utc))
        self.assertEqual(end, datetime(2027, 2, 28, 21, 0, tzinfo=timezone.utc))


class ContextHygieneTests(unittest.TestCase):
    def test_humanize_money_adds_note_once_at_root(self) -> None:
        result = {
            "items": [
                {"id": 1, "amount_minor": 21200},
                {"id": 2, "amount_minor": 10000},
            ]
        }
        out = widgets.humanize_money_for_model(result)
        self.assertIn("_money_units", out)
        self.assertNotIn("_money_units", out["items"][0])
        self.assertNotIn("_money_units", out["items"][1])
        self.assertEqual(out["items"][0]["amount_minor_major"], 212.0)

    def test_old_history_images_are_not_sent_as_image_parts(self) -> None:
        atts = [
            {
                "kind": "image",
                "filename": "old.jpg",
                "mime": "image/jpeg",
                "data_base64": "AAAA",
            }
        ]
        content = orchestrator._format_user_content_for_model(
            "текст", atts, allow_images=False
        )
        self.assertIsInstance(content, str)
        self.assertNotIn("data:image", content)
        self.assertIn("Ранее приложенное изображение", content)

    def test_history_assistant_reasoning_can_be_omitted(self) -> None:
        msg = SimpleNamespace(
            role="assistant",
            content="Ответ",
            tool_calls_json=None,
            reasoning_content="длинные рассуждения",
            tool_call_id=None,
            name=None,
            attachments_json=None,
        )
        out = orchestrator._msg_to_openai(msg, include_reasoning=False)
        self.assertNotIn("reasoning_content", out)
        self.assertEqual(out["content"], "Ответ")


if __name__ == "__main__":
    unittest.main()
