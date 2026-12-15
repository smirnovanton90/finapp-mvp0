"""Периоды бюджета с момента создания и план, который действовал в каждом из них."""

from datetime import date, timedelta


def month_end(day: date) -> date:
    if day.month == 12:
        return date(day.year, 12, 31)
    return date(day.year, day.month + 1, 1) - timedelta(days=1)


def ranges_since_creation(
    period: str,
    created: date,
    until: date,
    custom_start: date | None = None,
    custom_end: date | None = None,
) -> list[tuple[date, date]]:
    """Периоды бюджета от создания до until, сначала более новые.

    Неделя и месяц, в которых бюджет появился, входят целиком:
    лимит относится ко всему периоду, даже если запись создана в его середине.
    """
    if period == "CUSTOM":
        if custom_start is None or custom_end is None:
            return []
        return [(custom_start, custom_end)]

    if until < created:
        return []

    ranges: list[tuple[date, date]] = []
    if period == "MONTHLY":
        year, month = until.year, until.month
        while (year, month) >= (created.year, created.month):
            start = date(year, month, 1)
            ranges.append((start, month_end(start)))
            month -= 1
            if month == 0:
                year, month = year - 1, 12
            if len(ranges) >= 600:
                break
    elif period == "WEEKLY":
        start = until - timedelta(days=until.weekday())
        while len(ranges) < 600:
            end = start + timedelta(days=6)
            if end < created:
                break
            ranges.append((start, end))
            start -= timedelta(days=7)
    elif period == "YEARLY":
        for year in range(until.year, created.year - 1, -1):
            ranges.append((date(year, 1, 1), date(year, 12, 31)))
            if len(ranges) >= 100:
                break
    return ranges


def plan_amount_for_period(
    timeline: list[tuple[date, int]],
    start: date,
    end: date,
    today: date,
    current_amount: int,
) -> int:
    """Лимит периода.

    Текущий и будущий период показывают живую сумму бюджета.
    Прошлый — сумму из последнего снимка не позже конца периода.
    Если к концу периода снимков ещё не было, берётся самый ранний известный лимит.
    timeline отсортирован по дате по возрастанию.
    """
    if start <= today <= end or start > today:
        return current_amount
    chosen: int | None = None
    for snap_day, amount in timeline:
        if snap_day <= end:
            chosen = amount
        else:
            break
    if chosen is not None:
        return chosen
    if timeline:
        return timeline[0][1]
    return current_amount
