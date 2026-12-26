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
  /** Валюта, в которой создан бюджет. */
  currencyCode?: string;
  isIncome: boolean;
  unavailable?: boolean;
};

export function BudgetHistoryCard({
  period,
  periods,
  currencyCode = "RUB",
  isIncome,
  unavailable = false,
}: BudgetHistoryCardProps) {
  const { baseCurrency } = useBaseCurrency();
  const goalCurrency = (currencyCode || "RUB").toUpperCase();
  const showBaseConversion = goalCurrency !== (baseCurrency || "RUB").toUpperCase();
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
            const fact = item.amount_cents ?? item.rub_cents;
            const plan = item.plan_amount ?? item.plan_rub;
            const ratio =
              plan > 0
                ? fact / plan
                : fact > 0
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
                <div className="flex flex-col gap-2">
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
                  <div className="flex w-full min-w-0 items-center justify-between gap-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <span
                        className="text-base font-medium leading-5 tabular-nums"
                        style={{ color: barColor }}
                      >
                        {formatAmount(fact)}
                      </span>
                      <span className="text-sm font-medium" style={{ color: MUTED }}>
                        /
                      </span>
                      <span
                        className="text-base font-medium leading-5 tabular-nums"
                        style={{ color: ACTIVE_TEXT_DARK }}
                      >
                        {formatAmount(plan)}
                      </span>
                      <CurrencyChip
                        code={goalCurrency}
                        tone={tone}
                        className="w-11 shrink-0 px-0"
                      />
                    </span>
                    {showBaseConversion ? (
                      <span
                        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[7px] px-2 py-0.5 text-sm font-medium leading-5 tabular-nums"
                        style={{ backgroundColor: "rgba(255,255,255,0.06)" }}
                      >
                        <span className="inline-flex items-center gap-1.5" style={{ opacity: 0.65 }}>
                          <span style={{ color: barColor }}>
                            {formatAmount(item.rub_cents)}
                          </span>
                          <span style={{ color: MUTED }}>/</span>
                          <span style={{ color: ACTIVE_TEXT_DARK }}>
                            {formatAmount(item.plan_rub)}
                          </span>
                        </span>
                        <CurrencyChip
                          code={baseCurrency}
                          className="w-11 shrink-0 px-0"
                        />
                      </span>
                    ) : null}
                  </div>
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
