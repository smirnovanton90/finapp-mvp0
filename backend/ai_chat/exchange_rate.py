"""Dynamic USD/RUB rate from the Central Bank of Russia + configured margin.

The server refreshes the CBR rate periodically in a background thread and
also lazily on demand. If CBR is temporarily unavailable, the last known rate
is used; if there is no cached rate yet, the env fallback rate is used.
"""

from __future__ import annotations

import logging
import threading
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from typing import Any

from config import settings

logger = logging.getLogger(__name__)

_lock = threading.Lock()
_cache: dict[str, Any] = {
    "cbr_rate": None,
    "fetched_at": None,
    "cbr_date": None,
    "source": "fallback",
}
_stop_event = threading.Event()
_thread: threading.Thread | None = None


def _dec(value: Any, default: str = "0") -> Decimal:
    try:
        return Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError):
        return Decimal(default)


def _fallback_rate() -> Decimal:
    return _dec(getattr(settings, "ai_usd_rub_fallback_rate", 82.3316), "82.3316")


def margin_rub() -> Decimal:
    return _dec(getattr(settings, "ai_usd_rub_margin", 2.0), "2.0")


def refresh_interval_seconds() -> int:
    try:
        return max(60, int(getattr(settings, "ai_cbr_refresh_seconds", 21600) or 21600))
    except (TypeError, ValueError):
        return 21600


def parse_cbr_usd_rate(xml_bytes: bytes) -> tuple[Decimal, str | None]:
    """Parse USD rate from CBR XML_daily.asp (windows-1251)."""
    text = xml_bytes.decode("windows-1251", errors="replace")
    root = ET.fromstring(text)
    cbr_date = root.attrib.get("Date")
    for node in root.findall("Valute"):
        char_code = (node.findtext("CharCode") or "").strip().upper()
        if char_code != "USD":
            continue
        raw = (node.findtext("Value") or "").replace(",", ".").strip()
        rate = Decimal(raw)
        if rate <= 0:
            raise ValueError("CBR returned non-positive USD rate")
        return rate, cbr_date
    raise ValueError("USD rate not found in CBR response")


def fetch_cbr_usd_rate(
    *,
    url: str | None = None,
    timeout_s: float = 6.0,
) -> tuple[Decimal, str | None]:
    import httpx

    target = (url or getattr(settings, "ai_cbr_rate_url", "") or "https://www.cbr.ru/scripts/XML_daily.asp").strip()
    with httpx.Client(timeout=timeout_s, follow_redirects=True) as client:
        resp = client.get(target)
        resp.raise_for_status()
        return parse_cbr_usd_rate(resp.content)


def set_cached_cbr_rate(
    rate: Decimal,
    *,
    fetched_at: datetime | None = None,
    cbr_date: str | None = None,
    source: str = "cbr",
) -> None:
    now = fetched_at or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    with _lock:
        _cache.update(
            {
                "cbr_rate": Decimal(rate),
                "fetched_at": now,
                "cbr_date": cbr_date,
                "source": source,
            }
        )


def reset_rate_cache_for_tests() -> None:
    with _lock:
        _cache.update(
            {
                "cbr_rate": None,
                "fetched_at": None,
                "cbr_date": None,
                "source": "fallback",
            }
        )


def refresh_cbr_rate(*, force: bool = False, now: datetime | None = None) -> Decimal | None:
    current = now or datetime.now(timezone.utc)
    if current.tzinfo is None:
        current = current.replace(tzinfo=timezone.utc)
    with _lock:
        cached_rate = _cache["cbr_rate"]
        fetched_at = _cache["fetched_at"]
    fresh = (
        cached_rate is not None
        and fetched_at is not None
        and (current - fetched_at).total_seconds() < refresh_interval_seconds()
    )
    if fresh and not force:
        return cached_rate
    try:
        rate, cbr_date = fetch_cbr_usd_rate()
        set_cached_cbr_rate(rate, fetched_at=current, cbr_date=cbr_date, source="cbr")
        logger.info("ai cbr usd/rub updated rate=%s date=%s", rate, cbr_date)
        return rate
    except Exception:  # noqa: BLE001
        logger.warning("ai cbr usd/rub refresh failed; using cached/fallback rate", exc_info=True)
        return cached_rate


def get_cbr_usd_rate(now: datetime | None = None) -> Decimal:
    current = now or datetime.now(timezone.utc)
    if current.tzinfo is None:
        current = current.replace(tzinfo=timezone.utc)
    with _lock:
        cached_rate = _cache["cbr_rate"]
        fetched_at = _cache["fetched_at"]
    fresh = (
        cached_rate is not None
        and fetched_at is not None
        and (current - fetched_at).total_seconds() < refresh_interval_seconds()
    )
    if fresh:
        return cached_rate
    refreshed = refresh_cbr_rate(force=True, now=current)
    if refreshed is not None:
        return refreshed
    if cached_rate is not None:
        return cached_rate
    return _fallback_rate()


def effective_usd_rub_rate(now: datetime | None = None) -> Decimal:
    """CBR USD/RUB + configured margin (e.g. 82 + 2 = 84 RUB/USD)."""
    return get_cbr_usd_rate(now) + margin_rub()


def get_rate_info() -> dict[str, Any]:
    with _lock:
        snapshot = dict(_cache)
    cbr = snapshot.get("cbr_rate")
    if cbr is None:
        cbr = _fallback_rate()
        source = "fallback"
    else:
        source = snapshot.get("source") or "cbr"
    effective = Decimal(cbr) + margin_rub()
    return {
        "cbr_rate": float(cbr),
        "margin_rub": float(margin_rub()),
        "effective_rate": float(effective),
        "cbr_date": snapshot.get("cbr_date"),
        "fetched_at": snapshot.get("fetched_at"),
        "source": source,
    }


def start_rate_refresher() -> None:
    global _thread
    if _thread is not None and _thread.is_alive():
        return
    _stop_event.clear()

    def _loop() -> None:
        refresh_cbr_rate(force=True)
        while not _stop_event.wait(refresh_interval_seconds()):
            refresh_cbr_rate(force=True)

    _thread = threading.Thread(
        target=_loop,
        name="ai-cbr-rate-refresher",
        daemon=True,
    )
    _thread.start()


def stop_rate_refresher() -> None:
    _stop_event.set()
