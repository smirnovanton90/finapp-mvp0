import type { PlanSnapshotOut, PlanSnapshotPeriodType } from "@/lib/api";
import {
  getPeriodKey,
  toDateKey,
  type ReportPeriodGranularity,
} from "@/lib/report-period-utils";

const PERIOD_RANK: Record<string, number> = {
  WEEKLY: 0,
  MONTHLY: 1,
  YEARLY: 2,
};

export function toSnapshotGranularity(
  periodType: PlanSnapshotPeriodType
): ReportPeriodGranularity {
  if (periodType === "WEEKLY") return "week";
  if (periodType === "MONTHLY") return "month";
  return "year";
}

export function periodKeyFromDate(
  day: Date,
  periodType: PlanSnapshotPeriodType
): string {
  return getPeriodKey(toDateKey(day), toSnapshotGranularity(periodType));
}

export function periodBoundsFromKey(
  periodType: PlanSnapshotPeriodType,
  periodKey: string
): { start: Date; end: Date } {
  if (periodType === "YEARLY") {
    const year = Number.parseInt(periodKey, 10);
    return { start: new Date(year, 0, 1), end: new Date(year, 11, 31) };
  }
  if (periodType === "MONTHLY") {
    const [y, m] = periodKey.split("-").map(Number);
    return {
      start: new Date(y, m - 1, 1),
      end: new Date(y, m, 0),
    };
  }
  const match = periodKey.match(/^(\d{4})-W(\d{2})$/);
  if (!match) {
    const today = new Date();
    return { start: today, end: today };
  }
  const year = Number.parseInt(match[1]!, 10);
  const week = Number.parseInt(match[2]!, 10);
  const jan4 = new Date(year, 0, 4);
  const monday = new Date(jan4);
  monday.setDate(jan4.getDate() - ((jan4.getDay() || 7) - 1) + (week - 1) * 7);
  monday.setHours(0, 0, 0, 0);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { start: monday, end: sunday };
}

export function shiftPeriodKey(
  periodType: PlanSnapshotPeriodType,
  periodKey: string,
  delta: number
): string {
  const { start } = periodBoundsFromKey(periodType, periodKey);
  if (periodType === "YEARLY") {
    start.setFullYear(start.getFullYear() + delta);
  } else if (periodType === "MONTHLY") {
    start.setMonth(start.getMonth() + delta);
  } else {
    start.setDate(start.getDate() + delta * 7);
  }
  return periodKeyFromDate(start, periodType);
}

export function formatPeriodLabel(
  periodType: PlanSnapshotPeriodType,
  periodKey: string
): string {
  if (periodType === "YEARLY") return periodKey;
  if (periodType === "MONTHLY") {
    const [y, m] = periodKey.split("-");
    const date = new Date(Number(y), Number(m) - 1, 1);
    const label = date.toLocaleDateString("ru-RU", { month: "long", year: "numeric" });
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  const { start, end } = periodBoundsFromKey(periodType, periodKey);
  const sameMonth = start.getMonth() === end.getMonth();
  const startLabel = start.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "short",
  });
  const endLabel = end.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: sameMonth ? undefined : "short",
    year: "numeric",
  });
  return `${startLabel} — ${endLabel}`;
}

function toDateOnly(day: Date): number {
  return Date.UTC(day.getFullYear(), day.getMonth(), day.getDate());
}

function countIsoWeeksOverlapping(start: Date, end: Date): number {
  if (start > end) return 0;
  const seen = new Set<string>();
  const cursor = new Date(start);
  while (cursor <= end) {
    const key = getPeriodKey(toDateKey(cursor), "week");
    seen.add(key);
    const { end: weekEnd } = periodBoundsFromKey("WEEKLY", key);
    cursor.setTime(weekEnd.getTime());
    cursor.setDate(cursor.getDate() + 1);
  }
  return seen.size;
}

function countMonthsOverlapping(start: Date, end: Date): number {
  if (start > end) return 0;
  return (
    (end.getFullYear() - start.getFullYear()) * 12 +
    (end.getMonth() - start.getMonth()) +
    1
  );
}

function budgetMultiplier(
  budgetPeriod: string,
  viewPeriod: PlanSnapshotPeriodType,
  start: Date,
  end: Date
): number {
  if (budgetPeriod === viewPeriod) return 1;
  if ((PERIOD_RANK[budgetPeriod] ?? 99) > (PERIOD_RANK[viewPeriod] ?? -1)) {
    return 0;
  }
  if (budgetPeriod === "WEEKLY") {
    return Math.max(1, countIsoWeeksOverlapping(start, end));
  }
  if (budgetPeriod === "MONTHLY" && viewPeriod === "YEARLY") {
    return Math.max(1, countMonthsOverlapping(start, end));
  }
  return 1;
}

/** Дата (YYYY-MM-DD или ISO) попадает в выбранный период. */
export function isDateInPeriod(
  dateRaw: string | null | undefined,
  periodType: PlanSnapshotPeriodType,
  periodKey: string
): boolean {
  const day = Date.parse(`${String(dateRaw || "").slice(0, 10)}T12:00:00`);
  if (!Number.isFinite(day)) return false;
  const { start, end } = periodBoundsFromKey(periodType, periodKey);
  const utc = toDateOnly(new Date(day));
  return utc >= toDateOnly(start) && utc <= toDateOnly(end);
}

/**
 * Сумма бюджета в выбранном периоде (с множителем меньшей нарезки).
 * `null` — бюджет не применяется к этой нарезке (например годовой при просмотре недели).
 */
