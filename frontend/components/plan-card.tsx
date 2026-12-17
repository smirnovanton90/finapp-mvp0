"use client";

import Image from "next/image";
import type { ReactNode } from "react";

import { CardIcon } from "@/components/card-icon";
import { CommentChip } from "@/components/comment-chip";
import { CurrencyChip } from "@/components/currency-chip";
import { GoalProgressBar } from "@/components/goal-progress-bar";
import { CHIP_SHELL_CLASS } from "@/components/selection-chip";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ACCENT,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  GREEN,
  GREEN_FILL,
  GREEN_TRANSACTION,
  MODAL_BG,
  ORANGE,
  ORANGE_FILL,
  PLACEHOLDER_COLOR_DARK,
  RED,
  RED_FILL,
  TX_HEADER_EXPENSE_BG,
  TX_HEADER_INCOME_BG,
  TX_HEADER_TRANSFER_BG,
} from "@/lib/colors";
import { API_BASE, type PlanDirection, type PlanOut } from "@/lib/api";
import { formatGoalDateDayMonth } from "@/lib/goal-period";
import { getGoalProgressColor } from "@/lib/goal-progress-color";
import { calendarIconPath } from "@/lib/image-paths";
import { formatAmount, getPlanPhotoUrl } from "@/lib/item-utils";
import { cn } from "@/lib/utils";

const MUTED = "rgba(255,255,255,0.55)";

export type PlanMetricFilter =
  | "total"
  | "realized"
  | "skipped"
  | "overdue"
  | "upcoming";

/** «с 31 января 2026 по 31 декабря 2027» или одна дата, если совпадают. */
export function formatPlanDateRange(
  firstDate: string | null | undefined,
  lastDate: string | null | undefined
): string | null {
  const first = firstDate?.slice(0, 10) || "";
  const last = lastDate?.slice(0, 10) || "";
  if (!first && !last) return null;
  if (first && !last) return formatGoalDateDayMonth(first);
  if (!first && last) return formatGoalDateDayMonth(last);
  if (first === last) return formatGoalDateDayMonth(first);
  return `с ${formatGoalDateDayMonth(first)} по ${formatGoalDateDayMonth(last)}`;
}

function PlanPeriodLabel({ text }: { text: string }) {
  return (
    <p
      className="truncate text-[11px] font-normal leading-4"
      style={{ color: MUTED }}
    >
      {text}
    </p>
  );
}

/**
 * Выполнение по суммам наступивших платежей:
 * факт / сумма плановых (реализованные + просроченные).
 */
export function getPlanDueProgress(
  realizedAmountMinor: number,
  dueAmountMinor: number,
  _direction: PlanDirection = "EXPENSE"
) {
  const due = Math.max(0, dueAmountMinor);
  const realized = Math.max(0, realizedAmountMinor);
  const progress = due > 0 ? Math.min(1, realized / due) : 0;
  // Цвет как у цели-дохода: высокий факт → зелёный, мало факта при due > 0 → красный.
  const color = due === 0 ? GREEN : getGoalProgressColor(progress, true);
  return {
    dueAmount: due,
    realizedAmount: realized,
    progress,
    percent: Math.round(progress * 100),
    color,
  };
}

/** Прогресс плана по суммам: факт / весь план. */
export function getPlanScheduleProgress(
  realizedAmountMinor: number,
  plannedAmountMinor: number
) {
  const planned = Math.max(0, plannedAmountMinor);
  const realized = Math.max(0, realizedAmountMinor);
  const progress = planned > 0 ? Math.min(1, realized / planned) : 0;
  return {
    plannedAmount: planned,
    realizedAmount: realized,
    progress,
    percent: Math.round(progress * 100),
    color: ACCENT,
  };
}

