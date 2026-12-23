"""Правило учёта открытых плановых операций в прогнозе (FIN-242).

Открытый план (PLANNED без REALIZED/SKIPPED) — ещё ожидаемое обязательство:
- в периоде, содержащем сегодня, и в будущих периодах он учитывается один раз;
- в прошлые периоды не подмешивается;
- «сегодня» и границы периода — по выбранному часовому поясу пользователя
  (календарные сутки 00:00–24:00 в этом поясе).
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal
from zoneinfo import ZoneInfo

from timezones import transaction_instant

OpenPlanBucket = Literal["planned", "overdue"]


def plan_local_day(
    value: datetime,
    tx_timezone: str | None,
    display_zone: ZoneInfo,
) -> date:
    """Календарный день операции в выбранном поясе пользователя."""
    return transaction_instant(value, tx_timezone).astimezone(display_zone).date()


def classify_open_plan_for_period(
    local_day: date,
    *,
    period_start: date,
    period_end: date,
    today: date,
) -> OpenPlanBucket | None:
    """Корзина открытого плана в периоде или None, если он в нём не учитывается.

    `local_day` — календарный день операции в выбранном поясе пользователя.
    В прошлом периоде (целиком до сегодня) открытые планы не учитываются.
    """
    if period_end < today:
        return None
    if local_day < today:
        return "overdue"
    if period_start <= local_day <= period_end:
        return "planned"
    return None
