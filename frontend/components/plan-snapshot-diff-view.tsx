"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { PlanSnapshotBudgetCard } from "@/components/plan-snapshot-budget-card";
import { useBaseCurrency } from "@/components/base-currency-context";
import { PlanSnapshotCollapsibleSection } from "@/components/plan-snapshot-collapsible-section";
import {
  PlanSnapshotPlanCard,
  type PlanSnapshotTxHighlight,
  type SnapshotPlanInfo,
  type SnapshotPlanTx,
} from "@/components/plan-snapshot-plan-card";
import type {
  PlanSnapshotDiffItem,
  PlanSnapshotDiffOut,
  PlanSnapshotPeriodType,
} from "@/lib/api";
import type { CategoryLookup } from "@/lib/categories";
import {
  ACCENT_FILL_LIGHT_SOLID,
  MODAL_BG,
  PLACEHOLDER_COLOR_DARK,
} from "@/lib/colors";
import {
  changesNote,
  summarizeGroupChanges,
} from "@/lib/plan-snapshot-diff";
import {
  budgetAmountForViewPeriod,
  budgetStoredAmountForViewPeriod,
  isDateInPeriod,
} from "@/lib/plan-snapshot-summary";

function asEntity(raw: Record<string, unknown> | null | undefined) {
  return (raw ?? {}) as Record<string, unknown>;
}

function toPlanInfo(entity: Record<string, unknown>, fallbackId: number): SnapshotPlanInfo {
  return {
    id: Number(entity.id ?? fallbackId),
    name: String(entity.name ?? `План #${fallbackId}`),
    direction: String(entity.direction || "EXPENSE"),
    comment: (entity.comment as string | null) ?? null,
  };
}

