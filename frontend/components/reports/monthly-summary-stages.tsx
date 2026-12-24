"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  CircleHelp,
  PiggyBank,
  ShoppingBag,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { CategoryIconImage } from "@/components/category-icon-image";
import { CurrencyChip } from "@/components/currency-chip";
import { GoalProgressBar } from "@/components/goal-progress-bar";
import { ReportIconBadge } from "@/components/reports/report-ui";
import type {
  MonthlySummaryBudgetOut,
  MonthlySummaryCategoryChangeOut,
  MonthlySummaryOut,
} from "@/lib/api";
import type { CategoryLookup } from "@/lib/categories";
import {
  ACCENT,
  ACTIVE_TEXT_DARK,
  BURGUNDY,
  GREEN,
  GREEN_FILL,
  GREEN_TRANSACTION,
  MODAL_BG,
  ORANGE,
  PLACEHOLDER_COLOR_DARK,
  RED,
  RED_FILL,
} from "@/lib/colors";
import {
  ASSET_SECTION_GRADIENT,
  INCOME_SECTION_GRADIENT,
  LIABILITY_SECTION_GRADIENT,
  SIDEBAR_SELECTED_GRADIENT,
} from "@/lib/gradients";
import { formatAmount } from "@/lib/item-utils";
import {
  budgetDetailHref,
  buildMonthlySummaryLinks,
  categoryChangeHref,
  formatComparisonRangeRu,
  formatSavingsRate,
  formatShortDateRu,
  formatSignedAmount,
  formatSignedMoney,
} from "@/lib/monthly-summary";
import { cn } from "@/lib/utils";

const CARD_RADIUS = "rounded-[10px]";

function CategoryIcon({
  categoryId,
  categoryLookup,
  apiBase,
  size = 32,
}: {
  categoryId: number | null;
  categoryLookup: CategoryLookup | null;
  apiBase: string;
  size?: number;
}) {
  if (categoryId != null && categoryLookup) {
    return (
      <CategoryIconImage
        categoryId={categoryId}
        categoryLookup={categoryLookup}
        apiBase={apiBase}
        size={size}
        className="shrink-0 rounded-[8px] object-contain"
        fallbackIconColor={ACCENT}
      />
    );
  }
  return (
    <span
      className="grid shrink-0 place-items-center rounded-[8px]"
      style={{
        width: size,
        height: size,
        backgroundColor: "rgba(255,255,255,0.08)",
        color: "rgba(255,255,255,0.65)",
      }}
      aria-hidden
    >
      <CircleHelp className="size-4" strokeWidth={1.5} />
    </span>
  );
}

function DeltaChip({
  deltaCents,
  positiveGood = true,
  suffix,
  className,
}: {
  deltaCents: number;
  positiveGood?: boolean;
  suffix?: string;
  className?: string;
}) {
  const positive = deltaCents > 0;
  const negative = deltaCents < 0;
  const good = positive ? positiveGood : negative ? !positiveGood : null;
  const color = good === null ? "rgba(255,255,255,0.75)" : good ? GREEN : RED;
  const background =
    good === null
      ? "rgba(148,163,184,0.2)"
      : good
        ? GREEN_FILL
        : RED_FILL;
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-full px-2 py-1 text-xs font-medium leading-none tabular-nums",
        className
      )}
      style={{ backgroundColor: background, color: "rgba(255,255,255,0.78)" }}
    >
      {positive ? (
        <ArrowUpRight className="size-3.5 shrink-0" strokeWidth={1.75} />
      ) : negative ? (
        <ArrowDownRight className="size-3.5 shrink-0" strokeWidth={1.75} />
      ) : null}
      <span className="truncate">
        <span style={{ color }}>{formatSignedMoney(deltaCents)}</span>
        {suffix ? ` ${suffix}` : ""}
      </span>
    </span>
  );
}

function MoneyValue({
  cents,
  signed = false,
  color = "rgba(255,255,255,0.95)",
  className,
}: {
  cents: number;
  signed?: boolean;
  color?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5",
        className
      )}
    >
      <span
        className="whitespace-nowrap text-xl font-semibold leading-7 tracking-[-0.3px] tabular-nums sm:text-2xl sm:leading-8"
        style={{ color }}
      >
        {signed ? formatSignedAmount(cents) : formatAmount(cents)}
      </span>
      <CurrencyChip code="RUB" className="shrink-0" />
    </span>
  );
}

