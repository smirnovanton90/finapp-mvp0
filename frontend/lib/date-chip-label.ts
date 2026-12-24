const SHORT_MONTHS_RU = [
  "янв",
  "фев",
  "мар",
  "апр",
  "май",
  "июн",
  "июл",
  "авг",
  "сен",
  "окт",
  "ноя",
  "дек",
] as const;

/** Дата в чипе фильтра: «3 дек» или «3 дек 2025», если год не текущий. */
export function formatFilterDateChipValue(
  dateKey: string,
  currentYear: number = new Date().getFullYear()
): string {
  const [yearStr, monthStr, dayStr] = dateKey.split("-");
  const year = Number(yearStr);
  const monthIndex = Number(monthStr) - 1;
  const day = Number(dayStr);
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(day) ||
    !SHORT_MONTHS_RU[monthIndex]
  ) {
    return dateKey;
  }
  const base = `${day} ${SHORT_MONTHS_RU[monthIndex]}`;
  return year !== currentYear ? `${base} ${year}` : base;
}

/** Диапазон дат в чипе фильтра: «1 ноя – 30 ноя». */
export function formatFilterDateChipLabel(
  startKey: string,
  endKey: string,
  options: {
    emptyLabel?: string;
    currentYear?: number;
  } = {}
): string {
  const currentYear = options.currentYear ?? new Date().getFullYear();
  if (!startKey && !endKey) return options.emptyLabel ?? "Выбрать даты";
  const fmt = (key: string) => formatFilterDateChipValue(key, currentYear);
  if (startKey && endKey) {
    if (startKey === endKey) return fmt(startKey);
    const [startYearStr, startMonthStr, startDayStr] = startKey.split("-");
    const [endYearStr, endMonthStr, endDayStr] = endKey.split("-");
    const startYear = Number(startYearStr);
    const startMonthIndex = Number(startMonthStr) - 1;
    const startDay = Number(startDayStr);
    const endYear = Number(endYearStr);
    const endMonthIndex = Number(endMonthStr) - 1;
    const endDay = Number(endDayStr);
    if (
      startYear === endYear &&
      startMonthIndex === 0 &&
      startDay === 1 &&
      endMonthIndex === 11 &&
      endDay === 31
    ) {
      return String(startYear);
    }
    const monthLabel = SHORT_MONTHS_RU[startMonthIndex];
    if (
      monthLabel &&
      startYear === endYear &&
      startMonthIndex === endMonthIndex &&
      startDay === 1
    ) {
      const lastDay = new Date(startYear, startMonthIndex + 1, 0).getDate();
      if (endDay === lastDay) {
        return startYear !== currentYear
          ? `${monthLabel} ${startYear}`
          : monthLabel;
      }
    }
    return `${fmt(startKey)} – ${fmt(endKey)}`;
  }
  if (startKey) return `с ${fmt(startKey)}`;
  return `до ${fmt(endKey)}`;
}