function entityAmountMinor(entity: Record<string, unknown>): number {
  const raw = entity.amount_minor ?? entity.amount_primary_minor ?? 0;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

function toPlanTx(entity: Record<string, unknown>): SnapshotPlanTx {
  return {
    id: Number(entity.id),
    plan_id: entity.plan_id == null ? null : Number(entity.plan_id),
    date: String(entity.date || ""),
    amount_minor: entityAmountMinor(entity),
    amount_base_minor:
      entity.amount_base_minor != null
        ? Number(entity.amount_base_minor)
        : undefined,
    currency: String(entity.currency || "RUB"),
    category_id: entity.category_id == null ? null : Number(entity.category_id),
    direction: String(entity.direction || ""),
    status: String(entity.status || "CONFIRMED"),
    comment: (entity.comment as string | null) ?? null,
    parent_id: entity.parent_id == null ? null : Number(entity.parent_id),
  };
}

function toBudget(entity: Record<string, unknown>) {
  return {
    id: Number(entity.id),
    name: String(entity.name || ""),
    period: String(entity.period || "MONTHLY"),
    category_id: Number(entity.category_id || 0),
    amount_rub: Number(entity.amount_rub || 0),
    amount_base:
      entity.amount_base != null ? Number(entity.amount_base) : undefined,
    currency_code:
      typeof entity.currency_code === "string"
        ? entity.currency_code
        : undefined,
    custom_start_date: (entity.custom_start_date as string | null) ?? null,
    custom_end_date: (entity.custom_end_date as string | null) ?? null,
  };
}

function displayEntity(item: PlanSnapshotDiffItem): Record<string, unknown> {
  if (item.kind === "removed") return asEntity(item.from_entity);
  return asEntity(item.to_entity ?? item.from_entity);
}

function addCurrency(
  bag: Record<string, number>,
  currency: string,
  amount: number
) {
  if (!amount) return;
  bag[currency] = (bag[currency] ?? 0) + amount;
}

function txSignedDelta(
  item: PlanSnapshotDiffItem,
  baseCurrency: string
): {
  direction: string;
  currency: string;
  delta: number;
} {
  const from = asEntity(item.from_entity);
  const to = asEntity(item.to_entity);
  const fromBase =
    from.amount_base_minor != null ? Number(from.amount_base_minor) : null;
  const toBase =
    to.amount_base_minor != null ? Number(to.amount_base_minor) : null;
  if (item.kind === "added") {
    if (toBase != null) {
      return {
        direction: String(to.direction || ""),
        currency: baseCurrency,
        delta: toBase,
      };
    }
    return {
      direction: String(to.direction || ""),
      currency: String(to.currency || "RUB").toUpperCase(),
      delta: entityAmountMinor(to),
    };
  }
  if (item.kind === "removed") {
    if (fromBase != null) {
      return {
        direction: String(from.direction || ""),
        currency: baseCurrency,
        delta: -fromBase,
      };
    }
    return {
      direction: String(from.direction || ""),
      currency: String(from.currency || "RUB").toUpperCase(),
      delta: -entityAmountMinor(from),
    };
  }
  if (fromBase != null && toBase != null) {
    return {
      direction: String(to.direction || from.direction || ""),
      currency: baseCurrency,
      delta: toBase - fromBase,
    };
  }
  const currency = String(
    to.currency || from.currency || "RUB"
  ).toUpperCase();
  return {
    direction: String(to.direction || from.direction || ""),
    currency,
    delta: entityAmountMinor(to) - entityAmountMinor(from),
  };
}

function budgetSignedDelta(
  item: PlanSnapshotDiffItem,
  periodType: PlanSnapshotPeriodType,
  periodKey: string
): number {
  const fromEntity = asEntity(item.from_entity);
  const toEntity = asEntity(item.to_entity);
  const fromAmt =
    item.from_entity != null
      ? budgetAmountForViewPeriod(
          {
            period: String(fromEntity.period || "MONTHLY"),
            amount_rub: Number(fromEntity.amount_rub || 0),
            amount_base:
              fromEntity.amount_base != null
                ? Number(fromEntity.amount_base)
                : undefined,
          },
          periodType,
          periodKey
        )
      : null;
  const toAmt =
    item.to_entity != null
      ? budgetAmountForViewPeriod(
          {
            period: String(toEntity.period || "MONTHLY"),
            amount_rub: Number(toEntity.amount_rub || 0),
            amount_base:
              toEntity.amount_base != null
                ? Number(toEntity.amount_base)
                : undefined,
          },
          periodType,
          periodKey
        )
      : null;
  if (item.kind === "added") return toAmt ?? 0;
  if (item.kind === "removed") return -(fromAmt ?? 0);
  return (toAmt ?? 0) - (fromAmt ?? 0);
}

function budgetAppliesToPeriod(
  item: PlanSnapshotDiffItem,
  periodType: PlanSnapshotPeriodType,
  periodKey: string
): boolean {
  const check = (raw: Record<string, unknown> | null | undefined) => {
    if (!raw) return false;
    const entity = asEntity(raw);
    return (
      budgetAmountForViewPeriod(
        {
          period: String(entity.period || "MONTHLY"),
          amount_rub: Number(entity.amount_rub || 0),
          amount_base:
            entity.amount_base != null
              ? Number(entity.amount_base)
              : undefined,
        },
        periodType,
        periodKey
      ) != null
    );
  };
  if (item.kind === "added") return check(item.to_entity);
  if (item.kind === "removed") return check(item.from_entity);
  return check(item.from_entity) || check(item.to_entity);
}

function isParentPlannedTx(item: PlanSnapshotDiffItem): boolean {
  const entity = displayEntity(item);
  if (entity.parent_id != null) return false;
  const direction = String(entity.direction || "");
  return direction === "INCOME" || direction === "EXPENSE";
}

function txTouchesPeriod(
  item: PlanSnapshotDiffItem,
  periodType: PlanSnapshotPeriodType,
  periodKey: string
): boolean {
  const fromDate = asEntity(item.from_entity).date;
  const toDate = asEntity(item.to_entity).date;
  if (item.kind === "added") {
    return isDateInPeriod(String(toDate || ""), periodType, periodKey);
  }
  if (item.kind === "removed") {
    return isDateInPeriod(String(fromDate || ""), periodType, periodKey);
  }
  return (
    isDateInPeriod(String(fromDate || ""), periodType, periodKey) ||
    isDateInPeriod(String(toDate || ""), periodType, periodKey)
  );
}

function groupHighlightKind(
  highlights: PlanSnapshotTxHighlight[]
): PlanSnapshotTxHighlight | null {
  if (highlights.length === 0) return null;
  if (highlights.every((k) => k === "added")) return "added";
  if (highlights.every((k) => k === "removed")) return "removed";
  return "changed";
}

type PlanSnapshotDiffViewProps = {
  diff: PlanSnapshotDiffOut;
  categoryLookup: CategoryLookup;
  apiBase: string;
  periodType: PlanSnapshotPeriodType;
  periodKey: string;
};

export function PlanSnapshotDiffView({
  diff,
  categoryLookup,
  apiBase,
  periodType,
  periodKey,
}: PlanSnapshotDiffViewProps) {
  const router = useRouter();
  const { baseCurrency } = useBaseCurrency();
  const [plansExpanded, setPlansExpanded] = useState(true);
  const [orphansExpanded, setOrphansExpanded] = useState(true);
  const [budgetsExpanded, setBudgetsExpanded] = useState(true);

  const asOfDateKey = (diff.to_snapshot.as_of || "").slice(0, 10);

  const planItems = diff.sections.plans?.items ?? [];
  const txItems = useMemo(
    () =>
      (diff.sections.planned_transactions?.items ?? [])
        .filter(isParentPlannedTx)
        .filter((item) => txTouchesPeriod(item, periodType, periodKey)),
    [diff.sections.planned_transactions?.items, periodType, periodKey]
  );
  const budgetItems = useMemo(
    () =>
      (diff.sections.budgets?.items ?? []).filter((item) =>
        budgetAppliesToPeriod(item, periodType, periodKey)
      ),
    [diff.sections.budgets?.items, periodType, periodKey]
  );

  const planDiffById = useMemo(() => {
    const map = new Map<number, PlanSnapshotDiffItem>();
    for (const item of planItems) {
      map.set(item.id, item);
      const entity = displayEntity(item);
      // ignore TRANSFER plans in UI like detail page
      if (String(entity.direction || "") === "TRANSFER") {
        map.delete(item.id);
      }
    }
    return map;
  }, [planItems]);

  const planNameById = useMemo(() => {
    const map = new Map<number, SnapshotPlanInfo>();
    // Сначала — справочник из обоих срезов (в т.ч. неизменённые планы).
    for (const [rawId, ref] of Object.entries(diff.plans_by_id ?? {})) {
      const id = Number(rawId);
      if (!Number.isFinite(id)) continue;
      if (String(ref.direction || "") === "TRANSFER") continue;
      map.set(id, {
        id,
        name: ref.name || `План #${id}`,
        direction: ref.direction || "EXPENSE",
        comment: null,
      });
    }
    // Дельта планов перекрывает (актуальное имя после изменения).
    for (const item of planItems) {
      const entity = displayEntity(item);
      if (String(entity.direction || "") === "TRANSFER") continue;
      map.set(item.id, toPlanInfo(entity, item.id));
    }
    return map;
  }, [diff.plans_by_id, planItems]);

  const planLabelById = useMemo(() => {
    const map = new Map<number, string>();
    for (const [id, info] of planNameById) {
      map.set(id, info.name);
    }
    return map;
  }, [planNameById]);

  const categoryNameById = useMemo(() => {
    const map = new Map<number, string>();
    for (const [id, path] of categoryLookup.idToPath) {
      map.set(id, path.join(" / "));
    }
    return map;
  }, [categoryLookup]);

  const noteContext = useMemo(
    () => ({
      currency: baseCurrency,
      planNameById: planLabelById,
      categoryNameById,
    }),
    [baseCurrency, planLabelById, categoryNameById]
  );

  const grouped = useMemo(() => {
    const byPlan = new Map<
      number,
      {
        plan: SnapshotPlanInfo;
        planDiff: PlanSnapshotDiffItem | null;
        txs: SnapshotPlanTx[];
        txHighlights: Record<number, PlanSnapshotTxHighlight>;
        txDiffs: PlanSnapshotDiffItem[];
      }
    >();
    const orphanIncome: SnapshotPlanTx[] = [];
    const orphanExpense: SnapshotPlanTx[] = [];
    const orphanHighlights: Record<number, PlanSnapshotTxHighlight> = {};
    const orphanDiffs: PlanSnapshotDiffItem[] = [];
    const planIncome: Record<string, number> = {};
    const planExpense: Record<string, number> = {};
    const orphanIncomeTotals: Record<string, number> = {};
    const orphanExpenseTotals: Record<string, number> = {};

    const ensurePlan = (planId: number, seed?: SnapshotPlanInfo) => {
      let entry = byPlan.get(planId);
      if (entry) return entry;
      const planDiff = planDiffById.get(planId) ?? null;
      const plan =
        seed ??
        (planDiff ? toPlanInfo(displayEntity(planDiff), planId) : null) ??
        planNameById.get(planId) ?? {
          id: planId,
          name: `План #${planId}`,
          direction: "EXPENSE",
          comment: null,
        };
      entry = {
        plan,
        planDiff,
        txs: [],
        txHighlights: {},
        txDiffs: [],
      };
      byPlan.set(planId, entry);
      return entry;
    };

    const accountPlanTx = (
      item: PlanSnapshotDiffItem,
      tx: SnapshotPlanTx,
      planDirection: string
    ) => {
      const signed = txSignedDelta(item, baseCurrency);
      if (!signed.delta) return;
      const currency = (signed.currency || tx.currency || "RUB").toUpperCase();
      const isIncome =
        planDirection === "INCOME" ||
        tx.direction === "INCOME" ||
        signed.direction === "INCOME";
      addCurrency(isIncome ? planIncome : planExpense, currency, signed.delta);
    };

    const accountOrphanTx = (item: PlanSnapshotDiffItem, tx: SnapshotPlanTx) => {
      const signed = txSignedDelta(item, baseCurrency);
      if (!signed.delta) return;
      const currency = (signed.currency || tx.currency || "RUB").toUpperCase();
      if (tx.direction === "INCOME" || signed.direction === "INCOME") {
        addCurrency(orphanIncomeTotals, currency, signed.delta);
      } else {
        addCurrency(orphanExpenseTotals, currency, signed.delta);
      }
    };

    // Планы без операций в выбранном периоде не показываем (как на деталке среза).
    for (const item of txItems) {
      const entity = displayEntity(item);
      const tx = toPlanTx(entity);
      if (tx.plan_id == null) {
        if (tx.direction === "INCOME") orphanIncome.push(tx);
        else orphanExpense.push(tx);
        orphanHighlights[tx.id] = item.kind;
        orphanDiffs.push(item);
        accountOrphanTx(item, tx);
        continue;
      }
      const knownPlan = planNameById.get(tx.plan_id);
      const planDiff = planDiffById.get(tx.plan_id);
      if (!planDiff && !knownPlan) {
        // Крайний случай: план не попал ни в дельту, ни в справочник срезов.
        const entry = ensurePlan(tx.plan_id, {
          id: tx.plan_id,
          name: `План #${tx.plan_id}`,
          direction: tx.direction === "INCOME" ? "INCOME" : "EXPENSE",
          comment: null,
        });
        entry.txs.push(tx);
        entry.txHighlights[tx.id] = item.kind;
        entry.txDiffs.push(item);
        accountPlanTx(item, tx, entry.plan.direction);
        continue;
      }
      const entry = ensurePlan(tx.plan_id, knownPlan);
      // Don't attach transfer-plan txs
      if (entry.plan.direction === "TRANSFER") continue;
      entry.txs.push(tx);
      entry.txHighlights[tx.id] = item.kind;
      entry.txDiffs.push(item);
      accountPlanTx(item, tx, entry.plan.direction);
    }

    const plans = Array.from(byPlan.values())
      .filter((entry) => entry.plan.direction !== "TRANSFER")
      .filter((entry) => entry.txs.length > 0)
      .sort((a, b) => a.plan.name.localeCompare(b.plan.name, "ru"));

    return {
      plans,
      orphanIncome,
      orphanExpense,
      orphanHighlights,
      orphanDiffs,
      planIncome,
      planExpense,
      orphanIncomeTotals,
      orphanExpenseTotals,
    };
  }, [planDiffById, planNameById, txItems, baseCurrency]);

  const planSectionTotals = {
    income: grouped.planIncome,
    expense: grouped.planExpense,
  };

  const orphanSectionTotals = {
    income: grouped.orphanIncomeTotals,
    expense: grouped.orphanExpenseTotals,
  };

  const budgetSectionTotals = useMemo(() => {
    const income: Record<string, number> = {};
    const expense: Record<string, number> = {};
    for (const item of budgetItems) {
      const entity = displayEntity(item);
      const scope = categoryLookup.idToScope.get(Number(entity.category_id || 0));
      const delta = budgetSignedDelta(item, periodType, periodKey);
      if (!delta) continue;
      addCurrency(scope === "INCOME" ? income : expense, baseCurrency, delta);
    }
    return { income, expense };
  }, [budgetItems, categoryLookup, periodType, periodKey, baseCurrency]);

  if (diff.identical) {
    return (
      <div
        className="rounded-lg px-4 py-6 text-center text-sm font-medium"
        style={{ backgroundColor: MODAL_BG, color: PLACEHOLDER_COLOR_DARK }}
      >
        Срезы идентичны — отличий нет.
      </div>
    );
  }

  const hasPlans = grouped.plans.length > 0;
  const hasOrphans =
    grouped.orphanIncome.length > 0 || grouped.orphanExpense.length > 0;
  const hasBudgets = budgetItems.length > 0;

  return (
    <div className="flex flex-col gap-4">
      {hasPlans ? (
        <PlanSnapshotCollapsibleSection
          title="Планы платежей"
          incomeByCurrency={planSectionTotals.income}
          expenseByCurrency={planSectionTotals.expense}
          expanded={plansExpanded}
          onExpandedChange={setPlansExpanded}
          signedAmounts
        >
          {grouped.plans.map((entry) => {
            const planKind =
              entry.planDiff?.kind ??
              (Object.values(entry.txHighlights).every((k) => k === "added")
                ? "added"
                : Object.values(entry.txHighlights).every((k) => k === "removed")
                  ? "removed"
                  : entry.txs.length > 0 || entry.planDiff
                    ? "changed"
                    : null);
            return (
              <PlanSnapshotPlanCard
                key={entry.plan.id}
                plan={entry.plan}
                transactions={entry.txs}
                asOfDateKey={asOfDateKey}
                categoryLookup={categoryLookup}
                apiBase={apiBase}
                txHighlights={entry.txHighlights}
                highlight={planKind}
                highlightNotes={summarizeGroupChanges(
                  entry.planDiff,
                  entry.txDiffs,
                  noteContext
                )}
                onOpenPlan={(plan) => {
                  if (plan.id > 0) router.push(`/financial-planning/${plan.id}`);
                }}
                onOpenTransaction={(tx) => {
                  if (tx.id > 0) router.push(`/transactions/${tx.id}`);
                }}
              />
            );
          })}
        </PlanSnapshotCollapsibleSection>
      ) : null}

      {hasOrphans ? (
        <PlanSnapshotCollapsibleSection
          title="Платежи без плана"
          incomeByCurrency={orphanSectionTotals.income}
          expenseByCurrency={orphanSectionTotals.expense}
          expanded={orphansExpanded}
          onExpandedChange={setOrphansExpanded}
          signedAmounts
        >
          {grouped.orphanIncome.length > 0 ? (
            <PlanSnapshotPlanCard
              plan={{
                id: -1,
                name: "Доходы",
                direction: "INCOME",
                comment: null,
              }}
              transactions={grouped.orphanIncome}
              asOfDateKey={asOfDateKey}
              categoryLookup={categoryLookup}
              apiBase={apiBase}
              txHighlights={grouped.orphanHighlights}
              highlight={groupHighlightKind(
                grouped.orphanIncome.map((tx) => grouped.orphanHighlights[tx.id])
              )}
              highlightNotes={summarizeGroupChanges(
                null,
                grouped.orphanDiffs.filter((item) => {
                  const entity = displayEntity(item);
                  return String(entity.direction || "") === "INCOME";
                }),
                noteContext
              )}
              onOpenTransaction={(tx) => {
                if (tx.id > 0) router.push(`/transactions/${tx.id}`);
              }}
            />
          ) : null}
          {grouped.orphanExpense.length > 0 ? (
            <PlanSnapshotPlanCard
              plan={{
                id: -2,
                name: "Расходы",
                direction: "EXPENSE",
                comment: null,
              }}
              transactions={grouped.orphanExpense}
              asOfDateKey={asOfDateKey}
              categoryLookup={categoryLookup}
              apiBase={apiBase}
              txHighlights={grouped.orphanHighlights}
              highlight={groupHighlightKind(
                grouped.orphanExpense.map((tx) => grouped.orphanHighlights[tx.id])
              )}
              highlightNotes={summarizeGroupChanges(
                null,
                grouped.orphanDiffs.filter((item) => {
                  const entity = displayEntity(item);
                  return String(entity.direction || "") !== "INCOME";
                }),
                noteContext
              )}
              onOpenTransaction={(tx) => {
                if (tx.id > 0) router.push(`/transactions/${tx.id}`);
              }}
            />
          ) : null}
        </PlanSnapshotCollapsibleSection>
      ) : null}

      {hasBudgets ? (
        <PlanSnapshotCollapsibleSection
          title="Бюджеты"
          incomeByCurrency={budgetSectionTotals.income}
          expenseByCurrency={budgetSectionTotals.expense}
          expanded={budgetsExpanded}
          onExpandedChange={setBudgetsExpanded}
          signedAmounts
        >
          {budgetItems.map((item) => {
            const entity = displayEntity(item);
            const budget = toBudget(entity);
            const periodAmount = budgetAmountForViewPeriod(
              budget,
              periodType,
              periodKey
            );
            const periodStoredAmount = budgetStoredAmountForViewPeriod(
              budget,
              periodType,
              periodKey
            );
            return (
              <PlanSnapshotBudgetCard
                key={item.id}
                budget={{
                  ...budget,
                  amount_base: periodAmount ?? budget.amount_base ?? budget.amount_rub,
                  amount_rub: periodStoredAmount ?? budget.amount_rub,
                }}
                categoryLookup={categoryLookup}
                apiBase={apiBase}
                highlight={item.kind}
                highlightNotes={changesNote(item, noteContext)}
                onOpen={(b) => {
                  if (b.id > 0) router.push(`/budgets/${b.id}`);
                }}
              />
            );
          })}
        </PlanSnapshotCollapsibleSection>
      ) : null}

      {!hasPlans && !hasOrphans && !hasBudgets ? (
        <div
          className="rounded-lg px-4 py-6 text-center text-sm font-medium"
          style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID, color: PLACEHOLDER_COLOR_DARK }}
        >
          Нет отличий в выбранном периоде.
        </div>
      ) : (
        <p
          className="px-1 text-center text-sm"
          style={{ color: PLACEHOLDER_COLOR_DARK }}
        >
          Изменений в периоде:{" "}
          {grouped.plans.reduce((n, e) => n + e.txDiffs.length, 0) +
            grouped.orphanDiffs.length +
            budgetItems.length}
        </p>
      )}
    </div>
  );
}