export function PlanProgressBars({
  dueProgress,
  scheduleProgress,
  className,
}: {
  dueProgress: ReturnType<typeof getPlanDueProgress>;
  scheduleProgress: ReturnType<typeof getPlanScheduleProgress>;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex flex-col gap-1">
        <span className="text-sm font-normal leading-4" style={{ color: MUTED }}>
          Текущее выполнение
        </span>
        <GoalProgressBar
          progress={dueProgress.progress}
          color={dueProgress.color}
          percentPlacement="end"
          mutedColor={MUTED}
        />
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-sm font-normal leading-4" style={{ color: MUTED }}>
          Прогресс
        </span>
        <GoalProgressBar
          progress={scheduleProgress.progress}
          color={scheduleProgress.color}
          percentPlacement="end"
          mutedColor={MUTED}
        />
      </div>
    </div>
  );
}

/** Иконка плана: фото пользователя → 3D-календарь по умолчанию. */
export function PlanVisualIcon({
  plan,
  className,
  size = 36,
}: {
  plan?: PlanOut | null;
  className?: string;
  size?: number;
}) {
  const photoUrl = plan ? getPlanPhotoUrl(plan, API_BASE) : null;
  if (photoUrl) {
    return (
      <CardIcon
        src={photoUrl}
        alt={plan?.name ?? ""}
        size={size}
        shadow={false}
        objectFit="cover"
        className={cn("shrink-0", className)}
      />
    );
  }
  return (
    <Image
      src={calendarIconPath()}
      alt=""
      width={size}
      height={size}
      unoptimized
      className={cn("size-9 shrink-0 rounded-[8px] object-contain", className)}
      style={{ width: size, height: size }}
    />
  );
}

