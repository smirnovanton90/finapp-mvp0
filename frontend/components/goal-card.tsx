"use client";

import { transactionDateKey } from "@/lib/timezone";

import React, { useState } from "react";
import Image from "next/image";
import { MoreVertical, Pencil, Trash2, ChevronDown, ChevronUp } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CategoryIconImage } from "@/components/category-icon-image";
import { CurrencyChip } from "@/components/currency-chip";
import { GoalProgressBar } from "@/components/goal-progress-bar";
import { Skeleton } from "@/components/ui/skeleton";
import type { GoalOut, GoalPeriod, TransactionOut } from "@/lib/api";
import type { TransactionDirection } from "@/lib/api";
import {
  MODAL_BG,
  BACKGROUND_DT,
  ACCENT,
  ACCENT_FILL_LIGHT,
  PLACEHOLDER_COLOR_DARK,
  ACTIVE_TEXT_DARK,
  GREEN_TRANSACTION,
  RED,
  TX_HEADER_EXPENSE_BG,
  TX_HEADER_INCOME_BG,
} from "@/lib/colors";
import { PINK_GRADIENT } from "@/lib/gradients";
import { commentIconPath } from "@/lib/image-paths";
import type { CategoryLookup } from "@/lib/categories";
import { getGoalProgressColor } from "@/lib/goal-progress-color";
import { formatAmount } from "@/lib/item-utils";
import { cn } from "@/lib/utils";

const PERIOD_LABELS: Record<GoalPeriod, string> = {
  MONTHLY: "Ежемесячно",
  WEEKLY: "Еженедельно",
  YEARLY: "Ежегодно",
  CUSTOM: "Произвольный период",
};

const MONTH_NAMES_RU = [
  "Январь", "Февраль", "Март", "Апрель", "Май", "Июнь",
  "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь",
];

const MUTED = "rgba(255,255,255,0.55)";

function toDateKey(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatDateKeyToDisplay(dateKey: string): string {
  const [y, m, d] = dateKey.split("-");
  return `${d}.${m}.${y}`;
}

/** Как заголовки дней в транзакциях: «8 марта», год — только если не текущий. */
function formatDateKeyDayMonth(dateKey: string): string {
  if (!dateKey) return "";
  const date = new Date(dateKey + "T12:00:00");
  if (Number.isNaN(date.getTime())) return dateKey;
  const currentYear = new Date().getFullYear();
  if (date.getFullYear() === currentYear) {
    return date.toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
  }
  return date
    .toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" })
    .replace(/\s*г\.?\s*$/i, "");
}

function getWeekStart(date: Date) {
  const day = date.getDay();
  const diff = (day + 6) % 7;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - diff);
}

export type PeriodRange = {
  startKey: string;
  endKey: string;
  label: string;
};

function getCurrentPeriodRange(goal: GoalOut, today: Date): PeriodRange | null {
  if (goal.period === "CUSTOM") {
    if (!goal.custom_start_date || !goal.custom_end_date) return null;
    return {
      startKey: goal.custom_start_date,
      endKey: goal.custom_end_date,
      label: `${goal.custom_start_date} — ${goal.custom_end_date}`,
    };
  }
  if (goal.period === "WEEKLY") {
    const start = getWeekStart(today);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    return {
      startKey: toDateKey(start),
      endKey: toDateKey(end),
      label: `${MONTH_NAMES_RU[start.getMonth()]} ${start.getFullYear()}`,
    };
  }
  if (goal.period === "MONTHLY") {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    const end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    return {
      startKey: toDateKey(start),
      endKey: toDateKey(end),
      label: `${MONTH_NAMES_RU[today.getMonth()]} ${today.getFullYear()}`,
    };
  }
  const start = new Date(today.getFullYear(), 0, 1);
  const end = new Date(today.getFullYear(), 11, 31);
  return {
    startKey: toDateKey(start),
    endKey: toDateKey(end),
    label: String(today.getFullYear()),
  };
}

