"use client";

import { buildCounterpartyDisplayName } from "@/lib/counterparty-utils";
import { formatTransactionTimeLabel, todayDateKey, transactionDateKey } from "@/lib/timezone";
import {
  isOpenPlannedTransaction,
  resolveOpenPlanForecastPeriodKey,
} from "@/lib/forecast-plan";
import {
  CASHFLOW_LAYER_FILTER_OPTIONS,
  buildBudgetGapsByLabel,
  rangesExactlyMatch,
  type BudgetLayerInput,
} from "@/lib/dashboard-layers";
import {
  buildCashflowTransactionsHref,
  type CashflowPresetBucket,
} from "@/lib/cashflow-buckets";
import {
  budgetMatchesExactPeriod,
  getCurrentBudgetRange,
  type CurrentBudgetGapEntry,
} from "@/lib/report-budget-layers";
import {
  WidgetFilterDialog,
  type WidgetFilterOption,
} from "@/components/widget-filter-dialog";

import React, {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Image from "next/image";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";

import {
  API_BASE,
  fetchBudgetProgress,
  fetchBudgets,
  fetchCategories,
  fetchCounterparties,
  fetchFxRates,
  fetchItems,
  fetchTransactionsPage,
  BudgetOut,
  BudgetProgress,
  FxRateOut,
  ItemOut,
  TransactionOut,
} from "@/lib/api";
import {
  convertMinorBetweenCurrencies,
  getCurrencyRateForDate,
} from "@/lib/currency";
import { useBaseCurrency } from "@/components/base-currency-context";
import { CurrencyChip } from "@/components/currency-chip";
import { useAccountingStart } from "@/components/accounting-start-context";
import { FilterSectionTitle } from "@/components/filter-section-title";
import { MobileCardPress } from "@/components/mobile-card-press";
import { MobileFilterChips } from "@/components/mobile-filter-chips";
import { MobileAssetSearchOption } from "@/components/mobile-search-option-card";
import { PopularFilterChips } from "@/components/popular-filter-chips";
import { PeriodRangeSheet } from "@/components/period-range-sheet";
import { SimpleMobileFilterBar } from "@/components/simple-mobile-filter-bar";
import { useSidebar } from "@/components/ui/sidebar-context";
import { useToast } from "@/components/ui/toast";
import { FILTER_CHIP_ICON_SRC, QuickFilterChip } from "@/components/quick-filter-chip";
import {
  REPORT_TABLE_HEADER_BG,
  ReportChartLegend,
  ReportChartReadout,
  ReportEmptyState,
  ReportFilterChipIcon,
  ReportFilterPortal,
  ReportPage,
  ReportPanel,
  ReportPeriodChip,
  formatReportPeriodChipLabel,
  formatReportPeriodShort,
  useOpenReportFilters,
} from "@/components/reports/report-ui";
import {
  buildCategoryDescendants,
  buildCategoryLookup,
  CategoryNode,
  makeCategoryPathKey,
} from "@/lib/categories";
import {
  ACCENT,
  ACCENT2,
  ACCENT_FILL_LIGHT,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  BACKGROUND_DT,
  GREEN,
  GREEN_FILL,
  PLACEHOLDER_COLOR_DARK,
  RED,
  RED_FILL,
  TX_HEADER_EXPENSE_BG,
  TX_HEADER_INCOME_BG,
} from "@/lib/colors";
import {
  INCOME_SECTION_GRADIENT,
  LIABILITY_SECTION_GRADIENT,
} from "@/lib/gradients";
import { CHIP_SHELL_CLASS } from "@/components/selection-chip";
import { formatChangePercent } from "@/components/net-worth-dynamics-chip";
import { Skeleton } from "@/components/ui/skeleton";
import {
  formatWeekPeriodAsDateRange,
  getForecastPresetEnd,
  getHistoryPresetStart,
  getPeriodKey,
  getPeriodMonthYear,
  listPeriodsInRange,
  parseDateKey,
  type ForecastPresetKey,
  type HistoryPresetKey,
  ReportPeriodGranularity,
  toDateKey,
} from "@/lib/report-period-utils";
import { ArrowRight, ChevronDown, ChevronRight, MessageSquare } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CategoryIconImage } from "@/components/category-icon-image";
import { IconButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";
import { formatAmount, getEffectiveItemKind, getItemPrimaryValueCents } from "@/lib/item-utils";
import { getItemTypeLabel } from "@/lib/item-types";
import { useSortedItemsByTransactionCount } from "@/hooks/use-item-transaction-counts";
import { buildCounterpartyTransactionCounts, getCounterpartyImageUrlCandidates } from "@/lib/counterparty-utils";
import { AssetItemIcon } from "@/components/asset-item-icon";
import { CounterpartyIconImage } from "@/components/counterparty-icon-image";

const SHORT_MONTH_NAMES_RU = [
  "янв",
  "фев",
  "мар",
  "апр",
  "май",
  "июн",
  "июл",
  "авг",
  "сен",
  "окт",
  "ноя",
  "дек",
] as const;

function formatDateLabel(dateKey: string) {
  const [y, m, d] = dateKey.split("-");
  return `${d}.${m}.${y}`;
}

function formatFullDateValue(date: Date) {
  return date
    .toLocaleDateString("ru-RU", {
      day: "numeric",
      month: "long",
      year: "numeric",
    })
    .replace(/\s*г\.?\s*$/i, "");
}

function parseIsoWeekPeriod(periodKey: string) {
  const match = periodKey.match(/^(\d{4})-W(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const week = Number(match[2]);
  const jan4 = new Date(year, 0, 4);
  const monday = new Date(
    year,
    0,
    4 - (jan4.getDay() || 7) + 1 + (week - 1) * 7
  );
  const sunday = new Date(
    monday.getFullYear(),
    monday.getMonth(),
    monday.getDate() + 6
  );
  return { monday, sunday };
}

function getPeriodDateRange(
  periodKey: string,
  granularity: ReportPeriodGranularity
): { startKey: string; endKey: string } | null {
  if (granularity === "day") {
    return { startKey: periodKey, endKey: periodKey };
  }
  if (granularity === "week") {
    const range = parseIsoWeekPeriod(periodKey);
    if (!range) return null;
    return {
      startKey: toDateKey(range.monday),
      endKey: toDateKey(range.sunday),
    };
  }
  if (granularity === "month") {
    const [yearStr, monthStr] = periodKey.split("-");
    const year = Number(yearStr);
    const month = Number(monthStr);
    if (!year || !month) return null;
    const lastDay = new Date(year, month, 0).getDate();
    return {
      startKey: `${yearStr}-${monthStr}-01`,
      endKey: `${yearStr}-${monthStr}-${String(lastDay).padStart(2, "0")}`,
    };
  }
  if (granularity === "year") {
    return { startKey: `${periodKey}-01-01`, endKey: `${periodKey}-12-31` };
  }
  return null;
}

/** Короткая подпись периода для оси графика: «3 дек», «дек», «янв 2027». */
function formatAxisPeriodLabel(
  periodKey: string,
  granularity: ReportPeriodGranularity
) {
  const currentYear = new Date().getFullYear();
  if (granularity === "day") {
    const date = parseDateKey(periodKey);
    if (Number.isNaN(date.getTime())) return periodKey;
    const base = `${date.getDate()} ${SHORT_MONTH_NAMES_RU[date.getMonth()] ?? ""}`;
    return date.getFullYear() === currentYear
      ? base
      : `${base} ${date.getFullYear()}`;
  }
  if (granularity === "week") {
    const range = parseIsoWeekPeriod(periodKey);
    if (!range) return periodKey;
    const { monday, sunday } = range;
    const sameMonth = monday.getMonth() === sunday.getMonth();
    const startLabel = `${monday.getDate()}${
      sameMonth ? "" : ` ${SHORT_MONTH_NAMES_RU[monday.getMonth()] ?? ""}`
    }`;
    const endShort = SHORT_MONTH_NAMES_RU[sunday.getMonth()] ?? "";
    let base = `${startLabel}–${sunday.getDate()} ${endShort}`;
    if (monday.getFullYear() !== sunday.getFullYear()) {
      base = `${monday.getDate()} ${SHORT_MONTH_NAMES_RU[monday.getMonth()] ?? ""} ${monday.getFullYear()}–${sunday.getDate()} ${endShort} ${sunday.getFullYear()}`;
    } else if (sunday.getFullYear() !== currentYear) {
      base = `${base} ${sunday.getFullYear()}`;
    }
    return base;
  }
  if (granularity === "month") {
    const [yearStr, monthStr] = periodKey.split("-");
    const year = Number(yearStr);
    const monthIndex = Number(monthStr) - 1;
    const base = SHORT_MONTH_NAMES_RU[monthIndex] ?? monthStr ?? periodKey;
    return year && year !== currentYear ? `${base} ${year}` : base;
  }
  return periodKey;
}

/** Полная подпись периода для плашки выбранной/текущей даты. */
function formatFullPeriodLabel(
  periodKey: string,
  granularity: ReportPeriodGranularity
) {
  if (granularity === "day") {
    const date = parseDateKey(periodKey);
    if (Number.isNaN(date.getTime())) return periodKey;
    return formatFullDateValue(date);
  }
  if (granularity === "week") {
    const range = parseIsoWeekPeriod(periodKey);
    if (!range) return periodKey;
    const { monday, sunday } = range;
    const sameYear = monday.getFullYear() === sunday.getFullYear();
    const sameMonth =
      sameYear && monday.getMonth() === sunday.getMonth();
    if (sameMonth) {
      const month = sunday.toLocaleDateString("ru-RU", { month: "long" });
      return `${monday.getDate()}–${sunday.getDate()} ${month} ${sunday.getFullYear()}`;
    }
    if (sameYear) {
      const startMonth = monday.toLocaleDateString("ru-RU", { month: "long" });
      const endMonth = sunday.toLocaleDateString("ru-RU", { month: "long" });
      return `${monday.getDate()} ${startMonth} – ${sunday.getDate()} ${endMonth} ${sunday.getFullYear()}`;
    }
    return `${formatFullDateValue(monday)} – ${formatFullDateValue(sunday)}`;
  }
  if (granularity === "month") {
    const [yearStr, monthStr] = periodKey.split("-");
    const date = new Date(Number(yearStr), Number(monthStr) - 1, 1);
    if (Number.isNaN(date.getTime())) return periodKey;
    const label = date
      .toLocaleDateString("ru-RU", {
        month: "long",
        year: "numeric",
      })
      .replace(/\s*г\.?\s*$/i, "");
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  return periodKey;
}

/** Форматирует дату транзакции: дата; время HH:mm — только если оно есть в transaction_date и не 00:00. */
function formatTxDateCell(transactionDate: string, txTimezone?: string | null) {
  const dateKey = toTxDateKey(transactionDate, txTimezone);
  const dateLabel = formatDateLabel(dateKey);
  const timeLabel = formatTransactionTimeLabel(transactionDate, txTimezone);
  if (!timeLabel) return dateLabel;
  return (
    <>
      {dateLabel}
      <br />
      <span className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK, fontWeight: 400 }}>{timeLabel}</span>
    </>
  );
}

type CategoryRow = {
  id: number;
  label: string;
  level: 1 | 2 | 3;
  l1Id: number;
  l2Id?: number;
  l3Id?: number;
};

type CategoryMatrix = {
  rows: CategoryRow[];
  monthKeys: string[];
  totals: Map<number, Record<string, number>>;
  hasMissingRates: boolean;
};

function toMonthKey(dateKey: string) {
  return dateKey.slice(0, 7);
}

function toTxDateKey(value: string, txTimezone?: string | null) {
  return transactionDateKey(value, txTimezone);
}

/** Ключ даты со сдвигом на N календарных дней. */
function shiftDateKey(dateKey: string, days: number): string {
  const date = parseDateKey(dateKey);
  if (Number.isNaN(date.getTime())) return "";
  date.setDate(date.getDate() + days);
  return toDateKey(date);
}

/** Слои сумм отчёта: те же тексты, что у фильтра виджета «Доходы и расходы». */
type ReportLayerKey = "fact" | "planned" | "overdue" | "budgets";
type ReportLayers = Record<ReportLayerKey, boolean>;

const DEFAULT_REPORT_LAYERS: ReportLayers = {
  fact: true,
  planned: true,
  overdue: true,
  budgets: true,
};

const REPORT_LAYER_FILTER_OPTIONS: WidgetFilterOption[] =
  CASHFLOW_LAYER_FILTER_OPTIONS;

function formatMonthLabel(monthKey: string) {
  const [year, month] = monthKey.split("-");
  const monthIndex = Number.parseInt(month, 10) - 1;
  const monthNames = [
    "Январь",
    "Февраль",
    "Март",
    "Апрель",
    "Май",
    "Июнь",
    "Июль",
    "Август",
    "Сентябрь",
    "Октябрь",
    "Ноябрь",
    "Декабрь",
  ];
  if (Number.isNaN(monthIndex) || monthIndex < 0 || monthIndex >= monthNames.length) {
    return `${month}.${year}`;
  }
  return `${monthNames[monthIndex]} ${year}`;
}

function formatRub(valueInCents: number) {
  return formatAmount(valueInCents);
}

function formatSignedValue(valueInCents: number, formatter: (v: number) => string) {
  const absValue = Math.abs(valueInCents);
  const formatted = formatter(absValue);
  return valueInCents < 0 ? `-${formatted}` : formatted;
}

function formatGrowthPercent(percent: number | null): string {
  if (percent == null || Number.isNaN(percent) || percent === 0) return "–";
  const formatted = new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(Math.abs(percent));
  return percent < 0 ? `-${formatted}%` : `+${formatted}%`;
}

function buildCategoryBreakdownByPeriod(
  txs: TransactionOut[],
  direction: "INCOME" | "EXPENSE",
  periodKeys: string[],
  granularity: ReportPeriodGranularity,
  itemsById: Map<number, ItemOut>,
  ratesByDate: Record<string, FxRateOut[]>,
  categoryById: Map<number, CategoryNode>,
  todayKey?: string,
  budgetGapEntries: CurrentBudgetGapEntry[] = [],
  baseCurrency = "RUB"
): { rows: CategoryRow[]; totals: Map<number, Record<string, number>> } {
  const filteredTxs = txs.filter(
    (tx) => tx.direction === direction && tx.is_split_parent !== true
  );
  const relevantBudgetEntries = budgetGapEntries.filter(
    (entry) =>
      entry.direction === direction &&
      periodKeys.includes(getPeriodKey(entry.endKey, granularity))
  );
  const rows = buildCategoryRows(
    filteredTxs,
    categoryById,
    relevantBudgetEntries.map((entry) => entry.categoryId)
  );
  const totals = new Map<number, Record<string, number>>();
  rows.forEach((row) => {
    totals.set(row.id, Object.fromEntries(periodKeys.map((pk) => [pk, 0])));
  });
  const resolveTrail = buildCategoryTrailResolver(categoryById);

  const addValue = (rowId: number, periodKey: string, value: number) => {
    const rowTotals = totals.get(rowId);
    if (!rowTotals) return;
    rowTotals[periodKey] = (rowTotals[periodKey] ?? 0) + value;
  };

  filteredTxs.forEach((tx) => {
    const categoryId = tx.category_id;
    if (!categoryId || !tx.transaction_date) return;
    const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
    // Открытый просроченный план относится к периоду, содержащему сегодня (FIN-242).
    const periodKey =
      todayKey && isOpenPlannedTransaction(tx)
        ? resolveOpenPlanForecastPeriodKey({
            planDateKey: dateKey,
            todayKey,
            granularity,
            chartPeriodKeys: periodKeys,
          })
        : getPeriodKey(dateKey, granularity);
    if (!periodKey || !periodKeys.includes(periodKey)) return;
    const trail = resolveTrail(categoryId);
    if (trail.length === 0) return;
    const [l1, l2, l3] = trail;
    if (!l1) return;
    const currencyCode = itemsById.get(tx.primary_item_id)?.currency_code ?? "RUB";
    const rubCents = getBaseEquivalentCents(
      tx,
      currencyCode,
      ratesByDate,
      baseCurrency
    );
    if (rubCents === null) return;
    const sign = direction === "EXPENSE" ? -1 : 1;
    const value = Math.abs(rubCents) * sign;
    addValue(l1.id, periodKey, value);
    if (l2) {
      addValue(l2.id, periodKey, value);
      if (l3) addValue(l3.id, periodKey, value);
    }
  });

  // Остатки бюджетов за период (слой «Бюджеты») — те же суммы, что в шапке плашки.
  const gapSign = direction === "EXPENSE" ? -1 : 1;
  relevantBudgetEntries.forEach((entry) => {
    const periodKey = getPeriodKey(entry.endKey, granularity);
    if (!periodKey || !periodKeys.includes(periodKey)) return;
    const trail = resolveTrail(entry.categoryId);
    if (trail.length === 0) return;
    const [l1, l2, l3] = trail;
    if (!l1) return;
    const value = Math.abs(entry.gapCents) * gapSign;
    addValue(l1.id, periodKey, value);
    if (l2) {
      addValue(l2.id, periodKey, value);
      if (l3) addValue(l3.id, periodKey, value);
    }
  });

  return { rows, totals };
}

function buildCategoryIndex(nodes: CategoryNode[]) {
  const map = new Map<number, CategoryNode>();
  const walk = (items: CategoryNode[]) => {
    items.forEach((item) => {
      map.set(item.id, item);
      if (item.children?.length) {
        walk(item.children);
      }
    });
  };
  walk(nodes);
  return map;
}

function buildCategoryTrailResolver(categoryById: Map<number, CategoryNode>) {
  const cache = new Map<number, CategoryNode[]>();
  return (categoryId: number) => {
    const cached = cache.get(categoryId);
    if (cached) return cached;
    const trail: CategoryNode[] = [];
    let current = categoryById.get(categoryId);
    while (current) {
      trail.push(current);
      const parentId = current.parent_id ?? null;
      if (!parentId) break;
      current = categoryById.get(parentId);
    }
    const result = trail.reverse();
    cache.set(categoryId, result);
    return result;
  };
}

function ReportCategoryTree({
  nodes,
  direction,
  categoryLookup,
  apiBase,
  totals,
  periodKeys,
  expandedIds,
  onToggle,
  linkPeriodRange,
  linkBucket,
}: {
  nodes: CategoryNode[];
  direction: "INCOME" | "EXPENSE";
  categoryLookup: ReturnType<typeof buildCategoryLookup>;
  apiBase: string;
  totals: Map<number, Record<string, number>>;
  periodKeys: string[];
  expandedIds: Set<number>;
  onToggle: (id: number) => void;
  linkPeriodRange: { startKey: string; endKey: string } | null;
  linkBucket: CashflowPresetBucket;
}) {
  const { baseCurrency } = useBaseCurrency();
  if (nodes.length === 0) return null;
  const amountColor = direction === "INCOME" ? GREEN : RED;
  const totalForNode = (node: CategoryNode) =>
    periodKeys.reduce(
      (sum, periodKey) =>
        sum + Math.abs(totals.get(node.id)?.[periodKey] ?? 0),
      0
    );
  const sortedNodes = [...nodes].sort(
    (a, b) => totalForNode(b) - totalForNode(a)
  );
  const formatCategoryValue = (value: number) =>
    direction === "EXPENSE" ? `−${formatRub(value)}` : formatRub(value);

  return (
    <div className="flex flex-col">
      {sortedNodes.map((node) => {
        const hasChildren = Boolean(node.children && node.children.length > 0);
        const isExpanded = expandedIds.has(node.id);
        const values = periodKeys.map((periodKey) =>
          Math.abs(totals.get(node.id)?.[periodKey] ?? 0)
        );
        const href = linkPeriodRange
          ? buildCashflowTransactionsHref({
              direction,
              bucket: linkBucket,
              periodStartKey: linkPeriodRange.startKey,
              periodEndKey: linkPeriodRange.endKey,
              categoryId: node.id,
            })
          : null;
        const rowContent = (
          <>
            <CategoryIconImage
              categoryId={node.id}
              categoryLookup={categoryLookup}
              apiBase={apiBase}
              size={28}
              className="size-7 shrink-0"
              fallbackIconColor={ACCENT}
            />
            <span className="min-w-0 flex-1 truncate text-base leading-5 text-white/60">
              {node.name}
            </span>
            <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-base font-medium leading-5 tabular-nums">
              <span className="inline-flex items-center gap-1.5" style={{ color: amountColor }}>
                {values.length === 2 ? (
                  <>
                    <span>{formatCategoryValue(values[0] ?? 0)}</span>
                    <ArrowRight
                      className="size-3 shrink-0 opacity-70"
                      strokeWidth={1.8}
                      aria-hidden
                    />
                    <span>{formatCategoryValue(values[1] ?? 0)}</span>
                  </>
                ) : (
                  <span>{formatCategoryValue(values[0] ?? 0)}</span>
                )}
              </span>
              <CurrencyChip code={baseCurrency} className="shrink-0" />
            </span>
          </>
        );
        return (
          <div key={node.id}>
            <div className="flex min-h-11 items-center gap-2">
              {hasChildren ? (
                <button
                  type="button"
                  data-card-press-ignore
                  aria-expanded={isExpanded}
                  aria-label={
                    isExpanded
                      ? "Свернуть подкатегории"
                      : "Развернуть подкатегории"
                  }
                  className="grid size-11 -mx-2 shrink-0 place-items-center rounded-[8px] active:scale-95 active:bg-white/5"
                  onClick={() => onToggle(node.id)}
                >
                  <Image
                    src="/images/navigation/expand.png"
                    alt=""
                    width={20}
                    height={20}
                    unoptimized
                    draggable={false}
                    className={cn(
                      "size-5 object-contain transition-transform",
                      isExpanded && "rotate-180"
                    )}
                  />
                </button>
              ) : (
                <span className="-mx-2 size-11 shrink-0" aria-hidden />
              )}
              {href ? (
                <Link
                  href={href}
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-[6px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7F5CFF] active:bg-white/5"
                >
                  {rowContent}
                </Link>
              ) : (
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  {rowContent}
                </div>
              )}
            </div>
            {hasChildren && isExpanded ? (
              <div className="pl-6">
                <ReportCategoryTree
                  nodes={node.children ?? []}
                  direction={direction}
                  categoryLookup={categoryLookup}
                  apiBase={apiBase}
                  totals={totals}
                  periodKeys={periodKeys}
                  expandedIds={expandedIds}
                  onToggle={onToggle}
                  linkPeriodRange={linkPeriodRange}
                  linkBucket={linkBucket}
                />
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function toCbrDate(value: string) {
  const parts = value.split("-");
  if (parts.length === 3) {
    const [year, month, day] = parts;
    if (year && month && day) return `${day}/${month}/${year}`;
  }
  return value;
}

function parseAmountFilter(value: string): number | null {
  const cleaned = value.trim().replace(/\s/g, "").replace(",", ".");
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  return Math.round(num * 100);
}

// Chart helpers (reused from assets-dynamics approach)
type ChartPoint = { x: number; y: number; value: number };

function buildLinePath(points: ChartPoint[]) {
  if (points.length === 0) return "";
  const path = [`M ${points[0].x} ${points[0].y}`];
  for (let i = 1; i < points.length; i += 1) {
    path.push(`L ${points[i].x} ${points[i].y}`);
  }
  return path.join(" ");
}

function buildAreaPath(points: ChartPoint[], baselineY: number) {
  const line = buildLinePath(points);
  if (!line) return "";
  return `${line} L ${points[points.length - 1].x} ${baselineY} L ${points[0].x} ${baselineY} Z`;
}

function niceStep(range: number, targetTicks: number) {
  const rough = range / targetTicks;
  const power = Math.pow(10, Math.floor(Math.log10(rough)));
  const fraction = rough / power;
  let niceFraction = 1;
  if (fraction <= 1) niceFraction = 1;
  else if (fraction <= 2) niceFraction = 2;
  else if (fraction <= 5) niceFraction = 5;
  else niceFraction = 10;
  return niceFraction * power;
}

function buildChartTicks(minValue: number, maxValue: number) {
  const safeRange = Math.max(maxValue - minValue, 1);
  const step = niceStep(safeRange, 5);
  const minTick = Math.floor(minValue / step) * step;
  const maxTick = Math.ceil(maxValue / step) * step;
  const ticks: number[] = [];
  for (let value = minTick; value <= maxTick + step / 2; value += step) {
    ticks.push(value);
  }
  return ticks;
}

function formatChartTick(value: number) {
  return new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function buildPeriodMarks(
  periodPoints: { periodKey: string; label: string }[],
  width: number,
  padding: { left: number; right: number }
) {
  if (periodPoints.length === 0) return [];
  const innerWidth = width - padding.left - padding.right;
  const targetLabels = Math.max(2, Math.min(7, Math.floor(innerWidth / 72)));
  const step = Math.max(1, Math.ceil(periodPoints.length / (targetLabels - 1)));
  const marks: { label: string; x: number; index: number }[] = [];
  for (let i = 0; i < periodPoints.length; i += step) {
    const p = periodPoints[i];
    if (!p) continue;
    const progress = periodPoints.length <= 1 ? 0 : i / (periodPoints.length - 1);
    marks.push({
      label: p.label,
      x: padding.left + innerWidth * progress,
      index: i,
    });
  }
  if (periodPoints.length > 0) {
    const last = periodPoints[periodPoints.length - 1];
    const lastProgress = 1;
    if (marks[marks.length - 1]?.index !== periodPoints.length - 1) {
      const lastX = padding.left + innerWidth;
      while (marks.length > 1 && lastX - marks[marks.length - 1].x < 76) {
        marks.pop();
      }
      marks.push({
        label: last?.label ?? "",
        x: lastX,
        index: periodPoints.length - 1,
      });
    }
  }
  return marks;
}

function buildCategoryRows(
  txs: TransactionOut[],
  categoryById: Map<number, CategoryNode>,
  extraCategoryIds: number[] = []
) {
  const tree = new Map<number, Map<number, Set<number>>>();
  const labels = new Map<number, string>();
  const resolveTrail = buildCategoryTrailResolver(categoryById);

  const registerCategory = (categoryId: number | null | undefined) => {
    if (!categoryId) return;
    const trail = resolveTrail(categoryId);
    if (trail.length === 0) return;
    const [l1, l2, l3] = trail;
    if (!l1) return;

    labels.set(l1.id, l1.name);
    if (!tree.has(l1.id)) tree.set(l1.id, new Map());
    const l2Map = tree.get(l1.id)!;

    if (l2) {
      labels.set(l2.id, l2.name);
      if (!l2Map.has(l2.id)) l2Map.set(l2.id, new Set());
      if (l3) {
        labels.set(l3.id, l3.name);
        l2Map.get(l2.id)?.add(l3.id);
      }
    }
  };

  txs.forEach((tx) => registerCategory(tx.category_id));
  extraCategoryIds.forEach((categoryId) => registerCategory(categoryId));

  const rows: CategoryRow[] = [];
  const l1Ids = Array.from(tree.keys()).sort((a, b) =>
    (labels.get(a) ?? "").localeCompare(labels.get(b) ?? "", "ru")
  );
  l1Ids.forEach((l1Id) => {
    rows.push({
      id: l1Id,
      label: labels.get(l1Id) ?? "",
      level: 1,
      l1Id,
    });

    const l2Map = tree.get(l1Id) ?? new Map<number, Set<number>>();
    const l2Ids = Array.from(l2Map.keys()).sort((a, b) =>
      (labels.get(a) ?? "").localeCompare(labels.get(b) ?? "", "ru")
    );
    l2Ids.forEach((l2Id) => {
      rows.push({
        id: l2Id,
        label: labels.get(l2Id) ?? "",
        level: 2,
        l1Id,
        l2Id,
      });

      const l3Set = l2Map.get(l2Id) ?? new Set<number>();
      const l3Ids = Array.from(l3Set).sort((a, b) =>
        (labels.get(a) ?? "").localeCompare(labels.get(b) ?? "", "ru")
      );
      l3Ids.forEach((l3Id) => {
        rows.push({
          id: l3Id,
          label: labels.get(l3Id) ?? "",
          level: 3,
          l1Id,
          l2Id,
          l3Id,
        });
      });
    });
  });

  return rows;
}

/** Возвращает эквивалент суммы транзакции в базовой валюте (минорные единицы). */
function getBaseEquivalentCents(
  tx: TransactionOut,
  currencyCode: string,
  ratesByDate: Record<string, FxRateOut[]>,
  baseCurrency = "RUB"
) {
  const code = (currencyCode || "RUB").toUpperCase();
  const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
  if (!dateKey) return null;
  if (code === baseCurrency) return tx.amount;
  return convertMinorBetweenCurrencies(
    tx.amount,
    code,
    baseCurrency,
    (entryCode) =>
      getCurrencyRateForDate(ratesByDate, dateKey, entryCode)
  );
}

function buildCategoryMatrix(
  txs: TransactionOut[],
  itemsById: Map<number, ItemOut>,
  ratesByDate: Record<string, FxRateOut[]>,
  categoryById: Map<number, CategoryNode>,
  monthKeysOverride?: string[],
  baseCurrency = "RUB"
): CategoryMatrix {
  const rows = buildCategoryRows(txs, categoryById);
  const totals = new Map<number, Record<string, number>>();
  rows.forEach((row) => totals.set(row.id, {}));

  const monthSet = new Set<string>();
  let hasMissingRates = false;
  const resolveTrail = buildCategoryTrailResolver(categoryById);

  const addValue = (rowId: number, monthKey: string, value: number) => {
    const rowTotals = totals.get(rowId);
    if (!rowTotals) return;
    rowTotals[monthKey] = (rowTotals[monthKey] ?? 0) + value;
  };

  txs.forEach((tx) => {
    const categoryId = tx.category_id;
    if (!categoryId) return;
    const trail = resolveTrail(categoryId);
    if (trail.length === 0) return;
    const [l1, l2, l3] = trail;
    if (!l1 || !tx.transaction_date) return;

    const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
    if (!dateKey) return;
    const monthKey = toMonthKey(dateKey);
    monthSet.add(monthKey);

    const currencyCode = itemsById.get(tx.primary_item_id)?.currency_code ?? "RUB";
    const rubCents = getBaseEquivalentCents(
      tx,
      currencyCode,
      ratesByDate,
      baseCurrency
    );
    if (rubCents === null) {
      hasMissingRates = true;
      return;
    }

    const sign = tx.direction === "EXPENSE" ? -1 : 1;
    const value = Math.abs(rubCents) * sign;
    addValue(l1.id, monthKey, value);
    if (l2) {
      addValue(l2.id, monthKey, value);
      if (l3) addValue(l3.id, monthKey, value);
    }
  });

  const monthKeys = monthKeysOverride ?? Array.from(monthSet).sort();
  return { rows, monthKeys, totals, hasMissingRates };
}

function buildSummaryTotals(
  rows: CategoryRow[],
  totals: Map<number, Record<string, number>>,
  monthKeys: string[]
) {
  const summary: Record<string, number> = {};
  monthKeys.forEach((monthKey) => {
    summary[monthKey] = 0;
  });

  rows
    .filter((row) => row.level === 1)
    .forEach((row) => {
      const rowTotals = totals.get(row.id) ?? {};
      monthKeys.forEach((monthKey) => {
        summary[monthKey] += rowTotals[monthKey] ?? 0;
      });
    });

  return summary;
}

function useCategoryExpansion(rows: CategoryRow[]) {
  const l1Keys = useMemo(
    () =>
      Array.from(new Set(rows.filter((row) => row.level === 1).map((row) => row.l1Id))),
    [rows]
  );
  const l2Keys = useMemo(
    () =>
      Array.from(
        new Set(
          rows
            .filter((row) => row.level === 2)
            .map((row) => `${row.l1Id}::${row.l2Id ?? 0}`)
        )
      ),
    [rows]
  );
  const l1HasChildren = useMemo(
    () => new Set(rows.filter((row) => row.level === 2).map((row) => row.l1Id)),
    [rows]
  );
  const l2HasChildren = useMemo(
    () =>
      new Set(
        rows
          .filter((row) => row.level === 3)
          .map((row) => `${row.l1Id}::${row.l2Id ?? 0}`)
      ),
    [rows]
  );

  const initializedRef = useRef(false);
  const [expandedL1, setExpandedL1] = useState<Set<number>>(() => new Set());
  const [expandedL2, setExpandedL2] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!initializedRef.current && l1Keys.length === 0 && l2Keys.length === 0) {
      return;
    }
    setExpandedL1((prev) => {
      const next = new Set(l1Keys.filter((key) => prev.has(key)));
      return next;
    });
    setExpandedL2((prev) => {
      const next = new Set(l2Keys.filter((key) => prev.has(key)));
      return next;
    });
    initializedRef.current = true;
  }, [l1Keys, l2Keys]);

  const toggleL1 = (key: number) => {
    setExpandedL1((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const toggleL2 = (key: string) => {
    setExpandedL2((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const isRowVisible = (row: CategoryRow) => {
    if (row.level === 1) return true;
    if (!expandedL1.has(row.l1Id)) return false;
    if (row.level === 2) return true;
    const key = `${row.l1Id}::${row.l2Id ?? 0}`;
    return expandedL2.has(key);
  };

  return {
    l1HasChildren,
    l2HasChildren,
    expandedL1,
    expandedL2,
    toggleL1,
    toggleL2,
    isRowVisible,
  };
}

function CategorySectionBody({
  sectionId,
  title,
  rows,
  totals,
  monthKeys,
  emptyLabel,
  accent,
  categoryLookup,
  apiBase,
}: {
  sectionId: string;
  title: string;
  rows: CategoryRow[];
  totals: Map<number, Record<string, number>>;
  monthKeys: string[];
  emptyLabel: string;
  accent: string;
  categoryLookup: ReturnType<typeof buildCategoryLookup>;
  apiBase: string;
}) {
  const {
    l1HasChildren,
    l2HasChildren,
    expandedL1,
    expandedL2,
    toggleL1,
    toggleL2,
    isRowVisible,
  } = useCategoryExpansion(rows);

  return (
    <>
      <TableRow>
        <TableCell
          colSpan={monthKeys.length + 1}
          className={cn("bg-slate-50 text-sm font-semibold", accent)}
        >
          {title}
        </TableCell>
      </TableRow>
      {rows.length === 0 ? (
        <TableRow>
          <TableCell
            colSpan={monthKeys.length + 1}
            className="text-sm text-muted-foreground"
          >
            {emptyLabel}
          </TableCell>
        </TableRow>
      ) : (
        rows.map((row) => {
          if (!isRowVisible(row)) return null;
          const rowTotals = totals.get(row.id) ?? {};
          const l2Key = `${row.l1Id}::${row.l2Id ?? 0}`;
          const hasChildren =
            row.level === 1
              ? l1HasChildren.has(row.l1Id)
              : row.level === 2
                ? l2HasChildren.has(l2Key)
                : false;
          const isExpanded =
            row.level === 1
              ? expandedL1.has(row.l1Id)
              : row.level === 2
                ? expandedL2.has(l2Key)
                : true;
          const indentClass = row.level === 1 ? "" : row.level === 2 ? "pl-4" : "pl-8";
          return (
            <TableRow key={`${sectionId}:${row.id}`}>
              <TableCell
                className={cn(
                  "whitespace-nowrap",
                  row.level === 1 && "font-semibold text-foreground",
                  row.level === 2 && "text-slate-800",
                  row.level === 3 && "text-sm text-slate-600"
                )}
              >
                <div className={cn("flex items-center gap-2", indentClass)}>
                  {hasChildren ? (
                    <IconButton
                      type="button"
                      onClick={() =>
                        row.level === 1 ? toggleL1(row.l1Id) : toggleL2(l2Key)
                      }
                      className="h-6 w-6 shrink-0"
                      aria-label={
                        isExpanded ? "Свернуть подкатегории" : "Развернуть подкатегории"
                      }
                    >
                      {isExpanded ? (
                        <ChevronDown className="h-4 w-4" />
                      ) : (
                        <ChevronRight className="h-4 w-4" />
                      )}
                    </IconButton>
                  ) : (
                    <span className="inline-flex h-6 w-6 shrink-0" aria-hidden="true" />
                  )}
                  <CategoryIconImage
                    categoryId={row.id}
                    categoryLookup={categoryLookup}
                    apiBase={apiBase}
                    size={16}
                    className="h-4 w-4 shrink-0 text-muted-foreground"
                    fallbackIconColor="currentColor"
                  />
                  <span>{row.label}</span>
                </div>
              </TableCell>
              {monthKeys.map((monthKey) => {
                const value = rowTotals[monthKey] ?? 0;
                return (
                  <TableCell
                    key={`${sectionId}:${row.id}-${monthKey}`}
                    className="text-right text-foreground"
                  >
                    {formatRub(value)}
                  </TableCell>
                );
              })}
            </TableRow>
          );
        })
      )}
    </>
  );
}

function CategoryTable({
  title,
  monthKeys,
  sections,
  emptyLabel,
  summaryLabel,
  summaryTotals,
  categoryLookup,
  apiBase,
}: {
  title: string;
  monthKeys: string[];
  sections: {
    id: string;
    title: string;
    rows: CategoryRow[];
    totals: Map<number, Record<string, number>>;
    emptyLabel: string;
    accent: string;
  }[];
  emptyLabel: string;
  summaryLabel?: string;
  summaryTotals?: Record<string, number>;
  categoryLookup: ReturnType<typeof buildCategoryLookup>;
  apiBase: string;
}) {
  const hasAnyRows = sections.some((section) => section.rows.length > 0);

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base text-slate-800">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {!hasAnyRows || monthKeys.length === 0 ? (
          <div className="text-sm text-muted-foreground">{emptyLabel}</div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="min-w-[220px]">Категория</TableHead>
                  {monthKeys.map((monthKey) => (
                    <TableHead key={monthKey} className="min-w-[120px] text-right">
                      {formatMonthLabel(monthKey)}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {sections.map((section) => (
                  <CategorySectionBody
                    key={section.id}
                    sectionId={section.id}
                    title={section.title}
                    rows={section.rows}
                    totals={section.totals}
                    monthKeys={monthKeys}
                    emptyLabel={section.emptyLabel}
                    accent={section.accent}
                    categoryLookup={categoryLookup}
                    apiBase={apiBase}
                  />
                ))}
              </TableBody>
              {summaryLabel && summaryTotals && (
                <TableFooter>
                  <TableRow>
                    <TableCell className="font-semibold text-foreground">
                      {summaryLabel}
                    </TableCell>
                    {monthKeys.map((monthKey) => (
                      <TableCell
                        key={`summary-${monthKey}`}
                        className="text-right font-semibold text-foreground"
                      >
                        {formatRub(summaryTotals[monthKey] ?? 0)}
                      </TableCell>
                    ))}
                  </TableRow>
                </TableFooter>
              )}
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function CategoryBreakdownTable({
  reportKind,
  clickedPeriodKeys,
  chartPeriodPoints,
  granularity,
  categoryBreakdownIncome,
  categoryBreakdownExpense,
  chartTxList,
  itemsById,
  counterparties,
  chartRatesByDate,
  categoryById,
  categoryLookup,
  categoryDescendantsMap,
  expandedCategoryId,
  setExpandedCategoryId,
  onClose,
  formatPeriodLabel,
  todayKey,
}: {
  reportKind: "BOTH" | "INCOME" | "EXPENSE";
  clickedPeriodKeys: string[];
  chartPeriodPoints: { periodKey: string; label: string }[];
  granularity: ReportPeriodGranularity;
  todayKey: string;
  categoryBreakdownIncome: { rows: CategoryRow[]; totals: Map<number, Record<string, number>> };
  categoryBreakdownExpense: { rows: CategoryRow[]; totals: Map<number, Record<string, number>> };
  chartTxList: TransactionOut[];
  itemsById: Map<number, ItemOut>;
  counterparties: Awaited<ReturnType<typeof fetchCounterparties>>;
  chartRatesByDate: Record<string, FxRateOut[]>;
  categoryById: Map<number, CategoryNode>;
  categoryLookup: ReturnType<typeof buildCategoryLookup>;
  categoryDescendantsMap: Map<number, Set<number>>;
  expandedCategoryId: number | null;
  setExpandedCategoryId: React.Dispatch<React.SetStateAction<number | null>>;
  onClose: () => void;
  formatPeriodLabel: (periodKey: string) => string;
}) {
  const { baseCurrency } = useBaseCurrency();
  const sections: { direction: "INCOME" | "EXPENSE"; label: string; rows: CategoryRow[]; totals: Map<number, Record<string, number>> }[] = [];
  if (reportKind === "BOTH" || reportKind === "INCOME") {
    if (categoryBreakdownIncome.rows.length > 0) {
      sections.push({ direction: "INCOME", label: "Доходы", rows: categoryBreakdownIncome.rows, totals: categoryBreakdownIncome.totals });
    }
  }
  if (reportKind === "BOTH" || reportKind === "EXPENSE") {
    if (categoryBreakdownExpense.rows.length > 0) {
      sections.push({ direction: "EXPENSE", label: "Расходы", rows: categoryBreakdownExpense.rows, totals: categoryBreakdownExpense.totals });
    }
  }
  const sumTxToRubCents = useCallback(
    (tx: TransactionOut) => {
      const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
      if (!dateKey) return 0;
      const code = itemsById.get(tx.primary_item_id)?.currency_code ?? "RUB";
      const converted = convertMinorBetweenCurrencies(
        tx.amount,
        code,
        baseCurrency,
        (entryCode) =>
          getCurrencyRateForDate(chartRatesByDate, dateKey, entryCode)
      );
      return converted == null ? 0 : Math.abs(converted);
    },
    [itemsById, chartRatesByDate, baseCurrency]
  );
  return (
    <>
      <div className="flex items-center justify-between py-2">
        <h3 className="text-base font-semibold" style={{ color: ACTIVE_TEXT_DARK }}>Категории по выбранным периодам</h3>
        <button type="button" onClick={onClose} className="text-sm rounded-md px-3 py-1.5 hover:bg-white/10 transition-colors" style={{ color: PLACEHOLDER_COLOR_DARK }}>Закрыть</button>
      </div>
      {sections.map((section) => (
        <CategoryBreakdownSection
          key={section.direction}
          section={section}
          clickedPeriodKeys={clickedPeriodKeys}
          chartPeriodPoints={chartPeriodPoints}
          todayKey={todayKey}
          formatPeriodLabel={formatPeriodLabel}
          chartTxList={chartTxList}
          granularity={granularity}
          itemsById={itemsById}
          counterparties={counterparties}
          categoryLookup={categoryLookup}
          categoryDescendantsMap={categoryDescendantsMap}
          sumTxToRubCents={sumTxToRubCents}
          expandedCategoryId={expandedCategoryId}
          setExpandedCategoryId={setExpandedCategoryId}
        />
      ))}
    </>
  );
}

function CategoryBreakdownSection({
  section,
  clickedPeriodKeys,
  chartPeriodPoints,
  todayKey,
  formatPeriodLabel,
  chartTxList,
  granularity,
  itemsById,
  counterparties,
  categoryLookup,
  categoryDescendantsMap,
  sumTxToRubCents,
  expandedCategoryId,
  setExpandedCategoryId,
}: {
  section: { direction: "INCOME" | "EXPENSE"; label: string; rows: CategoryRow[]; totals: Map<number, Record<string, number>> };
  clickedPeriodKeys: string[];
  chartPeriodPoints: { periodKey: string; label: string }[];
  todayKey: string;
  formatPeriodLabel: (pk: string) => string;
  chartTxList: TransactionOut[];
  granularity: ReportPeriodGranularity;
  itemsById: Map<number, ItemOut>;
  counterparties: Awaited<ReturnType<typeof fetchCounterparties>>;
  categoryLookup: ReturnType<typeof buildCategoryLookup>;
  categoryDescendantsMap: Map<number, Set<number>>;
  sumTxToRubCents: (tx: TransactionOut) => number;
  expandedCategoryId: number | null;
  setExpandedCategoryId: React.Dispatch<React.SetStateAction<number | null>>;
}) {
  const { direction, rows, totals } = section;
  const counterpartiesById = useMemo(() => new Map(counterparties.map((c) => [c.id, c])), [counterparties]);
  const itemCounterpartyName = useCallback(
    (itemId: number | null | undefined) => {
      if (!itemId) return "";
      const cpId = itemsById.get(itemId)?.counterparty_id;
      if (cpId == null) return "";
      return counterpartiesById.get(cpId)?.name ?? "";
    },
    [itemsById, counterpartiesById]
  );
  const { l1HasChildren, l2HasChildren, expandedL1, expandedL2, toggleL1, toggleL2, isRowVisible } = useCategoryExpansion(rows);
  const totalByPeriod = clickedPeriodKeys.map((pk) => rows.filter((r) => r.level === 1).reduce((s, r) => s + (totals.get(r.id)?.[pk] ?? 0), 0));
  const totalGrowthPercent = clickedPeriodKeys.length === 2 && totalByPeriod[0] !== 0
    ? direction === "EXPENSE" ? (Math.abs(totalByPeriod[1]) - Math.abs(totalByPeriod[0])) / Math.abs(totalByPeriod[0]) * 100
    : (totalByPeriod[1] - totalByPeriod[0]) / Math.abs(totalByPeriod[0]) * 100
    : null;
  const positiveIsGood = direction === "INCOME";
  const chartPeriodKeys = useMemo(
    () => chartPeriodPoints.map((p) => p.periodKey),
    [chartPeriodPoints]
  );
  const getTxsForCategory = useCallback(
    (categoryId: number) => {
      const ids = categoryDescendantsMap.get(categoryId);
      if (!ids) return [];
      const periodSet = new Set(clickedPeriodKeys);
      return chartTxList
        .filter((tx) => {
          if (tx.is_split_parent === true) return false;
          if (tx.direction !== direction) return false;
          const catId = tx.category_id;
          if (!catId || !ids.has(catId)) return false;
          const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
          const periodKey = isOpenPlannedTransaction(tx)
            ? resolveOpenPlanForecastPeriodKey({
                planDateKey: dateKey,
                todayKey,
                granularity,
                chartPeriodKeys,
              })
            : getPeriodKey(dateKey, granularity);
          return periodKey != null && periodSet.has(periodKey);
        })
        .map((tx) => ({ tx, rubCents: sumTxToRubCents(tx) * (direction === "EXPENSE" ? -1 : 1) }))
        .sort((a, b) =>
          toTxDateKey(a.tx.transaction_date, a.tx.timezone).localeCompare(
            toTxDateKey(b.tx.transaction_date, b.tx.timezone)
          )
        );
    },
    [chartTxList, clickedPeriodKeys, direction, granularity, categoryDescendantsMap, sumTxToRubCents, todayKey, chartPeriodKeys]
  );
  return (
    <div className="relative rounded-lg overflow-hidden border-0 outline-none mb-4" style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}>
      <div className="px-0">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr style={{ color: PLACEHOLDER_COLOR_DARK, backgroundColor: REPORT_TABLE_HEADER_BG }}>
                <th className="pl-8 pr-6 py-3 text-sm font-medium">Категория</th>
                {clickedPeriodKeys.map((_, i) => (
                  <Fragment key={clickedPeriodKeys[i]}>
                    {i === 1 && clickedPeriodKeys.length === 2 && <th className="px-3 py-3 text-sm font-medium text-center w-20">Прирост</th>}
                    <th className={`px-6 py-3 text-sm font-medium text-center ${i === clickedPeriodKeys.length - 1 ? "pr-8" : ""}`}>{formatPeriodLabel(clickedPeriodKeys[i] ?? "")}</th>
                  </Fragment>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                if (!isRowVisible(row)) return null;
                const rowTotals = totals.get(row.id) ?? {};
                const valuesByPeriod = clickedPeriodKeys.map((pk) => rowTotals[pk] ?? 0);
                const growthPercent = clickedPeriodKeys.length === 2 && valuesByPeriod[0] !== 0
                  ? direction === "EXPENSE" ? (Math.abs(valuesByPeriod[1] ?? 0) - Math.abs(valuesByPeriod[0] ?? 0)) / Math.abs(valuesByPeriod[0]) * 100
                  : ((valuesByPeriod[1] ?? 0) - (valuesByPeriod[0] ?? 0)) / Math.abs(valuesByPeriod[0]) * 100
                  : null;
                const growthColor = growthPercent != null && growthPercent !== 0 ? (growthPercent >= 0 === positiveIsGood ? GREEN : RED) : undefined;
                const l2Key = `${row.l1Id}::${row.l2Id ?? 0}`;
                const hasChildren = row.level === 1 ? l1HasChildren.has(row.l1Id) : row.level === 2 ? l2HasChildren.has(l2Key) : false;
                const isExpanded = row.level === 1 ? expandedL1.has(row.l1Id) : row.level === 2 ? expandedL2.has(l2Key) : true;
                const indentClass = row.level === 1 ? "" : row.level === 2 ? "pl-4" : "pl-8";
                const isCategoryExpanded = expandedCategoryId === row.id;
                const txsForCategory = isCategoryExpanded ? getTxsForCategory(row.id) : [];
                return (
                  <Fragment key={row.id}>
                    <tr
                      role="button"
                      tabIndex={0}
                      onClick={(e) => { const target = e.target as HTMLElement; if (target.closest("button")) return; setExpandedCategoryId((id) => (id === row.id ? null : row.id)); }}
                      onKeyDown={(e) => e.key === "Enter" && setExpandedCategoryId((id) => (id === row.id ? null : row.id))}
                      className="border-t border-white/10 transition-colors hover:bg-white/[0.06] cursor-pointer"
                    >
                      <td className="pl-8 pr-6 py-3 text-sm">
                        <div className={cn("flex items-center gap-2 flex-wrap", indentClass)}>
                          {hasChildren ? (
                            <IconButton
                              type="button"
                              onClick={(e) => { e.stopPropagation(); row.level === 1 ? toggleL1(row.l1Id) : toggleL2(l2Key); }}
                              className="h-6 w-6 shrink-0"
                              aria-label={isExpanded ? "Свернуть" : "Развернуть"}
                            >
                              {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                            </IconButton>
                          ) : <span className="w-6 shrink-0" aria-hidden="true" />}
                          <CategoryIconImage categoryId={row.id} categoryLookup={categoryLookup} apiBase={API_BASE} size={20} className="h-5 w-5 rounded-sm" />
                          <span style={{ color: ACTIVE_TEXT_DARK }}>{row.label}</span>
                        </div>
                      </td>
                      {clickedPeriodKeys.map((pk, dateIdx) => (
                        <Fragment key={pk}>
                          {dateIdx === 1 && clickedPeriodKeys.length === 2 && (
                            <td className="px-3 py-3 text-center tabular-nums text-sm" style={growthColor ? { color: growthColor } : undefined}>{growthPercent != null ? formatGrowthPercent(growthPercent) : "–"}</td>
                          )}
                          <td className={`px-4 py-3 text-right tabular-nums text-sm ${dateIdx === clickedPeriodKeys.length - 1 ? "pr-8" : ""}`}>
                            <span style={{ color: direction === "EXPENSE" ? RED : GREEN }}>
                              {direction === "EXPENSE" ? `−${formatRub(Math.abs(valuesByPeriod[dateIdx] ?? 0))}` : formatRub(valuesByPeriod[dateIdx] ?? 0)}
                            </span>
                          </td>
                        </Fragment>
                      ))}
                    </tr>
                    {isCategoryExpanded && txsForCategory.length > 0 && (
                      <tr style={{ backgroundColor: BACKGROUND_DT }}>
                        <td colSpan={1 + clickedPeriodKeys.length + (clickedPeriodKeys.length === 2 ? 1 : 0)} className="py-3 pl-8 pr-8 align-top w-full" style={{ borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
                          <table className="w-full text-left border-collapse text-sm" style={{ color: ACTIVE_TEXT_DARK, width: "100%" }}>
                            <tbody>
                              {txsForCategory.map(({ tx, rubCents }, txIdx) => {
                                const item = tx.primary_item_id != null ? itemsById.get(tx.primary_item_id) : undefined;
                                const itemCounterparty = item?.counterparty_id != null ? counterpartiesById.get(item.counterparty_id) : undefined;
                                const txCounterparty = tx.counterparty_id != null ? counterpartiesById.get(tx.counterparty_id) : undefined;
                                const amountColor = direction === "EXPENSE" ? RED : GREEN;
                                const isLastTx = txIdx === txsForCategory.length - 1;
                                return (
                                  <tr key={tx.id} style={isLastTx ? undefined : { borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
                                    <td className="py-1.5 pr-4 align-middle" style={{ color: ACTIVE_TEXT_DARK }}>{formatTxDateCell(tx.transaction_date, tx.timezone)}</td>
                                    <td className="py-1.5 pr-4 align-middle">
                                      {item ? (
                                        <div className="flex items-center gap-2">
                                          <div className="h-5 w-5 shrink-0 rounded-sm overflow-hidden flex items-center justify-center">
                                            <AssetItemIcon
                                              item={item}
                                              counterparty={itemCounterparty ?? null}
                                              apiBase={API_BASE}
                                              size={18}
                                              className="h-4 w-4 rounded-sm object-contain"
                                              fallbackIconColor={ACTIVE_TEXT_DARK}
                                              alt={itemCounterpartyName(item.id) || item.name || ""}
                                            />
                                          </div>
                                          <span style={{ color: ACTIVE_TEXT_DARK }}>{item.name || "–"}</span>
                                        </div>
                                      ) : <span style={{ color: PLACEHOLDER_COLOR_DARK }}>–</span>}
                                    </td>
                                    <td className="py-1.5 pr-4 align-middle">
                                      {txCounterparty ? (
                                        <div className="flex items-center gap-2">
                                          <div className="h-5 w-5 shrink-0 rounded-sm overflow-hidden flex items-center justify-center">
                                            <CounterpartyIconImage
                                              counterparty={txCounterparty}
                                              apiBase={API_BASE}
                                              size={18}
                                              className="h-4 w-4 rounded-sm object-contain"
                                              fallbackIconColor={ACTIVE_TEXT_DARK}
                                              alt={txCounterparty.name}
                                            />
                                          </div>
                                          <span style={{ color: ACTIVE_TEXT_DARK }}>{txCounterparty.name}</span>
                                        </div>
                                      ) : <span style={{ color: PLACEHOLDER_COLOR_DARK }}>–</span>}
                                    </td>
                                    <td className="py-1.5 pr-4 align-middle">
                                      {tx.comment?.trim() ? (
                                        <div className="flex items-center gap-1.5" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                                          <MessageSquare className="h-3.5 w-3.5 shrink-0" style={{ color: PLACEHOLDER_COLOR_DARK }} />
                                          <span className="text-sm">{tx.comment.trim()}</span>
                                        </div>
                                      ) : <span style={{ color: PLACEHOLDER_COLOR_DARK }}>–</span>}
                                    </td>
                                    <td className="py-1.5 pr-4 align-middle tabular-nums text-right" style={{ color: amountColor }}>{formatSignedValue(rubCents, formatRub)}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              <tr className="border-t border-white/10 font-medium" style={{ backgroundColor: BACKGROUND_DT }}>
                <td className="pl-8 pr-6 py-3 text-sm" style={{ color: ACTIVE_TEXT_DARK }}>Итого</td>
                {clickedPeriodKeys.map((_, dateIdx) => {
                  const total = totalByPeriod[dateIdx] ?? 0;
                  const totalGrowthColor = clickedPeriodKeys.length === 2 && dateIdx === 1 && totalGrowthPercent != null && totalGrowthPercent !== 0 ? (totalGrowthPercent >= 0) === positiveIsGood ? GREEN : RED : undefined;
                  return (
                    <Fragment key={clickedPeriodKeys[dateIdx]}>
                      {dateIdx === 1 && clickedPeriodKeys.length === 2 && <td className="px-3 py-3 text-center tabular-nums text-sm" style={totalGrowthColor ? { color: totalGrowthColor } : undefined}>{totalGrowthPercent != null ? formatGrowthPercent(totalGrowthPercent) : "–"}</td>}
                      <td className={`px-4 py-3 text-right tabular-nums text-sm ${dateIdx === clickedPeriodKeys.length - 1 ? "pr-8" : ""}`} style={{ color: direction === "EXPENSE" ? RED : GREEN }}>{direction === "EXPENSE" ? `−${formatRub(Math.abs(total))}` : formatRub(total)}</td>
                    </Fragment>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

const EMPTY_NUMBER_ARRAY: number[] = [];
const CATEGORY_PLACEHOLDER = "-";

type CategoryPathOption = { l1: string; l2: string; l3: string };

export default function IncomeExpenseDynamicsPage() {
  const toast = useToast();
  const { data: session } = useSession();
  const { openFilters } = useSidebar();
  const openFiltersPanel = useOpenReportFilters();
  const { accountingStartDate } = useAccountingStart();
  // «Сегодня» — по выбранному поясу отображения (сутки 00:00–24:00).
  const todayKey = todayDateKey();

  const [items, setItems] = useState<ItemOut[]>([]);
  const [counterparties, setCounterparties] = useState<Awaited<ReturnType<typeof fetchCounterparties>>>([]);
  const [categoryNodes, setCategoryNodes] = useState<CategoryNode[]>([]);
  const [budgets, setBudgets] = useState<BudgetOut[]>([]);
  const [budgetProgress, setBudgetProgress] = useState<BudgetProgress[]>([]);
  const [loading, setLoading] = useState(false);
  const [chartDataLoading, setChartDataLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [periodSheetOpen, setPeriodSheetOpen] = useState(false);

  // Chart report settings
  const [reportKind, setReportKind] = useState<"BOTH" | "INCOME" | "EXPENSE">("BOTH");
  const [historyPreset, setHistoryPreset] = useState<HistoryPresetKey>("last_month");
  const [forecastPreset, setForecastPreset] = useState<ForecastPresetKey>("next_month");
  const [rangeStart, setRangeStart] = useState("");
  const [rangeEnd, setRangeEnd] = useState("");
  const [granularity, setGranularity] = useState<ReportPeriodGranularity>("month");
  const [reportLayers, setReportLayers] = useState<ReportLayers>(DEFAULT_REPORT_LAYERS);
  const [layersFilterOpen, setLayersFilterOpen] = useState(false);
  /** Твёрдая линия — факт; пунктир — сумма выбранных слоёв (факт + планы + бюджеты). */
  const showFactSeries = reportLayers.fact;
  const showCombinedSeries =
    reportLayers.planned || reportLayers.overdue || reportLayers.budgets;
  const reportLayersSelectedKeys = useMemo(
    () =>
      new Set<string>(
        (Object.keys(DEFAULT_REPORT_LAYERS) as ReportLayerKey[]).filter(
          (key) => reportLayers[key]
        )
      ),
    [reportLayers]
  );
  const reportLayersFilterActive = useMemo(
    () =>
      (Object.keys(DEFAULT_REPORT_LAYERS) as ReportLayerKey[]).some(
        (key) => DEFAULT_REPORT_LAYERS[key] !== reportLayers[key]
      ),
    [reportLayers]
  );
  const toggleReportLayerKey = useCallback((key: string) => {
    if (
      key !== "fact" &&
      key !== "planned" &&
      key !== "overdue" &&
      key !== "budgets"
    ) {
      return;
    }
    setReportLayers((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      // Хотя бы один слой должен остаться выбранным.
      if (!next.fact && !next.planned && !next.overdue && !next.budgets) {
        return prev;
      }
      return next;
    });
  }, []);

  // Filters (same as Transactions)
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [amountFrom, setAmountFrom] = useState("");
  const [amountTo, setAmountTo] = useState("");
  const [selectedItemIds, setSelectedItemIds] = useState<Set<number>>(() => new Set());
  const [selectedRelatedItemIds, setSelectedRelatedItemIds] = useState<Set<number>>(() => new Set());
  const [selectedCategoryFilterKeys, setSelectedCategoryFilterKeys] = useState<Set<string>>(() => new Set());
  const [selectedCounterpartyIds, setSelectedCounterpartyIds] = useState<Set<number>>(() => new Set());
  const [commentFilter, setCommentFilter] = useState("");
  const [showConfirmed, setShowConfirmed] = useState(true);
  const [showUnconfirmed, setShowUnconfirmed] = useState(true);
  const [showActual, setShowActual] = useState(true);
  const [showPlanned, setShowPlanned] = useState(false);
  const [showPlannedRealized, setShowPlannedRealized] = useState(false);
  const [showPlannedUnrealized, setShowPlannedUnrealized] = useState(false);
  const [showActive, setShowActive] = useState(true);
  const [showDeleted, setShowDeleted] = useState(false);
  const [isCurrencyFilterOpen, setIsCurrencyFilterOpen] = useState(false);
  const [selectedCurrencyCodes, setSelectedCurrencyCodes] = useState<Set<string>>(() => new Set());
  const [planIdFilter, setPlanIdFilter] = useState<number | null>(null);
  const [planPresetFilter, setPlanPresetFilter] = useState<"total" | "realized" | "overdue" | "upcoming" | "deleted" | null>(null);
  const [planFilterResetKey, setPlanFilterResetKey] = useState(0);
  const [itemFilterResetKey, setItemFilterResetKey] = useState(0);
  const [chartTxList, setChartTxList] = useState<TransactionOut[]>([]);
  const [chartRatesByDate, setChartRatesByDate] = useState<Record<string, FxRateOut[]>>({});
  const [chartMissingRates, setChartMissingRates] = useState(false);
  const { baseCurrency } = useBaseCurrency();

  useEffect(() => {
    if (!chartMissingRates) return;
    toast.warning({
      title: "Часть операций не учтена",
      text: "Для части транзакций не удалось получить курс валюты на дату операции.",
    });
  }, [chartMissingRates, toast]);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [tooltipLeft, setTooltipLeft] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const chartRef = useRef<HTMLDivElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const [chartContainerReady, setChartContainerReady] = useState(false);
  const [chartSize, setChartSize] = useState({ width: 720, height: 280 });
  const setChartRef = useCallback((el: HTMLDivElement | null) => {
    chartRef.current = el;
    setChartContainerReady(!!el);
  }, []);
  const [clickedChartPeriodKeys, setClickedChartPeriodKeys] = useState<string[]>([]);
  const [expandedCategoryId, setExpandedCategoryId] = useState<number | null>(null);
  const [expandedPlates, setExpandedPlates] = useState<Set<"income" | "expense">>(
    () => new Set()
  );
  const [expandedCategoryIds, setExpandedCategoryIds] = useState<Set<number>>(
    () => new Set()
  );

  useEffect(() => {
    if (!session) return;
    let active = true;
    setLoading(true);
    setLoadFailed(false);

    Promise.all([
      fetchItems({ includeClosed: true, includeArchived: true }),
      fetchCategories(),
      fetchCounterparties().catch(() => []),
      fetchBudgets().catch(() => []),
      fetchBudgetProgress().catch(() => []),
    ])
      .then(([itemsData, categoryData, counterpartiesData, budgetsData, budgetProgressData]) => {
        if (!active) return;
        setItems(itemsData);
        setCategoryNodes(categoryData);
        setCounterparties(counterpartiesData);
        setBudgets(budgetsData);
        setBudgetProgress(budgetProgressData);
      })
      .catch((e: unknown) => {
        if (!active) return;
        setLoadFailed(true);
        toast.error({
          title: "Не удалось загрузить отчёт",
          text:
            e && typeof e === "object" && "message" in e
              ? String((e as { message: string }).message)
              : "Попробуйте обновить страницу.",
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [session, toast]);

  // Sync range dates when history/forecast presets change
  useEffect(() => {
    if (historyPreset !== "custom") {
      const start = getHistoryPresetStart(historyPreset, accountingStartDate ?? null);
      setRangeStart(start);
    }
  }, [historyPreset, accountingStartDate]);
  useEffect(() => {
    if (forecastPreset !== "custom") {
      setRangeEnd(getForecastPresetEnd(forecastPreset));
    }
  }, [forecastPreset]);

  const itemsById = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items]
  );
  const counterpartiesById = useMemo(
    () => new Map(counterparties.map((c) => [c.id, c])),
    [counterparties]
  );
  const getItemCounterparty = useCallback(
    (id: number | null | undefined) => {
      if (!id) return null;
      const cpId = itemsById.get(id)?.counterparty_id;
      if (!cpId) return null;
      return counterpartiesById.get(cpId) ?? null;
    },
    [itemsById, counterpartiesById]
  );
  const getCounterpartyForItemId = useCallback(
    (id: number) => getItemCounterparty(id) ?? null,
    [getItemCounterparty]
  );
  const itemBankLogoUrl = useCallback(
    (id: number | null | undefined) => {
      const cp = getItemCounterparty(id);
      if (!cp) return null;
      const candidates = getCounterpartyImageUrlCandidates(cp, API_BASE);
      return candidates[0] ?? null;
    },
    [getItemCounterparty]
  );
  const itemBankName = useCallback(
    (id: number | null | undefined) => {
      if (!id) return "";
      const cpId = itemsById.get(id)?.counterparty_id;
      if (!cpId) return "";
      const cp = counterpartiesById.get(cpId);
      if (!cp) return "";
      return buildCounterpartyDisplayName(cp);
    },
    [itemsById, counterpartiesById]
  );
  const getItemDisplayBalanceCents = useCallback(
    (item: ItemOut) => {
      if (item.type_code === "bank_card" && item.card_account_id) {
        const linked = itemsById.get(item.card_account_id);
        if (linked) return getItemPrimaryValueCents(linked);
      }
      return getItemPrimaryValueCents(item);
    },
    [itemsById]
  );
  const activeItems = useMemo(
    () => items.filter((item) => !item.archived_at && !item.closed_at),
    [items]
  );
  const {
    items: itemsForSelector,
    getCount: getFilterItemCount,
  } = useSortedItemsByTransactionCount(activeItems, Boolean(session));
  const categoryLookup = useMemo(
    () => buildCategoryLookup(categoryNodes),
    [categoryNodes]
  );
  const categoryDescendantsMap = useMemo(
    () => buildCategoryDescendants(categoryNodes),
    [categoryNodes]
  );
  const filterCategoryPaths = useMemo(() => {
    const paths: CategoryPathOption[] = [];
    const add = (l1: string, l2: string, l3: string) => {
      paths.push({ l1, l2, l3 });
    };
    // Пустые l2/l3 как плейсхолдер, чтобы ключи совпадали с CategorySelector (там l2/l3 = "")
    categoryNodes.forEach((l1) => {
      add(l1.name, "", "");
      (l1.children ?? []).forEach((l2) => {
        add(l1.name, l2.name, "");
        (l2.children ?? []).forEach((l3) => add(l1.name, l2.name, l3.name));
      });
    });
    return paths;
  }, [categoryNodes]);
  const categoryFilterPathByKey = useMemo(
    () =>
      new Map(
        filterCategoryPaths.map((opt) => [
          makeCategoryPathKey(opt.l1, opt.l2, opt.l3),
          opt,
        ])
      ),
    [filterCategoryPaths]
  );
  const categoryFilterOptions = useMemo(() => {
    const list: {
      key: string;
      id: number;
      l1: string;
      l2: string;
      l3: string;
      label: string;
      leafLabel: string;
    }[] = [];
    categoryLookup.idToPath.forEach((path, id) => {
      const l1 = path[0] ?? "";
      const l2 = path[1] ?? "";
      const l3 = path[2] ?? "";
      if (!l1) return;
      list.push({
        key: makeCategoryPathKey(l1, l2, l3),
        id,
        l1,
        l2,
        l3,
        label: [l1, l2, l3].filter(Boolean).join(" / "),
        leafLabel: l3 || l2 || l1,
      });
    });
    return list.sort((a, b) =>
      a.leafLabel.localeCompare(b.leafLabel, "ru", { sensitivity: "base" })
    );
  }, [categoryLookup]);
  const selectedCategoryFilterOptions = useMemo(() => {
    const options: CategoryPathOption[] = [];
    selectedCategoryFilterKeys.forEach((key) => {
      const opt = categoryFilterPathByKey.get(key);
      if (opt) options.push(opt);
    });
    return options;
  }, [selectedCategoryFilterKeys, categoryFilterPathByKey]);
  const reportKindFromSelectedCategories = useMemo((): "BOTH" | "INCOME" | "EXPENSE" | null => {
    if (selectedCategoryFilterOptions.length === 0) return null;
    const scopes: ("INCOME" | "EXPENSE" | "BOTH")[] = [];
    selectedCategoryFilterOptions.forEach((opt) => {
      const id = categoryLookup.pathToId.get(makeCategoryPathKey(opt.l1, opt.l2, opt.l3));
      if (id != null) {
        const scope = categoryLookup.idToScope.get(id);
        if (scope) scopes.push(scope);
      }
    });
    if (scopes.length === 0) return null;
    const onlyIncome = scopes.every((s) => s === "INCOME");
    const onlyExpense = scopes.every((s) => s === "EXPENSE");
    if (onlyIncome) return "INCOME";
    if (onlyExpense) return "EXPENSE";
    return "BOTH";
  }, [selectedCategoryFilterOptions, categoryLookup]);
  useEffect(() => {
    if (reportKindFromSelectedCategories != null) {
      setReportKind(reportKindFromSelectedCategories);
    }
  }, [reportKindFromSelectedCategories]);

  const categoryFilterIds = useMemo(() => {
    if (selectedCategoryFilterOptions.length === 0) return EMPTY_NUMBER_ARRAY;
    const matchedIds = new Set<number>();
    const isPlaceholder = (v: string) => v === "" || v === CATEGORY_PLACEHOLDER;
    categoryLookup.idToPath.forEach((path, id) => {
      const [l1 = "", l2 = "", l3 = ""] = path;
      const match = selectedCategoryFilterOptions.some((opt) => {
        if (opt.l1 !== l1) return false;
        if (!isPlaceholder(opt.l2) && opt.l2 !== l2) return false;
        if (!isPlaceholder(opt.l3) && opt.l3 !== l3) return false;
        return true;
      });
      if (match) matchedIds.add(id);
    });
    // Включаем выбранные категории и всех потомков; в API передаём все id (L1, L2, L3), т.к. транзакция может быть привязана к любому уровню
    const resultSet = new Set<number>();
    matchedIds.forEach((id) => {
      const descendants = categoryDescendantsMap.get(id);
      if (descendants) {
        descendants.forEach((descId) => resultSet.add(descId));
      } else {
        resultSet.add(id);
      }
    });
    return resultSet.size ? Array.from(resultSet) : EMPTY_NUMBER_ARRAY;
  }, [categoryLookup.idToPath, selectedCategoryFilterOptions, categoryDescendantsMap]);
  const currencyItemIds = useMemo(() => {
    if (selectedCurrencyCodes.size === 0) return EMPTY_NUMBER_ARRAY;
    return items
      .filter((item) => selectedCurrencyCodes.has(item.currency_code ?? ""))
      .map((item) => item.id);
  }, [items, selectedCurrencyCodes]);
  const { itemFilterIds, cardItemFilterIds } = useMemo(() => {
    if (selectedItemIds.size === 0) {
      return { itemFilterIds: EMPTY_NUMBER_ARRAY, cardItemFilterIds: EMPTY_NUMBER_ARRAY };
    }
    const itemIds: number[] = [];
    const cardIds: number[] = [];
    selectedItemIds.forEach((id) => {
      const item = itemsById.get(id);
      if (item?.type_code === "bank_card" && item.card_account_id) {
        cardIds.push(id);
      } else {
        itemIds.push(id);
      }
    });
    return { itemFilterIds: itemIds, cardItemFilterIds: cardIds };
  }, [itemsById, selectedItemIds]);
  const statusFilter = useMemo((): TransactionOut["status"][] => {
    const values: TransactionOut["status"][] = [];
    if (showActual || (showPlanned && showPlannedUnrealized)) {
      if (showConfirmed) values.push("CONFIRMED");
      if (showUnconfirmed) values.push("UNCONFIRMED");
    }
    if (showPlanned && showPlannedRealized) values.push("REALIZED");
    return values;
  }, [showActual, showConfirmed, showPlanned, showPlannedRealized, showPlannedUnrealized, showUnconfirmed]);
  /** Для графика запрашиваем типы по выбранным слоям: факт и/или открытые планы. */
  const chartTransactionTypeFilter = useMemo((): TransactionOut["transaction_type"][] => {
    const values: TransactionOut["transaction_type"][] = [];
    if (reportLayers.fact) values.push("ACTUAL");
    if (reportLayers.planned || reportLayers.overdue) values.push("PLANNED");
    return values;
  }, [reportLayers]);
  const counterpartyFilterIds = useMemo(
    () => (selectedCounterpartyIds.size === 0 ? EMPTY_NUMBER_ARRAY : Array.from(selectedCounterpartyIds)),
    [selectedCounterpartyIds]
  );
  const relatedItemFilterIds = useMemo(
    () => (selectedRelatedItemIds.size === 0 ? undefined : Array.from(selectedRelatedItemIds)),
    [selectedRelatedItemIds]
  );
  const minAmount = useMemo(() => parseAmountFilter(amountFrom), [amountFrom]);
  const maxAmount = useMemo(() => parseAmountFilter(amountTo), [amountTo]);
  const includeDeleted = showActive && showDeleted;
  const deletedOnly = showDeleted && !showActive;

  const rangeMinStartKey = accountingStartDate ?? "";
  const effectiveRangeStart = useMemo(() => {
    if (historyPreset === "custom") return rangeStart || "";
    return getHistoryPresetStart(historyPreset, accountingStartDate ?? null);
  }, [historyPreset, rangeStart, accountingStartDate]);
  const effectiveRangeEnd = useMemo(() => {
    if (forecastPreset === "custom") return rangeEnd || "";
    return getForecastPresetEnd(forecastPreset);
  }, [forecastPreset, rangeEnd]);
  const rangeStartKey = useMemo(() => {
    if (!effectiveRangeStart) return rangeMinStartKey || "";
    if (rangeMinStartKey && effectiveRangeStart < rangeMinStartKey) return rangeMinStartKey;
    return effectiveRangeStart;
  }, [rangeMinStartKey, effectiveRangeStart]);
  const rangeEndKey = useMemo(() => {
    if (!effectiveRangeEnd) return "";
    return effectiveRangeEnd < rangeStartKey ? rangeStartKey : effectiveRangeEnd;
  }, [effectiveRangeEnd, rangeStartKey]);

  const [chartFetchVersion, setChartFetchVersion] = useState(0);
  const chartRefreshDoneRef = useRef<(() => void) | null>(null);
  const triggerChartRefetch = useCallback(() => {
    setChartFetchVersion((v) => v + 1);
  }, []);

  usePullToRefresh(async () => {
    let settled = false;
    const chartDone = new Promise<void>((resolve) => {
      const finish = () => {
        if (settled) return;
        settled = true;
        if (chartRefreshDoneRef.current === finish) chartRefreshDoneRef.current = null;
        resolve();
      };
      chartRefreshDoneRef.current = finish;
      window.setTimeout(finish, 20000);
    });
    triggerChartRefetch();
    await Promise.all([
      chartDone,
      (async () => {
        try {
          const [itemsData, categoryData, counterpartiesData, budgetsData, budgetProgressData] = await Promise.all([
            fetchItems({ includeClosed: true, includeArchived: true }),
            fetchCategories(),
            fetchCounterparties().catch(() => []),
            fetchBudgets().catch(() => []),
            fetchBudgetProgress().catch(() => []),
          ]);
          setItems(itemsData);
          setCategoryNodes(categoryData);
          setCounterparties(counterpartiesData);
          setBudgets(budgetsData);
          setBudgetProgress(budgetProgressData);
        } catch {
          // На экране остаются уже загруженные справочники.
        }
      })(),
    ]);
  });

  // Keep latest params in ref so effect always uses current filters when it runs
  const paramsRef = useRef({
    date_from: "",
    date_to: "",
    item_ids: [] as number[],
    card_item_ids: [] as number[],
    category_ids: [] as number[],
    counterparty_ids: [] as number[],
    currency_item_ids: [] as number[],
    comment_query: "",
    related_item_ids: undefined as number[] | undefined,
    min_amount: undefined as number | undefined,
    max_amount: undefined as number | undefined,
    include_deleted: false,
    deleted_only: false,
    planIdFilter: null as number | null,
    planPresetFilter: null as string | null,
  });
  paramsRef.current = {
    date_from: dateFrom || rangeStartKey,
    date_to: dateTo || rangeEndKey,
    item_ids: itemFilterIds,
    card_item_ids: cardItemFilterIds,
    category_ids: categoryFilterIds,
    counterparty_ids: counterpartyFilterIds,
    currency_item_ids: currencyItemIds,
    comment_query: commentFilter.trim(),
    related_item_ids: relatedItemFilterIds,
    min_amount: minAmount ?? undefined,
    max_amount: maxAmount ?? undefined,
    include_deleted: includeDeleted,
    deleted_only: deletedOnly,
    planIdFilter: planIdFilter,
    planPresetFilter: planPresetFilter,
  };

  useEffect(() => {
    if (!session || !rangeStartKey || !rangeEndKey || chartTransactionTypeFilter.length === 0 || statusFilter.length === 0) {
      setChartTxList([]);
      setChartDataLoading(false);
      chartRefreshDoneRef.current?.();
      return;
    }
    let cancelled = false;
    setChartDataLoading(true);
    const p = paramsRef.current;
    const params = {
      date_from: p.date_from,
      date_to: p.date_to,
      direction: reportKind === "BOTH" ? (["INCOME", "EXPENSE"] as TransactionOut["direction"][]) : [reportKind],
      transaction_type: chartTransactionTypeFilter,
      status: statusFilter,
      item_ids: p.item_ids.length ? p.item_ids : undefined,
      card_item_ids: p.card_item_ids.length ? p.card_item_ids : undefined,
      currency_item_ids: p.currency_item_ids.length ? p.currency_item_ids : undefined,
      category_ids: p.category_ids.length ? p.category_ids : undefined,
      counterparty_ids: p.counterparty_ids.length ? p.counterparty_ids : undefined,
      comment_query: p.comment_query || undefined,
      related_item_ids: p.related_item_ids,
      min_amount: p.min_amount,
      max_amount: p.max_amount,
      include_deleted: p.include_deleted,
      deleted_only: p.deleted_only,
    };
    (async () => {
      try {
        const fetchAllPages = async (
          filters: Parameters<typeof fetchTransactionsPage>[0]
        ): Promise<TransactionOut[] | null> => {
          const items: TransactionOut[] = [];
          let cursor: string | null = null;
          for (;;) {
            const page = await fetchTransactionsPage({
              ...filters,
              cursor,
              limit: 200,
            });
            if (cancelled) return null;
            items.push(...page.items);
            if (!page.has_more || !page.next_cursor) break;
            cursor = page.next_cursor;
          }
          return items;
        };
        const all = (await fetchAllPages(params)) ?? [];
        if (cancelled) return;
        // FIN-242: просроченные открытые планы до начала диапазона тоже нужны —
        // в прогнозе они относятся к периоду, содержащему сегодня, один раз.
        let overdueBeforeRange: TransactionOut[] = [];
        if (reportLayers.overdue && p.date_from) {
          const dayBeforeStart = shiftDateKey(p.date_from, -1);
          if (dayBeforeStart) {
            overdueBeforeRange =
              (await fetchAllPages({
                date_to: dayBeforeStart,
                direction: params.direction,
                transaction_type: ["PLANNED"],
                status: ["CONFIRMED", "UNCONFIRMED"],
                item_ids: params.item_ids,
                card_item_ids: params.card_item_ids,
                currency_item_ids: params.currency_item_ids,
                category_ids: params.category_ids,
                counterparty_ids: params.counterparty_ids,
                comment_query: params.comment_query,
                related_item_ids: params.related_item_ids,
                min_amount: params.min_amount,
                max_amount: params.max_amount,
                include_deleted: p.include_deleted,
                deleted_only: p.deleted_only,
              })) ?? [];
            if (cancelled) return;
          }
        }
        const seenTxIds = new Set<number>();
        const merged = [...all, ...overdueBeforeRange].filter((tx) => {
          if (seenTxIds.has(tx.id)) return false;
          seenTxIds.add(tx.id);
          return true;
        });
        let filtered = merged;
        const planId = paramsRef.current.planIdFilter;
        const mode = paramsRef.current.planPresetFilter ?? "total";
        if (planId != null) {
          filtered = merged
            .filter((tx) => tx.transaction_type === "PLANNED" && tx.plan_id === planId)
            .filter((tx) => {
              if (mode === "deleted") return Boolean(tx.deleted_at);
              if (tx.deleted_at) return false;
              if (mode === "realized") return tx.status === "REALIZED";
              if (mode === "total") return true;
              if (tx.status === "REALIZED" || tx.status === "SKIPPED") return false;
              const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
              if (!dateKey) return false;
              if (mode === "overdue") return dateKey < todayKey;
              if (mode === "upcoming") return dateKey >= todayKey;
              return true;
            });
        }
        setChartTxList(filtered);
      } catch {
        if (!cancelled) setChartTxList([]);
      } finally {
        if (!cancelled) {
          setChartDataLoading(false);
          chartRefreshDoneRef.current?.();
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    session,
    rangeStartKey,
    rangeEndKey,
    reportKind,
    chartTransactionTypeFilter,
    statusFilter,
    chartFetchVersion,
    categoryFilterIds,
    reportLayers.overdue,
    todayKey,
  ]);

  /**
   * Операции выбранных слоёв: факт — если включён «Факт», открытый план —
   * по его корзине (текущий/просроченный). Используется во всём расчёте графика.
   */
  const visibleChartTxList = useMemo(
    () =>
      chartTxList.filter((tx) => {
        if (tx.transaction_type === "ACTUAL") return reportLayers.fact;
        if (!isOpenPlannedTransaction(tx)) return false;
        const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
        if (!dateKey) return false;
        return dateKey < todayKey ? reportLayers.overdue : reportLayers.planned;
      }),
    [chartTxList, reportLayers, todayKey]
  );

  useEffect(() => {
    if (visibleChartTxList.length === 0) {
      setChartRatesByDate({});
      setChartMissingRates(false);
      return;
    }
    const missingDates = new Set<string>();
    visibleChartTxList.forEach((tx) => {
      const code = (
        itemsById.get(tx.primary_item_id)?.currency_code ?? "RUB"
      ).toUpperCase();
      if (code === baseCurrency) return;
      const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
      if (dateKey && !chartRatesByDate[dateKey]) missingDates.add(dateKey);
    });
    if (missingDates.size === 0) return;
    let cancelled = false;
    (async () => {
      const entries = await Promise.all(
        Array.from(missingDates).map(async (dateKey) => {
          try {
            const rates = await fetchFxRates(toCbrDate(dateKey));
            return [dateKey, rates] as const;
          } catch {
            return [dateKey, null] as const;
          }
        })
      );
      if (cancelled) return;
      setChartRatesByDate((prev) => {
        const next = { ...prev };
        entries.forEach(([dateKey, rates]) => {
          if (rates?.length) next[dateKey] = rates;
        });
        return next;
      });
      const stillMissing = Array.from(missingDates).filter(
        (dk) => !entries.find(([key, r]) => key === dk && r?.length)
      );
      setChartMissingRates(stillMissing.length > 0);
    })();
    return () => {
      cancelled = true;
    };
  }, [visibleChartTxList, itemsById, baseCurrency]);

  const chartPeriodPoints = useMemo(() => {
    if (!rangeStartKey || !rangeEndKey) return [];
    return listPeriodsInRange(rangeStartKey, rangeEndKey, granularity);
  }, [rangeStartKey, rangeEndKey, granularity]);

  const sumTxToRubCents = useCallback(
    (tx: TransactionOut) => {
      const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
      if (!dateKey) return 0;
      const code = itemsById.get(tx.primary_item_id)?.currency_code ?? "RUB";
      const converted = convertMinorBetweenCurrencies(
        tx.amount,
        code,
        baseCurrency,
        (entryCode) =>
          getCurrencyRateForDate(chartRatesByDate, dateKey, entryCode)
      );
      return converted == null ? 0 : Math.abs(converted);
    },
    [itemsById, chartRatesByDate, baseCurrency]
  );

  /**
   * Слой «Бюджеты» — та же логика, что у виджета «Доходы и расходы» на дашборде:
   * бюджет попадает в период, только если его текущий период точно совпадает
   * с периодом графика; остаток считается по top-level категории.
   */
  const budgetGapEntries = useMemo((): CurrentBudgetGapEntry[] => {
    if (!reportLayers.budgets || chartPeriodPoints.length === 0) return [];
    const progressById = new Map(
      budgetProgress.map((row) => [row.goal_id, row.rub_cents])
    );
    const periodKeys = chartPeriodPoints.map((p) => p.periodKey);
    const topLabelOf = (categoryId: number | null | undefined) => {
      if (!categoryId) return "Без категории";
      return categoryLookup.idToPath.get(categoryId)?.[0]?.trim() || "Без категории";
    };

    const plannedByPeriod = new Map<
      string,
      { planned: Map<string, number>; overdue: Map<string, number> }
    >();
    periodKeys.forEach((periodKey) => {
      plannedByPeriod.set(`${periodKey}|INCOME`, {
        planned: new Map(),
        overdue: new Map(),
      });
      plannedByPeriod.set(`${periodKey}|EXPENSE`, {
        planned: new Map(),
        overdue: new Map(),
      });
    });

    visibleChartTxList.forEach((tx) => {
      if (tx.is_split_parent || !isOpenPlannedTransaction(tx)) return;
      if (tx.direction !== "INCOME" && tx.direction !== "EXPENSE") return;
      if (tx.category_id == null) return;
      const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
      if (!dateKey) return;
      const periodKey = resolveOpenPlanForecastPeriodKey({
        planDateKey: dateKey,
        todayKey,
        granularity,
        chartPeriodKeys: periodKeys,
      });
      if (!periodKey) return;
      const cents = sumTxToRubCents(tx);
      if (cents <= 0) return;
      const bucket = plannedByPeriod.get(`${periodKey}|${tx.direction}`);
      if (!bucket) return;
      const label = topLabelOf(tx.category_id);
      const target = dateKey < todayKey ? bucket.overdue : bucket.planned;
      target.set(label, (target.get(label) ?? 0) + cents);
    });

    const inputsByPeriod = new Map<string, BudgetLayerInput[]>();
    budgets.forEach((budget) => {
      if (budget.deleted_at) return;
      const currentRange = getCurrentBudgetRange(budget, todayKey);
      const direction: "INCOME" | "EXPENSE" =
        categoryLookup.idToScope.get(budget.category_id) === "INCOME"
          ? "INCOME"
          : "EXPENSE";
      const categoryIds =
        categoryDescendantsMap.get(budget.category_id) ??
        new Set<number>([budget.category_id]);

      chartPeriodPoints.forEach((point) => {
        const periodRange = getPeriodDateRange(point.periodKey, granularity);
        if (!periodRange) return;
        // Месячный/недельный/годовой бюджет действует во всех своих периодах,
        // а не только в текущем (иначе январь оставался без месячного бюджета).
        if (
          !budgetMatchesExactPeriod(
            budget,
            periodRange.startKey,
            periodRange.endKey
          )
        ) {
          return;
        }
        let factRubCents = 0;
        if (reportLayers.fact) {
          const isCurrentPeriod =
            currentRange != null &&
            rangesExactlyMatch(
              currentRange.startKey,
              currentRange.endKey,
              periodRange.startKey,
              periodRange.endKey
            );
          if (isCurrentPeriod) {
            factRubCents = progressById.get(budget.id) ?? 0;
          } else {
            visibleChartTxList.forEach((tx) => {
              if (tx.transaction_type !== "ACTUAL") return;
              if (tx.is_split_parent) return;
              if (tx.direction !== direction) return;
              if (tx.category_id == null || !categoryIds.has(tx.category_id)) {
                return;
              }
              const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
              if (
                !dateKey ||
                dateKey < periodRange.startKey ||
                dateKey > periodRange.endKey
              ) {
                return;
              }
              factRubCents += sumTxToRubCents(tx);
            });
          }
        }
        const list = inputsByPeriod.get(point.periodKey) ?? [];
        list.push({
          id: budget.id,
          amount: budget.amount_base ?? budget.amount,
          factRubCents,
          topLevelLabel: topLabelOf(budget.category_id),
          direction,
          overlapsDashboardPeriod: true,
        });
        inputsByPeriod.set(point.periodKey, list);
      });
    });

    const rootCategoryIdByLabel = new Map<string, number>();
    categoryLookup.idToPath.forEach((path, id) => {
      if (path.length !== 1) return;
      const name = path[0]?.trim();
      if (name && !rootCategoryIdByLabel.has(name)) {
        rootCategoryIdByLabel.set(name, id);
      }
    });

    const entries: CurrentBudgetGapEntry[] = [];
    chartPeriodPoints.forEach((point) => {
      const inputs = inputsByPeriod.get(point.periodKey);
      if (!inputs?.length) return;
      const periodRange = getPeriodDateRange(point.periodKey, granularity);
      if (!periodRange) return;
      (["INCOME", "EXPENSE"] as const).forEach((direction) => {
        const directionInputs = inputs.filter((item) => item.direction === direction);
        if (directionInputs.length === 0) return;
        const plannedMaps = plannedByPeriod.get(`${point.periodKey}|${direction}`);
        const gaps = buildBudgetGapsByLabel({
          budgets: directionInputs,
          plannedByLabel: plannedMaps?.planned ?? new Map(),
          overdueByLabel: plannedMaps?.overdue ?? new Map(),
          layers: reportLayers,
        });
        gaps.gapByLabel.forEach((gapCents, label) => {
          const categoryId = rootCategoryIdByLabel.get(label);
          if (categoryId == null || gapCents <= 0) return;
          entries.push({
            budgetId: directionInputs.find((item) => item.topLevelLabel === label)?.id ?? 0,
            budgetName: label,
            categoryId,
            direction,
            gapCents,
            startKey: periodRange.startKey,
            endKey: periodRange.endKey,
          });
        });
      });
    });
    return entries;
  }, [
    budgets,
    budgetProgress,
    reportLayers,
    todayKey,
    categoryLookup,
    categoryDescendantsMap,
    visibleChartTxList,
    chartPeriodPoints,
    granularity,
    sumTxToRubCents,
  ]);

  const categoryById = useMemo(() => buildCategoryIndex(categoryNodes), [categoryNodes]);

  const chartSumsByPeriodIncome = useMemo(() => {
    const map = new Map<string, number>();
    chartPeriodPoints.forEach((p) => map.set(p.periodKey, 0));
    visibleChartTxList.forEach((tx) => {
      if (tx.is_split_parent) return;
      if (tx.direction !== "INCOME") return;
      // Факт: только ACTUAL. Реализованные PLANNED не входят.
      if (tx.transaction_type !== "ACTUAL") return;
      const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
      if (!dateKey) return;
      const periodKey = getPeriodKey(dateKey, granularity);
      if (!map.has(periodKey)) return;
      const cents = sumTxToRubCents(tx);
      if (cents > 0) map.set(periodKey, (map.get(periodKey) ?? 0) + cents);
    });
    return map;
  }, [visibleChartTxList, chartPeriodPoints, granularity, sumTxToRubCents]);

  const chartSumsByPeriodExpense = useMemo(() => {
    const map = new Map<string, number>();
    chartPeriodPoints.forEach((p) => map.set(p.periodKey, 0));
    visibleChartTxList.forEach((tx) => {
      if (tx.is_split_parent) return;
      if (tx.direction !== "EXPENSE") return;
      if (tx.transaction_type !== "ACTUAL") return;
      const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
      if (!dateKey) return;
      const periodKey = getPeriodKey(dateKey, granularity);
      if (!map.has(periodKey)) return;
      const cents = sumTxToRubCents(tx);
      if (cents > 0) map.set(periodKey, (map.get(periodKey) ?? 0) + cents);
    });
    return map;
  }, [visibleChartTxList, chartPeriodPoints, granularity, sumTxToRubCents]);

  /**
   * Период прогнозного графика для операции:
   * - факт — свой период (если он есть в графике);
   * - открытый план — свой период, а просроченный — период, содержащий сегодня,
   *   один раз (FIN-242); закрытые планы (REALIZED/SKIPPED) в прогноз не входят.
   */
  const resolveForecastTxPeriodKey = useCallback(
    (
      tx: TransactionOut,
      dateKey: string,
      chartPeriodKeys: string[]
    ): string | null => {
      if (tx.transaction_type === "ACTUAL") {
        const periodKey = getPeriodKey(dateKey, granularity);
        return chartPeriodKeys.includes(periodKey) ? periodKey : null;
      }
      if (!isOpenPlannedTransaction(tx)) return null;
      return resolveOpenPlanForecastPeriodKey({
        planDateKey: dateKey,
        todayKey,
        granularity,
        chartPeriodKeys,
      });
    },
    [granularity, todayKey]
  );

  const chartSumsByPeriodForecastIncome = useMemo(() => {
    const map = new Map<string, number>();
    const chartPeriodKeys = chartPeriodPoints.map((p) => p.periodKey);
    chartPeriodKeys.forEach((key) => map.set(key, 0));
    visibleChartTxList.forEach((tx) => {
      if (tx.is_split_parent) return;
      if (tx.direction !== "INCOME") return;
      const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
      if (!dateKey) return;
      const periodKey = resolveForecastTxPeriodKey(tx, dateKey, chartPeriodKeys);
      if (!periodKey || !map.has(periodKey)) return;
      const cents = sumTxToRubCents(tx);
      if (cents > 0) map.set(periodKey, (map.get(periodKey) ?? 0) + cents);
    });
    budgetGapEntries.forEach((entry) => {
      if (entry.direction !== "INCOME") return;
      const periodKey = getPeriodKey(entry.endKey, granularity);
      if (!map.has(periodKey)) return;
      map.set(periodKey, (map.get(periodKey) ?? 0) + entry.gapCents);
    });
    return map;
  }, [
    visibleChartTxList,
    chartPeriodPoints,
    resolveForecastTxPeriodKey,
    sumTxToRubCents,
    budgetGapEntries,
    granularity,
  ]);

  const chartSumsByPeriodForecastExpense = useMemo(() => {
    const map = new Map<string, number>();
    const chartPeriodKeys = chartPeriodPoints.map((p) => p.periodKey);
    chartPeriodKeys.forEach((key) => map.set(key, 0));
    visibleChartTxList.forEach((tx) => {
      if (tx.is_split_parent) return;
      if (tx.direction !== "EXPENSE") return;
      const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
      if (!dateKey) return;
      const periodKey = resolveForecastTxPeriodKey(tx, dateKey, chartPeriodKeys);
      if (!periodKey || !map.has(periodKey)) return;
      const cents = sumTxToRubCents(tx);
      if (cents > 0) map.set(periodKey, (map.get(periodKey) ?? 0) + cents);
    });
    budgetGapEntries.forEach((entry) => {
      if (entry.direction !== "EXPENSE") return;
      const periodKey = getPeriodKey(entry.endKey, granularity);
      if (!map.has(periodKey)) return;
      map.set(periodKey, (map.get(periodKey) ?? 0) + entry.gapCents);
    });
    return map;
  }, [
    visibleChartTxList,
    chartPeriodPoints,
    resolveForecastTxPeriodKey,
    sumTxToRubCents,
    budgetGapEntries,
    granularity,
  ]);

  const chartDataIncome = useMemo(() => {
    return chartPeriodPoints.map((p) => ({
      periodKey: p.periodKey,
      label: p.label,
      sumRubCents: chartSumsByPeriodIncome.get(p.periodKey) ?? 0,
    }));
  }, [chartPeriodPoints, chartSumsByPeriodIncome]);

  const chartDataExpense = useMemo(() => {
    return chartPeriodPoints.map((p) => ({
      periodKey: p.periodKey,
      label: p.label,
      sumRubCents: chartSumsByPeriodExpense.get(p.periodKey) ?? 0,
    }));
  }, [chartPeriodPoints, chartSumsByPeriodExpense]);

  const chartDataBalance = useMemo(() => {
    return chartPeriodPoints.map((p) => {
      const income = chartSumsByPeriodIncome.get(p.periodKey) ?? 0;
      const expense = chartSumsByPeriodExpense.get(p.periodKey) ?? 0;
      return {
        periodKey: p.periodKey,
        label: p.label,
        balanceRubCents: income - expense,
      };
    });
  }, [chartPeriodPoints, chartSumsByPeriodIncome, chartSumsByPeriodExpense]);

  const chartDataForecastIncome = useMemo(() => {
    if (!showCombinedSeries) return [];
    return chartPeriodPoints.map((p) => ({
      periodKey: p.periodKey,
      label: p.label,
      sumRubCents: chartSumsByPeriodForecastIncome.get(p.periodKey) ?? 0,
    }));
  }, [chartPeriodPoints, chartSumsByPeriodForecastIncome, showCombinedSeries]);

  const chartDataForecastExpense = useMemo(() => {
    if (!showCombinedSeries) return [];
    return chartPeriodPoints.map((p) => ({
      periodKey: p.periodKey,
      label: p.label,
      sumRubCents: chartSumsByPeriodForecastExpense.get(p.periodKey) ?? 0,
    }));
  }, [chartPeriodPoints, chartSumsByPeriodForecastExpense, showCombinedSeries]);

  const chartData = useMemo(() => {
    if (reportKind === "INCOME") return chartDataIncome;
    if (reportKind === "EXPENSE") return chartDataExpense;
    return chartDataIncome;
  }, [reportKind, chartDataIncome, chartDataExpense]);

  const chartDataForecast = useMemo(() => {
    if (!showCombinedSeries) return [];
    if (reportKind === "INCOME") return chartDataForecastIncome;
    if (reportKind === "EXPENSE") return chartDataForecastExpense;
    return chartDataForecastIncome;
  }, [showCombinedSeries, reportKind, chartDataForecastIncome, chartDataForecastExpense]);

  const chartTotalAndAverage = useMemo(() => {
    const totalRubCents = chartData.reduce((s, d) => s + d.sumRubCents, 0);
    const todayPeriodKey = getPeriodKey(todayKey, granularity);
    const completed = chartData.filter((d) => d.periodKey < todayPeriodKey);
    const completedCount = completed.length;
    const sumCompletedOnly = completed.reduce((s, d) => s + d.sumRubCents, 0);
    const averageRubCents = completedCount > 0 ? sumCompletedOnly / completedCount : 0;
    const completedSums = completed.map((d) => d.sumRubCents);
    const maxRubCents = completedSums.length ? Math.max(...completedSums) : 0;
    const minRubCents = completedSums.length ? Math.min(...completedSums) : 0;
    const totalForecastRubCents = chartDataForecast.reduce((s, d) => s + d.sumRubCents, 0);
    const allForecastSums = chartDataForecast.map((d) => d.sumRubCents);
    const forecastCount = chartDataForecast.length;
    const averageForecastRubCents = forecastCount > 0 ? totalForecastRubCents / forecastCount : 0;
    const maxForecastRubCents = allForecastSums.length ? Math.max(...allForecastSums) : 0;
    const minForecastRubCents = allForecastSums.length ? Math.min(...allForecastSums) : 0;
    const totalIncomeRubCents = chartDataIncome.reduce((s, d) => s + d.sumRubCents, 0);
    const totalExpenseRubCents = chartDataExpense.reduce((s, d) => s + d.sumRubCents, 0);
    const totalBalanceRubCents = chartDataBalance.reduce((s, d) => s + d.balanceRubCents, 0);
    const totalForecastIncomeRubCents = chartDataForecastIncome.reduce((s, d) => s + d.sumRubCents, 0);
    const totalForecastExpenseRubCents = chartDataForecastExpense.reduce((s, d) => s + d.sumRubCents, 0);
    const totalForecastBalanceRubCents = totalForecastIncomeRubCents - totalForecastExpenseRubCents;
    return {
      totalRubCents,
      averageRubCents,
      maxRubCents,
      minRubCents,
      totalForecastRubCents,
      averageForecastRubCents,
      maxForecastRubCents,
      minForecastRubCents,
      totalIncomeRubCents,
      totalExpenseRubCents,
      totalBalanceRubCents,
      totalForecastIncomeRubCents,
      totalForecastExpenseRubCents,
      totalForecastBalanceRubCents,
    };
  }, [chartData, chartDataForecast, chartDataIncome, chartDataExpense, chartDataBalance, chartDataForecastIncome, chartDataForecastExpense, granularity, todayKey]);

  const width = chartSize.width;
  const height = chartSize.height;
  const horizontalPadding = Math.max(
    16,
    Math.min(56, Math.round(width * 0.055))
  );
  const padding = {
    top: 24,
    right: horizontalPadding,
    bottom: 44,
    left: horizontalPadding,
  };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;
  const isBoth = reportKind === "BOTH";
  const chartValues = chartData.map((d) => d.sumRubCents / 100);
  const forecastValues = chartDataForecast.map((d) => d.sumRubCents / 100);
  const incomeValues = chartDataIncome.map((d) => d.sumRubCents / 100);
  const expenseValues = chartDataExpense.map((d) => d.sumRubCents / 100);
  const balanceValues = chartDataBalance.map((d) => d.balanceRubCents / 100);
  const forecastIncomeValues = chartDataForecastIncome.map((d) => d.sumRubCents / 100);
  const forecastExpenseValues = chartDataForecastExpense.map((d) => d.sumRubCents / 100);
  const forecastBalanceValues = forecastIncomeValues.map(
    (value, index) => value - (forecastExpenseValues[index] ?? 0)
  );
  // Масштаб строго по всем отрисованным сериям: верхняя точка — на верхней
  // границе области графика, нижняя — на нижней, без пустых полей.
  const plottedValues: number[] = [];
  if (showFactSeries) {
    if (isBoth) {
      // Столбцы баланса рисуются от нуля, поэтому ноль входит в диапазон.
      plottedValues.push(...incomeValues, ...expenseValues, ...balanceValues, 0);
    } else {
      plottedValues.push(...chartValues);
    }
  }
  if (showCombinedSeries) {
    if (isBoth) {
      plottedValues.push(
        ...forecastIncomeValues,
        ...forecastExpenseValues,
        ...forecastBalanceValues,
        0
      );
    } else {
      plottedValues.push(...forecastValues);
    }
  }
  let chartMin = plottedValues.length
    ? plottedValues.reduce((min, value) => (value < min ? value : min), Infinity)
    : 0;
  let chartMax = plottedValues.length
    ? plottedValues.reduce((max, value) => (value > max ? value : max), -Infinity)
    : 0;
  if (chartMax === chartMin) {
    if (chartMax === 0) {
      chartMax = 1;
    } else {
      chartMin = Math.min(chartMin, 0);
      chartMax = Math.max(chartMax, 0);
    }
  }
  const todayPeriodKey = getPeriodKey(todayKey, granularity);
  const actualLastIndex = (() => {
    for (let i = chartData.length - 1; i >= 0; i--) {
      if (chartData[i].periodKey <= todayPeriodKey) return i;
    }
    return -1;
  })();
  const valueToY = (value: number) => {
    const valueRatio = (value - chartMin) / (chartMax - chartMin || 1);
    return padding.top + innerHeight - innerHeight * valueRatio;
  };
  const chartPoints: ChartPoint[] = chartData.map((point, index) => {
    const progress = chartData.length <= 1 ? 0 : index / (chartData.length - 1);
    const x = padding.left + innerWidth * progress;
    const value = point.sumRubCents / 100;
    const y = valueToY(value);
    return { x, y, value };
  });
  const chartPointsIncome: ChartPoint[] = isBoth
    ? chartDataIncome.map((point, index) => {
        const progress = chartDataIncome.length <= 1 ? 0 : index / (chartDataIncome.length - 1);
        const x = padding.left + innerWidth * progress;
        const value = point.sumRubCents / 100;
        const y = valueToY(value);
        return { x, y, value };
      })
    : [];
  const chartPointsExpense: ChartPoint[] = isBoth
    ? chartDataExpense.map((point, index) => {
        const progress = chartDataExpense.length <= 1 ? 0 : index / (chartDataExpense.length - 1);
        const x = padding.left + innerWidth * progress;
        const value = point.sumRubCents / 100;
        const y = valueToY(value);
        return { x, y, value };
      })
    : [];
  const chartPointsActualOnly = actualLastIndex >= 0 ? chartPoints.slice(0, actualLastIndex + 1) : [];
  const chartPointsIncomeActualOnly =
    isBoth && actualLastIndex >= 0 ? chartPointsIncome.slice(0, actualLastIndex + 1) : [];
  const chartPointsExpenseActualOnly =
    isBoth && actualLastIndex >= 0 ? chartPointsExpense.slice(0, actualLastIndex + 1) : [];
  const chartPointsForecast: ChartPoint[] = chartDataForecast.map((point, index) => {
    const progress = chartDataForecast.length <= 1 ? 0 : index / (chartDataForecast.length - 1);
    const x = padding.left + innerWidth * progress;
    const value = point.sumRubCents / 100;
    const y = valueToY(value);
    return { x, y, value };
  });
  const chartPointsForecastIncome: ChartPoint[] = isBoth
    ? chartDataForecastIncome.map((point, index) => {
        const progress = chartDataForecastIncome.length <= 1 ? 0 : index / (chartDataForecastIncome.length - 1);
        const x = padding.left + innerWidth * progress;
        const value = point.sumRubCents / 100;
        const y = valueToY(value);
        return { x, y, value };
      })
    : [];
  const chartPointsForecastExpense: ChartPoint[] = isBoth
    ? chartDataForecastExpense.map((point, index) => {
        const progress = chartDataForecastExpense.length <= 1 ? 0 : index / (chartDataForecastExpense.length - 1);
        const x = padding.left + innerWidth * progress;
        const value = point.sumRubCents / 100;
        const y = valueToY(value);
        return { x, y, value };
      })
    : [];
  const baselineValue = 0;
  const baselineY = Math.max(
    padding.top,
    Math.min(padding.top + innerHeight, valueToY(0))
  );
  const chartLinePath = buildLinePath(chartPointsActualOnly);
  const chartLinePathForecast = chartPointsForecast.length > 0 ? buildLinePath(chartPointsForecast) : null;
  const chartAreaPath = buildAreaPath(chartPointsActualOnly, baselineY);
  const chartLinePathIncome = isBoth ? buildLinePath(chartPointsIncomeActualOnly) : null;
  const chartLinePathExpense = isBoth ? buildLinePath(chartPointsExpenseActualOnly) : null;
  const chartLinePathForecastIncome =
    isBoth && chartPointsForecastIncome.length > 0 ? buildLinePath(chartPointsForecastIncome) : null;
  const chartLinePathForecastExpense =
    isBoth && chartPointsForecastExpense.length > 0 ? buildLinePath(chartPointsForecastExpense) : null;
  const chartAreaPathIncome = isBoth ? buildAreaPath(chartPointsIncomeActualOnly, baselineY) : null;
  const chartAreaPathExpense = isBoth ? buildAreaPath(chartPointsExpenseActualOnly, baselineY) : null;
  const balanceBars = isBoth
    ? chartDataBalance.map((point, index) => {
        const progress = chartDataBalance.length <= 1 ? 0 : index / (chartDataBalance.length - 1);
        const x = padding.left + innerWidth * progress;
        const periodSpan = chartDataBalance.length <= 1 ? innerWidth : innerWidth / (chartDataBalance.length - 1);
        const maxBarWidth = Math.max(4, 2 * (padding.left - 4));
        const barWidth = Math.max(
          4,
          Math.min(periodSpan * 0.35, maxBarWidth)
        );
        const yZero = baselineY;
        const makeBarPart = (value: number, partX: number, partWidth: number) => {
          const yValue = valueToY(value);
          const top = Math.min(yZero, yValue);
          const bottom = Math.max(yZero, yValue);
          return {
            x: partX,
            y: top,
            width: partWidth,
            height: Math.max(2, bottom - top),
            value,
          };
        };
        const balanceRub = point.balanceRubCents / 100;
        const forecastIncome = chartDataForecastIncome[index];
        const forecastExpense = chartDataForecastExpense[index];
        const hasFactPart = showFactSeries;
        const hasPlanPart =
          showCombinedSeries &&
          forecastIncome != null &&
          forecastExpense != null;
        const partCount = (hasFactPart ? 1 : 0) + (hasPlanPart ? 1 : 0);
        const partWidth = barWidth / Math.max(1, partCount);
        const barLeft = x - barWidth / 2;
        const factPart = hasFactPart
          ? makeBarPart(balanceRub, barLeft, partWidth)
          : null;
        const planValue =
          (forecastIncome?.sumRubCents ?? 0) / 100 -
          (forecastExpense?.sumRubCents ?? 0) / 100;
        const planPart = hasPlanPart
          ? makeBarPart(
              planValue,
              barLeft + (hasFactPart ? partWidth : 0),
              partWidth
            )
          : null;
        return {
          fact: factPart,
          plan: planPart,
          balanceRubCents: point.balanceRubCents,
          balanceRub,
        };
      })
    : [];
  const periodMarks = buildPeriodMarks(
    chartData.map((d) => ({
      periodKey: d.periodKey,
      label: formatAxisPeriodLabel(d.periodKey, granularity),
    })),
    width,
    padding
  );
  const chartDividers = useMemo(() => {
    if (chartData.length <= 1) return [];
    const divs: { x: number; type: "month" | "year" }[] = [];
    const n = chartData.length;
    for (let i = 1; i < n; i++) {
      const prev = getPeriodMonthYear(chartData[i - 1].periodKey, granularity);
      const curr = getPeriodMonthYear(chartData[i].periodKey, granularity);
      const progress = i / (n - 1);
      const x = padding.left + innerWidth * progress;
      if (curr.year !== prev.year) divs.push({ x, type: "year" });
      else if (curr.month !== prev.month) divs.push({ x, type: "month" });
    }
    return divs;
  }, [chartData, granularity, padding.left, innerWidth]);
  const hoverPoint = hoverIndex != null ? chartPoints[hoverIndex] : null;
  const hoverChartData = hoverIndex != null ? chartData[hoverIndex] : null;
  const hoverIncomeData = hoverIndex != null && isBoth ? chartDataIncome[hoverIndex] : null;
  const hoverExpenseData = hoverIndex != null && isBoth ? chartDataExpense[hoverIndex] : null;
  const hoverBalanceData = hoverIndex != null && isBoth ? chartDataBalance[hoverIndex] : null;

  useEffect(() => {
    if (!chartContainerReady || !chartRef.current) return;
    const el = chartRef.current;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const nextWidth = Math.max(1, Math.round(rect.width));
      const nextHeight = Math.max(1, Math.round(rect.height));
      setChartSize((prev) =>
        prev.width === nextWidth && prev.height === nextHeight ? prev : { width: nextWidth, height: nextHeight }
      );
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [chartContainerReady]);

  useEffect(() => {
    if (!hoverPoint || !chartRef.current || !tooltipRef.current) {
      setTooltipLeft(null);
      return;
    }
    const containerWidth = chartRef.current.clientWidth;
    const tooltipWidth = tooltipRef.current.offsetWidth;
    const pad = 12;
    const clamped = Math.min(
      Math.max(hoverPoint.x, tooltipWidth / 2 + pad),
      containerWidth - tooltipWidth / 2 - pad
    );
    setTooltipLeft(clamped);
  }, [hoverPoint?.x, hoverIndex, chartSize.width]);

  const handleChartPointerMove = useCallback(
    (event: React.MouseEvent<SVGSVGElement>) => {
      if (!svgRef.current || chartData.length === 0) return;
      if (chartData.length === 1) {
        setHoverIndex(0);
        return;
      }
      const ctm = svgRef.current.getScreenCTM();
      if (!ctm) return;
      let svgX = 0;
      if (typeof DOMPoint !== "undefined") {
        const pt = new DOMPoint(event.clientX, event.clientY);
        svgX = pt.matrixTransform(ctm.inverse()).x;
      } else {
        const pt = svgRef.current.createSVGPoint();
        pt.x = event.clientX;
        pt.y = event.clientY;
        svgX = pt.matrixTransform(ctm.inverse()).x;
      }
      const clampedX = Math.min(Math.max(svgX, padding.left), width - padding.right);
      const progress = (clampedX - padding.left) / innerWidth;
      const index = Math.round(progress * (chartData.length - 1));
      setHoverIndex(Math.min(Math.max(index, 0), chartData.length - 1));
    },
    [chartData.length, innerWidth, padding.left, padding.right, width]
  );

  const handleChartClick = useCallback(
    (event: React.MouseEvent<SVGSVGElement>) => {
      if (!svgRef.current || chartData.length === 0) return;
      const ctm = svgRef.current.getScreenCTM();
      if (!ctm) return;
      let svgX = 0;
      if (typeof DOMPoint !== "undefined") {
        const pt = new DOMPoint(event.clientX, event.clientY);
        svgX = pt.matrixTransform(ctm.inverse()).x;
      } else {
        const pt = svgRef.current.createSVGPoint();
        pt.x = event.clientX;
        pt.y = event.clientY;
        svgX = pt.matrixTransform(ctm.inverse()).x;
      }
      const clampedX = Math.min(Math.max(svgX, padding.left), width - padding.right);
      const progress = (clampedX - padding.left) / innerWidth;
      const index = Math.round(progress * (chartData.length - 1));
      const safeIndex = Math.min(Math.max(index, 0), chartData.length - 1);
      const periodKey = chartData[safeIndex]?.periodKey;
      if (!periodKey) return;
      setClickedChartPeriodKeys((prev) => {
        if (prev.length === 0) return [periodKey];
        if (prev.length === 1) {
          if (prev[0] === periodKey) return prev;
          return [prev[0], periodKey];
        }
        return [periodKey];
      });
    },
    [chartData]
  );

  const markerPointsForClickedPeriods = useMemo(() => {
    if (clickedChartPeriodKeys.length === 0 || chartData.length === 0) return [];
    const points = isBoth ? chartPointsIncome : chartPoints;
    return clickedChartPeriodKeys
      .map((periodKey, i) => {
        const index = chartData.findIndex((p) => p.periodKey === periodKey);
        if (index === -1) return null;
        const pt = points[index];
        if (!pt) return null;
        return { periodKey, label: String(i + 1), x: pt.x, y: pt.y };
      })
      .filter((m): m is NonNullable<typeof m> => m != null);
  }, [clickedChartPeriodKeys, chartData, chartPointsIncome, chartPoints, isBoth]);

  const arrowFromFirstToSecond = useMemo(() => {
    if (markerPointsForClickedPeriods.length !== 2 || chartData.length === 0) return null;
    const [m1, m2] = markerPointsForClickedPeriods;
    const getValueRubCents = (periodKey: string) => {
      const p = chartData.find((d) => d.periodKey === periodKey);
      if (!p) return 0;
      return p.sumRubCents;
    };
    const value1 = getValueRubCents(m1.periodKey);
    const value2 = getValueRubCents(m2.periodKey);
    const growthRubCents = value2 - value1;
    const growthPercent = value1 !== 0 ? (growthRubCents / Math.abs(value1)) * 100 : null;
    return {
      x1: m1.x,
      y1: m1.y,
      x2: m2.x,
      y2: m2.y,
      midX: (m1.x + m2.x) / 2,
      midY: (m1.y + m2.y) / 2,
      growthRubCents,
      growthPercent,
    };
  }, [markerPointsForClickedPeriods, chartData]);

  const categoryBreakdownIncome = useMemo(() => {
    if (clickedChartPeriodKeys.length === 0) return { rows: [] as CategoryRow[], totals: new Map<number, Record<string, number>>() };
    return buildCategoryBreakdownByPeriod(
      visibleChartTxList,
      "INCOME",
      clickedChartPeriodKeys,
      granularity,
      itemsById,
      chartRatesByDate,
      categoryById,
      todayKey,
      [],
      baseCurrency
    );
  }, [
    clickedChartPeriodKeys,
    visibleChartTxList,
    granularity,
    itemsById,
    chartRatesByDate,
    categoryById,
    todayKey,
    baseCurrency,
  ]);
  const categoryBreakdownExpense = useMemo(() => {
    if (clickedChartPeriodKeys.length === 0) return { rows: [] as CategoryRow[], totals: new Map<number, Record<string, number>>() };
    return buildCategoryBreakdownByPeriod(
      visibleChartTxList,
      "EXPENSE",
      clickedChartPeriodKeys,
      granularity,
      itemsById,
      chartRatesByDate,
      categoryById,
      todayKey,
      [],
      baseCurrency
    );
  }, [
    clickedChartPeriodKeys,
    visibleChartTxList,
    granularity,
    itemsById,
    chartRatesByDate,
    categoryById,
    todayKey,
    baseCurrency,
  ]);

  function formatChartRub(valueInCents: number) {
    return formatAmount(valueInCents);
  }

  const resolveItemEffectiveKind = useCallback(
    (item: ItemOut) => getEffectiveItemKind(item, item.current_value_rub),
    []
  );

  const toggleCategoryFilterSelection = useCallback((path: CategoryPathOption) => {
    const key = makeCategoryPathKey(path.l1, path.l2, path.l3);
    setSelectedCategoryFilterKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    triggerChartRefetch();
  }, [triggerChartRefetch]);

  const counterpartyTxCounts = useMemo(
    () => buildCounterpartyTransactionCounts(visibleChartTxList),
    [visibleChartTxList]
  );
  const categoryTxCountsById = useMemo(() => {
    const map = new Map<number, number>();
    visibleChartTxList.forEach((tx) => {
      if (tx.category_id == null) return;
      map.set(tx.category_id, (map.get(tx.category_id) ?? 0) + 1);
    });
    return map;
  }, [visibleChartTxList]);
  const selectableCounterparties = useMemo(
    () => counterparties.filter((cp) => !cp.deleted_at),
    [counterparties]
  );
  const currencyOptions = useMemo(() => {
    const set = new Set<string>();
    items.forEach((item) => {
      if (item.currency_code) set.add(item.currency_code);
    });
    return Array.from(set).sort();
  }, [items]);

  const chartColor = reportKind === "INCOME" ? GREEN : RED;

  const hoverForecastIncomeData = hoverIndex != null ? chartDataForecastIncome[hoverIndex] : null;
  const hoverForecastExpenseData = hoverIndex != null ? chartDataForecastExpense[hoverIndex] : null;
  const hoverCombinedBalanceRubCents =
    (hoverForecastIncomeData?.sumRubCents ?? 0) - (hoverForecastExpenseData?.sumRubCents ?? 0);
  const singleTotalMainCents = showFactSeries
    ? chartTotalAndAverage.totalRubCents
    : chartTotalAndAverage.totalForecastRubCents;

  /** Сумма слоёв: факт (если включён) и/или выбранные планы. */
  const renderTotalPair = (actualCents: number, combinedCents: number) => (
    <>
      {showFactSeries ? formatChartRub(actualCents) : null}
      {showFactSeries && showCombinedSeries ? (
        <span style={{ color: PLACEHOLDER_COLOR_DARK }}> / </span>
      ) : null}
      {showCombinedSeries ? (
        <span style={showFactSeries ? { color: PLACEHOLDER_COLOR_DARK } : undefined}>
          {formatChartRub(combinedCents)}
        </span>
      ) : null}
    </>
  );

  const viewOptions = [
    {
      value: "BOTH" as const,
      label: "Доход и расход",
      activeColor: undefined,
      iconSrc: FILTER_CHIP_ICON_SRC.cashflow,
    },
    {
      value: "INCOME" as const,
      label: "Доход",
      activeColor: TX_HEADER_INCOME_BG,
      iconSrc: FILTER_CHIP_ICON_SRC.income,
    },
    {
      value: "EXPENSE" as const,
      label: "Расход",
      activeColor: TX_HEADER_EXPENSE_BG,
      iconSrc: FILTER_CHIP_ICON_SRC.expense,
    },
  ];

  const granularityOptions = [
    { value: "day" as const, label: "Д", fullLabel: "День", ariaLabel: "День" },
    { value: "week" as const, label: "Н", fullLabel: "Неделя", ariaLabel: "Неделя" },
    { value: "month" as const, label: "М", fullLabel: "Месяц", ariaLabel: "Месяц" },
    { value: "year" as const, label: "Г", fullLabel: "Год", ariaLabel: "Год" },
  ];

  const detailFilterCount =
    (selectedItemIds.size > 0 ? 1 : 0) +
    (selectedCounterpartyIds.size > 0 ? 1 : 0) +
    (selectedCategoryFilterKeys.size > 0 ? 1 : 0);

  const hasAnyFilter =
    reportKind !== "BOTH" ||
    granularity !== "month" ||
    historyPreset !== "last_month" ||
    forecastPreset !== "next_month" ||
    reportLayersFilterActive ||
    detailFilterCount > 0;

  const resetAllFilters = useCallback(() => {
    setReportKind("BOTH");
    setHistoryPreset("last_month");
    setForecastPreset("next_month");
    setGranularity("month");
    setReportLayers(DEFAULT_REPORT_LAYERS);
    setSelectedItemIds(new Set());
    setSelectedCounterpartyIds(new Set());
    setSelectedCategoryFilterKeys(new Set());
    setItemFilterResetKey((k) => k + 1);
    triggerChartRefetch();
  }, [triggerChartRefetch]);

  const periodRangeIsDefault =
    historyPreset === "last_month" && forecastPreset === "next_month";

  const applyPeriodRange = useCallback(
    (range: { startKey: string; endKey: string }) => {
      if (!range.startKey) return;
      const end = range.endKey || range.startKey;
      setHistoryPreset("custom");
      setForecastPreset("custom");
      setRangeStart(range.startKey);
      setRangeEnd(end);
    },
    []
  );

  const todayDate = parseDateKey(todayKey);
  const weekRange = {
    startKey: toDateKey(
      new Date(
        todayDate.getFullYear(),
        todayDate.getMonth(),
        todayDate.getDate() - 6
      )
    ),
    endKey: todayKey,
  };
  const monthRange = {
    startKey: toDateKey(
      new Date(todayDate.getFullYear(), todayDate.getMonth(), 1)
    ),
    endKey: toDateKey(
      new Date(todayDate.getFullYear(), todayDate.getMonth() + 1, 0)
    ),
  };
  const periodPresetValue =
    rangeStartKey === weekRange.startKey && rangeEndKey === weekRange.endKey
      ? "week"
      : rangeStartKey === monthRange.startKey &&
          rangeEndKey === monthRange.endKey
        ? "month"
        : "custom";

  const quickFilterBar = (
    <SimpleMobileFilterBar
      filtersActive={hasAnyFilter}
      onOpenFilters={openFilters}
    >
      {viewOptions.map((option) => (
        <QuickFilterChip
          key={option.value}
          label={option.label}
          active={reportKind === option.value}
          activeColor={option.activeColor}
          onClick={() => setReportKind(option.value)}
          iconSrc={option.iconSrc}
        />
      ))}
      <ReportPeriodChip
        startKey={rangeStartKey}
        endKey={rangeEndKey}
        active={!periodRangeIsDefault}
        onClick={() => setPeriodSheetOpen(true)}
        icon={<ReportFilterChipIcon src="/images/assistant-prompts/scheduled.png" />}
      />
      <QuickFilterChip
        label={
          detailFilterCount > 0
            ? `Детализация · ${detailFilterCount}`
            : "Детализация"
        }
        active={detailFilterCount > 0}
        showChevron
        onClick={openFiltersPanel}
        ariaLabel="Фильтры детализации: активы, контрагенты, категории"
        icon={<ReportFilterChipIcon src="/images/navigation/assets.png" />}
      />
      <QuickFilterChip
        label="Слои"
        active={reportLayersFilterActive}
        showChevron
        onClick={() => setLayersFilterOpen(true)}
        ariaLabel="Фильтр сумм отчёта: факт, планы и бюджеты"
        icon={<ReportFilterChipIcon src="/images/ui/filter.png" />}
      />
    </SimpleMobileFilterBar>
  );

  const settingsForm = (
    <>
      <FilterSectionTitle
        title="Вид"
        iconSrc="/images/dashboard-widgets/cashflow.png"
        showReset={reportKind !== "BOTH"}
        onReset={() => setReportKind("BOTH")}
      >
        <MobileFilterChips
          options={viewOptions.map((option) => ({
            value: option.value,
            label: option.label,
            activeColor: option.activeColor,
            iconSrc: option.iconSrc,
          }))}
          value={reportKind}
          onChange={(next) => {
            if (next === "BOTH" || next === "INCOME" || next === "EXPENSE") {
              setReportKind(next);
            }
          }}
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Период"
        iconSrc="/images/assistant-prompts/scheduled.png"
        showReset={!periodRangeIsDefault}
        onReset={() => {
          setHistoryPreset("last_month");
          setForecastPreset("next_month");
        }}
      >
        <div className="flex flex-wrap gap-2">
          <QuickFilterChip
            label="Неделя"
            active={periodPresetValue === "week"}
            onClick={() => applyPeriodRange(weekRange)}
            iconSrc={FILTER_CHIP_ICON_SRC.period}
          />
          <QuickFilterChip
            label="Месяц"
            active={periodPresetValue === "month"}
            onClick={() => applyPeriodRange(monthRange)}
            iconSrc={FILTER_CHIP_ICON_SRC.period}
          />
          <QuickFilterChip
            label={formatReportPeriodChipLabel(rangeStartKey, rangeEndKey)}
            active={periodPresetValue === "custom" && !periodRangeIsDefault}
            showChevron
            onClick={() => setPeriodSheetOpen(true)}
            iconSrc={FILTER_CHIP_ICON_SRC.period}
          />
        </div>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Разбивка"
        iconSrc="/images/transaction-type/actual.png"
        showReset={granularity !== "month"}
        onReset={() => setGranularity("month")}
      >
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label="Разбивка по периодам"
        >
          {granularityOptions.map((option) => (
            <QuickFilterChip
              key={option.value}
              label={option.fullLabel}
              active={granularity === option.value}
              onClick={() => setGranularity(option.value)}
              iconSrc={FILTER_CHIP_ICON_SRC.actual}
            />
          ))}
        </div>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Слои"
        iconSrc="/images/ui/filter.png"
        showReset={reportLayersFilterActive}
        onReset={() => setReportLayers(DEFAULT_REPORT_LAYERS)}
      >
        <div className="flex flex-wrap gap-2" role="group" aria-label="Слои сумм">
          {REPORT_LAYER_FILTER_OPTIONS.map((option) => (
            <QuickFilterChip
              key={option.key}
              label={option.label}
              ariaLabel={option.description}
              active={reportLayers[option.key as ReportLayerKey]}
              onClick={() => toggleReportLayerKey(option.key)}
              iconSrc={
                option.key === "fact"
                  ? FILTER_CHIP_ICON_SRC.actual
                  : option.key === "budgets"
                    ? FILTER_CHIP_ICON_SRC.goals
                    : option.key === "overdue"
                      ? FILTER_CHIP_ICON_SRC.statusPending
                      : FILTER_CHIP_ICON_SRC.planned
              }
            />
          ))}
        </div>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Активы и обязательства"
        iconSrc="/images/navigation/assets.png"
        showReset={selectedItemIds.size > 0}
        onReset={() => {
          setSelectedItemIds(new Set());
          setItemFilterResetKey((k) => k + 1);
          triggerChartRefetch();
        }}
      >
        <PopularFilterChips
          options={itemsForSelector}
          getOptionKey={(item) => item.id}
          getOptionLabel={(item) => item.name}
          getOptionCount={(item) => getFilterItemCount(item.id)}
          selectedKeys={new Set<string | number>(selectedItemIds)}
          onToggleKey={(key) => {
            const id = Number(key);
            setSelectedItemIds((prev) => {
              const next = new Set(prev);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              return next;
            });
            triggerChartRefetch();
          }}
          otherLabel="Другие активы"
          otherIconSrc="/images/navigation/assets.png"
          searchPlaceholder="Активы и обязательства"
          emptyMessage="Нет активов"
          noResultsMessage="Ничего не найдено"
          renderChipIcon={(item) => (
            <AssetItemIcon
              item={item}
              counterparty={getCounterpartyForItemId(item.id)}
              apiBase={API_BASE}
              size={16}
              fallbackIconColor={ACTIVE_TEXT_DARK}
            />
          )}
          renderSearchOption={(item) => (
            <MobileAssetSearchOption
              item={item}
              counterparty={getCounterpartyForItemId(item.id)}
              getBalanceCents={getItemDisplayBalanceCents}
              apiBase={API_BASE}
            />
          )}
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Контрагенты"
        iconSrc="/images/navigation/contacts.png"
        showReset={selectedCounterpartyIds.size > 0}
        onReset={() => {
          setSelectedCounterpartyIds(new Set());
          triggerChartRefetch();
        }}
      >
        <PopularFilterChips
          options={selectableCounterparties}
          getOptionKey={(cp) => cp.id}
          getOptionLabel={(cp) => buildCounterpartyDisplayName(cp)}
          getOptionCount={(cp) => counterpartyTxCounts.get(cp.id) ?? 0}
          selectedKeys={new Set<string | number>(selectedCounterpartyIds)}
          onToggleKey={(key) => {
            const id = Number(key);
            setSelectedCounterpartyIds((prev) => {
              const next = new Set(prev);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              return next;
            });
            triggerChartRefetch();
          }}
          otherLabel="Другие контрагенты"
          otherIconSrc="/images/navigation/contacts.png"
          searchPlaceholder="Контрагент"
          emptyMessage="Нет контрагентов"
          noResultsMessage="Ничего не найдено"
          renderChipIcon={(cp) => (
            <CounterpartyIconImage
              counterparty={cp}
              apiBase={API_BASE}
              size={16}
              fallbackIconColor={ACTIVE_TEXT_DARK}
            />
          )}
          renderSearchOption={(cp) => (
            <>
              <CounterpartyIconImage
                counterparty={cp}
                apiBase={API_BASE}
                size={32}
                fallbackIconColor={ACTIVE_TEXT_DARK}
              />
              <span className="min-w-0 flex-1 break-words text-base">
                {buildCounterpartyDisplayName(cp)}
              </span>
            </>
          )}
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Категории"
        iconSrc="/images/navigation/categories.png"
        showReset={selectedCategoryFilterKeys.size > 0}
        onReset={() => {
          setSelectedCategoryFilterKeys(new Set());
          triggerChartRefetch();
        }}
      >
        <PopularFilterChips
          options={categoryFilterOptions}
          getOptionKey={(opt) => opt.key}
          getOptionLabel={(opt) => opt.label}
          getChipLabel={(opt) => opt.leafLabel}
          getOptionCount={(opt) => categoryTxCountsById.get(opt.id) ?? 0}
          selectedKeys={new Set<string | number>(selectedCategoryFilterKeys)}
          onToggleKey={(key) => {
            const option = categoryFilterOptions.find((opt) => opt.key === key);
            if (!option) return;
            toggleCategoryFilterSelection({
              l1: option.l1,
              l2: option.l2,
              l3: option.l3,
            });
          }}
          otherLabel="Другие категории"
          otherIconSrc="/images/navigation/categories.png"
          searchPlaceholder="Категория"
          emptyMessage="Нет категорий"
          noResultsMessage="Ничего не найдено"
          renderChipIcon={(opt) => (
            <CategoryIconImage
              categoryId={opt.id}
              categoryLookup={categoryLookup}
              apiBase={API_BASE}
              size={16}
              fallbackIconColor={ACTIVE_TEXT_DARK}
            />
          )}
          renderSearchOption={(opt) => (
            <>
              <CategoryIconImage
                categoryId={opt.id}
                categoryLookup={categoryLookup}
                apiBase={API_BASE}
                size={32}
                fallbackIconColor={ACTIVE_TEXT_DARK}
              />
              <span className="min-w-0 flex-1 break-words text-base">
                {opt.label}
              </span>
            </>
          )}
        />
      </FilterSectionTitle>
    </>
  );

  const readoutIndex =
    hoverIndex != null
      ? hoverIndex
      : actualLastIndex >= 0
        ? actualLastIndex
        : Math.max(0, chartData.length - 1);
  const readoutPeriod = chartData[readoutIndex] ?? null;

  const selectedDotIndex =
    hoverIndex != null
      ? hoverIndex
      : actualLastIndex >= 0
        ? actualLastIndex
        : -1;
  const dotPoints = showFactSeries ? chartPoints : chartPointsForecast;
  const dotIncomePoints = showFactSeries
    ? chartPointsIncome
    : chartPointsForecastIncome;
  const dotExpensePoints = showFactSeries
    ? chartPointsExpense
    : chartPointsForecastExpense;

  const periodIndexByKey = useMemo(
    () => new Map(chartPeriodPoints.map((p, i) => [p.periodKey, i])),
    [chartPeriodPoints]
  );
  const useForecastForPlates = showCombinedSeries;
  const plateValueAt = (
    metricKey: "income" | "expense" | "balance",
    periodKey: string
  ): number | null => {
    const idx = periodIndexByKey.get(periodKey);
    if (idx == null) return null;
    if (metricKey === "balance") {
      if (useForecastForPlates) {
        return (
          (chartDataForecastIncome[idx]?.sumRubCents ?? 0) -
          (chartDataForecastExpense[idx]?.sumRubCents ?? 0)
        );
      }
      return chartDataBalance[idx]?.balanceRubCents ?? 0;
    }
    if (metricKey === "income") {
      return useForecastForPlates
        ? (chartDataForecastIncome[idx]?.sumRubCents ?? 0)
        : (chartDataIncome[idx]?.sumRubCents ?? 0);
    }
    return useForecastForPlates
      ? (chartDataForecastExpense[idx]?.sumRubCents ?? 0)
      : (chartDataExpense[idx]?.sumRubCents ?? 0);
  };
  const visibleClickedPeriodKeys = clickedChartPeriodKeys.filter((pk) =>
    periodIndexByKey.has(pk)
  );
  const platePeriodKeys =
    visibleClickedPeriodKeys.length > 0
      ? visibleClickedPeriodKeys
      : readoutPeriod?.periodKey
        ? [readoutPeriod.periodKey]
        : [];
  const plateFreeRemainderValues = platePeriodKeys.map((periodKey) => {
    const income = plateValueAt("income", periodKey);
    const expense = plateValueAt("expense", periodKey);
    if (income == null || expense == null) return null;
    return income - expense;
  });
  const allPlateMetrics = [
    {
      key: "income" as const,
      title: "Доход",
      gradient: INCOME_SECTION_GRADIENT,
      positiveIsGood: true,
    },
    {
      key: "expense" as const,
      title: "Расход",
      gradient: LIABILITY_SECTION_GRADIENT,
      positiveIsGood: false,
    },
  ];
  const plateMetrics = isBoth
    ? allPlateMetrics
    : allPlateMetrics.filter(
        (metric) =>
          metric.key === (reportKind === "INCOME" ? "income" : "expense")
      );
  const platesGridClass = "flex flex-col gap-3";

  const plateLinkPeriodRange = (() => {
    const ranges = platePeriodKeys
      .map((periodKey) => getPeriodDateRange(periodKey, granularity))
      .filter(
        (range): range is { startKey: string; endKey: string } => range != null
      );
    if (ranges.length === 0) return null;
    return {
      startKey: ranges.reduce(
        (min, range) => (range.startKey < min ? range.startKey : min),
        ranges[0].startKey
      ),
      endKey: ranges.reduce(
        (max, range) => (range.endKey > max ? range.endKey : max),
        ranges[0].endKey
      ),
    };
  })();
  const plateLinkBucket: CashflowPresetBucket = (() => {
    const { fact, planned, overdue } = reportLayers;
    if (!overdue) {
      if (fact && planned) return "fact_plan";
      if (fact) return "actual";
      return "planned";
    }
    if (fact && planned) return "fact_plan_overdue";
    if (fact) return "fact_overdue";
    if (planned) return "planned_overdue";
    return "overdue";
  })();

  const togglePlateExpanded = (key: "income" | "expense") => {
    setExpandedPlates((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const toggleCategoryExpanded = (id: number) => {
    setExpandedCategoryIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const filterCategoryNodesByActiveIds = (
    nodes: CategoryNode[],
    direction: "INCOME" | "EXPENSE",
    activeIds: Set<number>
  ): CategoryNode[] =>
    nodes.flatMap((node) => {
      if (
        node.enabled === false ||
        node.archived_at ||
        (node.scope !== direction && node.scope !== "BOTH")
      ) {
        return [];
      }
      const children = node.children
        ? filterCategoryNodesByActiveIds(node.children, direction, activeIds)
        : [];
      if (!activeIds.has(node.id) && children.length === 0) return [];
      const next: CategoryNode = { ...node };
      if (children.length > 0) next.children = children;
      else delete next.children;
      return [next];
    });

  const activeCategoryIdsForDirection = (direction: "INCOME" | "EXPENSE") => {
    const ids = new Set<number>();
    const periodKeySet = new Set(platePeriodKeys);
    if (periodKeySet.size === 0) return ids;
    visibleChartTxList.forEach((tx) => {
      if (tx.is_split_parent || tx.direction !== direction) return;
      if (tx.category_id == null) return;
      const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
      if (!dateKey) return;
      const periodKey = isOpenPlannedTransaction(tx)
        ? resolveOpenPlanForecastPeriodKey({
            planDateKey: dateKey,
            todayKey,
            granularity,
            chartPeriodKeys: platePeriodKeys,
          })
        : getPeriodKey(dateKey, granularity);
      if (!periodKey || !periodKeySet.has(periodKey)) return;
      const currencyCode =
        itemsById.get(tx.primary_item_id)?.currency_code ?? "RUB";
      if (
        getBaseEquivalentCents(
          tx,
          currencyCode,
          chartRatesByDate,
          baseCurrency
        ) === null
      ) {
        return;
      }
      ids.add(tx.category_id);
    });
    budgetGapEntries.forEach((entry) => {
      if (entry.direction !== direction) return;
      const periodKey = getPeriodKey(entry.endKey, granularity);
      if (!periodKey || !periodKeySet.has(periodKey)) return;
      ids.add(entry.categoryId);
    });
    return ids;
  };

  const plateCategoryBreakdownIncome = useMemo(() => {
    if (platePeriodKeys.length === 0) {
      return {
        rows: [] as CategoryRow[],
        totals: new Map<number, Record<string, number>>(),
      };
    }
    return buildCategoryBreakdownByPeriod(
      visibleChartTxList,
      "INCOME",
      platePeriodKeys,
      granularity,
      itemsById,
      chartRatesByDate,
      categoryById,
      todayKey,
      budgetGapEntries,
      baseCurrency
    );
  }, [
    platePeriodKeys,
    visibleChartTxList,
    granularity,
    itemsById,
    chartRatesByDate,
    categoryById,
    todayKey,
    budgetGapEntries,
    baseCurrency,
  ]);
  const plateCategoryBreakdownExpense = useMemo(() => {
    if (platePeriodKeys.length === 0) {
      return {
        rows: [] as CategoryRow[],
        totals: new Map<number, Record<string, number>>(),
      };
    }
    return buildCategoryBreakdownByPeriod(
      visibleChartTxList,
      "EXPENSE",
      platePeriodKeys,
      granularity,
      itemsById,
      chartRatesByDate,
      categoryById,
      todayKey,
      budgetGapEntries,
      baseCurrency
    );
  }, [
    platePeriodKeys,
    visibleChartTxList,
    granularity,
    itemsById,
    chartRatesByDate,
    categoryById,
    todayKey,
    budgetGapEntries,
    baseCurrency,
  ]);
  const incomeCategoryTree = filterCategoryNodesByActiveIds(
    categoryNodes,
    "INCOME",
    activeCategoryIdsForDirection("INCOME")
  );
  const expenseCategoryTree = filterCategoryNodesByActiveIds(
    categoryNodes,
    "EXPENSE",
    activeCategoryIdsForDirection("EXPENSE")
  );

  const renderGrowthBadge = (percent: number | null, positiveIsGood: boolean) => {
    if (percent == null) return null;
    const good = percent !== 0 ? (percent > 0) === positiveIsGood : null;
    return (
      <span
        className={`${CHIP_SHELL_CLASS} tabular-nums`}
        style={{
          backgroundColor:
            good == null
              ? "rgba(148, 163, 184, 0.22)"
              : good
                ? GREEN_FILL
                : RED_FILL,
          color: "rgba(255, 255, 255, 0.75)",
        }}
      >
        <span
          className="font-semibold"
          style={{
            color:
              good == null
                ? "rgba(255, 255, 255, 0.75)"
                : good
                  ? GREEN
                  : RED,
          }}
        >
          {formatChangePercent(percent)}
        </span>
      </span>
    );
  };

  const renderAmountValue = (value: number | null) => (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span>{value == null ? "–" : formatSignedValue(value, formatRub)}</span>
      {value != null && baseCurrency ? (
        <CurrencyChip code={baseCurrency} className="shrink-0" />
      ) : null}
    </span>
  );

  const renderAmountFlow = (
    values: (number | null)[],
    positiveIsGood: boolean
  ) => {
    const percent =
      values.length === 2 &&
      values[0] != null &&
      values[1] != null &&
      values[0] !== 0
        ? ((values[1] - values[0]) / Math.abs(values[0])) * 100
        : null;
    if (values.length === 2) {
      return (
        <>
          {renderAmountValue(values[0])}
          <ArrowRight
            className="size-3.5 shrink-0 opacity-80"
            strokeWidth={1.8}
            aria-hidden
          />
          {renderAmountValue(values[1])}
          {renderGrowthBadge(percent, positiveIsGood)}
        </>
      );
    }
    if (values.length === 1) {
      return renderAmountValue(values[0]);
    }
    return null;
  };

  const chartBusy = loading || chartDataLoading;

  return (
    <>
      <ReportPage
        report="income-expense-by-period"
        title="Доходы и расходы по периодам"
        description="Динамика доходов, расходов и остатка с детализацией по категориям, контрагентам и счетам"
        filterBar={quickFilterBar}
      >
        {loadFailed ? (
          <ReportPanel padded>
            <ReportEmptyState
              report="income-expense-by-period"
              title="Отчёт недоступен"
              description="Попробуйте обновить страницу или выбрать другой период."
            />
          </ReportPanel>
        ) : null}

        {chartBusy ? (
          <>
            <Skeleton
              className="h-[340px] w-full rounded-lg sm:h-[460px]"
              aria-hidden
            />
            <div className={platesGridClass} aria-hidden>
              {plateMetrics.map((metric) => (
                <Skeleton
                  key={metric.key}
                  className="h-[84px] w-full rounded-lg"
                />
              ))}
            </div>
          </>
        ) : (
          <>
        <ReportPanel padded>
          <div className="relative w-full min-w-0">
            {!rangeStartKey || !rangeEndKey ? (
              <div
                className="flex h-[340px] flex-col items-center justify-center gap-2 text-center sm:h-[460px]"
              >
                <p
                  className="text-base font-medium sm:text-lg"
                  style={{ color: ACTIVE_TEXT_DARK }}
                >
                  Выберите период
                </p>
                <p
                  className="max-w-sm text-base leading-5"
                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                >
                  Укажите даты начала и окончания, чтобы построить диаграмму
                  доходов и расходов.
                </p>
              </div>
            ) : chartData.length === 0 ? (
              <div className="flex h-[340px] flex-col items-center justify-center gap-2 text-center sm:h-[460px]">
                <p
                  className="text-base font-medium sm:text-lg"
                  style={{ color: ACTIVE_TEXT_DARK }}
                >
                  Нет данных за выбранный период
                </p>
                <p
                  className="max-w-sm text-base leading-5"
                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                >
                  Измените период или фильтры — и здесь появится динамика
                  доходов и расходов.
                </p>
              </div>
            ) : chartData.length > 0 ? (
              <>
                <div
                  ref={setChartRef}
                  className="relative h-[340px] w-full min-w-0 sm:h-[460px]"
                >
                  <svg
                    ref={svgRef}
                    viewBox={`0 0 ${width} ${height}`}
                    className="h-full w-full cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#7F5CFF]/70"
                    role="img"
                    aria-label="График динамики доходов или расходов. Кликните для выбора периода."
                    onMouseMove={handleChartPointerMove}
                    onMouseLeave={() => setHoverIndex(null)}
                    onClick={handleChartClick}
                  >
                    <defs>
                      <marker
                        id="arrowheadGreenIE"
                        markerWidth="10"
                        markerHeight="7"
                        refX="9"
                        refY="3.5"
                        orient="auto"
                      >
                        <polygon points="0 0, 10 3.5, 0 7" fill={GREEN} />
                      </marker>
                      <marker
                        id="arrowheadRedIE"
                        markerWidth="10"
                        markerHeight="7"
                        refX="9"
                        refY="3.5"
                        orient="auto"
                      >
                        <polygon points="0 0, 10 3.5, 0 7" fill={RED} />
                      </marker>
                      <linearGradient
                        id="incomeExpenseArea"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="0%"
                          stopColor={chartColor}
                          stopOpacity="0.28"
                        />
                        <stop
                          offset="100%"
                          stopColor={chartColor}
                          stopOpacity="0"
                        />
                      </linearGradient>
                      <linearGradient
                        id="incomeAreaGrad"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop offset="0%" stopColor={GREEN} stopOpacity="0.28" />
                        <stop offset="100%" stopColor={GREEN} stopOpacity="0" />
                      </linearGradient>
                      <linearGradient
                        id="expenseAreaGrad"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop offset="0%" stopColor={RED} stopOpacity="0.28" />
                        <stop offset="100%" stopColor={RED} stopOpacity="0" />
                      </linearGradient>
                    </defs>

                    {isBoth ? (
                      <>
                        {balanceBars.map((bar, idx) => (
                          <Fragment key={`balance-${idx}`}>
                            {bar.fact && (
                              <rect
                                x={bar.fact.x}
                                y={bar.fact.y}
                                width={bar.fact.width}
                                height={bar.fact.height}
                                fill={ACCENT}
                                fillOpacity={0.2}
                                rx={3}
                              />
                            )}
                            {bar.plan && (
                              <rect
                                x={bar.plan.x}
                                y={bar.plan.y}
                                width={bar.plan.width}
                                height={bar.plan.height}
                                fill="none"
                                stroke={ACCENT}
                                strokeOpacity={0.75}
                                strokeWidth={1.5}
                                strokeDasharray="4 3"
                                rx={3}
                              />
                            )}
                          </Fragment>
                        ))}
                        {showFactSeries && chartAreaPathIncome && (
                          <path
                            d={chartAreaPathIncome}
                            fill="url(#incomeAreaGrad)"
                          />
                        )}
                        {showFactSeries && chartAreaPathExpense && (
                          <path
                            d={chartAreaPathExpense}
                            fill="url(#expenseAreaGrad)"
                          />
                        )}
                        {showFactSeries && chartLinePathIncome && (
                          <path
                            d={chartLinePathIncome}
                            fill="none"
                            stroke={GREEN}
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}
                        {showFactSeries && chartLinePathExpense && (
                          <path
                            d={chartLinePathExpense}
                            fill="none"
                            stroke={RED}
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}
                        {showCombinedSeries && chartLinePathForecastIncome && (
                          <path
                            d={chartLinePathForecastIncome}
                            fill="none"
                            stroke={GREEN}
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeDasharray="7 6"
                            opacity="0.85"
                          />
                        )}
                        {showCombinedSeries && chartLinePathForecastExpense && (
                          <path
                            d={chartLinePathForecastExpense}
                            fill="none"
                            stroke={RED}
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeDasharray="7 6"
                            opacity="0.85"
                          />
                        )}
                      </>
                    ) : (
                      <>
                        {showFactSeries && chartAreaPath && (
                          <path
                            d={chartAreaPath}
                            fill="url(#incomeExpenseArea)"
                          />
                        )}
                        {showFactSeries && chartLinePath && (
                          <path
                            d={chartLinePath}
                            fill="none"
                            stroke={chartColor}
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}
                        {showCombinedSeries && chartLinePathForecast && (
                          <path
                            d={chartLinePathForecast}
                            fill="none"
                            stroke={chartColor}
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeDasharray="7 6"
                            opacity="0.85"
                          />
                        )}
                      </>
                    )}

                    {chartMin < 0 && isBoth && (
                      <line
                        x1={padding.left}
                        x2={width - padding.right}
                        y1={baselineY}
                        y2={baselineY}
                        stroke={PLACEHOLDER_COLOR_DARK}
                        strokeWidth="1"
                        strokeDasharray="4 4"
                        strokeOpacity="0.45"
                      />
                    )}

                    {arrowFromFirstToSecond && (() => {
                      const { x1, y1, x2, y2, growthRubCents } =
                        arrowFromFirstToSecond;
                      const inset = 14;
                      const yTop = padding.top + 8;
                      const pathD = `M ${x1} ${y1 + inset} L ${x1} ${yTop} L ${x2} ${yTop} L ${x2} ${y2 - inset}`;
                      const positiveIsGood = reportKind !== "EXPENSE";
                      const arrowColor =
                        (growthRubCents >= 0) === positiveIsGood ? GREEN : RED;
                      const markerEnd =
                        (growthRubCents >= 0) === positiveIsGood
                          ? "url(#arrowheadGreenIE)"
                          : "url(#arrowheadRedIE)";
                      return (
                        <g>
                          <path
                            d={pathD}
                            fill="none"
                            stroke={arrowColor}
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            markerEnd={markerEnd}
                          />
                        </g>
                      );
                    })()}

                    {markerPointsForClickedPeriods.map((m) => (
                      <g key={m.periodKey}>
                        <line
                          x1={m.x}
                          x2={m.x}
                          y1={padding.top}
                          y2={padding.top + innerHeight}
                          stroke={PLACEHOLDER_COLOR_DARK}
                          strokeDasharray="4 6"
                          strokeOpacity={0.6}
                        />
                        <circle
                          cx={m.x}
                          cy={m.y}
                          r={11}
                          fill={ACCENT2}
                        />
                        <text
                          x={m.x}
                          y={m.y}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize="12"
                          fontWeight={600}
                          fill={ACTIVE_TEXT_DARK}
                        >
                          {m.label}
                        </text>
                      </g>
                    ))}

                    {hoverIndex != null && hoverPoint && (
                      <line
                        x1={hoverPoint.x}
                        x2={hoverPoint.x}
                        y1={padding.top}
                        y2={padding.top + innerHeight}
                        stroke={PLACEHOLDER_COLOR_DARK}
                        strokeWidth="1"
                        strokeDasharray="3 3"
                        pointerEvents="none"
                      />
                    )}

                    {!isBoth &&
                      selectedDotIndex >= 0 &&
                      dotPoints[selectedDotIndex] && (
                        <circle
                          cx={dotPoints[selectedDotIndex]!.x}
                          cy={dotPoints[selectedDotIndex]!.y}
                          r="4.5"
                          fill={
                            dotPoints[selectedDotIndex]!.value >= 0
                              ? chartColor
                              : RED
                          }
                          stroke="#14152F"
                          strokeWidth="1.5"
                        />
                      )}
                    {isBoth && selectedDotIndex >= 0 && (
                      <>
                        {dotIncomePoints[selectedDotIndex] && (
                          <circle
                            cx={dotIncomePoints[selectedDotIndex]!.x}
                            cy={dotIncomePoints[selectedDotIndex]!.y}
                            r="4.5"
                            fill={GREEN}
                            stroke="#14152F"
                            strokeWidth="1.5"
                          />
                        )}
                        {dotExpensePoints[selectedDotIndex] && (
                          <circle
                            cx={dotExpensePoints[selectedDotIndex]!.x}
                            cy={dotExpensePoints[selectedDotIndex]!.y}
                            r="4.5"
                            fill={RED}
                            stroke="#14152F"
                            strokeWidth="1.5"
                          />
                        )}
                      </>
                    )}

                    {periodMarks.map((mark, idx) => (
                      <text
                        key={`${mark.label}-${idx}`}
                        x={mark.x}
                        y={height - 10}
                        textAnchor={
                          idx === 0
                            ? "start"
                            : idx === periodMarks.length - 1
                              ? "end"
                              : "middle"
                        }
                        fontSize="13"
                        fontWeight={400}
                        fill={PLACEHOLDER_COLOR_DARK}
                      >
                        {mark.label}
                      </text>
                    ))}
                  </svg>
                </div>
                {(() => {
                  const renderPeriodChip = (
                    periodKey: string,
                    selected: boolean
                  ) => {
                    const label = formatFullPeriodLabel(periodKey, granularity);
                    const className =
                      "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[9px] px-2 text-sm font-medium leading-none text-white/95 transition-transform active:scale-[0.97] max-[350px]:gap-1 max-[350px]:px-1 max-[350px]:text-xs min-[380px]:px-2.5 min-[380px]:text-sm min-[460px]:h-11 min-[460px]:gap-2 min-[460px]:px-3.5 min-[460px]:text-base sm:h-12 sm:rounded-[11px] sm:px-5 sm:text-lg";
                    const content = (
                      <>
                        <Image
                          src="/images/assistant-prompts/scheduled.png"
                          alt=""
                          width={20}
                          height={20}
                          unoptimized
                          draggable={false}
                          className="size-3.5 shrink-0 object-contain max-[350px]:size-3 min-[380px]:size-4 min-[460px]:size-5"
                        />
                        <span className="whitespace-nowrap">{label}</span>
                      </>
                    );
                    if (selected) {
                      return (
                        <button
                          type="button"
                          onClick={() =>
                            setClickedChartPeriodKeys((prev) =>
                              prev.filter((key) => key !== periodKey)
                            )
                          }
                          aria-label={`Убрать период ${label}`}
                          className={className}
                          style={{ backgroundColor: ACCENT2 }}
                        >
                          {content}
                        </button>
                      );
                    }
                    return (
                      <span
                        className={className}
                        style={{ backgroundColor: ACCENT_FILL_LIGHT }}
                      >
                        {content}
                      </span>
                    );
                  };
                  if (visibleClickedPeriodKeys.length > 0) {
                    return (
                      <div className="mt-3 flex flex-nowrap items-center justify-center gap-1.5 max-[350px]:gap-1 sm:gap-2">
                        {visibleClickedPeriodKeys.map((periodKey, index) => (
                          <Fragment key={periodKey}>
                            {index > 0 ? (
                              <ArrowRight
                                className="size-3.5 shrink-0 text-white/60 max-[350px]:size-3 min-[460px]:size-4 sm:size-5"
                                strokeWidth={1.8}
                                aria-hidden
                              />
                            ) : null}
                            {renderPeriodChip(periodKey, true)}
                          </Fragment>
                        ))}
                      </div>
                    );
                  }
                  if (!readoutPeriod?.periodKey) return null;
                  return (
                    <div className="mt-3 flex items-center justify-center">
                      {renderPeriodChip(readoutPeriod.periodKey, false)}
                    </div>
                  );
                })()}
              </>
            ) : null}
          </div>
        </ReportPanel>

        {chartData.length > 0 && !loadFailed ? (
          <div className={platesGridClass}>
            {plateMetrics.map((metric) => {
              const values = platePeriodKeys.map((periodKey) =>
                plateValueAt(metric.key, periodKey)
              );
              const plateKey = metric.key;
              const isExpanded = expandedPlates.has(plateKey);
              const toggle = () => togglePlateExpanded(plateKey);
              const sign = plateKey === "income" ? "+" : "−";
              const signColor = plateKey === "income" ? GREEN : RED;
              const headerContent = (
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span
                    className="shrink-0 text-[28px] font-semibold leading-7"
                    style={{ color: signColor }}
                  >
                    {sign}
                  </span>
                  <div
                    className={cn(
                      "flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 font-semibold leading-7 tabular-nums",
                      values.length > 1
                        ? "text-lg sm:text-[28px]"
                        : "text-[24px] sm:text-[28px]"
                    )}
                    style={{ color: signColor }}
                  >
                    {renderAmountFlow(values, metric.positiveIsGood)}
                  </div>
                </div>
              );
              const breakdown =
                metric.key === "income"
                  ? plateCategoryBreakdownIncome
                  : plateCategoryBreakdownExpense;
              const treeNodes =
                metric.key === "income"
                  ? incomeCategoryTree
                  : expenseCategoryTree;
              return (
                <MobileCardPress
                  key={metric.key}
                  className="overflow-hidden rounded-[10px]"
                >
                  <div
                    className="flex items-center gap-3 px-6 py-[18px]"
                    style={{ background: metric.gradient }}
                  >
                    <button
                      type="button"
                      onClick={toggle}
                      aria-expanded={isExpanded}
                      aria-label={
                        isExpanded
                          ? `Свернуть ${metric.title.toLowerCase()}`
                          : `Раскрыть ${metric.title.toLowerCase()}`
                      }
                      className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-none"
                    >
                      {headerContent}
                    </button>
                    <button
                      type="button"
                      data-card-press-ignore
                      onClick={toggle}
                      aria-label={
                        isExpanded
                          ? `Свернуть ${metric.title.toLowerCase()}`
                          : `Раскрыть ${metric.title.toLowerCase()}`
                      }
                      aria-expanded={isExpanded}
                      className="grid size-11 shrink-0 place-items-center rounded-[8px] text-white/85 active:bg-white/10"
                    >
                      <Image
                        src="/images/navigation/expand.png"
                        alt=""
                        width={24}
                        height={24}
                        unoptimized
                        draggable={false}
                        className={cn(
                          "size-6 object-contain transition-transform",
                          isExpanded && "rotate-180"
                        )}
                      />
                    </button>
                  </div>
                  {isExpanded ? (
                    <div
                      className="px-6 py-[18px]"
                      style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
                    >
                      {treeNodes.length === 0 ? (
                        <p className="text-base leading-5 text-white/60">
                          Нет операций
                        </p>
                      ) : (
                        <ReportCategoryTree
                          nodes={treeNodes}
                          direction={
                            metric.key === "income" ? "INCOME" : "EXPENSE"
                          }
                          categoryLookup={categoryLookup}
                          apiBase={API_BASE}
                          totals={breakdown.totals}
                          periodKeys={platePeriodKeys}
                          expandedIds={expandedCategoryIds}
                          onToggle={toggleCategoryExpanded}
                          linkPeriodRange={plateLinkPeriodRange}
                          linkBucket={plateLinkBucket}
                        />
                      )}
                    </div>
                  ) : null}
                </MobileCardPress>
              );
            })}
            {(() => {
              const referenceValue =
                [...plateFreeRemainderValues]
                  .reverse()
                  .find((value): value is number => value != null) ?? 0;
              const isNegative = referenceValue < 0;
              const tone = isNegative ? RED : GREEN;
              const fill = isNegative
                ? "rgba(251, 76, 79, 0.22)"
                : "rgba(52, 211, 153, 0.22)";
              return (
                <div className="flex justify-center">
                  <div
                    className="inline-flex max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-[9px] px-3.5 py-1.5 text-xl font-semibold leading-7 tabular-nums sm:text-2xl"
                    style={{ backgroundColor: fill, color: tone }}
                  >
                    {renderAmountFlow(plateFreeRemainderValues, true)}
                  </div>
                </div>
              );
            })()}
          </div>
        ) : null}
          </>
        )}
      </ReportPage>
      <ReportFilterPortal active={hasAnyFilter} onReset={resetAllFilters}>
        {settingsForm}
      </ReportFilterPortal>
      <PeriodRangeSheet
        open={periodSheetOpen}
        onOpenChange={setPeriodSheetOpen}
        startKey={rangeStartKey}
        endKey={rangeEndKey}
        onApply={applyPeriodRange}
        title="Период"
      />
      <WidgetFilterDialog
        open={layersFilterOpen}
        onOpenChange={setLayersFilterOpen}
        title="Слои сумм"
        options={REPORT_LAYER_FILTER_OPTIONS}
        selectedKeys={reportLayersSelectedKeys}
        onToggleKey={toggleReportLayerKey}
      />
    </>
  );
}