function PlanMetricChip({
  label,
  count,
  amountMinor,
  currency = "RUB",
  valueColor,
  bg,
  onClick,
}: {
  label: string;
  count: number;
  amountMinor: number;
  currency?: string;
  valueColor: string;
  bg: string;
  onClick?: () => void;
}) {
  if (count <= 0) return null;

  const className =
    "flex w-full min-h-[44px] min-w-0 items-center justify-between gap-3 overflow-hidden rounded-[9px] px-3 py-2.5";
  const content = (
    <>
      <span
        className="min-w-0 truncate text-sm font-normal leading-4"
        style={{ color: ACTIVE_TEXT_DARK }}
      >
        {label}
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        <span
          className={cn(CHIP_SHELL_CLASS, "tabular-nums")}
          style={{
            backgroundColor: ACCENT_FILL_LIGHT_SOLID,
            color: ACTIVE_TEXT_DARK,
          }}
        >
          {count} шт.
        </span>
        <span
          className="text-base font-medium tabular-nums leading-5"
          style={{ color: valueColor }}
        >
          {formatAmount(amountMinor)}
        </span>
        <CurrencyChip code={currency} />
      </span>
    </>
  );
  if (!onClick) {
    return (
      <div className={className} style={{ backgroundColor: bg }}>
        {content}
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className={cn(className, "transition-opacity hover:opacity-90 active:scale-[0.98]")}
      style={{ backgroundColor: bg }}
      aria-label={`${label}: ${count} шт., ${formatAmount(amountMinor)} ${currency}`}
    >
      {content}
    </button>
  );
}

/** Агрегаты плана: штуки + суммы (как на карточке / деталях). */
export function PlanMetricsList({
  plan,
  currency = "RUB",
  showTotal = true,
  onMetricClick,
  expandedFilter = null,
  renderExpanded,
}: {
  plan: Pick<
    PlanOut,
    | "total_count"
    | "realized_count"
    | "skipped_count"
    | "overdue_count"
    | "upcoming_count"
    | "planned_amount_minor"
    | "realized_amount_minor"
    | "skipped_amount_minor"
    | "overdue_amount_minor"
    | "upcoming_amount_minor"
  >;
  currency?: string;
  showTotal?: boolean;
  onMetricClick?: (filter: PlanMetricFilter) => void;
  expandedFilter?: PlanMetricFilter | null;
  renderExpanded?: (filter: PlanMetricFilter) => ReactNode;
}) {
  const rows: Array<{
    filter: PlanMetricFilter;
    label: string;
    count: number;
    amountMinor: number;
    valueColor: string;
    bg: string;
  }> = [];
  if (showTotal) {
    rows.push({
      filter: "total",
      label: "Всего",
      count: plan.total_count,
      amountMinor: plan.planned_amount_minor,
      valueColor: ACTIVE_TEXT_DARK,
      bg: MODAL_BG,
    });
  }
  rows.push(
    {
      filter: "realized",
      label: "Реализовано",
      count: plan.realized_count,
      amountMinor: plan.realized_amount_minor,
      valueColor: GREEN_TRANSACTION,
      bg: GREEN_FILL,
    },
    {
      filter: "skipped",
      label: "Не состоялся",
      count: plan.skipped_count ?? 0,
      amountMinor: plan.skipped_amount_minor ?? 0,
      valueColor: PLACEHOLDER_COLOR_DARK,
      bg: MODAL_BG,
    },
    {
      filter: "overdue",
      label: "Просрочено",
      count: plan.overdue_count,
      amountMinor: plan.overdue_amount_minor ?? 0,
      valueColor: RED,
      bg: RED_FILL,
    },
    {
      filter: "upcoming",
      label: "Предстоит",
      count: plan.upcoming_count,
      amountMinor: plan.upcoming_amount_minor ?? 0,
      valueColor: ORANGE,
      bg: ORANGE_FILL,
    }
  );

  return (
    <div className="flex w-full flex-col gap-2">
      {rows.map((row) => {
        if (row.count <= 0) return null;
        const isExpanded = expandedFilter === row.filter;
        return (
          <div key={row.filter} className="flex w-full flex-col gap-1">
            <PlanMetricChip
              label={row.label}
              count={row.count}
              amountMinor={row.amountMinor}
              currency={currency}
              valueColor={row.valueColor}
              bg={row.bg}
              onClick={onMetricClick ? () => onMetricClick(row.filter) : undefined}
            />
            {isExpanded && renderExpanded ? (
              <div className="px-1 pb-1">{renderExpanded(row.filter)}</div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

type PlanCardProps = {
  plan: PlanOut;
  variant?: "mobile" | "desktop";
  onOpen?: (plan: PlanOut) => void;
  onMetricClick?: (plan: PlanOut, filter: PlanMetricFilter) => void;
};

export function PlanCard({
  plan,
  variant = "mobile",
  onOpen,
  onMetricClick,
}: PlanCardProps) {
  const currency = "RUB";
  const isDeleted = Boolean(plan.deleted_at);
  const isClosed = Boolean(plan.closed_at);
  const isIncome = plan.direction === "INCOME";
  const headerBg = isIncome ? TX_HEADER_INCOME_BG : TX_HEADER_EXPENSE_BG;
  const stripeColor = isIncome ? GREEN_TRANSACTION : RED;
  const commentText = plan.comment?.trim() || "";
  const dueProgress = getPlanDueProgress(
    plan.realized_amount_minor,
    plan.due_amount_minor ?? 0,
    plan.direction
  );
  const scheduleProgress = getPlanScheduleProgress(
    plan.realized_amount_minor,
    plan.planned_amount_minor
  );
  const periodLabel = formatPlanDateRange(
    plan.first_transaction_date,
    plan.last_transaction_date
  );

  const metrics = (
    <PlanMetricsList
      plan={plan}
      currency={currency}
      onMetricClick={
        onMetricClick ? (filter) => onMetricClick(plan, filter) : undefined
      }
    />
  );

  if (variant === "mobile") {
    return (
      <article
        role={onOpen ? "button" : undefined}
        tabIndex={onOpen ? 0 : undefined}
        onClick={onOpen ? () => onOpen(plan) : undefined}
        onKeyDown={
          onOpen
            ? (event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onOpen(plan);
                }
              }
            : undefined
        }
        className={cn(
          "flex w-full flex-col overflow-hidden rounded-[10px] text-left",
          onOpen && "cursor-pointer active:scale-[0.99] transition-transform",
          (isDeleted || isClosed) && "opacity-60"
        )}
      >
        <div
          className="flex items-center gap-3 px-4 py-3"
          style={{ backgroundColor: headerBg }}
        >
          <PlanVisualIcon plan={plan} />
          <div className="min-w-0 flex-1">
            {periodLabel ? <PlanPeriodLabel text={periodLabel} /> : null}
            <p
              className={cn(
                "truncate text-base font-semibold leading-[18px]",
                periodLabel && "mt-0.5"
              )}
              style={{ color: ACTIVE_TEXT_DARK }}
            >
              {plan.name}
            </p>
          </div>
        </div>

        <div
          className="flex flex-col gap-3 px-4 py-3"
          style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
        >
          <div className="flex flex-col gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span
                className="text-[24px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
                style={{ color: dueProgress.color }}
              >
                {formatAmount(plan.realized_amount_minor)}
              </span>
              <span className="text-base font-medium" style={{ color: MUTED }}>
                /
              </span>
              <span
                className="text-[24px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
                style={{ color: ACTIVE_TEXT_DARK }}
              >
                {formatAmount(plan.planned_amount_minor)}
              </span>
              <CurrencyChip code={currency} />
            </div>
            <PlanProgressBars
              dueProgress={dueProgress}
              scheduleProgress={scheduleProgress}
            />
          </div>
          {metrics}
          {commentText ? <CommentChip text={commentText} /> : null}
        </div>
      </article>
    );
  }

  return (
    <div
      role={onOpen ? "button" : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen ? () => onOpen(plan) : undefined}
      onKeyDown={
        onOpen
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onOpen(plan);
              }
            }
          : undefined
      }
      className={cn(
        "relative overflow-hidden rounded-lg",
        onOpen && "cursor-pointer transition-opacity hover:opacity-95",
        (isDeleted || isClosed) && "opacity-60"
      )}
      style={{ backgroundColor: MODAL_BG }}
    >
      <div
        className="absolute bottom-0 left-0 top-0 w-[7px] rounded-l-md"
        style={{ backgroundColor: stripeColor }}
      />
      <div className="flex items-center gap-3 py-3 pl-[19px] pr-4">
        <PlanVisualIcon plan={plan} />
        <div className="min-w-0 flex-1">
          {periodLabel ? <PlanPeriodLabel text={periodLabel} /> : null}
          <h2
            className={cn(
              "truncate text-base font-semibold leading-[18px]",
              periodLabel && "mt-0.5"
            )}
            style={{ color: ACTIVE_TEXT_DARK }}
          >
            {plan.name}
          </h2>
        </div>
      </div>

      <div className="pb-4 pl-[19px] pr-4">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span
            className="text-[24px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
            style={{ color: dueProgress.color }}
          >
            {formatAmount(plan.realized_amount_minor)}
          </span>
          <span className="text-base font-medium" style={{ color: MUTED }}>
            /
          </span>
          <span
            className="text-[24px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
            style={{ color: ACTIVE_TEXT_DARK }}
          >
            {formatAmount(plan.planned_amount_minor)}
          </span>
          <CurrencyChip code={currency} />
        </div>
        <PlanProgressBars
          dueProgress={dueProgress}
          scheduleProgress={scheduleProgress}
          className="mt-3"
        />
        <div className="mt-3">{metrics}</div>
        {commentText ? (
          <div className="mt-3">
            <CommentChip text={commentText} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function PlanSummaryCard({
  planned,
  realized,
  dueAmount,
  realizedCount,
  overdue,
  upcoming,
  overdueAmount = 0,
  upcomingAmount = 0,
  variant = "mobile",
  onMetricClick,
}: {
  planned: number;
  realized: number;
  dueAmount: number;
  realizedCount: number;
  overdue: number;
  upcoming: number;
  overdueAmount?: number;
  upcomingAmount?: number;
  variant?: "mobile" | "desktop";
  onMetricClick?: (filter: Exclude<PlanMetricFilter, "total">) => void;
}) {
  const dueProgress = getPlanDueProgress(realized, dueAmount);
  const scheduleProgress = getPlanScheduleProgress(realized, planned);

  const statusRow = (
    <PlanMetricsList
      showTotal={false}
      plan={{
        total_count: 0,
        realized_count: realizedCount,
        skipped_count: 0,
        overdue_count: overdue,
        upcoming_count: upcoming,
        planned_amount_minor: planned,
        realized_amount_minor: realized,
        skipped_amount_minor: 0,
        overdue_amount_minor: overdueAmount,
        upcoming_amount_minor: upcomingAmount,
      }}
      onMetricClick={
        onMetricClick
          ? (filter) => {
              if (filter === "total") return;
              onMetricClick(filter);
            }
          : undefined
      }
    />
  );

  if (variant === "mobile") {
    return (
      <article className="flex w-full flex-col overflow-hidden rounded-[10px]">
        <div
          className="flex items-center gap-3 px-4 py-3"
          style={{ backgroundColor: TX_HEADER_TRANSFER_BG }}
        >
          <PlanVisualIcon />
          <p
            className="truncate text-base font-semibold leading-[18px]"
            style={{ color: ACTIVE_TEXT_DARK }}
          >
            План платежей vs факт
          </p>
        </div>
        <div
          className="flex flex-col gap-3 px-4 py-3"
          style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
        >
          <div className="flex flex-col gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span
                className="text-[24px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
                style={{ color: dueProgress.color }}
              >
                {formatAmount(realized)}
              </span>
              <span className="text-base font-medium" style={{ color: MUTED }}>
                /
              </span>
              <span
                className="text-[24px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
                style={{ color: ACTIVE_TEXT_DARK }}
              >
                {formatAmount(planned)}
              </span>
              <CurrencyChip code="RUB" />
            </div>
            <PlanProgressBars
              dueProgress={dueProgress}
              scheduleProgress={scheduleProgress}
            />
          </div>
          {statusRow}
        </div>
      </article>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg" style={{ backgroundColor: MODAL_BG }}>
      <div className="flex items-center gap-3 px-4 py-3">
        <PlanVisualIcon />
        <p
          className="truncate text-base font-semibold leading-[18px]"
          style={{ color: ACTIVE_TEXT_DARK }}
        >
          План платежей vs факт
        </p>
      </div>
      <div className="px-4 pb-4">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span
            className="text-[24px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
            style={{ color: dueProgress.color }}
          >
            {formatAmount(realized)}
          </span>
          <span className="text-base font-medium" style={{ color: MUTED }}>
            /
          </span>
          <span
            className="text-[24px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
            style={{ color: ACTIVE_TEXT_DARK }}
          >
            {formatAmount(planned)}
          </span>
          <CurrencyChip code="RUB" />
        </div>
        <PlanProgressBars
          dueProgress={dueProgress}
          scheduleProgress={scheduleProgress}
          className="mt-3"
        />
        <div className="mt-3">{statusRow}</div>
      </div>
    </div>
  );
}

function PlanMetricRowSkeleton() {
  return (
    <div
      className="flex w-full min-h-[44px] items-center justify-between gap-3 rounded-[9px] px-3 py-2.5"
      style={{ backgroundColor: MODAL_BG }}
    >
      <Skeleton className="h-3.5 w-24 rounded-[4px]" />
      <div className="flex items-center gap-1.5">
        <Skeleton className="h-6 w-12 rounded-[4px]" />
        <Skeleton className="h-4 w-16 rounded-[4px]" />
        <Skeleton className="h-6 w-10 rounded-[4px]" />
      </div>
    </div>
  );
}

/** Скелетон мобильной карточки плана. */
export function PlanMobileCardSkeleton() {
  return (
    <div className="flex w-full flex-col overflow-hidden rounded-[10px]" aria-hidden>
      <div className="flex items-center gap-3 px-4 py-3" style={{ backgroundColor: MODAL_BG }}>
        <Skeleton className="size-9 shrink-0 rounded-[8px]" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Skeleton className="h-3 w-2/5 rounded-[4px]" />
          <Skeleton className="h-4 w-3/5 rounded-[4px]" />
        </div>
      </div>
      <div className="flex flex-col gap-3 px-4 py-3" style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}>
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-1.5">
            <Skeleton className="h-7 w-16 rounded-[4px]" />
            <Skeleton className="h-4 w-3 rounded-[4px]" />
            <Skeleton className="h-7 w-20 rounded-[4px]" />
            <Skeleton className="h-6 w-10 rounded-[4px]" />
          </div>
          <div className="flex flex-col gap-2">
            <Skeleton className="h-3.5 w-24 rounded-[4px]" />
            <div className="flex items-center gap-2">
              <Skeleton className="h-5 min-w-0 flex-1 rounded-full" />
              <Skeleton className="h-3.5 w-8 shrink-0 rounded-[4px]" />
            </div>
            <Skeleton className="h-3.5 w-20 rounded-[4px]" />
            <div className="flex items-center gap-2">
              <Skeleton className="h-5 min-w-0 flex-1 rounded-full" />
              <Skeleton className="h-3.5 w-8 shrink-0 rounded-[4px]" />
            </div>
          </div>
        </div>
        <div className="flex w-full flex-col gap-2">
          <PlanMetricRowSkeleton />
          <PlanMetricRowSkeleton />
          <PlanMetricRowSkeleton />
        </div>
      </div>
    </div>
  );
}

/** Скелетон десктопной карточки плана. */
export function PlanDesktopCardSkeleton() {
  return (
    <div
      className="relative overflow-hidden rounded-lg"
      style={{ backgroundColor: MODAL_BG }}
      aria-hidden
    >
      <div className="absolute bottom-0 left-0 top-0 w-[7px] rounded-l-md bg-white/10" />
      <div className="flex items-center gap-3 py-3 pl-[19px] pr-4">
        <Skeleton className="size-9 shrink-0 rounded-[8px]" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Skeleton className="h-3 w-2/5 rounded-[4px]" />
          <Skeleton className="h-4 w-1/2 rounded-[4px]" />
        </div>
      </div>
      <div className="pb-4 pl-[19px] pr-4">
        <div className="flex items-center gap-1.5">
          <Skeleton className="h-7 w-16 rounded-[4px]" />
          <Skeleton className="h-4 w-3 rounded-[4px]" />
          <Skeleton className="h-7 w-20 rounded-[4px]" />
          <Skeleton className="h-6 w-10 rounded-[4px]" />
        </div>
        <div className="mt-3 flex flex-col gap-2">
          <Skeleton className="h-5 w-full rounded-full" />
          <Skeleton className="h-5 w-full rounded-full" />
        </div>
        <div className="mt-3 flex w-full flex-col gap-2">
          <PlanMetricRowSkeleton />
          <PlanMetricRowSkeleton />
          <PlanMetricRowSkeleton />
        </div>
      </div>
    </div>
  );
}

/** Скелетон сводки «План vs факт». */
export function PlanSummaryCardSkeleton({
  variant = "mobile",
}: {
  variant?: "mobile" | "desktop";
}) {
  if (variant === "desktop") {
    return (
      <div
        className="overflow-hidden rounded-lg"
        style={{ backgroundColor: MODAL_BG }}
        aria-hidden
      >
        <div className="flex items-center gap-3 px-4 py-3">
          <Skeleton className="size-9 shrink-0 rounded-[8px]" />
          <Skeleton className="h-4 w-28 rounded-[4px]" />
        </div>
        <div className="px-4 pb-4">
          <div className="flex items-center gap-1.5">
            <Skeleton className="h-7 w-16 rounded-[4px]" />
            <Skeleton className="h-4 w-3 rounded-[4px]" />
            <Skeleton className="h-7 w-20 rounded-[4px]" />
            <Skeleton className="h-6 w-10 rounded-[4px]" />
          </div>
          <div className="mt-3 flex flex-col gap-2">
            <Skeleton className="h-5 w-full rounded-full" />
            <Skeleton className="h-5 w-full rounded-full" />
          </div>
          <div className="mt-3 flex w-full flex-col gap-2">
            <PlanMetricRowSkeleton />
            <PlanMetricRowSkeleton />
            <PlanMetricRowSkeleton />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col overflow-hidden rounded-[10px]" aria-hidden>
      <div
        className="flex items-center gap-3 px-4 py-3"
        style={{ backgroundColor: TX_HEADER_TRANSFER_BG }}
      >
        <Skeleton className="size-9 shrink-0 rounded-[8px]" />
        <Skeleton className="h-4 w-28 rounded-[4px]" />
      </div>
      <div className="flex flex-col gap-3 px-4 py-3" style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}>
        <div className="flex items-center gap-1.5">
          <Skeleton className="h-7 w-16 rounded-[4px]" />
          <Skeleton className="h-4 w-3 rounded-[4px]" />
          <Skeleton className="h-7 w-20 rounded-[4px]" />
          <Skeleton className="h-6 w-10 rounded-[4px]" />
        </div>
        <div className="flex flex-col gap-2">
          <Skeleton className="h-5 w-full rounded-full" />
          <Skeleton className="h-5 w-full rounded-full" />
        </div>
        <div className="flex w-full flex-col gap-2">
          <PlanMetricRowSkeleton />
          <PlanMetricRowSkeleton />
          <PlanMetricRowSkeleton />
        </div>
      </div>
    </div>
  );
}

/** Скелетон страницы деталей плана. */
export function PlanDetailPageSkeleton() {
  return (
    <main className="w-full max-w-none min-h-screen px-0 pb-28 pt-0" aria-busy aria-label="Загрузка плана платежей">
      <div className="relative mx-auto flex w-full flex-col">
        <div
          className="relative flex w-screen max-w-none flex-col gap-5 px-4 pb-10 ml-[calc(-50vw+50%)]"
          style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 28px)" }}
        >
          <div className="relative z-10 flex min-h-9 items-center">
            <Skeleton className="size-9 rounded-[9px]" />
          </div>
          <div className="relative z-10 flex flex-col items-center px-2 text-center">
            <Skeleton className="size-[72px] rounded-lg" />
            <Skeleton className="mt-3 h-[26px] w-48 max-w-full rounded-[4px]" />
            <div className="mt-3 flex items-center gap-1.5">
              <Skeleton className="h-7 w-28 rounded-[4px]" />
              <Skeleton className="h-6 w-10 rounded-[4px]" />
            </div>
            <Skeleton className="mt-3 h-4 w-56 max-w-full rounded-[4px]" />
            <div className="mt-4 flex w-full max-w-[340px] flex-col gap-2">
              <Skeleton className="h-3.5 w-28 rounded-[4px]" />
              <Skeleton className="h-5 w-full rounded-full" />
              <Skeleton className="h-3.5 w-24 rounded-[4px]" />
              <Skeleton className="h-5 w-full rounded-full" />
            </div>
          </div>
        </div>

        <div className="relative z-10 -mt-4 flex w-full flex-col gap-4">
          <div className="flex w-full flex-wrap items-start justify-center gap-3 px-1">
            {[1, 2, 3, 4].map((idx) => (
              <div key={idx} className="flex w-14 flex-col items-center gap-1.5">
                <Skeleton className="size-12 rounded-[9px]" />
                <Skeleton className="h-3 w-12 rounded-[4px]" />
              </div>
            ))}
          </div>

          <section
            className="relative w-full overflow-hidden rounded-lg px-4 py-4"
            style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
          >
            <Skeleton className="mb-3 h-5 w-20 rounded-[4px]" />
            <div className="flex w-full flex-col gap-2">
              <PlanMetricRowSkeleton />
              <PlanMetricRowSkeleton />
              <PlanMetricRowSkeleton />
            </div>
          </section>

          <section
            className="relative flex w-full items-center gap-3 overflow-hidden rounded-lg px-4 py-4"
            style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
          >
            <Skeleton className="size-9 shrink-0 rounded-[8px]" />
            <Skeleton className="h-4 min-w-0 flex-1 rounded-[4px]" />
          </section>
        </div>
      </div>
    </main>
  );
}
