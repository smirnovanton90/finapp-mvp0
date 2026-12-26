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
