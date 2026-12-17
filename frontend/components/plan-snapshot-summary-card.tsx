"use client";

import { useMemo } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { CurrencyChip } from "@/components/currency-chip";
import {
  getMobileSearchFieldStyle,
  MOBILE_FIELD_CONTROL_MIN_HEIGHT_CLASS,
} from "@/components/mobile-search-field";
import { QuickFilterChip } from "@/components/quick-filter-chip";
import type { PlanSnapshotOut, PlanSnapshotPeriodType } from "@/lib/api";
import type { CategoryLookup } from "@/lib/categories";
import {
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  GREEN_TRANSACTION,
  RED,
} from "@/lib/colors";
import { REPORT_SETTINGS_PANEL_STYLE } from "@/lib/gradients";
import { formatAmount } from "@/lib/item-utils";
import {
  computeSnapshotPeriodSummary,
  formatPeriodLabel,
  periodBoundsFromKey,
  periodKeyFromDate,
  shiftPeriodKey,
} from "@/lib/plan-snapshot-summary";
import { cn } from "@/lib/utils";

const MUTED = "rgba(255,255,255,0.55)";

const PERIOD_OPTIONS: { value: PlanSnapshotPeriodType; label: string }[] = [
  { value: "WEEKLY", label: "Неделя" },
  { value: "MONTHLY", label: "Месяц" },
  { value: "YEARLY", label: "Год" },
];

type PlanSnapshotSummaryCardProps = {
  snapshot: PlanSnapshotOut;
  periodType: PlanSnapshotPeriodType;
  periodKey: string;
  onPeriodTypeChange: (next: PlanSnapshotPeriodType) => void;
  onPeriodKeyChange: (next: string) => void;
};

export function PlanSnapshotSummaryCard({
  snapshot,
  periodType,
  periodKey,
  onPeriodTypeChange,
  onPeriodKeyChange,
}: PlanSnapshotSummaryCardProps) {
  const handlePeriodTypeChange = (next: PlanSnapshotPeriodType) => {
    const { start } = periodBoundsFromKey(periodType, periodKey);
    onPeriodTypeChange(next);
    onPeriodKeyChange(periodKeyFromDate(start, next));
  };

  const shiftPeriod = (delta: number) => {
    onPeriodKeyChange(shiftPeriodKey(periodType, periodKey, delta));
  };

  const periodLabelText = formatPeriodLabel(periodType, periodKey);

  return (
    <section
      className="relative w-full overflow-hidden rounded-lg outline-none"
      style={REPORT_SETTINGS_PANEL_STYLE}
    >
      <div className="flex flex-col gap-3 px-4 py-4">
        <h2 className="text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
          Просмотр периода
        </h2>

        <div className="flex flex-wrap gap-2">
          {PERIOD_OPTIONS.map((option) => (
            <QuickFilterChip
              key={option.value}
              label={option.label}
              active={periodType === option.value}
              onClick={() => handlePeriodTypeChange(option.value)}
            />
          ))}
        </div>

        <div
          className={cn(
            "flex w-full items-center gap-1 rounded-[9px] px-1",
            MOBILE_FIELD_CONTROL_MIN_HEIGHT_CLASS
          )}
          style={getMobileSearchFieldStyle(false, true)}
        >
          <button
            type="button"
            onClick={() => shiftPeriod(-1)}
            className="grid size-10 shrink-0 place-items-center rounded-[9px] text-white/80 transition-colors active:bg-white/10"
            aria-label="Предыдущий период"
          >
            <ChevronLeft className="h-5 w-5" strokeWidth={1.5} />
          </button>
          <div
            className="min-w-0 flex-1 truncate px-1 text-center text-base font-normal"
            style={{ color: ACTIVE_TEXT_DARK }}
          >
            {periodLabelText}
          </div>
          <button
            type="button"
            onClick={() => shiftPeriod(1)}
            className="grid size-10 shrink-0 place-items-center rounded-[9px] text-white/80 transition-colors active:bg-white/10"
            aria-label="Следующий период"
          >
            <ChevronRight className="h-5 w-5" strokeWidth={1.5} />
          </button>
        </div>
      </div>
    </section>
  );
}

