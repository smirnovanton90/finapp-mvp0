import type { BudgetOut, BudgetProgress, TransactionOut } from "@/lib/api";
import type { CategoryLookup } from "@/lib/categories";
import { computeBudgetGap } from "@/lib/dashboard-layers";
import { isOpenPlannedTransaction } from "@/lib/forecast-plan";
import { parseDateKey, toDateKey } from "@/lib/report-period-utils";
import { transactionDateKey } from "@/lib/timezone";

export type ReportBudgetLayerFlags = {
  fact: boolean;
  planned: boolean;
  overdue: boolean;
};

export type CurrentBudgetGapEntry = {
  budgetId: number;
  budgetName: string;
  categoryId: number;
  direction: "INCOME" | "EXPENSE";
  gapCents: number;
  startKey: string;
  endKey: string;
};

function getWeekStart(date: Date) {
  const day = date.getDay();
  const diff = (day + 6) % 7;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - diff);
}

function addDays(date: Date, days: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function daysInclusive(startKey: string, endKey: string): number {
  const start = parseDateKey(startKey);
  const end = parseDateKey(endKey);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  const startUtc = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const endUtc = Date.UTC(end.getFullYear(), end.getMonth(), end.getDate());
  return Math.round((endUtc - startUtc) / 86400000) + 1;
}

function budgetCreatedDayKey(budget: BudgetOut): string {
  const raw = (budget.created_at ?? "").trim();
  if (raw.length >= 10 && /^\d{4}-\d{2}-\d{2}/.test(raw)) {
    return raw.slice(0, 10);
  }
  return "";
}

function rangesOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string
): boolean {
  return startA <= endB && startB <= endA;
}

/**
 * Подходит ли периодический бюджет к конкретному календарному периоду графика.
 * Бюджет действует начиная с месяца/недели/года создания и на все будущие
 * периоды того же типа (поэтому месячный бюджет виден и в январе следующего года).
 */
export function budgetMatchesExactPeriod(
  budget: BudgetOut,
  startKey: string,
  endKey: string
): boolean {
  if (!startKey || !endKey) return false;
  if (budget.period === "CUSTOM") {
    return (
      budget.custom_start_date === startKey && budget.custom_end_date === endKey
    );
  }
  const createdDay = budgetCreatedDayKey(budget);
  if (createdDay && endKey < createdDay) return false;

  const start = parseDateKey(startKey);
  const end = parseDateKey(endKey);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return false;

  if (budget.period === "WEEKLY") {
    const weekStart = getWeekStart(start);
    const weekEnd = addDays(weekStart, 6);
    return (
      toDateKey(weekStart) === startKey && toDateKey(weekEnd) === endKey
    );
  }
  if (budget.period === "MONTHLY") {
    const monthStart = new Date(start.getFullYear(), start.getMonth(), 1);
    const monthEnd = new Date(start.getFullYear(), start.getMonth() + 1, 0);
    return (
      toDateKey(monthStart) === startKey && toDateKey(monthEnd) === endKey
    );
  }
  if (budget.period === "YEARLY") {
    return (
      startKey === `${start.getFullYear()}-01-01` &&
      endKey === `${start.getFullYear()}-12-31`
    );
  }
  return false;
}

/** Все вхождения бюджета, пересекающиеся с диапазоном (с учётом периодичности). */
export function getBudgetOccurrencesOverlapping(
  budget: BudgetOut,
  rangeStartKey: string,
  rangeEndKey: string
): Array<{ startKey: string; endKey: string }> {
  if (!rangeStartKey || !rangeEndKey) return [];
  const rangeStart = parseDateKey(rangeStartKey);
  const rangeEnd = parseDateKey(rangeEndKey);
  if (Number.isNaN(rangeStart.getTime()) || Number.isNaN(rangeEnd.getTime())) {
    return [];
  }
  const [from, to] = rangeStart <= rangeEnd ? [rangeStart, rangeEnd] : [rangeEnd, rangeStart];
  const fromKey = toDateKey(from);
  const toKey = toDateKey(to);

  if (budget.period === "CUSTOM") {
    if (!budget.custom_start_date || !budget.custom_end_date) return [];
    if (!rangesOverlap(budget.custom_start_date, budget.custom_end_date, fromKey, toKey)) {
      return [];
    }
    return [
      { startKey: budget.custom_start_date, endKey: budget.custom_end_date },
    ];
  }

  const createdDay = budgetCreatedDayKey(budget);
  const occurrences: Array<{ startKey: string; endKey: string }> = [];

  if (budget.period === "MONTHLY") {
    const createdDate = createdDay ? parseDateKey(createdDay) : null;
    const lower = createdDate && createdDate > from
      ? new Date(createdDate.getFullYear(), createdDate.getMonth(), 1)
      : new Date(from.getFullYear(), from.getMonth(), 1);
    let cursor = lower;
    while (cursor <= to) {
      const occStart = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
      const occEnd = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
      const occStartKey = toDateKey(occStart);
      const occEndKey = toDateKey(occEnd);
      if (
        (!createdDay || occEndKey >= createdDay) &&
        rangesOverlap(occStartKey, occEndKey, fromKey, toKey)
      ) {
        occurrences.push({ startKey: occStartKey, endKey: occEndKey });
      }
      cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
    }
    return occurrences;
  }

  if (budget.period === "WEEKLY") {
    const createdDate = createdDay ? parseDateKey(createdDay) : null;
    const fromWeekStart = getWeekStart(from);
    const createdWeekStart = createdDate ? getWeekStart(createdDate) : null;
    let cursor =
      createdWeekStart && createdWeekStart > fromWeekStart
        ? createdWeekStart
        : fromWeekStart;
    while (cursor <= to) {
      const occEnd = addDays(cursor, 6);
      const occStartKey = toDateKey(cursor);
      const occEndKey = toDateKey(occEnd);
      if (
        (!createdDay || occEndKey >= createdDay) &&
        rangesOverlap(occStartKey, occEndKey, fromKey, toKey)
      ) {
        occurrences.push({ startKey: occStartKey, endKey: occEndKey });
      }
      cursor = addDays(cursor, 7);
    }
    return occurrences;
  }

  if (budget.period === "YEARLY") {
    const createdDate = createdDay ? parseDateKey(createdDay) : null;
    const startYear = createdDate
      ? Math.max(from.getFullYear(), createdDate.getFullYear())
      : from.getFullYear();
    for (let year = startYear; year <= to.getFullYear(); year += 1) {
      const occStartKey = `${year}-01-01`;
      const occEndKey = `${year}-12-31`;
      if (
        (!createdDay || occEndKey >= createdDay) &&
        rangesOverlap(occStartKey, occEndKey, fromKey, toKey)
      ) {
        occurrences.push({ startKey: occStartKey, endKey: occEndKey });
      }
    }
    return occurrences;
  }
  return occurrences;
}

