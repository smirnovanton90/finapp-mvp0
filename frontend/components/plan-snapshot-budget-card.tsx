"use client";

import { CategoryIconImage } from "@/components/category-icon-image";
import { CurrencyChip } from "@/components/currency-chip";
import { useBaseCurrency } from "@/components/base-currency-context";
import {
  DIFF_STATUS_STYLE,
  PlanSnapshotDiffStatusChip,
  type PlanSnapshotDiffStatus,
} from "@/components/plan-snapshot-diff-status-chip";
import { SelectionChip } from "@/components/selection-chip";
import type { CategoryLookup } from "@/lib/categories";
import {
  ACCENT,
  ACCENT_FILL_LIGHT,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  TX_HEADER_EXPENSE_BG,
  TX_HEADER_INCOME_BG,
} from "@/lib/colors";
import { GOAL_PERIOD_LABELS } from "@/lib/goal-period";
import { formatAmount } from "@/lib/item-utils";
import { cn } from "@/lib/utils";

const MUTED = "rgba(255,255,255,0.55)";

export type SnapshotBudgetInfo = {
  id: number;
  name: string;
  period: string;
  category_id: number;
  amount_rub: number;
  amount_base?: number | null;
  currency_code?: string;
  custom_start_date: string | null;
  custom_end_date: string | null;
};

export type PlanSnapshotBudgetHighlight = PlanSnapshotDiffStatus;

type PlanSnapshotBudgetCardProps = {
  budget: SnapshotBudgetInfo;
  categoryLookup: CategoryLookup;
  apiBase: string;
  onOpen?: (budget: SnapshotBudgetInfo) => void;
  highlight?: PlanSnapshotBudgetHighlight | null;
  highlightNotes?: string[] | null;
};

export function PlanSnapshotBudgetCard({
  budget,
  categoryLookup,
  apiBase,
  onOpen,
  highlight = null,
  highlightNotes = null,
}: PlanSnapshotBudgetCardProps) {
  const { baseCurrency } = useBaseCurrency();
  const budgetCurrency = (budget.currency_code ?? "RUB").toUpperCase();
  const showBaseConversion =
    budgetCurrency !== (baseCurrency || "RUB").toUpperCase() && budget.amount_base != null;
  const path = categoryLookup.idToPath.get(budget.category_id) ?? [];
  const leaf = path.filter(Boolean).at(-1) ?? "";
  const scope = categoryLookup.idToScope.get(budget.category_id);
  const isIncome = scope === "INCOME";
  const headerBg = isIncome ? TX_HEADER_INCOME_BG : TX_HEADER_EXPENSE_BG;
  const amountTone = isIncome ? "income" : "expense";
  const periodLabel =
    GOAL_PERIOD_LABELS[budget.period as keyof typeof GOAL_PERIOD_LABELS] ??
    budget.period;
  const canOpen = Boolean(onOpen) && budget.id > 0;
  const highlightStyle = highlight ? DIFF_STATUS_STYLE[highlight] : null;

  return (
    <article
      role={canOpen ? "button" : undefined}
      tabIndex={canOpen ? 0 : undefined}
      onClick={canOpen ? () => onOpen?.(budget) : undefined}
      onKeyDown={
        canOpen
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onOpen?.(budget);
              }
            }
          : undefined
      }
      className={cn(
        "flex w-full flex-col overflow-hidden rounded-[10px] text-left",
        canOpen && "cursor-pointer active:scale-[0.99] transition-transform",
        highlightStyle?.ring,
        highlight === "removed" && "opacity-75"
      )}
    >
      <div className="flex items-center gap-3 px-4 py-3" style={{ backgroundColor: headerBg }}>
        <CategoryIconImage
          categoryId={budget.category_id}
          categoryLookup={categoryLookup}
          apiBase={apiBase}
          size={36}
          className="size-9 shrink-0 rounded-[8px] object-contain"
          fallbackIconColor={ACCENT}
        />
        <div className="min-w-0 flex-1">
          <p
            className="truncate text-base font-semibold leading-[18px]"
            style={{ color: ACTIVE_TEXT_DARK }}
          >
            {budget.name || leaf || "Бюджет"}
          </p>
          {leaf ? (
            <p className="mt-0.5 truncate text-sm font-normal leading-4" style={{ color: MUTED }}>
              {leaf}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          {highlight ? <PlanSnapshotDiffStatusChip status={highlight} /> : null}
          <SelectionChip
            label={periodLabel}
            style={{
              backgroundColor: ACCENT_FILL_LIGHT,
              color: ACTIVE_TEXT_DARK,
            }}
          />
        </div>
      </div>

      <div
        className="flex flex-col gap-2 px-4 py-3"
        style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
      >
        <div className="flex min-w-0 items-center justify-between gap-2">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <span
              className="text-[24px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
              style={{ color: highlightStyle?.color ?? ACTIVE_TEXT_DARK }}
            >
              {formatAmount(budget.amount_rub)}
            </span>
            <CurrencyChip
              code={budgetCurrency}
              tone={amountTone}
              className="w-11 shrink-0 px-0"
            />
          </span>
          {showBaseConversion ? (
            <span
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[7px] px-2.5 py-1 text-[20px] font-medium leading-6 tabular-nums"
              style={{
                backgroundColor: "rgba(255,255,255,0.06)",
                color: MUTED,
              }}
            >
              <span style={{ opacity: 0.65 }}>
                {formatAmount(budget.amount_base ?? 0)}
              </span>
              <CurrencyChip code={baseCurrency} className="w-11 shrink-0 px-0" />
            </span>
          ) : null}
        </div>
        {highlightNotes && highlightNotes.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {highlightNotes.map((note, index) => (
              <li
                key={`${index}-${note.slice(0, 24)}`}
                className="text-xs font-medium leading-4"
                style={{ color: MUTED }}
              >
                {note}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </article>
  );
}
