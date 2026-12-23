"use client";

import { buildCounterpartyDisplayName } from "@/lib/counterparty-utils";
import { formatTransactionTimeLabel, todayDateKey, transactionDateKey } from "@/lib/timezone";
import {
  isOpenPlannedTransaction,
  resolveOpenPlanForecastPeriodKey,
} from "@/lib/forecast-plan";
import { CASHFLOW_LAYER_FILTER_OPTIONS } from "@/lib/dashboard-layers";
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
import { useSession } from "next-auth/react";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";

import {
  API_BASE,
  fetchCategories,
  fetchCounterparties,
  fetchFxRates,
  fetchItems,
  fetchTransactionsPage,
  FxRateOut,
  ItemOut,
  TransactionOut,
} from "@/lib/api";
import { minorToRubCents } from "@/lib/amount-rub";
import { DateField } from "@/components/ui/form-field";
import { useAccountingStart } from "@/components/accounting-start-context";
import { ItemSelector } from "@/components/item-selector";
import { CategorySelector } from "@/components/category-selector";
import { CounterpartySelector } from "@/components/counterparty-selector";
import { FilterSectionTitle } from "@/components/filter-section-title";
import { MobileFilterChips } from "@/components/mobile-filter-chips";
import { SimpleMobileFilterBar } from "@/components/simple-mobile-filter-bar";
import { useSidebar } from "@/components/ui/sidebar-context";
import { QuickFilterChip } from "@/components/quick-filter-chip";
import {
  ReportChartHint,
  ReportChartLegend,
  ReportChartReadout,
  ReportFilterPortal,
  ReportPage,
  ReportPanel,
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
  ACTIVE_TEXT_DARK,
  BACKGROUND_DT,
  GREEN,
  MODAL_BG,
  PLACEHOLDER_COLOR_DARK,
  RED,
  TX_HEADER_EXPENSE_BG,
  TX_HEADER_INCOME_BG,
} from "@/lib/colors";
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
import { ChevronDown, ChevronRight, MessageSquare } from "lucide-react";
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
import { buildItemTransactionCounts } from "@/lib/item-utils";
import { buildCounterpartyTransactionCounts, getCounterpartyImageUrlCandidates } from "@/lib/counterparty-utils";
import { AssetItemIcon } from "@/components/asset-item-icon";
import { CounterpartyIconImage } from "@/components/counterparty-icon-image";

function formatDateLabel(dateKey: string) {
  const [y, m, d] = dateKey.split("-");
  return `${d}.${m}.${y}`;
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
      <span className="text-xs" style={{ color: PLACEHOLDER_COLOR_DARK, fontWeight: 400 }}>{timeLabel}</span>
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

/** Слои сумм отчёта: те же тексты, что у фильтра виджета «Доходы и расходы», без бюджетов. */
type ReportLayerKey = "fact" | "planned" | "overdue";
type ReportLayers = Record<ReportLayerKey, boolean>;

const DEFAULT_REPORT_LAYERS: ReportLayers = {
  fact: true,
  planned: true,
  overdue: true,
};

const REPORT_LAYER_FILTER_OPTIONS: WidgetFilterOption[] =
  CASHFLOW_LAYER_FILTER_OPTIONS.filter((option) => option.key !== "budgets");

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
  todayKey?: string
): { rows: CategoryRow[]; totals: Map<number, Record<string, number>> } {
  const filteredTxs = txs.filter(
    (tx) => tx.direction === direction && tx.is_split_parent !== true
  );
  const rows = buildCategoryRows(filteredTxs, categoryById);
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
    const rubCents = getRubEquivalentCents(tx, currencyCode, ratesByDate);
    if (rubCents === null) return;
    const sign = direction === "EXPENSE" ? -1 : 1;
    const value = Math.abs(rubCents) * sign;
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
  const targetLabels = 7;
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
      marks.push({
        label: last?.label ?? "",
        x: padding.left + innerWidth,
        index: periodPoints.length - 1,
      });
    }
  }
  return marks;
}

