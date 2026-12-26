"use client";

import { CurrencyChip } from "@/components/currency-chip";
import { useBaseCurrency } from "@/components/base-currency-context";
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
  unavailable?: boolean;
};

export function BudgetHistoryCard({
  period,
  periods,
  isIncome,
  unavailable = false,
}: BudgetHistoryCardProps) {
  const { baseCurrency } = useBaseCurrency();
  const tone = isIncome ? "income" : "expense";

  return (
    <section
      className={cn(surfaceClass, "flex flex-col gap-3 px-4 py-4")}
      style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
    >
      <h2 className="text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
        История
      </h2>
      {unavailable ? (
        <p className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
          История недоступна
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
                className={cn("space-y-1.5", index > 0 && "mt-3 border-t border-white/10 pt-3")}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="flex min-w-0 items-baseline gap-2">
                    <span
                      className="truncate text-base font-medium leading-5"
                      style={{ color: ACTIVE_TEXT_DARK }}
                    >
                      {label}
                    </span>
                    {item.is_current ? (
                      <span
                        className="shrink-0 text-xs font-medium leading-4"
                        style={{ color: PLACEHOLDER_COLOR_DARK }}
                      >
                        текущий
                      </span>
                    ) : null}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1.5">
                    <CurrencyChip code={baseCurrency} tone={tone} />
                    <span
                      className="text-base font-medium leading-5 tabular-nums"
                      style={{ color: barColor }}
                    >
                      {formatAmount(item.rub_cents)}
                    </span>
                    <span className="text-sm font-medium" style={{ color: MUTED }}>
                      /
                    </span>
                    <span
                      className="text-base font-medium leading-5 tabular-nums"
                      style={{ color: ACTIVE_TEXT_DARK }}
                    >
                      {formatAmount(item.plan_rub)}
                    </span>
                  </span>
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