/** Текущий период бюджета (тот же, что использует прогресс бюджетов на бэкенде). */
export function getCurrentBudgetRange(
  budget: BudgetOut,
  todayKey: string
): { startKey: string; endKey: string } | null {
  const today = parseDateKey(todayKey);
  if (Number.isNaN(today.getTime())) return null;
  if (budget.period === "CUSTOM") {
    if (!budget.custom_start_date || !budget.custom_end_date) return null;
    return {
      startKey: budget.custom_start_date,
      endKey: budget.custom_end_date,
    };
  }
  if (budget.period === "WEEKLY") {
    const start = getWeekStart(today);
    const end = new Date(
      start.getFullYear(),
      start.getMonth(),
      start.getDate() + 6
    );
    return { startKey: toDateKey(start), endKey: toDateKey(end) };
  }
  if (budget.period === "MONTHLY") {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    const end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    return { startKey: toDateKey(start), endKey: toDateKey(end) };
  }
  return {
    startKey: toDateKey(new Date(today.getFullYear(), 0, 1)),
    endKey: toDateKey(new Date(today.getFullYear(), 11, 31)),
  };
}

/**
 * Остатки бюджетов за текущий период с учётом включённых слоёв факта/планов.
 * Семантика та же, что у слоя «Бюджеты» на дашборде:
 * факт + планы + остаток бюджета = сумма бюджета (если бюджет не превышен).
 */
export function buildCurrentBudgetGapEntries(params: {
  budgets: BudgetOut[];
  progress: BudgetProgress[];
  layers: ReportBudgetLayerFlags;
  todayKey: string;
  categoryLookup: CategoryLookup;
  categoryDescendantsMap: Map<number, Set<number>>;
  transactions: TransactionOut[];
  toRubCents: (tx: TransactionOut) => number | null;
}): CurrentBudgetGapEntry[] {
  const {
    budgets,
    progress,
    layers,
    todayKey,
    categoryLookup,
    categoryDescendantsMap,
    transactions,
    toRubCents,
  } = params;
  const progressById = new Map(progress.map((row) => [row.goal_id, row.rub_cents]));
  const entries: CurrentBudgetGapEntry[] = [];

  budgets.forEach((budget) => {
    if (budget.deleted_at) return;
    const range = getCurrentBudgetRange(budget, todayKey);
    if (!range) return;
    const direction: "INCOME" | "EXPENSE" =
      categoryLookup.idToScope.get(budget.category_id) === "INCOME"
        ? "INCOME"
        : "EXPENSE";
    const categoryIds =
      categoryDescendantsMap.get(budget.category_id) ??
      new Set<number>([budget.category_id]);

    let plannedCents = 0;
    let overdueCents = 0;
    transactions.forEach((tx) => {
      if (tx.is_split_parent) return;
      if (!isOpenPlannedTransaction(tx)) return;
      if (tx.direction !== direction) return;
      if (tx.category_id == null || !categoryIds.has(tx.category_id)) return;
      const dateKey = transactionDateKey(tx.transaction_date, tx.timezone);
      if (!dateKey || dateKey < range.startKey || dateKey > range.endKey) return;
      const cents = toRubCents(tx);
      if (cents == null || cents <= 0) return;
      if (dateKey < todayKey) overdueCents += cents;
      else plannedCents += cents;
    });

    const gapCents = computeBudgetGap({
      budgetAmount: budget.amount_base ?? budget.amount,
      factInTree: progressById.get(budget.id) ?? 0,
      plannedInTree: plannedCents,
      overdueInTree: overdueCents,
      factOn: layers.fact,
      plannedOn: layers.planned,
      overdueOn: layers.overdue,
    });
    if (gapCents <= 0) return;
    entries.push({
      budgetId: budget.id,
      budgetName: budget.name,
      categoryId: budget.category_id,
      direction,
      gapCents,
      startKey: range.startKey,
      endKey: range.endKey,
    });
  });

  return entries;
}