function EmptyMonthState({ monthLabel }: { monthLabel: string }) {
  return (
    <div className="flex min-h-[18rem] flex-1 flex-col items-center justify-center gap-3 rounded-[10px] px-5 py-8 text-center">
      <ReportIconBadge report="monthly-summary" size={64} />
      <p
        className="text-lg font-medium leading-6"
        style={{ color: ACTIVE_TEXT_DARK }}
      >
        За {monthLabel.toLowerCase()} нет данных
      </p>
      <p
        className="max-w-md text-sm leading-5"
        style={{ color: PLACEHOLDER_COLOR_DARK }}
      >
        За этот период не было операций, изменения капитала и бюджетов.
        Выберите другой месяц вверху экрана.
      </p>
    </div>
  );
}

function MetricLinkCard({
  href,
  label,
  children,
  background,
  icon,
}: {
  href: string;
  label: string;
  children: ReactNode;
  background: string;
  icon?: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "group flex min-w-0 flex-col gap-2 p-4 text-left outline-none transition-transform duration-150 active:scale-[0.985] focus-visible:ring-2 focus-visible:ring-white/70 sm:p-5",
        CARD_RADIUS
      )}
      style={{ background }}
    >
      <span className="flex min-w-0 items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
          {icon ? <span className="shrink-0">{icon}</span> : null}
          <span
            className="truncate text-sm font-medium leading-5"
            style={{ color: "rgba(255,255,255,0.76)" }}
          >
            {label}
          </span>
        </span>
        <ArrowUpRight
          className="size-4 shrink-0 opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
          strokeWidth={1.5}
          aria-hidden
        />
      </span>
      <span className="flex min-w-0 flex-col gap-1.5">{children}</span>
    </Link>
  );
}

function InlineDetailLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-1.5 text-sm font-medium transition-opacity hover:opacity-80 active:scale-[0.99]"
      style={{ color: "#B7A8FF" }}
    >
      {children}
      <ArrowRight className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
    </Link>
  );
}

function SectionHeading({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <h3 className="text-base font-semibold leading-5 text-white/90">
        {title}
      </h3>
      {subtitle ? (
        <p className="text-sm leading-4 text-white/55">{subtitle}</p>
      ) : null}
    </div>
  );
}

function CategoryChangeRow({
  change,
  summary,
  categoryLookup,
  apiBase,
}: {
  change: MonthlySummaryCategoryChangeOut;
  summary: MonthlySummaryOut;
  categoryLookup: CategoryLookup | null;
  apiBase: string;
}) {
  const isIncome = change.direction === "INCOME";
  const increased = change.delta_rub_cents > 0;
  const color = isIncome
    ? increased
      ? GREEN
      : RED
    : increased
      ? ORANGE
      : GREEN;
  return (
    <Link
      href={categoryChangeHref(summary, change)}
      className="flex min-w-0 items-center gap-3 rounded-[9px] px-3 py-2.5 transition-colors hover:bg-white/[0.04] active:scale-[0.995]"
      style={{ backgroundColor: "rgba(255,255,255,0.035)" }}
    >
      <CategoryIcon
        categoryId={change.category_id}
        categoryLookup={categoryLookup}
        apiBase={apiBase}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base font-medium leading-5 text-white/90">
          {change.category_name}
        </span>
        <span className="mt-0.5 block truncate text-sm leading-4 text-white/55 tabular-nums">
          {isIncome ? "Доход" : "Расход"} · сейчас {formatAmount(change.current_rub_cents)} ₽, было{" "}
          {formatAmount(change.previous_rub_cents)} ₽
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5 text-right">
        <span
          className="whitespace-nowrap text-base font-semibold leading-5 tabular-nums"
          style={{ color }}
        >
          {formatSignedMoney(change.delta_rub_cents)}
        </span>
        <ArrowRight
          className="size-4 shrink-0 text-white/40"
          strokeWidth={1.5}
          aria-hidden
        />
      </span>
    </Link>
  );
}

