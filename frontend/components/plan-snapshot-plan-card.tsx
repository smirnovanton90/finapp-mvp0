"use client";

import { useMemo, useState } from "react";

import { CategoryIconImage } from "@/components/category-icon-image";
import { CurrencyChip } from "@/components/currency-chip";
import { useBaseCurrency } from "@/components/base-currency-context";
import {
  formatPlanDateRange,
  PlanMetricsList,
  PlanVisualIcon,
  type PlanMetricFilter,
} from "@/components/plan-card";
import {
  DIFF_STATUS_STYLE,
  PlanSnapshotDiffStatusChip,
  type PlanSnapshotDiffStatus,
} from "@/components/plan-snapshot-diff-status-chip";
import type { CategoryLookup } from "@/lib/categories";
import {
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  GREEN_TRANSACTION,
  PLACEHOLDER_COLOR_DARK,
  RED,
  TX_HEADER_EXPENSE_BG,
  TX_HEADER_INCOME_BG,
} from "@/lib/colors";
import { formatGoalDateDayMonth } from "@/lib/goal-period";
import { formatAmount } from "@/lib/item-utils";
import { cn } from "@/lib/utils";

const MUTED = "rgba(255,255,255,0.55)";

export type PlanSnapshotTxHighlight = PlanSnapshotDiffStatus;

export type SnapshotPlanTx = {
  id: number;
  plan_id: number | null;
  date: string;
  amount_minor: number;
  amount_base_minor?: number | null;
  currency: string;
  category_id: number | null;
  direction: string;
  status: string;
  comment: string | null;
  parent_id: number | null;
};

export type SnapshotPlanInfo = {
  id: number;
  name: string;
  direction: string;
  comment: string | null;
};

type OpStatus = "realized" | "skipped" | "overdue" | "upcoming";

function classifyOp(tx: SnapshotPlanTx, asOfDateKey: string): OpStatus {
  if (tx.status === "REALIZED") return "realized";
  if (tx.status === "SKIPPED") return "skipped";
  const dateKey = (tx.date || "").slice(0, 10);
  if (dateKey && dateKey < asOfDateKey) return "overdue";
  return "upcoming";
}

function buildMetrics(txs: SnapshotPlanTx[], asOfDateKey: string) {
  let plannedAmount = 0;
  let realizedAmount = 0;
  let skippedAmount = 0;
  let overdueAmount = 0;
  let upcomingAmount = 0;
  let realizedCount = 0;
  let skippedCount = 0;
  let overdueCount = 0;
  let upcomingCount = 0;
  let firstDate: string | null = null;
  let lastDate: string | null = null;
  const byStatus: Record<OpStatus, SnapshotPlanTx[]> = {
    realized: [],
    skipped: [],
    overdue: [],
    upcoming: [],
  };

  for (const tx of txs) {
    const amount = Math.max(
      0,
      tx.amount_base_minor != null ? tx.amount_base_minor : tx.amount_minor || 0
    );
    const status = classifyOp(tx, asOfDateKey);
    const dateKey = (tx.date || "").slice(0, 10) || null;
    if (dateKey) {
      if (!firstDate || dateKey < firstDate) firstDate = dateKey;
      if (!lastDate || dateKey > lastDate) lastDate = dateKey;
    }
    plannedAmount += amount;
    byStatus[status].push(tx);
    if (status === "realized") {
      realizedAmount += amount;
      realizedCount += 1;
    } else if (status === "skipped") {
      skippedAmount += amount;
      skippedCount += 1;
    } else if (status === "overdue") {
      overdueAmount += amount;
      overdueCount += 1;
    } else {
      upcomingAmount += amount;
      upcomingCount += 1;
    }
  }

  return {
    metrics: {
      total_count: txs.length,
      realized_count: realizedCount,
      skipped_count: skippedCount,
      overdue_count: overdueCount,
      upcoming_count: upcomingCount,
      planned_amount_minor: plannedAmount,
      realized_amount_minor: realizedAmount,
      skipped_amount_minor: skippedAmount,
      overdue_amount_minor: overdueAmount,
      upcoming_amount_minor: upcomingAmount,
      due_amount_minor: realizedAmount + overdueAmount,
    },
    byStatus,
    firstDate,
    lastDate,
  };
}