/**
 * Остатки бюджетов за произвольный диапазон дат (для отчёта «Структура доходов
 * и расходов»). Учитывает повторяющиеся периоды бюджета (месяц/неделя/год),
 * в том числе в будущем, и пропорционально обрезает бюджет при частичном
 * пересечении с выбранным диапазоном.
 */
export function buildBudgetGapEntriesForRange(params: {
  budgets: BudgetOut[];
  layers: ReportBudgetLayerFlags;
  todayKey: string;
  rangeStartKey: string;
  rangeEndKey: string;
  categoryLookup: CategoryLookup;
  categoryDescendantsMap: Map<number, Set<number>>;
  transactions: TransactionOut[];
  resolvePlannedDateKey: (tx: TransactionOut) => string | null;
  toRubCents: (tx: TransactionOut) => number | null;
}): CurrentBudgetGapEntry[] {
  const {
    budgets,
    layers,
    todayKey,
    rangeStartKey,
    rangeEndKey,
    categoryLookup,
    categoryDescendantsMap,
    transactions,
    resolvePlannedDateKey,
    toRubCents,
  } = params;
  const entries: CurrentBudgetGapEntry[] = [];
  const [rangeStart, rangeEnd] =
    rangeStartKey <= rangeEndKey
      ? [rangeStartKey, rangeEndKey]
      : [rangeEndKey, rangeStartKey];

  budgets.forEach((budget) => {
    if (budget.deleted_at) return;
    const direction: "INCOME" | "EXPENSE" =
      categoryLookup.idToScope.get(budget.category_id) === "INCOME"
        ? "INCOME"
        : "EXPENSE";
    const categoryIds =
      categoryDescendantsMap.get(budget.category_id) ??
      new Set<number>([budget.category_id]);
    const budgetAmount = budget.amount_base ?? budget.amount;

    getBudgetOccurrencesOverlapping(budget, rangeStart, rangeEnd).forEach(
      (occurrence) => {
        const overlapStart =
          occurrence.startKey > rangeStart ? occurrence.startKey : rangeStart;
        const overlapEnd =
          occurrence.endKey < rangeEnd ? occurrence.endKey : rangeEnd;
        if (overlapStart > overlapEnd) return;
        const totalDays = daysInclusive(
          occurrence.startKey,
          occurrence.endKey
        );
        const overlapDays = daysInclusive(overlapStart, overlapEnd);
        if (totalDays <= 0 || overlapDays <= 0) return;
        const scaledBudget =
          overlapDays === totalDays
            ? budgetAmount
            : Math.round((budgetAmount * overlapDays) / totalDays);

        let factCents = 0;
        let plannedCents = 0;
        let overdueCents = 0;
        transactions.forEach((tx) => {
          if (tx.is_split_parent) return;
          if (tx.direction !== direction) return;
          if (tx.category_id == null || !categoryIds.has(tx.category_id)) {
            return;
          }
          if (tx.transaction_type === "ACTUAL") {
            if (!layers.fact) return;
            const dateKey = transactionDateKey(
              tx.transaction_date,
              tx.timezone
            );
            if (
              !dateKey ||
              dateKey < overlapStart ||
              dateKey > overlapEnd
            ) {
              return;
            }
            const cents = toRubCents(tx);
            if (cents == null || cents <= 0) return;
            factCents += cents;
            return;
          }
          if (tx.transaction_type !== "PLANNED") return;
          if (!isOpenPlannedTransaction(tx)) return;
          const effectiveDateKey = resolvePlannedDateKey(tx);
          if (
            !effectiveDateKey ||
            effectiveDateKey < overlapStart ||
            effectiveDateKey > overlapEnd
          ) {
            return;
          }
          const cents = toRubCents(tx);
          if (cents == null || cents <= 0) return;
          const rawDateKey = transactionDateKey(
            tx.transaction_date,
            tx.timezone
          );
          if (rawDateKey && rawDateKey < todayKey) overdueCents += cents;
          else plannedCents += cents;
        });

        const gapCents = computeBudgetGap({
          budgetAmount: scaledBudget,
          factInTree: factCents,
          plannedInTree: plannedCents,
          overdueInTree: overdueCents,
          factOn: layers.fact,
          plannedOn: layers.planned,
          overdueOn: layers.overdue,
        });
        if (gapCents <= 0) return;
        entries.push({
          budgetId: budget.id,
          budgetName: budget.name,
          categoryId: budget.category_id,
          direction,
          gapCents,
          startKey: overlapStart,
          endKey: overlapEnd,
        });
      }
    );
  });

  return entries;
}
