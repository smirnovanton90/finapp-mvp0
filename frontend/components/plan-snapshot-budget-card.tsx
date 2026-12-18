"use client";

import { CategoryIconImage } from "@/components/category-icon-image";
import { CurrencyChip } from "@/components/currency-chip";
import { SelectionChip } from "@/components/selection-chip";
import type { CategoryLookup } from "@/lib/categories";
import {
  ACCENT,
  ACCENT_FILL_LIGHT,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  GREEN,
  GREEN_FILL,
  ORANGE,
  ORANGE_FILL,
  RED,
  RED_FILL,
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
  custom_start_date: string | null;
  custom_end_date: string | null;
};

export type PlanSnapshotBudgetHighlight = "added" | "removed" | "changed";

const BUDGET_HIGHLIGHT_STYLE: Record<
  PlanSnapshotBudgetHighlight,
  { color: string; bg: string; label: string; ring: string }
> = {
  added: {
    color: GREEN,
    bg: GREEN_FILL,
    label: "Добавлено",
    ring: "ring-2 ring-[rgba(52,211,153,0.55)]",
  },
  removed: {
    color: RED,
    bg: RED_FILL,
    label: "Удалено",
    ring: "ring-2 ring-[rgba(251,76,79,0.55)]",
  },
  changed: {
    color: ORANGE,
    bg: ORANGE_FILL,
    label: "Изменено",
    ring: "ring-2 ring-[rgba(255,141,40,0.55)]",
  },
};

type PlanSnapshotBudgetCardProps = {
  budget: SnapshotBudgetInfo;
  categoryLookup: CategoryLookup;
  apiBase: string;
  onOpen?: (budget: SnapshotBudgetInfo) => void;
  highlight?: PlanSnapshotBudgetHighlight | null;
  highlightNote?: string | null;
};

export function PlanSnapshotBudgetCard({
  budget,
  categoryLookup,
  apiBase,
  onOpen,
  highlight = null,
  highlightNote = null,
}: PlanSnapshotBudgetCardProps) {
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
  const highlightStyle = highlight ? BUDGET_HIGHLIGHT_STYLE[highlight] : null;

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
          {highlightStyle ? (
            <span
              className="inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium leading-none"
              style={{ color: highlightStyle.color, backgroundColor: highlightStyle.bg }}
            >
              {highlightStyle.label}
            </span>
          ) : null}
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
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span
            className="text-[24px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
            style={{ color: highlightStyle?.color ?? ACTIVE_TEXT_DARK }}
          >
            {formatAmount(budget.amount_rub)}
          </span>
          <CurrencyChip code="RUB" tone={amountTone} />
        </div>
        {highlightNote ? (
          <p className="text-xs font-medium leading-4" style={{ color: MUTED }}>
            {highlightNote}
          </p>
        ) : null}
      </div>
    </article>
  );
}