export function budgetAmountForViewPeriod(
  budget: { period: string; amount_rub: number; amount_base?: number | null },
  periodType: PlanSnapshotPeriodType,
  periodKey: string
): number | null {
  const period = String(budget.period || "");
  if (!(period in PERIOD_RANK)) return null;
  const { start, end } = periodBoundsFromKey(periodType, periodKey);
  const mult = budgetMultiplier(period, periodType, start, end);
  if (mult <= 0) return null;
  const baseAmount =
    budget.amount_base != null ? Number(budget.amount_base) : Number(budget.amount_rub);
  return Math.max(0, baseAmount || 0) * mult;
}

/** Сумма бюджета в валюте бюджета за выбранный период (с множителем меньшей нарезки). */
export function budgetStoredAmountForViewPeriod(
  budget: { period: string; amount_rub: number },
  periodType: PlanSnapshotPeriodType,
  periodKey: string
): number | null {
  const period = String(budget.period || "");
  if (!(period in PERIOD_RANK)) return null;
  const { start, end } = periodBoundsFromKey(periodType, periodKey);
  const mult = budgetMultiplier(period, periodType, start, end);
  if (mult <= 0) return null;
  return Math.max(0, Number(budget.amount_rub) || 0) * mult;
}

export type SnapshotPeriodSummary = {
  /** Доходы планов по валютам (минорные единицы). */
  plannedIncomeByCurrency: Record<string, number>;
  /** Расходы планов по валютам (минорные единицы). */
  plannedExpenseByCurrency: Record<string, number>;
  /** Доходы плановых без плана по валютам. */
  orphanIncomeByCurrency: Record<string, number>;
  /** Расходы плановых без плана по валютам. */
  orphanExpenseByCurrency: Record<string, number>;
  /** Бюджеты доходов за период (копейки RUB). */
  budgetsIncomeRub: number;
  /** Бюджеты расходов за период (копейки RUB). */
  budgetsExpenseRub: number;
};

function addCurrencyAmount(
  bag: Record<string, number>,
  currency: string,
  amount: number
) {
  if (amount <= 0) return;
  bag[currency] = (bag[currency] ?? 0) + amount;
}

/** Свод планов / без плана / бюджетов за выбранный период (без факта и без FX). */
export function computeSnapshotPeriodSummary(
  snapshot: PlanSnapshotOut,
  periodType: PlanSnapshotPeriodType,
  periodKey: string,
  options?: {
    /** scope категории: INCOME / EXPENSE / BOTH — для разнесения бюджетов. */
    categoryScopeById?: Map<number, string>;
  }
): SnapshotPeriodSummary {
  const { start, end } = periodBoundsFromKey(periodType, periodKey);
  const startUtc = toDateOnly(start);
  const endUtc = toDateOnly(end);
  const scopeById = options?.categoryScopeById;

  // Переводы и операции планов-переводов не входят.
  const planById = new Map(
    (snapshot.payload?.sections?.plans ?? []).map((plan) => [plan.id, plan])
  );

  const baseCurrency = (snapshot.payload?.base_currency || "RUB").toUpperCase();
  const plannedIncomeByCurrency: Record<string, number> = {};
  const plannedExpenseByCurrency: Record<string, number> = {};
  const orphanIncomeByCurrency: Record<string, number> = {};
  const orphanExpenseByCurrency: Record<string, number> = {};
  for (const tx of snapshot.payload?.sections?.planned_transactions ?? []) {
    if (tx.parent_id != null) continue;
    if (tx.direction !== "INCOME" && tx.direction !== "EXPENSE") continue;

    const day = Date.parse(`${String(tx.date).slice(0, 10)}T12:00:00`);
    if (!Number.isFinite(day)) continue;
    const utc = toDateOnly(new Date(day));
    if (utc < startUtc || utc > endUtc) continue;
    const hasBase = tx.amount_base_minor != null;
    const currency = hasBase
      ? baseCurrency
      : (tx.currency || "RUB").toUpperCase();
    const amount = Math.max(
      0,
      Number(hasBase ? tx.amount_base_minor : tx.amount_minor) || 0
    );

    if (tx.plan_id == null) {
      if (tx.direction === "INCOME") {
        addCurrencyAmount(orphanIncomeByCurrency, currency, amount);
      } else {
        addCurrencyAmount(orphanExpenseByCurrency, currency, amount);
      }
      continue;
    }

    const plan = planById.get(tx.plan_id);
    if (!plan || (plan.direction !== "INCOME" && plan.direction !== "EXPENSE")) {
      continue;
    }
    if (plan.direction === "INCOME") {
      addCurrencyAmount(plannedIncomeByCurrency, currency, amount);
    } else {
      addCurrencyAmount(plannedExpenseByCurrency, currency, amount);
    }
  }

  let budgetsIncomeRub = 0;
  let budgetsExpenseRub = 0;
  for (const budget of snapshot.payload?.sections?.budgets ?? []) {
    const period = String(budget.period || "");
    if (!(period in PERIOD_RANK)) continue;
    const mult = budgetMultiplier(period, periodType, start, end);
    if (mult <= 0) continue;
    const amount =
      Math.max(
        0,
        Number(
          budget.amount_base != null ? budget.amount_base : budget.amount_rub
        ) || 0
      ) * mult;
    const scope = scopeById?.get(budget.category_id);
    if (scope === "INCOME") {
      budgetsIncomeRub += amount;
    } else {
      // EXPENSE / BOTH / неизвестно — в расходы (типичный бюджет).
      budgetsExpenseRub += amount;
    }
  }

  return {
    plannedIncomeByCurrency,
    plannedExpenseByCurrency,
    orphanIncomeByCurrency,
    orphanExpenseByCurrency,
    budgetsIncomeRub,
    budgetsExpenseRub,
  };
}