function getPreviousPeriodRanges(
  goal: GoalOut,
  today: Date,
  accountingStartKey: string | null
): PeriodRange[] {
  const ranges: PeriodRange[] = [];
  const current = getCurrentPeriodRange(goal, today);
  if (!current) return ranges;

  const goalStartKey = goal.created_at ? goal.created_at.slice(0, 10) : accountingStartKey;
  const effectiveStart = goalStartKey || current.startKey;

  if (goal.period === "MONTHLY") {
    const [sy, sm] = effectiveStart.split("-").map(Number);
    const cy = today.getFullYear();
    const cm = today.getMonth();
    for (let y = cy; y >= sy; y--) {
      const monthEnd = y === cy ? cm - 1 : 11;
      const monthStart = y === sy ? sm - 1 : 0;
      for (let m = monthEnd; m >= monthStart; m--) {
        if (y === cy && m === cm) continue;
        const start = new Date(y, m, 1);
        const end = new Date(y, m + 1, 0);
        ranges.push({
          startKey: toDateKey(start),
          endKey: toDateKey(end),
          label: `${MONTH_NAMES_RU[m]} ${y}`,
        });
      }
    }
  } else if (goal.period === "WEEKLY") {
    const curStart = getWeekStart(today);
    const curStartKey = toDateKey(curStart);
    let d = new Date(curStart.getFullYear(), curStart.getMonth(), curStart.getDate() - 7);
    while (toDateKey(d) >= effectiveStart) {
      const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 6);
      const endKey = toDateKey(end);
      if (endKey < curStartKey) {
        ranges.push({
          startKey: toDateKey(d),
          endKey,
          label: `${formatDateKeyToDisplay(toDateKey(d))} — ${formatDateKeyToDisplay(endKey)}`,
        });
      }
      d = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 7);
      if (ranges.length >= 24) break;
    }
  } else if (goal.period === "YEARLY") {
    const [sy] = effectiveStart.split("-").map(Number);
    const cy = today.getFullYear();
    for (let y = cy - 1; y >= sy; y--) {
      const startKey = `${y}-01-01`;
      const endKey = `${y}-12-31`;
      ranges.push({
        startKey,
        endKey,
        label: `${formatDateKeyToDisplay(startKey)} — ${formatDateKeyToDisplay(endKey)}`,
      });
      if (ranges.length >= 12) break;
    }
  }
  return ranges;
}

function isRealizedTransaction(tx: TransactionOut) {
  return tx.transaction_type === "ACTUAL" || tx.status === "REALIZED";
}

function toTxDateKey(value: string, txTimezone?: string | null) {
  return transactionDateKey(value, txTimezone);
}

function amountInRange(
  txs: TransactionOut[],
  categoryIds: Set<number>,
  startKey: string,
  endKey: string,
  direction: TransactionDirection,
  toRubCents?: (tx: TransactionOut) => number | null
): number {
  let sum = 0;
  for (const tx of txs) {
    if (tx.direction !== direction) continue;
    if (!isRealizedTransaction(tx)) continue;
    if (!tx.category_id || !categoryIds.has(tx.category_id)) continue;
    const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
    if (!dateKey || dateKey < startKey || dateKey > endKey) continue;
    const rub = toRubCents ? toRubCents(tx) : tx.amount;
    if (rub == null) continue;
    sum += rub;
  }
  return sum;
}

function CommentChip({ text }: { text: string }) {
  return (
    <div
      className="flex w-full min-w-0 items-center gap-2 rounded-[10px] px-3 py-2 text-sm font-normal leading-4 text-white"
      style={{ backgroundColor: MODAL_BG }}
    >
      <Image
        src={commentIconPath()}
        alt=""
        width={16}
        height={16}
        unoptimized
        className="size-4 shrink-0 object-contain"
      />
      <span className="min-w-0 break-words">{text}</span>
    </div>
  );
}

export interface GoalCardProps {
  goal: GoalOut;
  isIncomeGoal: boolean;
  categoryLookup: CategoryLookup;
  apiBase: string;
  categoryPathLabel: string;
  categoryDescendants: Map<number, Set<number>>;
  txs: TransactionOut[];
  toRubCents?: (tx: TransactionOut) => number | null;
  history?: { start_date: string; end_date: string; rub_cents: number }[];
  currentAmount: number;
  currentProgress: number;
  onEdit?: (goal: GoalOut) => void;
  onDelete?: (goal: GoalOut) => void;
  /** Тап по мобильной карточке (открыть детали). */
  onOpen?: (goal: GoalOut) => void;
  description?: string | null;
  /** Мобильная карточка в стиле транзакций/активов. */
  variant?: "desktop" | "mobile";
}