function LargestPurchaseCard({
  summary,
}: {
  summary: MonthlySummaryOut;
}) {
  const purchase = summary.largest_purchase;
  if (!purchase) {
    return (
      <div
        className="flex min-w-0 items-center gap-3 rounded-[10px] px-4 py-4"
        style={{ backgroundColor: "rgba(255,255,255,0.04)" }}
      >
        <ShoppingBag
          className="size-5 shrink-0 text-white/50"
          strokeWidth={1.5}
          aria-hidden
        />
        <span className="text-sm leading-5 text-white/60">
          Покупок за этот период не было.
        </span>
      </div>
    );
  }
  const title =
    purchase.comment?.trim() ||
    purchase.category_name ||
    purchase.item_name ||
    "Покупка";
  const meta = [
    purchase.category_name && purchase.category_name !== title
      ? purchase.category_name
      : null,
    purchase.item_name,
  ].filter(Boolean);
  return (
    <Link
      href={`/transactions/${purchase.transaction_id}`}
      className="group flex min-w-0 items-center gap-3 rounded-[10px] px-4 py-4 transition-transform active:scale-[0.99]"
      style={{ background: LIABILITY_SECTION_GRADIENT }}
    >
      <ShoppingBag
        className="size-5 shrink-0 text-white/85"
        strokeWidth={1.5}
        aria-hidden
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base font-semibold leading-5 text-white/95">
          {title}
        </span>
        <span className="mt-0.5 block truncate text-sm leading-4 text-white/65">
          {formatShortDateRu(purchase.date)}
          {meta.length > 0 ? ` · ${meta.join(" · ")}` : ""}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        <span className="whitespace-nowrap text-base font-semibold leading-5 tabular-nums text-white/95">
          {formatAmount(purchase.amount_rub_cents)} ₽
        </span>
        <ArrowUpRight
          className="size-4 shrink-0 text-white/55"
          strokeWidth={1.5}
          aria-hidden
        />
      </span>
    </Link>
  );
}

function BudgetRow({
  budget,
  summary,
  categoryLookup,
  apiBase,
}: {
  budget: MonthlySummaryBudgetOut;
  summary: MonthlySummaryOut;
  categoryLookup: CategoryLookup | null;
  apiBase: string;
}) {
  const isIncome = budget.direction === "INCOME";
  const ratio =
    budget.plan_rub_cents > 0
      ? budget.fact_rub_cents / budget.plan_rub_cents
      : budget.fact_rub_cents > 0
        ? Number.POSITIVE_INFINITY
        : 0;
  const percentText =
    budget.execution_percent != null
      ? `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(
          budget.execution_percent
        )}%`
      : budget.fact_rub_cents > 0
        ? "—"
        : "0%";
  const barColor = budget.is_overrun
    ? RED
    : isIncome
      ? GREEN
      : ACCENT;
  return (
    <Link
      href={budgetDetailHref(summary, budget)}
      className="flex min-w-0 flex-col gap-2 rounded-[10px] px-3.5 py-3 transition-colors hover:bg-white/[0.04] active:scale-[0.995]"
      style={{ backgroundColor: "rgba(255,255,255,0.035)" }}
    >
      <span className="flex min-w-0 items-center gap-3">
        <CategoryIcon
          categoryId={budget.category_id}
          categoryLookup={categoryLookup}
          apiBase={apiBase}
          size={34}
        />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-base font-medium leading-5 text-white/90">
              {budget.name}
            </span>
            {budget.is_overrun ? (
              <span
                className="inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-medium leading-none"
                style={{ backgroundColor: RED_FILL, color: RED }}
              >
                <AlertTriangle className="size-3" strokeWidth={1.75} aria-hidden />
                Превышен
              </span>
            ) : null}
            {isIncome ? (
              <span
                className="inline-flex shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-medium leading-none"
                style={{ backgroundColor: GREEN_FILL, color: GREEN }}
              >
                Доходный
              </span>
            ) : null}
          </span>
          <span className="mt-0.5 block truncate text-sm leading-4 text-white/55 tabular-nums">
            {formatAmount(budget.fact_rub_cents)} из {formatAmount(budget.plan_rub_cents)} ₽ ·{" "}
            {percentText}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-0.5 text-right">
          {budget.is_overrun ? (
            <span
              className="whitespace-nowrap text-sm font-semibold leading-4 tabular-nums"
              style={{ color: RED }}
            >
              +{formatAmount(budget.overrun_rub_cents)} ₽
            </span>
          ) : budget.remaining_rub_cents >= 0 ? (
            <span className="whitespace-nowrap text-sm font-medium leading-4 tabular-nums text-white/70">
              осталось {formatAmount(budget.remaining_rub_cents)} ₽
            </span>
          ) : null}
          <ArrowRight
            className="size-4 text-white/35"
            strokeWidth={1.5}
            aria-hidden
          />
        </span>
      </span>
      <GoalProgressBar
        progress={ratio}
        color={barColor}
        showPercent={false}
        trackClassName="h-1.5"
        overageColor={isIncome ? GREEN_TRANSACTION : BURGUNDY}
      />
    </Link>
  );
}