export function PlanSnapshotPlanCard({
  plan,
  transactions,
  asOfDateKey,
  categoryLookup,
  apiBase,
  onOpenPlan,
  onOpenTransaction,
  txHighlights,
  highlight = null,
  highlightNotes = null,
}: {
  plan: SnapshotPlanInfo;
  transactions: SnapshotPlanTx[];
  asOfDateKey: string;
  categoryLookup: CategoryLookup;
  apiBase: string;
  onOpenPlan?: (plan: SnapshotPlanInfo) => void;
  onOpenTransaction?: (tx: SnapshotPlanTx) => void;
  /** Подсветка операций при сравнении срезов. */
  txHighlights?: Record<number, PlanSnapshotTxHighlight>;
  /** Подсветка всей карточки плана при сравнении срезов. */
  highlight?: PlanSnapshotTxHighlight | null;
  /** Краткие строки сводки изменений (сравнение срезов). */
  highlightNotes?: string[] | null;
}) {
  const [expanded, setExpanded] = useState<PlanMetricFilter | null>(null);
  const { baseCurrency } = useBaseCurrency();
  const isIncome = plan.direction === "INCOME";
  const headerBg = isIncome ? TX_HEADER_INCOME_BG : TX_HEADER_EXPENSE_BG;
  const currency = baseCurrency;
  const canOpenPlan = Boolean(onOpenPlan) && plan.id > 0;

  const { metrics, byStatus, firstDate, lastDate } = useMemo(
    () => buildMetrics(transactions, asOfDateKey),
    [transactions, asOfDateKey]
  );

  const periodLabel = formatPlanDateRange(firstDate, lastDate);

  const opsForFilter = (filter: PlanMetricFilter): SnapshotPlanTx[] => {
    if (filter === "total") return transactions;
    return byStatus[filter] ?? [];
  };

  const toggle = (filter: PlanMetricFilter) => {
    setExpanded((prev) => (prev === filter ? null : filter));
  };

  return (
    <article
      className={cn(
        "flex w-full flex-col overflow-hidden rounded-[10px] text-left",
        highlight === "added" && "ring-2 ring-[rgba(52,211,153,0.55)]",
        highlight === "removed" && "ring-2 ring-[rgba(251,76,79,0.55)] opacity-75",
        highlight === "changed" && "ring-2 ring-[rgba(255,141,40,0.55)]"
      )}
    >
      <div
        role={canOpenPlan ? "button" : undefined}
        tabIndex={canOpenPlan ? 0 : undefined}
        onClick={canOpenPlan ? () => onOpenPlan?.(plan) : undefined}
        onKeyDown={
          canOpenPlan
            ? (event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onOpenPlan?.(plan);
                }
              }
            : undefined
        }
        className={cn(
          "flex items-center gap-3 px-4 py-3",
          canOpenPlan && "cursor-pointer active:opacity-90"
        )}
        style={{ backgroundColor: headerBg }}
      >
        <PlanVisualIcon size={36} />
        <div className="min-w-0 flex-1">
          {periodLabel ? (
            <p
              className="truncate text-[11px] font-normal leading-4"
              style={{ color: MUTED }}
            >
              {periodLabel}
            </p>
          ) : null}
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
        {highlight ? <PlanSnapshotDiffStatusChip status={highlight} /> : null}
      </div>

      <div
        className="flex flex-col gap-3 px-4 py-3"
        style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
      >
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
        <PlanMetricsList
          plan={metrics}
          currency={currency}
          expandedFilter={expanded}
          onMetricClick={toggle}
          renderExpanded={(filter) => {
            const items = opsForFilter(filter);
            if (items.length === 0) {
              return (
                <p className="px-2 py-1 text-sm leading-5" style={{ color: MUTED }}>
                  Нет операций.
                </p>
              );
            }
            return (
              <div className="flex flex-col">
                {items.map((tx) => {
                  const path = tx.category_id
                    ? categoryLookup.idToPath.get(tx.category_id) ?? []
                    : [];
                  const leaf = path.filter(Boolean).at(-1) ?? "Без категории";
                  const dateLabel = tx.date
                    ? formatGoalDateDayMonth(tx.date.slice(0, 10))
                    : "—";
                  const status = classifyOp(tx, asOfDateKey);
                  const canOpenTx = Boolean(onOpenTransaction) && tx.id > 0;
                  const highlight = txHighlights?.[tx.id];
                  const highlightStyle = highlight
                    ? DIFF_STATUS_STYLE[highlight]
                    : null;
                  return (
                    <div
                      key={tx.id}
                      role={canOpenTx ? "button" : undefined}
                      tabIndex={canOpenTx ? 0 : undefined}
                      onClick={
                        canOpenTx
                          ? (event) => {
                              event.stopPropagation();
                              onOpenTransaction?.(tx);
                            }
                          : undefined
                      }
                      onKeyDown={
                        canOpenTx
                          ? (event) => {
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                event.stopPropagation();
                                onOpenTransaction?.(tx);
                              }
                            }
                          : undefined
                      }
                      className={cn(
                        "flex w-full items-center justify-between gap-3 rounded-md px-2 py-2",
                        canOpenTx && "cursor-pointer active:bg-white/5",
                        highlight === "removed" && "opacity-70"
                      )}
                      style={
                        highlightStyle
                          ? { backgroundColor: highlightStyle.bg }
                          : undefined
                      }
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        {tx.category_id != null ? (
                          <CategoryIconImage
                            categoryId={tx.category_id}
                            categoryLookup={categoryLookup}
                            apiBase={apiBase}
                            size={28}
                            className="size-7 shrink-0 rounded-[6px] object-contain"
                            fallbackIconColor={ACTIVE_TEXT_DARK}
                          />
                        ) : null}
                        <div className="min-w-0">
                          <p
                            className="truncate text-sm font-normal leading-4"
                            style={{ color: ACTIVE_TEXT_DARK }}
                          >
                            {dateLabel}
                            {status === "skipped" ? (
                              <span className="ml-2" style={{ color: MUTED }}>
                                Не состоялся
                              </span>
                            ) : null}
                          </p>
                          <p
                            className="truncate text-xs leading-4"
                            style={{ color: PLACEHOLDER_COLOR_DARK }}
                          >
                            <span className="inline-flex min-w-0 items-center gap-1.5">
                              <span className="truncate">{leaf}</span>
                              {highlight ? (
                                <PlanSnapshotDiffStatusChip status={highlight} />
                              ) : null}
                            </span>
                          </p>
                        </div>
                      </div>
                      <span className="flex shrink-0 flex-col items-end gap-0.5">
                        <span className="flex items-center gap-1.5">
                          <span
                            className="text-sm font-medium tabular-nums leading-4"
                            style={{
                              color:
                                highlightStyle?.color ??
                                (status === "realized"
                                  ? GREEN_TRANSACTION
                                  : status === "overdue"
                                    ? RED
                                    : ACTIVE_TEXT_DARK),
                            }}
                          >
                            {formatAmount(tx.amount_minor)}
                          </span>
                          <CurrencyChip
                            code={tx.currency || "RUB"}
                            className="shrink-0"
                          />
                        </span>
                        {tx.amount_base_minor != null &&
                        (tx.currency || "RUB").toUpperCase() !==
                          baseCurrency.toUpperCase() ? (
                          <span className="flex items-center gap-1.5 text-[11px] tabular-nums" style={{ color: MUTED }}>
                            <span>{formatAmount(tx.amount_base_minor)}</span>
                            <CurrencyChip code={baseCurrency} className="shrink-0" />
                          </span>
                        ) : null}
                      </span>
                    </div>
                  );
                })}
              </div>
            );
          }}
        />
      </div>
    </article>
  );
}
