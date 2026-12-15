import type { GoalOut, GoalPeriod } from "@/lib/api";

export const GOAL_PERIOD_LABELS: Record<GoalPeriod, string> = {
  MONTHLY: "Ежемесячно",
  WEEKLY: "Еженедельно",
  YEARLY: "Ежегодно",
  CUSTOM: "Произвольный период",
};

const MONTH_NAMES_RU = [
  "Январь",
  "Февраль",
  "Март",
  "Апрель",
  "Май",
  "Июнь",
  "Июль",
  "Август",
  "Сентябрь",
  "Октябрь",
  "Ноябрь",
  "Декабрь",
];

export type GoalPeriodRange = {
  startKey: string;
  endKey: string;
  label: string;
};

export function toGoalDateKey(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getWeekStart(date: Date) {
  const day = date.getDay();
  const diff = (day + 6) % 7;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - diff);
}

/** Как в транзакциях: «8 марта», год — только если не текущий. */
export function formatGoalDateDayMonth(dateKey: string): string {
  if (!dateKey) return "";
  const date = new Date(dateKey + "T12:00:00");
  if (Number.isNaN(date.getTime())) return dateKey;
  const currentYear = new Date().getFullYear();
  if (date.getFullYear() === currentYear) {
    return date.toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
  }
  return date
    .toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" })
    .replace(/\s*г\.?\s*$/i, "");
}

export function getCurrentGoalPeriodRange(
  goal: GoalOut,
  today = new Date()
): GoalPeriodRange | null {
  if (goal.period === "CUSTOM") {
    if (!goal.custom_start_date || !goal.custom_end_date) return null;
    return {
      startKey: goal.custom_start_date,
      endKey: goal.custom_end_date,
      label: `${goal.custom_start_date} — ${goal.custom_end_date}`,
    };
  }
  if (goal.period === "WEEKLY") {
    const start = getWeekStart(today);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    return {
      startKey: toGoalDateKey(start),
      endKey: toGoalDateKey(end),
      label: `${MONTH_NAMES_RU[start.getMonth()]} ${start.getFullYear()}`,
    };
  }
  if (goal.period === "MONTHLY") {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    const end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    return {
      startKey: toGoalDateKey(start),
      endKey: toGoalDateKey(end),
      label: `${MONTH_NAMES_RU[today.getMonth()]} ${today.getFullYear()}`,
    };
  }
  const start = new Date(today.getFullYear(), 0, 1);
  const end = new Date(today.getFullYear(), 11, 31);
  return {
    startKey: toGoalDateKey(start),
    endKey: toGoalDateKey(end),
    label: String(today.getFullYear()),
  };
}

/** Подпись периода в истории бюджета. */
export function formatBudgetHistoryPeriodLabel(
  period: GoalPeriod,
  startKey: string,
  endKey: string,
  today = new Date()
): string {
  if (period === "YEARLY") return startKey.slice(0, 4);
  if (period === "MONTHLY") {
    const date = new Date(`${startKey}T12:00:00`);
    if (Number.isNaN(date.getTime())) return startKey;
    const month = MONTH_NAMES_RU[date.getMonth()] ?? startKey;
    if (date.getFullYear() === today.getFullYear()) return month;
    return `${month} ${date.getFullYear()}`;
  }
  return `${formatGoalDateDayMonth(startKey)} — ${formatGoalDateDayMonth(endKey)}`;
}
