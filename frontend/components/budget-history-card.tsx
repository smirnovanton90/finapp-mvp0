"use client";

import { CurrencyChip } from "@/components/currency-chip";
import { GoalProgressBar } from "@/components/goal-progress-bar";
import type { BudgetHistoryPeriod, BudgetPeriod } from "@/lib/api";
import {
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  BURGUNDY,
  GREEN_TRANSACTION,
  PLACEHOLDER_COLOR_DARK,
} from "@/lib/colors";
import { formatBudgetHistoryPeriodLabel } from "@/lib/goal-period";
import { getGoalProgressColor } from "@/lib/goal-progress-color";
import { formatAmount } from "@/lib/item-utils";
import { cn } from "@/lib/utils";

const surfaceClass = "relative rounded-lg overflow-hidden border-0 outline-none w-full";
const MUTED = "rgba(255,255,255,0.55)";

type BudgetHistoryCardProps = {
  period: BudgetPeriod;
  periods: BudgetHistoryPeriod[];
  isIncome: boolean;
  error?: string | null;
};

function MoneyValue({
  cents,
  tone,
  color,
}: {
  cents: number;
  tone: "income" | "expense";
  color: string;
}) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5">
      <CurrencyChip code="RUB" tone={tone} />
      <span className="text-base font-medium leading-5 tabular-nums" style={{ color }}>
        {formatAmount(cents)}
      </span>
    </span>
  );
}

export function BudgetHistoryCard({
  period,
  periods,
  isIncome,
  error,
}: BudgetHistoryCardProps) {
  const tone = isIncome ? "income" : "expense";

  return (
    <section
      className={cn(surfaceClass, "flex flex-col gap-3 px-4 py-4")}
      style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
    >
      <h2 className="text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
        История
      </h2>
      {error ? (
        <p className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
          {error}
        </p>
      ) : periods.length === 0 ? (
        <p className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
          С момента создания периодов ещё нет
        </p>
      ) : (
        <div className="flex flex-col">
          {periods.map((item, index) => {
            const ratio =
              item.plan_rub > 0
                ? item.rub_cents / item.plan_rub
                : item.rub_cents > 0
                  ? Number.POSITIVE_INFINITY
                  : 0;
            const barColor = getGoalProgressColor(
              Number.isFinite(ratio) ? ratio : 1,
              isIncome
            );
            const label = formatBudgetHistoryPeriodLabel(
              period,
              item.start_date,
              item.end_date
            );
            return (
              <div
                key={`${item.start_date}-${item.end_date}`}
                className={cn("space-y-2", index > 0 && "mt-3 border-t border-white/10 pt-3")}
              >
                <div className="flex items-center justify-between gap-3">
                  <span
                    className="text-base font-medium leading-5"
                    style={{ color: ACTIVE_TEXT_DARK }}
                  >
                    {label}
                  </span>
                  {item.is_current ? (
                    <span
                      className="text-xs font-medium leading-4"
                      style={{ color: PLACEHOLDER_COLOR_DARK }}
                    >
                      текущий
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-normal leading-4" style={{ color: MUTED }}>
                    План
                  </span>
                  <MoneyValue cents={item.plan_rub} tone={tone} color={ACTIVE_TEXT_DARK} />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-normal leading-4" style={{ color: MUTED }}>
                    Выполнение
                  </span>
                  <MoneyValue cents={item.rub_cents} tone={tone} color={barColor} />
                </div>
                <GoalProgressBar
                  progress={ratio}
                  color={barColor}
                  showPercent={false}
                  overageColor={isIncome ? GREEN_TRANSACTION : BURGUNDY}
                  trackClassName="h-1.5"
                />
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
