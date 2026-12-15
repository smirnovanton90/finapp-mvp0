/** Независимые слои сумм на дашборде: факт / бюджеты / плановые платежи. */

export type DashboardLayers = {
  fact: boolean;
  budgets: boolean;
  planned: boolean;
};

export const DEFAULT_DASHBOARD_LAYERS: DashboardLayers = {
  fact: true,
  budgets: false,
  planned: false,
};

export const DASHBOARD_LAYER_OPTIONS = [
  { key: "fact" as const, label: "Факт", ariaLabel: "Факт" },
  { key: "budgets" as const, label: "Бюджеты", ariaLabel: "Бюджеты" },
  { key: "planned" as const, label: "Плановые", ariaLabel: "Плановые платежи" },
];

/** Сумма для cashflow: включённые слои складываются. */
export function cashflowAmountForLayers(
  fact: number,
  planned: number,
  budgetGap: number,
  layers: DashboardLayers
): number {
  let total = 0;
  if (layers.fact) total += fact;
  if (layers.planned) total += planned;
  if (layers.budgets) total += budgetGap;
  return total;
}

/**
 * Остаток бюджета для слоя «Бюджеты».
 * Если факт и плановые выкл. — показываем полную сумму бюджета.
 * Иначе вычитаем включённые слои, чтобы не двоить.
 */
export function computeBudgetGap(params: {
  budgetAmount: number;
  factInTree: number;
  plannedInTree: number;
  factOn: boolean;
  plannedOn: boolean;
}): number {
  const { budgetAmount, factInTree, plannedInTree, factOn, plannedOn } = params;
  if (!factOn && !plannedOn) return Math.max(0, budgetAmount);
  const subtract =
    (factOn ? Math.max(0, factInTree) : 0) +
    (plannedOn ? Math.max(0, plannedInTree) : 0);
  return Math.max(0, budgetAmount - subtract);
}

/** Переключить слой; нельзя выключить последний активный (тогда включаем факт). */
export function toggleDashboardLayer(
  prev: DashboardLayers,
  key: keyof DashboardLayers
): DashboardLayers {
  const next = { ...prev, [key]: !prev[key] };
  if (!next.fact && !next.budgets && !next.planned) {
    return { ...next, fact: true };
  }
  return next;
}

/**
 * NW / активы / обязательства:
 * при включённом факте — база + дельты слоёв;
 * без факта — только сумма дельт (как старый режим «П»).
 */
export function displayWealthForLayers(params: {
  factValue: number;
  plannedDelta: number;
  budgetDelta: number;
  layers: DashboardLayers;
}): number {
  const { factValue, plannedDelta, budgetDelta, layers } = params;
  const plannedPart = layers.planned ? plannedDelta : 0;
  const budgetPart = layers.budgets ? budgetDelta : 0;
  if (layers.fact) return factValue + plannedPart + budgetPart;
  return plannedPart + budgetPart;
}

export type BudgetLayerInput = {
  id: number;
  amount: number;
  /** Факт по дереву категории за период бюджета (из progress). */
  factRubCents: number;
  /** Top-level имя категории в cashflow (или спец. метка). */
  topLevelLabel: string;
  /** INCOME vs EXPENSE для знака NW. */
  direction: "INCOME" | "EXPENSE";
  /** Пересекается ли период бюджета с периодом дэшборда. */
  overlapsDashboardPeriod: boolean;
};

/** Gap по top-level категориям + суммарные дельты для NW. */
export function buildBudgetGapsByLabel(params: {
  budgets: BudgetLayerInput[];
  plannedByLabel: Map<string, number>;
  layers: DashboardLayers;
}): {
  gapByLabel: Map<string, number>;
  incomeGapTotal: number;
  expenseGapTotal: number;
  /** Для NW: income − expense. */
  netWorthBudgetDelta: number;
} {
  const { budgets, plannedByLabel, layers } = params;
  const groups = new Map<
    string,
    { amount: number; fact: number; direction: "INCOME" | "EXPENSE" }
  >();

  for (const b of budgets) {
    if (!b.overlapsDashboardPeriod) continue;
    const prev = groups.get(b.topLevelLabel);
    if (prev) {
      prev.amount += b.amount;
      prev.fact += b.factRubCents;
      // Если смешались направления на одном L1 — приоритет EXPENSE (как BOTH в целях).
      if (b.direction === "EXPENSE") prev.direction = "EXPENSE";
    } else {
      groups.set(b.topLevelLabel, {
        amount: b.amount,
        fact: b.factRubCents,
        direction: b.direction,
      });
    }
  }

  const gapByLabel = new Map<string, number>();
  let incomeGapTotal = 0;
  let expenseGapTotal = 0;

  for (const [label, group] of groups) {
    const planned = plannedByLabel.get(label) ?? 0;
    const gap = computeBudgetGap({
      budgetAmount: group.amount,
      factInTree: group.fact,
      plannedInTree: planned,
      factOn: layers.fact,
      plannedOn: layers.planned,
    });
    if (gap <= 0) continue;
    gapByLabel.set(label, gap);
    if (group.direction === "INCOME") incomeGapTotal += gap;
    else expenseGapTotal += gap;
  }

  return {
    gapByLabel,
    incomeGapTotal,
    expenseGapTotal,
    netWorthBudgetDelta: incomeGapTotal - expenseGapTotal,
  };
}

export function rangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  if (!aStart || !aEnd || !bStart || !bEnd) return false;
  return aStart <= bEnd && bStart <= aEnd;
}

/**
 * Бюджет в cashflow учитывается только если его период совпадает с периодом виджета.
 * Иначе годовой попадал бы в месяц, а месячный — в неделю (через overlap дат).
 */
export function rangesExactlyMatch(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  if (!aStart || !aEnd || !bStart || !bEnd) return false;
  return aStart === bStart && aEnd === bEnd;
}