export function MonthlySummaryStage({
  step,
  summary,
  categoryLookup,
  apiBase,
  onGoToStep,
}: {
  step: number;
  summary: MonthlySummaryOut;
  categoryLookup: CategoryLookup | null;
  apiBase: string;
  onGoToStep?: (step: number) => void;
}) {
  const links = buildMonthlySummaryLinks(summary);
  const comparisonLabel = formatComparisonRangeRu(summary);
  const comparisonSuffix = "к сравнению";
  const savingsRateText = formatSavingsRate(summary.savings_rate_percent);
  const overrunBudgets = summary.budgets.filter((budget) => budget.is_overrun);
  const primaryOverrunHref =
    overrunBudgets[0] != null
      ? budgetDetailHref(summary, overrunBudgets[0])
      : links.budgetsHome;
  const firstBudgetHref =
    summary.budgets[0] != null
      ? budgetDetailHref(summary, summary.budgets[0])
      : links.budgetsHome;

  if (!summary.has_data) {
    return <EmptyMonthState monthLabel={summary.month_label} />;
  }

  if (step === 0) {
    const expenseShare =
      summary.income_rub_cents > 0
        ? Math.min(
            100,
            Math.max(
              0,
              (summary.expense_rub_cents / summary.income_rub_cents) * 100
            )
          )
        : 0;
    const savingsShare =
      summary.income_rub_cents > 0
        ? Math.max(0, 100 - expenseShare)
        : 0;
    return (
      <div className="flex min-w-0 flex-col gap-3">
        <p className="px-1 text-xs leading-4 text-white/55">
          Сравнение: {comparisonLabel}
          {summary.is_current
            ? ` · текущий месяц по ${formatShortDateRu(summary.end_date)}`
            : ""}
        </p>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <MetricLinkCard
            href={links.income}
            label="Доходы"
            background={INCOME_SECTION_GRADIENT}
            icon={<TrendingUp className="size-4" strokeWidth={1.75} />}
          >
            <MoneyValue cents={summary.income_rub_cents} />
            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
              <DeltaChip
                deltaCents={summary.income_delta_rub_cents}
                positiveGood
                suffix={comparisonSuffix}
              />
            </span>
          </MetricLinkCard>
          <MetricLinkCard
            href={links.expense}
            label="Расходы"
            background={LIABILITY_SECTION_GRADIENT}
            icon={<TrendingDown className="size-4" strokeWidth={1.75} />}
          >
            <MoneyValue cents={summary.expense_rub_cents} />
            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
              <DeltaChip
                deltaCents={summary.expense_delta_rub_cents}
                positiveGood={false}
                suffix={comparisonSuffix}
              />
            </span>
          </MetricLinkCard>
          <MetricLinkCard
            href={links.savings}
            label="Накопления"
            background={SIDEBAR_SELECTED_GRADIENT}
            icon={<PiggyBank className="size-4" strokeWidth={1.75} />}
          >
            <MoneyValue
              cents={summary.savings_rub_cents}
              signed
              color={
                summary.savings_rub_cents >= 0 ? "rgba(255,255,255,0.95)" : RED
              }
            />
            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
              {savingsRateText ? (
                <span
                  className="inline-flex rounded-full px-2 py-1 text-xs font-medium leading-none"
                  style={{
                    backgroundColor: "rgba(255,255,255,0.14)",
                    color: "rgba(255,255,255,0.9)",
                  }}
                >
                  {savingsRateText} доходов
                </span>
              ) : (
                <span
                  className="inline-flex rounded-full px-2 py-1 text-xs font-medium leading-none"
                  style={{
                    backgroundColor: "rgba(255,255,255,0.1)",
                    color: "rgba(255,255,255,0.68)",
                  }}
                >
                  Доходов нет — доля не рассчитывается
                </span>
              )}
              <DeltaChip
                deltaCents={summary.savings_delta_rub_cents}
                positiveGood
                suffix={comparisonSuffix}
              />
            </span>
          </MetricLinkCard>
          <MetricLinkCard
            href={links.netWorth}
            label="Изменение чистого капитала"
            background={ASSET_SECTION_GRADIENT}
            icon={<Wallet className="size-4" strokeWidth={1.75} />}
          >
            <MoneyValue
              cents={summary.net_worth_change_rub_cents}
              signed
              color={
                summary.net_worth_change_rub_cents >= 0
                  ? "rgba(255,255,255,0.95)"
                  : RED
              }
            />
            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="text-xs leading-4 text-white/65 tabular-nums">
                капитал на {formatShortDateRu(summary.end_date)}:{" "}
                {formatAmount(summary.net_worth_closing_rub_cents)} ₽
              </span>
            </span>
          </MetricLinkCard>
        </div>
        {summary.income_rub_cents > 0 ? (
          <div
            className={cn("flex min-w-0 flex-col gap-2 p-4", CARD_RADIUS)}
            style={{ backgroundColor: MODAL_BG }}
          >
            <div className="flex min-w-0 items-center justify-between gap-3 text-sm">
              <span className="text-white/70">Распределение доходов</span>
              <span className="shrink-0 tabular-nums text-white/85">
                {Math.round(expenseShare)}% расходы ·{" "}
                {Math.round(savingsShare)}% накопления
              </span>
            </div>
            <div
              className="flex h-2.5 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: "rgba(255,255,255,0.1)" }}
              role="img"
              aria-label={`Расходы ${Math.round(expenseShare)}%, накопления ${Math.round(savingsShare)}% от доходов`}
            >
              <span
                className="block h-full"
                style={{
                  width: `${expenseShare}%`,
                  backgroundColor: RED,
                }}
              />
              <span
                className="block h-full"
                style={{
                  width: `${savingsShare}%`,
                  backgroundColor: GREEN,
                }}
              />
            </div>
          </div>
        ) : null}
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-2">
            <SectionHeading title="Крупнейшая покупка" />
            <LargestPurchaseCard summary={summary} />
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <SectionHeading title="Бюджеты" />
            {(() => {
              const overruns = summary.budgets_overrun_count > 0;
              const hasBudgets = summary.budgets.length > 0;
              const background = overruns
                ? summary.budgets_overrun_total_rub_cents > 0
                  ? LIABILITY_SECTION_GRADIENT
                  : SIDEBAR_SELECTED_GRADIENT
                : hasBudgets
                  ? INCOME_SECTION_GRADIENT
                  : "rgba(255,255,255,0.04)";
              const content = overruns ? (
                <>
                  <AlertTriangle
                    className="size-5 shrink-0 text-white/90"
                    strokeWidth={1.5}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base font-semibold leading-5 text-white/95">
                      Превышено {summary.budgets_overrun_count} из{" "}
                      {summary.budgets.length}
                    </span>
                    <span className="mt-0.5 block text-sm leading-4 text-white/70 tabular-nums">
                      на {formatAmount(summary.budgets_overrun_total_rub_cents)} ₽
                    </span>
                  </span>
                </>
              ) : hasBudgets ? (
                <>
                  <CheckCircle2
                    className="size-5 shrink-0 text-white/90"
                    strokeWidth={1.5}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1 text-sm leading-5 text-white/85">
                    Все {summary.budgets.length} бюджетов в пределах лимита.
                  </span>
                </>
              ) : (
                <>
                  <PiggyBank
                    className="size-5 shrink-0 text-white/50"
                    strokeWidth={1.5}
                    aria-hidden
                  />
                  <span className="text-sm leading-5 text-white/60">
                    На этот месяц бюджеты не заданы.
                  </span>
                </>
              );
              const cardClass =
                "flex w-full min-w-0 items-center gap-3 rounded-[10px] px-4 py-4 text-left transition-transform active:scale-[0.99]";
              if (onGoToStep) {
                return (
                  <button
                    type="button"
                    className={cardClass}
                    style={{ background }}
                    onClick={() => onGoToStep(3)}
                  >
                    {content}
                    <ArrowRight
                      className="size-4 shrink-0 text-white/60"
                      strokeWidth={1.5}
                      aria-hidden
                    />
                  </button>
                );
              }
              return (
                <Link
                  href={overruns ? primaryOverrunHref : firstBudgetHref}
                  className={cardClass}
                  style={{ background }}
                >
                  {content}
                  <ArrowUpRight
                    className="size-4 shrink-0 text-white/60"
                    strokeWidth={1.5}
                    aria-hidden
                  />
                </Link>
              );
            })()}
          </div>
        </div>
      </div>
    );
  }

  if (step === 1) {
    const expenseShare =
      summary.income_rub_cents > 0
        ? Math.min(
            100,
            Math.max(
              0,
              (summary.expense_rub_cents / summary.income_rub_cents) * 100
            )
          )
        : 0;
    const savingsShare =
      summary.income_rub_cents > 0
        ? Math.max(0, 100 - expenseShare)
        : 0;
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <MetricLinkCard
            href={links.income}
            label="Доходы"
            background={INCOME_SECTION_GRADIENT}
            icon={<TrendingUp className="size-4" strokeWidth={1.75} />}
          >
            <MoneyValue cents={summary.income_rub_cents} />
            <span className="flex flex-wrap items-center gap-1.5">
              <DeltaChip
                deltaCents={summary.income_delta_rub_cents}
                positiveGood
                suffix={comparisonSuffix}
              />
              <span className="text-xs text-white/55 tabular-nums">
                было {formatAmount(summary.previous_income_rub_cents)} ₽
              </span>
            </span>
          </MetricLinkCard>
          <MetricLinkCard
            href={links.expense}
            label="Расходы"
            background={LIABILITY_SECTION_GRADIENT}
            icon={<TrendingDown className="size-4" strokeWidth={1.75} />}
          >
            <MoneyValue cents={summary.expense_rub_cents} />
            <span className="flex flex-wrap items-center gap-1.5">
              <DeltaChip
                deltaCents={summary.expense_delta_rub_cents}
                positiveGood={false}
                suffix={comparisonSuffix}
              />
              <span className="text-xs text-white/55 tabular-nums">
                было {formatAmount(summary.previous_expense_rub_cents)} ₽
              </span>
            </span>
          </MetricLinkCard>
        </div>

        <Link
          href={links.savings}
          className={cn(
            "flex min-w-0 flex-col gap-3 p-4 transition-transform active:scale-[0.995]",
            CARD_RADIUS
          )}
          style={{ backgroundColor: MODAL_BG }}
        >
          <div className="flex min-w-0 items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm leading-5 text-white/65">Накопления</p>
              <p className="mt-1 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
                <span
                  className="text-2xl font-semibold leading-8 tabular-nums"
                  style={{
                    color:
                      summary.savings_rub_cents >= 0
                        ? "rgba(255,255,255,0.95)"
                        : RED,
                  }}
                >
                  {formatSignedAmount(summary.savings_rub_cents)} ₽
                </span>
                {savingsRateText ? (
                  <span
                    className="rounded-full px-2 py-1 text-xs font-medium leading-none"
                    style={{
                      backgroundColor: GREEN_FILL,
                      color: GREEN,
                    }}
                  >
                    {savingsRateText} доходов
                  </span>
                ) : null}
              </p>
            </div>
            <ArrowUpRight
              className="size-4 shrink-0 text-white/40"
              strokeWidth={1.5}
              aria-hidden
            />
          </div>
          {summary.income_rub_cents > 0 ? (
            <>
              <div
                className="flex h-2.5 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: "rgba(255,255,255,0.1)" }}
                role="img"
                aria-label={`Расходы ${Math.round(expenseShare)}%, накопления ${Math.round(savingsShare)}% от доходов`}
              >
                <span
                  className="block h-full"
                  style={{ width: `${expenseShare}%`, backgroundColor: RED }}
                />
                <span
                  className="block h-full"
                  style={{ width: `${savingsShare}%`, backgroundColor: GREEN }}
                />
              </div>
              <div className="flex justify-between gap-3 text-xs text-white/55 tabular-nums">
                <span>
                  Расходы {Math.round(expenseShare)}% ·{" "}
                  {formatAmount(summary.expense_rub_cents)} ₽
                </span>
                <span>
                  Накопления {Math.round(savingsShare)}%
                </span>
              </div>
            </>
          ) : (
            <p className="text-sm leading-5 text-white/60">
              Доходов за период не было — доля накоплений не рассчитывается.
            </p>
          )}
          <DeltaChip
            deltaCents={summary.savings_delta_rub_cents}
            positiveGood
            suffix={comparisonSuffix}
            className="self-start"
          />
        </Link>

        <div className="flex min-w-0 flex-col gap-2">
          <SectionHeading
            title="Самые значимые изменения по категориям"
            subtitle={`Сравнение: ${comparisonLabel}`}
          />
          {summary.category_changes.length > 0 ? (
            <div className="flex min-w-0 flex-col gap-2">
              {summary.category_changes.map((change) => (
                <CategoryChangeRow
                  key={`${change.direction}-${change.category_id ?? "none"}`}
                  change={change}
                  summary={summary}
                  categoryLookup={categoryLookup}
                  apiBase={apiBase}
                />
              ))}
            </div>
          ) : (
            <p
              className="rounded-[10px] px-4 py-3 text-sm leading-5"
              style={{
                backgroundColor: "rgba(255,255,255,0.04)",
                color: PLACEHOLDER_COLOR_DARK,
              }}
            >
              Суммы по категориям не изменились относительно периода
              сравнения.
            </p>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <SectionHeading title="Крупнейшая покупка" />
          <LargestPurchaseCard summary={summary} />
        </div>
      </div>
    );
  }

  if (step === 2) {
    const changePositive = summary.net_worth_change_rub_cents >= 0;
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <div className="grid min-w-0 gap-3 sm:grid-cols-3">
          <MetricLinkCard
            href={links.openingNetWorth}
            label={`На ${formatShortDateRu(summary.start_date)}`}
            background={ASSET_SECTION_GRADIENT}
          >
            <MoneyValue cents={summary.net_worth_opening_rub_cents} />
            <span className="text-xs leading-4 text-white/65">
              Чистый капитал на начало
            </span>
          </MetricLinkCard>
          <MetricLinkCard
            href={links.netWorth}
            label={
              summary.is_current
                ? "Изменение с начала месяца"
                : "Изменение за месяц"
            }
            background={
              changePositive
                ? INCOME_SECTION_GRADIENT
                : LIABILITY_SECTION_GRADIENT
            }
          >
            <MoneyValue
              cents={summary.net_worth_change_rub_cents}
              signed
              color={changePositive ? "rgba(255,255,255,0.95)" : RED}
            />
            <span className="flex flex-wrap items-center gap-1.5">
              <span
                className="inline-flex rounded-full px-2 py-1 text-xs font-medium leading-none tabular-nums"
                style={{
                  backgroundColor: "rgba(255,255,255,0.14)",
                  color: "rgba(255,255,255,0.8)",
                }}
              >
                за {comparisonLabel}:{" "}
                {formatSignedMoney(summary.previous_net_worth_change_rub_cents)}
              </span>
            </span>
          </MetricLinkCard>
          <MetricLinkCard
            href={links.closingNetWorth}
            label={`На ${formatShortDateRu(summary.end_date)}`}
            background={SIDEBAR_SELECTED_GRADIENT}
          >
            <MoneyValue cents={summary.net_worth_closing_rub_cents} />
            <span className="text-xs leading-4 text-white/65">
              Чистый капитал на конец
            </span>
          </MetricLinkCard>
        </div>

        <div
          className={cn("flex min-w-0 flex-col gap-3 p-4", CARD_RADIUS)}
          style={{ backgroundColor: MODAL_BG }}
        >
          <SectionHeading
            title="Активы и обязательства"
            subtitle="Изменение между началом и концом периода"
          />
          <div className="grid min-w-0 gap-2 sm:grid-cols-2">
            <div
              className="flex min-w-0 items-center justify-between gap-3 rounded-[9px] px-3 py-2.5"
              style={{ backgroundColor: "rgba(255,255,255,0.04)" }}
            >
              <span className="min-w-0">
                <span className="block text-sm text-white/65">Активы</span>
                <span className="mt-0.5 block text-xs text-white/45 tabular-nums">
                  {formatAmount(summary.net_worth_opening_assets_rub_cents)} →{" "}
                  {formatAmount(summary.net_worth_closing_assets_rub_cents)} ₽
                </span>
              </span>
              <span className="shrink-0 text-right text-base font-semibold leading-5 tabular-nums text-white/90">
                {formatAmount(summary.net_worth_closing_assets_rub_cents)} ₽
              </span>
            </div>
            <div
              className="flex min-w-0 items-center justify-between gap-3 rounded-[9px] px-3 py-2.5"
              style={{ backgroundColor: "rgba(255,255,255,0.04)" }}
            >
              <span className="min-w-0">
                <span className="block text-sm text-white/65">
                  Обязательства
                </span>
                <span className="mt-0.5 block text-xs text-white/45 tabular-nums">
                  {formatAmount(
                    summary.net_worth_opening_liabilities_rub_cents
                  )}{" "}
                  →{" "}
                  {formatAmount(
                    summary.net_worth_closing_liabilities_rub_cents
                  )}{" "}
                  ₽
                </span>
              </span>
              <span className="shrink-0 text-right text-base font-semibold leading-5 tabular-nums text-white/90">
                {formatAmount(summary.net_worth_closing_liabilities_rub_cents)} ₽
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <InlineDetailLink href={links.netWorth}>
              Факторы изменения капитала
            </InlineDetailLink>
            <InlineDetailLink href={links.closingNetWorth}>
              Структура капитала на {formatShortDateRu(summary.end_date)}
            </InlineDetailLink>
          </div>
          {summary.net_worth_unvalued_items_count > 0 ? (
            <p
              className="flex items-start gap-2 rounded-[9px] px-3 py-2 text-sm leading-5"
              style={{
                backgroundColor: "rgba(255,141,40,0.12)",
                color: ORANGE,
              }}
            >
              <AlertTriangle
                className="mt-0.5 size-4 shrink-0"
                strokeWidth={1.75}
                aria-hidden
              />
              Не удалось оценить {summary.net_worth_unvalued_items_count}{" "}
              объектов на выбранные даты — они не вошли в расчёт.
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  if (step === 3) {
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <div className="grid min-w-0 gap-3 sm:grid-cols-3">
          <MetricLinkCard
            href={firstBudgetHref}
            label="Бюджетов на месяц"
            background={SIDEBAR_SELECTED_GRADIENT}
            icon={<PiggyBank className="size-4" strokeWidth={1.75} />}
          >
            <span className="text-2xl font-semibold leading-8 tabular-nums text-white/95">
              {summary.budgets.length}
            </span>
          </MetricLinkCard>
          <MetricLinkCard
            href={primaryOverrunHref}
            label="Превышений бюджета"
            background={
              summary.budgets_overrun_count > 0
                ? LIABILITY_SECTION_GRADIENT
                : INCOME_SECTION_GRADIENT
            }
            icon={<AlertTriangle className="size-4" strokeWidth={1.75} />}
          >
            <span className="text-2xl font-semibold leading-8 tabular-nums text-white/95">
              {summary.budgets_overrun_count}
            </span>
          </MetricLinkCard>
          <MetricLinkCard
            href={primaryOverrunHref}
            label="Сумма превышений"
            background={
              summary.budgets_overrun_total_rub_cents > 0
                ? LIABILITY_SECTION_GRADIENT
                : ASSET_SECTION_GRADIENT
            }
            icon={<Wallet className="size-4" strokeWidth={1.75} />}
          >
            <MoneyValue cents={summary.budgets_overrun_total_rub_cents} />
          </MetricLinkCard>
        </div>

        {summary.budgets.length > 0 ? (
          <div className="flex min-w-0 flex-col gap-2">
            <SectionHeading
              title="Исполнение бюджетов"
              subtitle="Нажмите на бюджет, чтобы открыть операции за этот месяц"
            />
            <div className="flex min-w-0 flex-col gap-2">
              {summary.budgets.map((budget) => (
                <BudgetRow
                  key={budget.id}
                  budget={budget}
                  summary={summary}
                  categoryLookup={categoryLookup}
                  apiBase={apiBase}
                />
              ))}
            </div>
          </div>
        ) : (
          <div
            className="flex min-w-0 flex-col items-center gap-2 rounded-[10px] px-4 py-6 text-center"
            style={{ backgroundColor: "rgba(255,255,255,0.04)" }}
          >
            <PiggyBank
              className="size-6 text-white/45"
              strokeWidth={1.5}
              aria-hidden
            />
            <p className="text-base font-medium text-white/85">
              На этот месяц бюджеты не заданы
            </p>
            <p className="text-sm leading-5 text-white/55">
              Бюджеты с месячным периодом появятся здесь, если их создать.
            </p>
            <InlineDetailLink href={links.budgetsHome}>
              Открыть бюджеты
            </InlineDetailLink>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div
        className={cn("flex min-w-0 flex-col gap-3 p-4 sm:p-5", CARD_RADIUS)}
        style={{ backgroundColor: MODAL_BG }}
      >
        <div className="flex min-w-0 items-center gap-3">
          <ReportIconBadge report="monthly-summary" size={48} />
          <div className="min-w-0">
            <p className="text-base font-semibold leading-5 text-white/90">
              {summary.month_label}
            </p>
            <p className="mt-0.5 text-sm leading-4 text-white/55">
              Сравнение: {comparisonLabel}
            </p>
          </div>
        </div>
        <ul className="flex min-w-0 flex-col gap-2.5">
          {summary.summary_lines.map((line, index) => (
            <li
              key={index}
              className="flex min-w-0 items-start gap-2.5 text-sm leading-5 text-white/80 sm:text-base sm:leading-6"
            >
              <span
                className="mt-[7px] size-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: ACCENT }}
                aria-hidden
              />
              <span className="min-w-0">{line}</span>
            </li>
          ))}
        </ul>
        <p
          className="rounded-[9px] px-3 py-2 text-xs leading-4"
          style={{
            backgroundColor: "rgba(255,255,255,0.04)",
            color: PLACEHOLDER_COLOR_DARK,
          }}
        >
          В резюме — только подтверждённые цифры и факты за период.
        </p>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 px-1">
        <InlineDetailLink href={links.savings}>
          Доходы и расходы
        </InlineDetailLink>
        <InlineDetailLink href={links.cashflow}>
          Денежные потоки
        </InlineDetailLink>
        <InlineDetailLink href={links.netWorth}>
          Изменение капитала
        </InlineDetailLink>
      </div>
    </div>
  );
}
