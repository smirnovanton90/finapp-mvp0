"""Virtual credits for AI usage.

Financial model: 50 RUB/month per user on platform AI usage.
1 credit = 0.01 RUB (1 kopeck), so the monthly limit is 5,000 credits.

DeepSeek API prices (USD per 1M tokens, official pricing page):
https://api-docs.deepseek.com/quick_start/pricing
VAT 6% and the effective USD/RUB rate (CBR + margin env) convert provider
cost to RUB. The CBR rate is refreshed by the server in the background.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from config import settings
from ai_chat.exchange_rate import effective_usd_rub_rate

MICRO = Decimal("1000000")

# USD per 1M tokens.
_DEEPSEEK_PRICES: dict[str, dict[str, dict[str, Decimal]]] = {
    "flash": {
        "peak": {
            "cache_hit": Decimal("0.006"),
            "cache_miss": Decimal("0.30"),
            "output": Decimal("1.20"),
        },
        "off_peak": {
            "cache_hit": Decimal("0.003"),
            "cache_miss": Decimal("0.15"),
            "output": Decimal("0.60"),
        },
    },
    "pro": {
        "peak": {
            "cache_hit": Decimal("0.044"),
            "cache_miss": Decimal("1.32"),
            "output": Decimal("3.96"),
        },
        "off_peak": {
            "cache_hit": Decimal("0.022"),
            "cache_miss": Decimal("0.66"),
            "output": Decimal("1.98"),
        },
    },
}


@dataclass(frozen=True)
class TokenPrices:
    cache_hit: Decimal
    cache_miss: Decimal
    output: Decimal
    period: str
    currency: str = "USD"
    vat_included: bool = False


# Yandex AI Studio prices, RUB per 1,000 tokens, VAT included.
# Source: https://aistudio.yandex.ru/ru/docs/ai-studio/pricing (24.12.2026)
# (input, cached, output) — tool tokens are only for built-in AI Studio tools
# and do not apply to user-defined function tools used by Finatik.
_YANDEX_PRICES_RUB_PER_1000: dict[str, tuple[Decimal, Decimal, Decimal]] = {
    "glm-5.4": (Decimal("0.6"), Decimal("0.075"), Decimal("1.2")),
    "deepseek-v4.1-flash": (Decimal("0.3"), Decimal("0.075"), Decimal("0.5")),
    "qwen4-35b-a3b": (Decimal("0.1"), Decimal("0.025"), Decimal("0.3")),
    "qwen3.6-35b": (Decimal("0.2"), Decimal("0.05"), Decimal("0.3")),
    "alice-ai-llm-flash": (Decimal("0.1"), Decimal("0.025"), Decimal("0.2")),
    "alice-ai-llm": (Decimal("0.5"), Decimal("0.5"), Decimal("1.2")),
    "yandexgpt-pro-5.1": (Decimal("0.8"), Decimal("0.8"), Decimal("0.8")),
    "yandexgpt-pro-5": (Decimal("1.2"), Decimal("1.2"), Decimal("1.2")),
}

# App/API model IDs -> tariff row on the Yandex pricing page.
_YANDEX_MODEL_ALIASES: tuple[tuple[str, str], ...] = (
    ("glm", "glm-5.4"),
    ("deepseek-v4.1-flash", "deepseek-v4.1-flash"),
    ("deepseek-v4-flash", "deepseek-v4.1-flash"),
    ("qwen4", "qwen4-35b-a3b"),
    ("qwen3.6", "qwen3.6-35b"),
    ("qwen3.5", "qwen3.6-35b"),
    ("qwen", "qwen3.6-35b"),
    ("alice", "alice-ai-llm"),
    ("yandexgpt-lite", "alice-ai-llm-flash"),
    ("yandexgpt-pro-5.1", "yandexgpt-pro-5.1"),
    ("yandexgpt-5.1", "yandexgpt-pro-5.1"),
    ("yandexgpt-pro-5", "yandexgpt-pro-5"),
    ("yandexgpt", "yandexgpt-pro-5.1"),
    # Models still shown in the app but absent from the current pricing page:
    # fall back to the most expensive open-source listed tariff (conservative).
    ("gpt-oss", "glm-5.4"),
)


def _dec(value: Any, default: str = "0") -> Decimal:
    try:
        return Decimal(str(value))
    except Exception:  # noqa: BLE001
        return Decimal(default)


def usd_rub_rate() -> Decimal:
    """Effective USD/RUB: current CBR rate + configured margin."""
    return effective_usd_rub_rate()


def vat_rate() -> Decimal:
    return _dec(getattr(settings, "ai_vat_rate", 0.06), "0.06")


def credit_rub() -> Decimal:
    rate = _dec(getattr(settings, "ai_credit_rub", 0.01), "0.01")
    return rate if rate > 0 else Decimal("0.01")


def monthly_limit_rub() -> Decimal:
    return _dec(getattr(settings, "ai_monthly_limit_rub", 50.0), "50.0")


def monthly_credit_limit_micro() -> int:
    limit_rub = monthly_limit_rub()
    if limit_rub <= 0:
        return 0
    credits = limit_rub / credit_rub()
    return int((credits * MICRO).to_integral_value(rounding=ROUND_HALF_UP))


def is_peak_utc(at: datetime | None = None) -> bool:
    """DeepSeek peak hours: Mon-Fri 01:00-04:00 and 06:00-10:00 UTC.

    Chinese public holidays are not modelled; treating them as peak is
    conservative (charges more credits, never exceeds the RUB budget).
    """
    now = at or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    now = now.astimezone(timezone.utc)
    if now.weekday() >= 5:
        return False
    hour = now.hour
    return (1 <= hour < 4) or (6 <= hour < 10)


def _deepseek_tier(model: str | None) -> str:
    m = (model or "").strip().lower()
    if "pro" in m or "reasoner" in m:
        return "pro"
    return "flash"


def _yandex_prices_key(model: str | None) -> str:
    m = (model or "").strip().lower()
    if m.startswith(("gpt://", "ds://")):
        parts = m.split("/", 3)
        m = parts[3] if len(parts) > 3 else m
    if "flash" in m and "alice" in m:
        return "alice-ai-llm-flash"
    for needle, key in _YANDEX_MODEL_ALIASES:
        if needle in m:
            # Alice models: "alice" alone means full Alice AI LLM,
            # "alice ... flash" is handled above.
            return key
    # Unknown Yandex model: conservative maximum tariff on the pricing page.
    return "yandexgpt-pro-5"


def prices_for(
    provider: str | None,
    model: str | None,
    *,
    at: datetime | None = None,
) -> TokenPrices:
    if provider == "yandex":
        key = _yandex_prices_key(model)
        input_rub, cached_rub, output_rub = _YANDEX_PRICES_RUB_PER_1000[key]
        # Convert RUB per 1,000 tokens to RUB per 1M tokens.
        factor = Decimal(1000)
        return TokenPrices(
            cache_hit=cached_rub * factor,
            cache_miss=input_rub * factor,
            output=output_rub * factor,
            period="flat",
            currency="RUB",
            vat_included=True,
        )
    tier = _deepseek_tier(model)
    period = "peak" if is_peak_utc(at) else "off_peak"
    table = _DEEPSEEK_PRICES[tier][period]
    return TokenPrices(
        cache_hit=table["cache_hit"],
        cache_miss=table["cache_miss"],
        output=table["output"],
        period=period,
        currency="USD",
        vat_included=False,
    )


def credits_micro_for_usage(
    provider: str | None,
    model: str | None,
    *,
    cache_hit_tokens: int = 0,
    cache_miss_tokens: int = 0,
    output_tokens: int = 0,
    at: datetime | None = None,
) -> int:
    """Convert token usage to virtual credits (stored in micro-credits).

    1 credit = 0.01 RUB. Cost includes USD->RUB (CBR rate + margin) and VAT 6%.
    The rate is refreshed dynamically by the server; the ruble limit itself
    stays fixed from env and is re-priced in credits/tokens automatically.
    """
    prices = prices_for(provider, model, at=at)
    hit = max(0, int(cache_hit_tokens or 0))
    miss = max(0, int(cache_miss_tokens or 0))
    out = max(0, int(output_tokens or 0))
    amount = (
        Decimal(hit) * prices.cache_hit
        + Decimal(miss) * prices.cache_miss
        + Decimal(out) * prices.output
    ) / Decimal(1_000_000)
    if prices.currency == "RUB":
        # Yandex prices are already in RUB and include VAT; no CBR rate or
        # configured USD margin is applied.
        rub = amount
    else:
        usd = amount
        rub = usd * usd_rub_rate()
        if not prices.vat_included:
            rub *= Decimal(1) + vat_rate()
    credits = rub / credit_rub()
    return int((credits * MICRO).to_integral_value(rounding=ROUND_HALF_UP))


def credits_from_micro(micro: int) -> float:
    return float(Decimal(int(micro or 0)) / MICRO)


def format_credits(micro: int) -> str:
    value = Decimal(int(micro or 0)) / MICRO
    text = f"{value:.2f}".rstrip("0").rstrip(".")
    return text or "0"
