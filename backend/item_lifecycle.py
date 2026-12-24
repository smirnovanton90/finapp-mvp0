"""Правила жизненного цикла активов/обязательств для отчётов.

Закрытый объект участвует в отчётах только до даты закрытия (не включая её):
на дату закрытия и позже он уже не входит в капитал. Архивированный
(удалённый) объект в отчётные срезы и графики не включается.
"""

from __future__ import annotations

from datetime import date as date_type
from datetime import datetime
from typing import Any


def item_closed_date(item: Any) -> date_type | None:
    value = getattr(item, "closed_at", None)
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date_type):
        return value
    raw = str(value).strip()[:10]
    try:
        return date_type.fromisoformat(raw)
    except ValueError:
        return None


def item_is_archived(item: Any) -> bool:
    return getattr(item, "archived_at", None) is not None


def item_is_closed_on_or_before(item: Any, day: date_type) -> bool:
    closed = item_closed_date(item)
    return closed is not None and closed <= day