function buildCategoryRows(
  txs: TransactionOut[],
  categoryById: Map<number, CategoryNode>
) {
  const tree = new Map<number, Map<number, Set<number>>>();
  const labels = new Map<number, string>();
  const resolveTrail = buildCategoryTrailResolver(categoryById);

  txs.forEach((tx) => {
    const categoryId = tx.category_id;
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
  });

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

/** Возвращает эквивалент суммы транзакции в рублях (копейки). tx.amount — в валюте primary-счёта (копейки/центы). */
function getRubEquivalentCents(
  tx: TransactionOut,
  currencyCode: string,
  ratesByDate: Record<string, FxRateOut[]>
) {
  const code = (currencyCode || "RUB").toUpperCase();
  if (code === "RUB") return minorToRubCents(tx.amount, code, 1);
  const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
  if (!dateKey) return null;
  const rate = ratesByDate[dateKey]?.find((rate) => rate.char_code === code)?.rate ?? null;
  return minorToRubCents(tx.amount, code, rate);
}

function buildCategoryMatrix(
  txs: TransactionOut[],
  itemsById: Map<number, ItemOut>,
  ratesByDate: Record<string, FxRateOut[]>,
  categoryById: Map<number, CategoryNode>,
  monthKeysOverride?: string[]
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
    const rubCents = getRubEquivalentCents(tx, currencyCode, ratesByDate);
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
      const rate =
        code.toUpperCase() === "RUB"
          ? 1
          : chartRatesByDate[dateKey]?.find((r) => r.char_code === code.toUpperCase())?.rate ?? null;
      const rubCents = minorToRubCents(tx.amount, code, rate);
      return rubCents == null ? 0 : Math.abs(rubCents);
    },
    [itemsById, chartRatesByDate]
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
    <div className="relative rounded-lg overflow-hidden border-0 outline-none mb-4" style={{ backgroundColor: MODAL_BG }}>
      <div className="px-0">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr style={{ color: PLACEHOLDER_COLOR_DARK, backgroundColor: BACKGROUND_DT }}>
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
                                          <span className="text-xs">{tx.comment.trim()}</span>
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
  const { data: session } = useSession();
  const { openFilters } = useSidebar();
  const openFiltersPanel = useOpenReportFilters();
  const { accountingStartDate } = useAccountingStart();
  // «Сегодня» — по выбранному поясу отображения (сутки 00:00–24:00).
  const todayKey = todayDateKey();

  const [items, setItems] = useState<ItemOut[]>([]);
  const [counterparties, setCounterparties] = useState<Awaited<ReturnType<typeof fetchCounterparties>>>([]);
  const [categoryNodes, setCategoryNodes] = useState<CategoryNode[]>([]);
  const [loading, setLoading] = useState(false);
  const [chartDataLoading, setChartDataLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Chart report settings
  const [reportKind, setReportKind] = useState<"BOTH" | "INCOME" | "EXPENSE">("BOTH");
  const [historyPreset, setHistoryPreset] = useState<HistoryPresetKey>("last_month");
  const [forecastPreset, setForecastPreset] = useState<ForecastPresetKey>("next_month");
  const [rangeStart, setRangeStart] = useState("");
  const [rangeEnd, setRangeEnd] = useState("");
  const [granularity, setGranularity] = useState<ReportPeriodGranularity>("month");
  const [reportLayers, setReportLayers] = useState<ReportLayers>(DEFAULT_REPORT_LAYERS);
  const [layersFilterOpen, setLayersFilterOpen] = useState(false);
  /** Твёрдая линия — факт; пунктир — сумма выбранных слоёв (факт + планы). */
  const showFactSeries = reportLayers.fact;
  const showCombinedSeries = reportLayers.planned || reportLayers.overdue;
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
    if (key !== "fact" && key !== "planned" && key !== "overdue") return;
    setReportLayers((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      // Хотя бы один слой должен остаться выбранным.
      if (!next.fact && !next.planned && !next.overdue) return prev;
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

  useEffect(() => {
    if (!session) return;
    let active = true;
    setLoading(true);
    setError(null);

    Promise.all([
      fetchItems({ includeClosed: true, includeArchived: true }),
      fetchCategories(),
      fetchCounterparties().catch(() => []),
    ])
      .then(([itemsData, categoryData, counterpartiesData]) => {
        if (!active) return;
        setItems(itemsData);
        setCategoryNodes(categoryData);
        setCounterparties(counterpartiesData);
      })
      .catch((e: unknown) => {
        if (!active) return;
        setError(
          e && typeof e === "object" && "message" in e
            ? String((e as { message: string }).message)
            : "Не удалось загрузить транзакции и справочник активов."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [session]);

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
  const itemsForSelector = useMemo(() => items, [items]);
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
          const [itemsData, categoryData, counterpartiesData] = await Promise.all([
            fetchItems({ includeClosed: true, includeArchived: true }),
            fetchCategories(),
            fetchCounterparties().catch(() => []),
          ]);
          setItems(itemsData);
          setCategoryNodes(categoryData);
          setCounterparties(counterpartiesData);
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
      const code = itemsById.get(tx.primary_item_id)?.currency_code ?? "RUB";
      if (code === "RUB") return;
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
  }, [visibleChartTxList, itemsById]);

  const chartPeriodPoints = useMemo(() => {
    if (!rangeStartKey || !rangeEndKey) return [];
    return listPeriodsInRange(rangeStartKey, rangeEndKey, granularity);
  }, [rangeStartKey, rangeEndKey, granularity]);

  const sumTxToRubCents = useCallback(
    (tx: TransactionOut) => {
      const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
      if (!dateKey) return 0;
      const code = itemsById.get(tx.primary_item_id)?.currency_code ?? "RUB";
      const rate =
        code.toUpperCase() === "RUB"
          ? 1
          : chartRatesByDate[dateKey]?.find((r) => r.char_code === code.toUpperCase())?.rate ?? null;
      const rubCents = minorToRubCents(tx.amount, code, rate);
      return rubCents == null ? 0 : Math.abs(rubCents);
    },
    [itemsById, chartRatesByDate]
  );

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
    return map;
  }, [visibleChartTxList, chartPeriodPoints, resolveForecastTxPeriodKey, sumTxToRubCents]);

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
    return map;
  }, [visibleChartTxList, chartPeriodPoints, resolveForecastTxPeriodKey, sumTxToRubCents]);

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
  const padding = { top: 24, right: 0, bottom: 44, left: 0 };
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
  const allValues = forecastValues.length ? [...chartValues, ...forecastValues] : chartValues;
  const maxChartVal = allValues.length ? Math.max(...allValues, 0) : 0;
  // Масштаб по выбранным слоям: если «Факт» выключен, ориентируемся на пунктир.
  const scaleIncomeValues = showFactSeries ? incomeValues : forecastIncomeValues;
  const scaleExpenseValues = showFactSeries ? expenseValues : forecastExpenseValues;
  const scaleBalanceValues = showFactSeries
    ? balanceValues
    : forecastIncomeValues.map((value, index) => value - (forecastExpenseValues[index] ?? 0));
  const minBalanceVal = isBoth && scaleBalanceValues.length ? Math.min(...scaleBalanceValues, 0) : 0;
  const maxIncomeExpense = isBoth
    ? Math.max(
        ...(scaleIncomeValues.length ? scaleIncomeValues : [0]),
        ...(scaleExpenseValues.length ? scaleExpenseValues : [0]),
        0
      )
    : maxChartVal;
  const rangePadding = Math.max(Math.max(maxChartVal, maxIncomeExpense) * 0.12, 1);
  const paddedMax = maxIncomeExpense + rangePadding;
  const paddedMin = isBoth ? Math.min(minBalanceVal - rangePadding, 0) : 0;
  const chartTicks = buildChartTicks(paddedMin, paddedMax);
  const chartMin = chartTicks[0] ?? paddedMin;
  const chartMax = chartTicks[chartTicks.length - 1] ?? paddedMax;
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
  const baselineY = valueToY(0);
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
        const barWidth = Math.max(4, periodSpan * 0.35);
        const barCenterX = x;
        const balanceRub = point.balanceRubCents / 100;
        const yZero = baselineY;
        const yBalance = valueToY(balanceRub);
        const barTop = Math.min(yZero, yBalance);
        const barBottom = Math.max(yZero, yBalance);
        const barHeight = Math.max(2, barBottom - barTop);
        return {
          x: barCenterX - barWidth / 2,
          y: barTop,
          width: barWidth,
          height: barHeight,
          balanceRubCents: point.balanceRubCents,
          balanceRub,
        };
      })
    : [];
  const periodMarks = buildPeriodMarks(
    chartData.map((d) => ({
      periodKey: d.periodKey,
      label:
        granularity === "week"
          ? (d.periodKey.match(/W(\d{2})$/)?.[1] ?? d.label)
          : d.label,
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
      todayKey
    );
  }, [
    clickedChartPeriodKeys,
    visibleChartTxList,
    granularity,
    itemsById,
    chartRatesByDate,
    categoryById,
    todayKey,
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
      todayKey
    );
  }, [
    clickedChartPeriodKeys,
    visibleChartTxList,
    granularity,
    itemsById,
    chartRatesByDate,
    categoryById,
    todayKey,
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

  const itemTxCounts = useMemo(
    () => buildItemTransactionCounts(visibleChartTxList),
    [visibleChartTxList]
  );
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

  const historyChipOptions: { value: HistoryPresetKey; label: string }[] = [
    { value: "all", label: "Всё" },
    { value: "last_month", label: "Мес" },
    { value: "last_quarter", label: "Квартал" },
    { value: "last_year", label: "Год" },
    { value: "custom", label: "Свой" },
  ];
  const forecastChipOptions: { value: ForecastPresetKey; label: string }[] = [
    { value: "next_month", label: "Мес" },
    { value: "next_quarter", label: "Квартал" },
    { value: "next_year", label: "Год" },
    { value: "custom", label: "Свой" },
  ];

  const viewOptions = [
    { value: "BOTH" as const, label: "Доход и расход", activeColor: undefined },
    { value: "INCOME" as const, label: "Доход", activeColor: TX_HEADER_INCOME_BG },
    { value: "EXPENSE" as const, label: "Расход", activeColor: TX_HEADER_EXPENSE_BG },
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
        />
      ))}
      {granularityOptions.map((option) => (
        <QuickFilterChip
          key={option.value}
          label={option.label}
          ariaLabel={option.ariaLabel}
          active={granularity === option.value}
          onClick={() => setGranularity(option.value)}
        />
      ))}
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
      />
      <QuickFilterChip
        label="Слои"
        active={reportLayersFilterActive}
        showChevron
        onClick={() => setLayersFilterOpen(true)}
        ariaLabel="Фильтр сумм отчёта: факт, текущий и просроченный план"
      />
    </SimpleMobileFilterBar>
  );

  const customDateFields = (
    <div className="grid gap-4">
      {historyPreset === "custom" && (
        <DateField
          label="Диапазон от"
          min={rangeMinStartKey || undefined}
          value={rangeStart}
          onChange={(e) => {
            const next = e.target.value;
            setRangeStart(next);
            if (rangeEnd && next && rangeEnd < next) setRangeEnd(next);
          }}
        />
      )}
      {forecastPreset === "custom" && (
        <DateField
          label="Диапазон до"
          min={rangeStartKey || undefined}
          value={rangeEnd}
          onChange={(e) => setRangeEnd(e.target.value)}
        />
      )}
    </div>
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
        iconSrc="/images/ui/calendar.png"
        showReset={granularity !== "month"}
        onReset={() => setGranularity("month")}
      >
        <div className="flex flex-wrap gap-2" role="group" aria-label="Период">
          {granularityOptions.map((option) => (
            <QuickFilterChip
              key={option.value}
              label={option.fullLabel}
              active={granularity === option.value}
              onClick={() => setGranularity(option.value)}
            />
          ))}
        </div>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="История"
        iconSrc="/images/transaction-type/actual.png"
        showReset={historyPreset !== "last_month"}
        onReset={() => setHistoryPreset("last_month")}
      >
        <div className="flex flex-wrap gap-2" role="group" aria-label="История">
          {historyChipOptions.map((option) => (
            <QuickFilterChip
              key={option.value}
              label={option.label}
              active={historyPreset === option.value}
              onClick={() => setHistoryPreset(option.value)}
            />
          ))}
        </div>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Прогноз"
        iconSrc="/images/transaction-type/planned.png"
        showReset={forecastPreset !== "next_month"}
        onReset={() => setForecastPreset("next_month")}
      >
        <div className="flex flex-wrap gap-2" role="group" aria-label="Прогноз">
          {forecastChipOptions.map((option) => (
            <QuickFilterChip
              key={option.value}
              label={option.label}
              active={forecastPreset === option.value}
              onClick={() => setForecastPreset(option.value)}
            />
          ))}
        </div>
      </FilterSectionTitle>

      {(historyPreset === "custom" || forecastPreset === "custom") && (
        <FilterSectionTitle
          title="Диапазон дат"
          iconSrc="/images/assistant-prompts/scheduled.png"
        >
          {customDateFields}
        </FilterSectionTitle>
      )}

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
        <ItemSelector
          items={itemsForSelector}
          selectedIds={Array.from(selectedItemIds)}
          onChange={(ids) => {
            setSelectedItemIds(new Set(ids));
            triggerChartRefetch();
          }}
          selectionMode="multi"
          placeholder="Начните вводить название"
          emptyMessage="Нет активов"
          noResultsMessage="Ничего не найдено"
          getItemTypeLabel={getItemTypeLabel}
          getItemKind={resolveItemEffectiveKind}
          getCounterpartyForItemId={getCounterpartyForItemId}
          apiBase={API_BASE}
          getBankLogoUrl={itemBankLogoUrl}
          getBankName={itemBankName}
          getItemBalance={getItemDisplayBalanceCents}
          itemCounts={itemTxCounts}
          resetSignal={itemFilterResetKey}
          ariaLabel="Активы и обязательства"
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
        <CounterpartySelector
          counterparties={selectableCounterparties}
          selectedIds={Array.from(selectedCounterpartyIds)}
          onChange={(ids) => {
            setSelectedCounterpartyIds(new Set(ids));
            triggerChartRefetch();
          }}
          selectionMode="multi"
          placeholder="Выберите"
          counterpartyCounts={counterpartyTxCounts}
          showChips={true}
          apiBase={API_BASE}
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
        <CategorySelector
          categoryNodes={categoryNodes}
          selectedPathKeys={selectedCategoryFilterKeys}
          onTogglePath={toggleCategoryFilterSelection}
          selectionMode="multi"
          placeholder="Поиск категории"
          showChips={true}
          categoryCounts={categoryTxCountsById}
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
  const readoutIsForecast =
    readoutPeriod != null && readoutPeriod.periodKey > todayPeriodKey;
  const readoutLabel = readoutPeriod
    ? granularity === "week"
      ? formatWeekPeriodAsDateRange(readoutPeriod.periodKey)
      : readoutPeriod.label
    : "";
  const readoutIncomeCents = showFactSeries
    ? (chartDataIncome[readoutIndex]?.sumRubCents ?? 0)
    : (chartDataForecastIncome[readoutIndex]?.sumRubCents ?? 0);
  const readoutExpenseCents = showFactSeries
    ? (chartDataExpense[readoutIndex]?.sumRubCents ?? 0)
    : (chartDataForecastExpense[readoutIndex]?.sumRubCents ?? 0);
  const readoutBalanceCents = showFactSeries
    ? (chartDataBalance[readoutIndex]?.balanceRubCents ?? 0)
    : (chartDataForecastIncome[readoutIndex]?.sumRubCents ?? 0) -
      (chartDataForecastExpense[readoutIndex]?.sumRubCents ?? 0);
  const readoutMainCents = showFactSeries
    ? (chartData[readoutIndex]?.sumRubCents ?? 0)
    : (chartDataForecast[readoutIndex]?.sumRubCents ?? 0);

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

  const legendItems = isBoth
    ? [
        ...(showFactSeries
          ? [
              { label: "Доход", color: GREEN },
              { label: "Расход", color: RED },
            ]
          : []),
        ...(showCombinedSeries
          ? [
              { label: "Доход (план)", color: GREEN, dashed: true },
              { label: "Расход (план)", color: RED, dashed: true },
            ]
          : []),
      ]
    : [
        ...(showFactSeries
          ? [
              {
                label: reportKind === "INCOME" ? "Доход" : "Расход",
                color: chartColor,
              },
            ]
          : []),
        ...(showCombinedSeries
          ? [{ label: "План", color: chartColor, dashed: true }]
          : []),
      ];

  const summaryStats = [
    {
      label: "Максимум",
      value: chartTotalAndAverage.maxRubCents,
      forecastValue: chartTotalAndAverage.maxForecastRubCents,
    },
    {
      label: "Среднее",
      value: chartTotalAndAverage.averageRubCents,
      forecastValue: chartTotalAndAverage.averageForecastRubCents,
    },
    {
      label: "Минимум",
      value: chartTotalAndAverage.minRubCents,
      forecastValue: chartTotalAndAverage.minForecastRubCents,
    },
  ];

  const bothSummaryMetrics = [
    {
      key: "income",
      label: "Доход",
      color: GREEN,
      actual: chartTotalAndAverage.totalIncomeRubCents,
      forecast: chartTotalAndAverage.totalForecastIncomeRubCents,
    },
    {
      key: "expense",
      label: "Расход",
      color: RED,
      actual: chartTotalAndAverage.totalExpenseRubCents,
      forecast: chartTotalAndAverage.totalForecastExpenseRubCents,
    },
    {
      key: "balance",
      label: "Остаток",
      color: "#B7A8FF",
      actual: chartTotalAndAverage.totalBalanceRubCents,
      forecast: chartTotalAndAverage.totalForecastBalanceRubCents,
    },
  ];

  return (
    <>
      <ReportPage
        report="income-expense-by-period"
        title="Доходы и расходы по периодам"
        description="Динамика доходов, расходов и остатка с детализацией по категориям, контрагентам и счетам"
        filterBar={quickFilterBar}
      >
        {error && (
          <ReportPanel padded>
            <p className="text-sm" style={{ color: RED }}>
              {error}
            </p>
          </ReportPanel>
        )}

        <ReportPanel padded>
          {chartMissingRates && (
            <div
              className="mb-4 rounded-[9px] px-3 py-2 text-xs"
              style={{
                backgroundColor: "rgba(255,141,40,0.16)",
                color: "#FFB15C",
              }}
            >
              Для части транзакций не удалось получить курс валюты на дату операции.
            </div>
          )}

          {rangeStartKey && rangeEndKey && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                <div className="min-w-0">
                  <div
                    className="text-xs font-medium"
                    style={{ color: PLACEHOLDER_COLOR_DARK }}
                  >
                    Период
                  </div>
                  <div
                    className="mt-0.5 text-sm font-medium tabular-nums"
                    style={{ color: ACTIVE_TEXT_DARK }}
                  >
                    {formatReportPeriodShort(rangeStartKey, rangeEndKey)}
                  </div>
                </div>

                {isBoth ? (
                  <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:gap-6">
                    {bothSummaryMetrics.map((metric) => (
                      <div
                        key={metric.key}
                        className="flex items-center justify-between gap-3 sm:flex-col sm:items-start sm:gap-0.5"
                      >
                        <span
                          className="text-xs sm:text-[11px]"
                          style={{ color: PLACEHOLDER_COLOR_DARK }}
                        >
                          {metric.label}
                        </span>
                        <span
                          className="text-[16px] font-semibold leading-tight tabular-nums sm:text-[21px]"
                          style={{ color: metric.color }}
                        >
                          {renderTotalPair(metric.actual, metric.forecast)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex min-w-0 flex-col items-start gap-0.5 sm:items-end">
                    <span
                      className="text-xs sm:text-[11px]"
                      style={{ color: PLACEHOLDER_COLOR_DARK }}
                    >
                      {reportKind === "INCOME" ? "Доход" : "Расход"} за период
                    </span>
                    <span
                      className="text-[26px] font-semibold leading-tight tabular-nums sm:text-[34px]"
                      style={{
                        color: showFactSeries ? chartColor : ACTIVE_TEXT_DARK,
                      }}
                    >
                      {renderTotalPair(
                        chartTotalAndAverage.totalRubCents,
                        chartTotalAndAverage.totalForecastRubCents
                      )}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                {summaryStats.map((stat) => (
                  <div
                    key={stat.label}
                    className="flex min-w-0 items-center gap-1.5 text-xs"
                  >
                    <span
                      className="shrink-0"
                      style={{ color: PLACEHOLDER_COLOR_DARK }}
                    >
                      {stat.label}
                    </span>
                    <span
                      className="rounded-md px-2 py-0.5 tabular-nums"
                      style={{
                        backgroundColor: BACKGROUND_DT,
                        color: ACTIVE_TEXT_DARK,
                      }}
                    >
                      {renderTotalPair(stat.value, stat.forecastValue)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div
            className="relative mt-4 w-full min-w-0"
            style={{
              opacity: chartDataLoading ? 0.6 : 1,
              transition: "opacity 0.2s",
            }}
          >
            {!rangeStartKey || !rangeEndKey ? (
              <div
                className="flex h-[240px] flex-col items-center justify-center gap-2 text-center sm:h-[320px]"
              >
                <p
                  className="text-sm font-medium"
                  style={{ color: ACTIVE_TEXT_DARK }}
                >
                  Выберите период
                </p>
                <p
                  className="max-w-sm text-xs"
                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                >
                  Укажите даты начала и окончания, чтобы построить диаграмму
                  доходов и расходов.
                </p>
              </div>
            ) : chartData.length === 0 && !chartDataLoading ? (
              <div className="flex h-[240px] flex-col items-center justify-center gap-2 text-center sm:h-[320px]">
                <p
                  className="text-sm font-medium"
                  style={{ color: ACTIVE_TEXT_DARK }}
                >
                  Нет данных за выбранный период
                </p>
                <p
                  className="max-w-sm text-xs"
                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                >
                  Измените период или фильтры — и здесь появится динамика
                  доходов и расходов.
                </p>
              </div>
            ) : chartData.length > 0 ? (
              <>
                <ReportChartReadout
                  dateLabel={readoutLabel}
                  sublabel={readoutPeriod ? (readoutIsForecast ? "прогноз" : "факт") : undefined}
                  right={
                    readoutPeriod ? (
                      isBoth ? (
                        <div className="flex flex-col items-end gap-0.5 text-[12px] leading-4 tabular-nums sm:text-[13px]">
                          <span style={{ color: GREEN }}>
                            Доход {formatChartRub(readoutIncomeCents)}
                          </span>
                          <span style={{ color: RED }}>
                            Расход {formatChartRub(readoutExpenseCents)}
                          </span>
                          <span style={{ color: "#B7A8FF" }}>
                            Остаток {formatChartRub(readoutBalanceCents)}
                          </span>
                        </div>
                      ) : (
                        <span
                          className="font-medium"
                          style={{
                            color: showFactSeries ? chartColor : ACTIVE_TEXT_DARK,
                          }}
                        >
                          {formatChartRub(readoutMainCents)}
                        </span>
                      )
                    ) : null
                  }
                />
                <ReportChartLegend items={legendItems} className="mb-2" />

                <div
                  ref={setChartRef}
                  className="relative h-[240px] w-full min-w-0 sm:h-[320px]"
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
                        {showFactSeries &&
                          balanceBars.map((bar, idx) => (
                            <rect
                              key={`balance-${idx}`}
                              x={bar.x}
                              y={bar.y}
                              width={bar.width}
                              height={bar.height}
                              fill={ACCENT}
                              fillOpacity={0.2}
                              rx={3}
                            />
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
                      const {
                        x1,
                        y1,
                        x2,
                        y2,
                        midX,
                        growthRubCents,
                        growthPercent,
                      } = arrowFromFirstToSecond;
                      const inset = 14;
                      const yTop = padding.top + 8;
                      const pathD = `M ${x1} ${y1 + inset} L ${x1} ${yTop} L ${x2} ${yTop} L ${x2} ${y2 - inset}`;
                      const positiveIsGood = reportKind === "INCOME";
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
                          <text
                            x={midX}
                            y={yTop - 10}
                            textAnchor="middle"
                            fontSize="11"
                            fontWeight={500}
                            fill={arrowColor}
                          >
                            {formatSignedValue(growthRubCents, (v) =>
                              formatRub(v)
                            )}{" "}
                            ({formatGrowthPercent(growthPercent)})
                          </text>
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
                          fontSize="11"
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
                        fontSize="12"
                        fontWeight={400}
                        fill={PLACEHOLDER_COLOR_DARK}
                      >
                        {mark.label}
                      </text>
                    ))}
                  </svg>
                </div>
                <ReportChartHint>
                  Нажмите на период, чтобы открыть детализацию по категориям.
                  Два выбранных периода сравниваются между собой.
                </ReportChartHint>
              </>
            ) : null}
          </div>
        </ReportPanel>

        {clickedChartPeriodKeys.length >= 1 &&
          (reportKind === "BOTH" ||
            reportKind === "INCOME" ||
            reportKind === "EXPENSE") && (
            <CategoryBreakdownTable
              reportKind={reportKind}
              clickedPeriodKeys={clickedChartPeriodKeys}
              chartPeriodPoints={chartPeriodPoints}
              granularity={granularity}
              todayKey={todayKey}
              categoryBreakdownIncome={categoryBreakdownIncome}
              categoryBreakdownExpense={categoryBreakdownExpense}
              chartTxList={visibleChartTxList}
              itemsById={itemsById}
              counterparties={counterparties}
              chartRatesByDate={chartRatesByDate}
              categoryById={categoryById}
              categoryLookup={categoryLookup}
              categoryDescendantsMap={categoryDescendantsMap}
              expandedCategoryId={expandedCategoryId}
              setExpandedCategoryId={setExpandedCategoryId}
              onClose={() => setClickedChartPeriodKeys([])}
              formatPeriodLabel={(pk) => {
                const p = chartPeriodPoints.find((pt) => pt.periodKey === pk);
                if (p)
                  return granularity === "week"
                    ? formatWeekPeriodAsDateRange(pk)
                    : p.label;
                return granularity === "week"
                  ? formatWeekPeriodAsDateRange(pk)
                  : pk;
              }}
            />
          )}
      </ReportPage>
      <ReportFilterPortal active={hasAnyFilter} onReset={resetAllFilters}>
        {settingsForm}
      </ReportFilterPortal>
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