export function GoalCard({
  goal,
  isIncomeGoal,
  categoryLookup,
  apiBase,
  categoryPathLabel,
  categoryDescendants,
  txs,
  toRubCents,
  history,
  currentAmount,
  currentProgress,
  onEdit,
  onDelete,
  onOpen,
  description,
  variant = "desktop",
}: GoalCardProps) {
  const [expanded, setExpanded] = useState(false);
  const isDeleted = Boolean(goal.deleted_at);
  const periodLabel = PERIOD_LABELS[goal.period];
  const today = new Date();
  const currentRange = getCurrentPeriodRange(goal, today);
  const previousRanges = getPreviousPeriodRanges(goal, today, null);
  const direction: TransactionDirection = isIncomeGoal ? "INCOME" : "EXPENSE";

  const categoryIds = categoryDescendants.get(goal.category_id) ?? new Set([goal.category_id]);

  const currentRatio = goal.amount > 0 ? currentAmount / goal.amount : 0;
  const currentBarColor = getGoalProgressColor(currentRatio, isIncomeGoal);

  const cardBg = isDeleted ? BACKGROUND_DT : MODAL_BG;
  const stripeColor = isIncomeGoal ? GREEN_TRANSACTION : RED;
  const headerBg = isIncomeGoal ? TX_HEADER_INCOME_BG : TX_HEADER_EXPENSE_BG;
  const amountTone = isIncomeGoal ? "income" : "expense";
  const descriptionText = description?.trim() || "";
  const categoryLeafLabel =
    categoryLookup.idToPath.get(goal.category_id)
      ?.map((part) => part.trim())
      .filter(Boolean)
      .at(-1) ??
    categoryPathLabel.split(" / ").filter(Boolean).at(-1) ??
    categoryPathLabel;

  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton aria-label="Меню цели">
          <MoreVertical />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {onEdit && !isDeleted && (
          <DropdownMenuItem onClick={() => onEdit(goal)}>
            <Pencil className="mr-2 h-4 w-4" />
            Редактировать
          </DropdownMenuItem>
        )}
        {onDelete && (
          <DropdownMenuItem
            variant="destructive"
            onClick={() => onDelete(goal)}
          >
            <Trash2 className="mr-2 h-4 w-4" />
            Удалить
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const previousPeriodsBlock = previousRanges.length > 0 ? (
    <div className={variant === "mobile" ? "pt-1" : "pt-3"}>
      <div className="flex w-full items-center justify-between">
        <span className="text-sm font-normal" style={{ color: ACTIVE_TEXT_DARK }}>
          Предыдущие периоды
        </span>
        <IconButton
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            setExpanded((e) => !e);
          }}
          aria-expanded={expanded}
          aria-label={expanded ? "Свернуть" : "Развернуть"}
        >
          {expanded ? <ChevronUp /> : <ChevronDown />}
        </IconButton>
      </div>
      {expanded ? (
        <div className="mt-3 space-y-3">
          {previousRanges.map((range) => {
            const fromHistory = history?.find(
              (period) =>
                period.start_date === range.startKey &&
                period.end_date === range.endKey
            );
            const amount = fromHistory
              ? fromHistory.rub_cents
              : amountInRange(
                  txs,
                  categoryIds,
                  range.startKey,
                  range.endKey,
                  direction,
                  toRubCents
                );
            const progress = goal.amount > 0 ? Math.min(amount / goal.amount, 1) : 0;
            const barColor = getGoalProgressColor(progress, isIncomeGoal);
            return (
              <div key={range.startKey} className="space-y-1">
                <div className="flex items-center justify-between text-sm font-normal">
                  <span style={{ color: PLACEHOLDER_COLOR_DARK }}>{range.label}</span>
                  <span style={{ color: ACTIVE_TEXT_DARK }}>
                    {formatAmount(amount)} / {formatAmount(goal.amount)}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${progress * 100}%`,
                      backgroundColor: barColor,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  ) : null;

  if (variant === "mobile") {
    return (
      <article
        role={onOpen ? "button" : undefined}
        tabIndex={onOpen ? 0 : undefined}
        onClick={onOpen ? () => onOpen(goal) : undefined}
        onKeyDown={
          onOpen
            ? (event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onOpen(goal);
                }
              }
            : undefined
        }
        className={cn(
          "flex w-full flex-col overflow-hidden rounded-[10px] text-left",
          onOpen && "cursor-pointer active:scale-[0.99] transition-transform",
          isDeleted && "opacity-60"
        )}
      >
        <div className="flex items-center gap-3 px-4 py-3" style={{ backgroundColor: headerBg }}>
          <CategoryIconImage
            categoryId={goal.category_id}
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
              {goal.name}
            </p>
            {categoryLeafLabel ? (
              <p className="mt-0.5 truncate text-sm font-normal leading-4" style={{ color: MUTED }}>
                {categoryLeafLabel}
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex flex-col gap-3 px-4 py-3" style={{ backgroundColor: ACCENT_FILL_LIGHT }}>
          <div
            className="flex w-full flex-col gap-2 rounded-[10px] px-4 py-3"
            style={{ backgroundColor: MODAL_BG }}
          >
            <div className="flex w-full items-center justify-between gap-3">
              <span className="text-sm font-normal leading-4" style={{ color: MUTED }}>
                Частота
              </span>
              <span className="text-base font-medium leading-5" style={{ color: ACTIVE_TEXT_DARK }}>
                {periodLabel}
              </span>
            </div>
            {currentRange ? (
              <div className="flex w-full items-center justify-between gap-3">
                <span className="text-sm font-normal leading-4" style={{ color: MUTED }}>
                  Текущий лимит
                </span>
                <span className="text-base font-medium leading-5" style={{ color: ACTIVE_TEXT_DARK }}>
                  до {formatDateKeyDayMonth(currentRange.endKey)}
                </span>
              </div>
            ) : null}
          </div>

          {currentRange ? (
            <div className="flex flex-col gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span
                  className="text-[24px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
                  style={{ color: currentBarColor }}
                >
                  {formatAmount(currentAmount)}
                </span>
                <span className="text-base font-medium" style={{ color: MUTED }}>
                  /
                </span>
                <span
                  className="text-[24px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
                  style={{ color: ACTIVE_TEXT_DARK }}
                >
                  {formatAmount(goal.amount)}
                </span>
                <CurrencyChip code="RUB" tone={amountTone} />
              </div>
              <GoalProgressBar
                progress={currentProgress}
                color={currentBarColor}
                percentPlacement="end"
                mutedColor={MUTED}
              />
            </div>
          ) : null}

          {descriptionText ? <CommentChip text={descriptionText} /> : null}
          {previousPeriodsBlock}
        </div>
      </article>
    );
  }

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-lg",
        onOpen && "cursor-pointer"
      )}
      style={{
        backgroundColor: cardBg,
      }}
      role={onOpen ? "button" : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen ? () => onOpen(goal) : undefined}
      onKeyDown={
        onOpen
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onOpen(goal);
              }
            }
          : undefined
      }
    >
      {/* Левая обводка: как у активов (доход) — зелёная, как у обязательств (расход) — красная */}
      <div
        className="absolute bottom-0 left-0 top-0 w-[7px] rounded-l-md"
        style={{ backgroundColor: stripeColor }}
      />
      <div className="pb-[12px] pl-[19px] pr-[12px] pt-[12px]">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div
            className="flex h-[100px] w-[100px] shrink-0 items-center justify-center"
            style={{ filter: "drop-shadow(0 34px 48.8px rgba(0,0,0,0.25))" }}
          >
            <CategoryIconImage
              categoryId={goal.category_id}
              categoryLookup={categoryLookup}
              apiBase={apiBase}
              size={100}
              className="h-[100px] w-[100px] rounded-lg object-contain"
              fallbackIconColor={ACCENT}
            />
          </div>
          <div className="flex min-w-0 flex-1 flex-col items-center justify-center">
            <div
              className="mb-1 max-w-full break-words text-center text-sm font-normal"
              style={{ color: PLACEHOLDER_COLOR_DARK }}
            >
              {categoryPathLabel}
            </div>
            <div
              className="mb-1 max-w-full break-words text-center text-2xl font-medium"
              style={{ color: ACTIVE_TEXT_DARK }}
            >
              {goal.name}
            </div>
            <div
              className="text-center text-sm font-normal"
              style={{ color: PLACEHOLDER_COLOR_DARK }}
            >
              {periodLabel}
            </div>
          </div>
          <div className="shrink-0" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
            {menu}
          </div>
        </div>

        {currentRange && (
          <div className="mb-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-normal" style={{ color: ACTIVE_TEXT_DARK }}>
                До {formatDateKeyToDisplay(currentRange.endKey)}
              </span>
              <span className="flex items-baseline gap-1 text-2xl font-medium">
                <span style={{ color: currentBarColor }}>{formatAmount(currentAmount)}</span>
                <span style={{ color: ACTIVE_TEXT_DARK }}>/</span>
                <span
                  style={{
                    background: PINK_GRADIENT,
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                    backgroundClip: "text",
                  }}
                >
                  {formatAmount(goal.amount)}
                </span>
              </span>
            </div>
            <GoalProgressBar
              progress={currentProgress}
              color={currentBarColor}
              showPercent={false}
            />
          </div>
        )}

        {descriptionText ? (
          <div className="mb-3">
            <CommentChip text={descriptionText} />
          </div>
        ) : null}

        {previousPeriodsBlock}
      </div>
    </div>
  );
}

/** Плейсхолдер мобильной карточки: шапка, блок частота/лимит, сумма и прогресс. */
export function GoalMobileCardSkeleton() {
  return (
    <div className="flex w-full flex-col overflow-hidden rounded-[10px]" aria-hidden>
      <div className="flex items-center gap-3 px-4 py-3" style={{ backgroundColor: MODAL_BG }}>
        <Skeleton className="size-9 shrink-0 rounded-[8px]" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Skeleton className="h-4 w-2/3 rounded-[4px]" />
          <Skeleton className="h-3 w-2/5 rounded-[4px]" />
        </div>
      </div>
      <div className="flex flex-col gap-3 px-4 py-3" style={{ backgroundColor: ACCENT_FILL_LIGHT }}>
        <div
          className="flex w-full flex-col gap-2 rounded-[10px] px-4 py-3"
          style={{ backgroundColor: MODAL_BG }}
        >
          <div className="flex w-full items-center justify-between gap-3">
            <Skeleton className="h-3.5 w-16 rounded-[4px]" />
            <Skeleton className="h-4 w-24 rounded-[4px]" />
          </div>
          <div className="flex w-full items-center justify-between gap-3">
            <Skeleton className="h-3.5 w-28 rounded-[4px]" />
            <Skeleton className="h-4 w-20 rounded-[4px]" />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-1.5">
            <Skeleton className="h-7 w-16 rounded-[4px]" />
            <Skeleton className="h-4 w-3 rounded-[4px]" />
            <Skeleton className="h-7 w-20 rounded-[4px]" />
            <Skeleton className="h-6 w-10 rounded-[4px]" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-5 min-w-0 flex-1 rounded-full" />
            <Skeleton className="h-3.5 w-8 shrink-0 rounded-[4px]" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Плейсхолдер десктопной карточки цели. */
export function GoalDesktopCardSkeleton() {
  return (
    <div
      className="relative overflow-hidden rounded-lg"
      style={{ backgroundColor: MODAL_BG }}
      aria-hidden
    >
      <div className="absolute bottom-0 left-0 top-0 w-[7px] rounded-l-md bg-white/10" />
      <div className="pb-[12px] pl-[19px] pr-[12px] pt-[12px]">
        <div className="mb-3 flex items-start justify-between gap-3">
          <Skeleton className="size-[100px] shrink-0 rounded-lg" />
          <div className="flex min-w-0 flex-1 flex-col items-center gap-2 pt-3">
            <Skeleton className="h-3.5 w-3/5 rounded-[4px]" />
            <Skeleton className="h-6 w-4/5 rounded-[4px]" />
            <Skeleton className="h-3.5 w-2/5 rounded-[4px]" />
          </div>
          <Skeleton className="size-9 shrink-0 rounded-[9px]" />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-3.5 w-28 rounded-[4px]" />
            <Skeleton className="h-6 w-36 rounded-[4px]" />
          </div>
          <Skeleton className="h-5 w-full rounded-full" />
        </div>
      </div>
    </div>
  );
}