type DirectionAmountsProps = {
  label: string;
  byCurrency: Record<string, number>;
  tone: "income" | "expense";
};

function DirectionAmounts({ label, byCurrency, tone }: DirectionAmountsProps) {
  const entries = useMemo(() => {
    const list = Object.entries(byCurrency).sort(([a], [b]) => a.localeCompare(b));
    return list.length > 0 ? list : ([["RUB", 0]] as [string, number][]);
  }, [byCurrency]);
  const color = tone === "income" ? GREEN_TRANSACTION : RED;

  return (
    <div className="flex items-start justify-between gap-3">
      <span className="min-w-0 pt-0.5 text-sm font-medium" style={{ color: MUTED }}>
        {label}
      </span>
      <div className="flex min-w-0 flex-col items-end gap-1">
        {entries.map(([currency, amount]) => (
          <div key={currency} className="flex shrink-0 items-center gap-1.5">
            <span
              className="text-base font-medium tabular-nums"
              style={{ color: amount > 0 ? color : MUTED }}
            >
              {formatAmount(amount)}
            </span>
            <CurrencyChip code={currency} tone={tone} />
          </div>
        ))}
      </div>
    </div>
  );
}

type PlanSnapshotPeriodTotalsProps = {
  snapshot: PlanSnapshotOut;
  periodType: PlanSnapshotPeriodType;
  periodKey: string;
  categoryLookup: CategoryLookup;
};

/** Плашки сумм плановых и бюджетов за выбранный период. */
export function PlanSnapshotPeriodTotals({
  snapshot,
  periodType,
  periodKey,
  categoryLookup,
}: PlanSnapshotPeriodTotalsProps) {
  const summary = useMemo(
    () =>
      computeSnapshotPeriodSummary(snapshot, periodType, periodKey, {
        categoryScopeById: categoryLookup.idToScope,
      }),
    [categoryLookup.idToScope, periodKey, periodType, snapshot]
  );

  return (
    <div className="flex flex-col gap-3">
      <section
        className="relative w-full overflow-hidden rounded-lg outline-none"
        style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
      >
        <div className="flex flex-col gap-3 px-4 py-4">
          <h3 className="text-base font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
            Планы платежей
          </h3>
          <DirectionAmounts
            label="Доходы"
            byCurrency={summary.plannedIncomeByCurrency}
            tone="income"
          />
          <DirectionAmounts
            label="Расходы"
            byCurrency={summary.plannedExpenseByCurrency}
            tone="expense"
          />
        </div>
      </section>

      <section
        className="relative w-full overflow-hidden rounded-lg outline-none"
        style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
      >
        <div className="flex flex-col gap-3 px-4 py-4">
          <h3 className="text-base font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
            Платежи без плана
          </h3>
          <DirectionAmounts
            label="Доходы"
            byCurrency={summary.orphanIncomeByCurrency}
            tone="income"
          />
          <DirectionAmounts
            label="Расходы"
            byCurrency={summary.orphanExpenseByCurrency}
            tone="expense"
          />
        </div>
      </section>

      <section
        className="relative w-full overflow-hidden rounded-lg outline-none"
        style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
      >
        <div className="flex flex-col gap-3 px-4 py-4">
          <h3 className="text-base font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
            Бюджеты
          </h3>
          <DirectionAmounts
            label="Доходы"
            byCurrency={{ RUB: summary.budgetsIncomeRub }}
            tone="income"
          />
          <DirectionAmounts
            label="Расходы"
            byCurrency={{ RUB: summary.budgetsExpenseRub }}
            tone="expense"
          />
        </div>
      </section>
    </div>
  );
}
