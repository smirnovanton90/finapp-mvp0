"use client";

import { buildCounterpartyDisplayName } from "@/lib/counterparty-utils";
import {
  dateKeyInTimezone,
  formatTransactionTimeLabel,
  todayDateKey,
  transactionDateKey,
} from "@/lib/timezone";

import { useCallback, useEffect, useMemo, useRef, useState, Fragment } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { useAccountingStart } from "@/components/accounting-start-context";
import {
  fetchCounterparties,
  fetchFxRates,
  fetchCategories,
  fetchItems,
  fetchMarketInstrumentPrice,
  fetchMarketInstrumentPrices,
  fetchAllTransactionsPaged,
  fetchBudgetProgress,
  fetchBudgets,
  fetchItemCostHistory,
  API_BASE,
  BudgetOut,
  BudgetProgress,
  CounterpartyOut,
  FxRateOut,
  ItemOut,
  MarketPriceOut,
  TransactionOut,
  ItemCostHistoryOut,
} from "@/lib/api";
import { AssetItemIcon } from "@/components/asset-item-icon";
import {
  buildCategoryDescendants,
  buildCategoryLookup,
  type CategoryNode,
} from "@/lib/categories";
import { convertMinorBetweenCurrencies } from "@/lib/currency";
import { useBaseCurrency } from "@/components/base-currency-context";
import { FilterSectionTitle } from "@/components/filter-section-title";
import { MobileFilterSearchOverlay } from "@/components/mobile-filter-search-overlay";
import { MobileAssetSearchOption } from "@/components/mobile-search-option-card";
import { PopularFilterChips } from "@/components/popular-filter-chips";
import { PeriodRangeSheet } from "@/components/period-range-sheet";
import { WidgetFilterDialog } from "@/components/widget-filter-dialog";
import { SimpleMobileFilterBar } from "@/components/simple-mobile-filter-bar";
import { CHIP_SHELL_CLASS } from "@/components/selection-chip";
import { useSidebar } from "@/components/ui/sidebar-context";
import { useToast } from "@/components/ui/toast";
import { IconButton } from "@/components/ui/icon-button";
import { Skeleton } from "@/components/ui/skeleton";
import { QuickFilterChip } from "@/components/quick-filter-chip";
import {
  ReportChartHint,
  ReportEmptyState,
  ReportFilterPortal,
  ReportPage,
  ReportPanel,
  ReportPeriodChip,
  formatReportPeriodChipLabel,
} from "@/components/reports/report-ui";
import {
  ACCENT2,
  ACCENT_FILL_LIGHT,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  GREEN,
  GREEN_FILL,
  PLACEHOLDER_COLOR_DARK,
  RED,
  RED_FILL,
} from "@/lib/colors";
import { formatChangePercent } from "@/components/net-worth-dynamics-chip";
import {
  ASSET_SECTION_GRADIENT,
  LIABILITY_SECTION_GRADIENT,
  SIDEBAR_SELECTED_GRADIENT,
} from "@/lib/gradients";
import { CurrencyChip } from "@/components/currency-chip";
import { CASHFLOW_LAYER_FILTER_OPTIONS } from "@/lib/dashboard-layers";
import { buildCurrentBudgetGapEntries } from "@/lib/report-budget-layers";
import {
  isOpenPlannedTransaction,
  resolveOpenPlanBalanceDateKey,
} from "@/lib/forecast-plan";
import {
  getForecastPresetEnd,
  getHistoryPresetStart,
  getPeriodKey,
  listPeriodsInRange,
  type ForecastPresetKey,
  type HistoryPresetKey,
  type ReportPeriodGranularity,
} from "@/lib/report-period-utils";
import { ArrowRight } from "lucide-react";
import {
  getEffectiveItemKind,
  getItemPrimaryValueCents,
  isItemActive,
  sortItemsByTransactionCount,
} from "@/lib/item-utils";
import { useSortedItemsByTransactionCount } from "@/hooks/use-item-transaction-counts";

type ChartPoint = {
  x: number;
  y: number;
  value: number;
};

type DailyRow = {
  date: string;
  totalRubCents: number | null;
  totalCurrencyCents: number | null;
  rate: number | null;
  itemValues: Record<number, number | null>;
  itemRubValues: Record<number, number | null>;
  /** Для рыночных активов и крипты: количество (лоты или единицы) на дату */
  itemQuantities?: Record<number, number | null>;
  /** Для рыночных активов и крипты: цена за единицу в валюте (копейки/центы) на дату */
  itemUnitPriceCents?: Record<number, number | null>;
  /** Для рыночных активов и крипты в таблице расшифровки: количество и стоимость на начало дня (плашки и колонки по выбранным датам) */
  itemQuantitiesAtStart?: Record<number, number | null>;
  itemValuesAtStart?: Record<number, number | null>;
  itemRubValuesAtStart?: Record<number, number | null>;
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Цвета серий графика в тон градиентным плашкам показателей. */
const ASSETS_SERIES_COLOR = "#4FA8DC";
const LIABILITIES_SERIES_COLOR = "#C95B7E";
const NET_SERIES_COLOR = "#A79AFF";

/** Слои сумм отчёта: те же тексты, что в отчёте «Доходы и расходы». */
type ReportLayerKey = "fact" | "planned" | "overdue" | "budgets";
type ReportLayers = Record<ReportLayerKey, boolean>;

const DEFAULT_REPORT_LAYERS: ReportLayers = {
  fact: true,
  planned: true,
  overdue: true,
  budgets: true,
};

const REPORT_LAYER_FILTER_OPTIONS = CASHFLOW_LAYER_FILTER_OPTIONS;

function toDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toTxDateKey(value: string, txTimezone?: string | null) {
  return transactionDateKey(value, txTimezone);
}

function parseDateKey(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function addDays(date: Date, days: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function getRelativeDateKey(daysOffset: number) {
  return toDateKey(addDays(new Date(), daysOffset));
}

function daysBetween(start: Date, end: Date) {
  const startUtc = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const endUtc = Date.UTC(end.getFullYear(), end.getMonth(), end.getDate());
  return Math.round((endUtc - startUtc) / MS_PER_DAY);
}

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

function buildTicks(minValue: number, maxValue: number) {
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

function formatTick(value: number) {
  return new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function buildDayMarks(
  startKey: string,
  endKey: string,
  width: number,
  padding: {
    left: number;
    right: number;
    top: number;
    bottom: number;
  }
) {
  const startDate = parseDateKey(startKey);
  const endDate = parseDateKey(endKey);
  const totalDays = Math.max(daysBetween(startDate, endDate), 1);
  const innerWidth = width - padding.left - padding.right;
  const targetLabels = Math.max(2, Math.min(7, Math.floor(innerWidth / 90)));
  const step = Math.max(1, Math.ceil(totalDays / (targetLabels - 1)));
  const marks: { label: string; x: number; dayIndex: number }[] = [];

  for (let dayIndex = 0; dayIndex <= totalDays; dayIndex += step) {
    const date = addDays(startDate, dayIndex);
    marks.push({
      label: formatChartDate(date),
      x: padding.left + (innerWidth * dayIndex) / totalDays,
      dayIndex,
    });
  }

  if (marks[marks.length - 1]?.dayIndex !== totalDays) {
    const lastX = padding.left + innerWidth;
    while (marks.length > 1 && lastX - marks[marks.length - 1].x < 88) {
      marks.pop();
    }
    const date = addDays(startDate, totalDays);
    marks.push({
      label: formatChartDate(date),
      x: lastX,
      dayIndex: totalDays,
    });
  }

  return marks;
}

const SHORT_MONTH_NAMES = [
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

/** «3 дек»; год добавляется, только если он отличается от текущего. */
function formatChartDate(date: Date) {
  const base = `${date.getDate()} ${SHORT_MONTH_NAMES[date.getMonth()] ?? ""}`;
  return date.getFullYear() === new Date().getFullYear()
    ? base
    : `${base} ${date.getFullYear()}`;
}

function buildDateRange(startKey: string, endKey: string) {
  const start = parseDateKey(startKey);
  const end = parseDateKey(endKey);
  const [rangeStart, rangeEnd] = start > end ? [end, start] : [start, end];

  const dates: string[] = [];
  for (
    let current = rangeStart;
    current <= rangeEnd;
    current = addDays(current, 1)
  ) {
    dates.push(toDateKey(current));
  }
  return dates;
}

function toCbrDate(value: string) {
  const parts = value.split("-");
  if (parts.length === 3) {
    const [year, month, day] = parts;
    if (year && month && day) return `${day}/${month}/${year}`;
  }
  return value;
}

function formatDateLabel(dateKey: string) {
  const date = parseDateKey(dateKey);
  if (Number.isNaN(date.getTime())) return dateKey;
  return formatChartDate(date);
}

/** Полный формат для плашки выбранной/текущей даты: «10 декабря 2026». */
function formatFullDateLabel(dateKey: string) {
  const date = parseDateKey(dateKey);
  if (Number.isNaN(date.getTime())) return dateKey;
  return date
    .toLocaleDateString("ru-RU", {
      day: "numeric",
      month: "long",
      year: "numeric",
    })
    .replace(/\s*г\.?\s*$/i, "");
}

/** Дата и время транзакции в текущем поясе. Полночь без отдельного времени. */
function formatTxDateCell(transactionDate: string | null | undefined, txTimezone?: string | null) {
  if (!transactionDate?.trim()) return "—";
  const raw = transactionDate.trim();
  const dateKey = toTxDateKey(raw, txTimezone);
  if (!dateKey) return "—";
  const dateLabel = formatDateLabel(dateKey);
  const timeLabel = formatTransactionTimeLabel(raw, txTimezone);
  if (!timeLabel) return dateLabel;
  return (
    <>
      {dateLabel}
      <br />
      <span className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK, fontWeight: 400 }}>{timeLabel}</span>
    </>
  );
}

function formatRub(valueInCents: number) {
  return new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(valueInCents / 100);
}

function formatSignedValue(valueInCents: number, formatter: (value: number) => string) {
  const absValue = Math.abs(valueInCents);
  const formatted = formatter(absValue);
  return valueInCents < 0 ? `-${formatted}` : formatted;
}

function getItemStartKey(item: ItemOut, accountingStartDate?: string | null) {
  let minDate = accountingStartDate ?? item.open_date ?? "";
  if (item.open_date && item.open_date > minDate) {
    minDate = item.open_date;
  }
  return minDate ? minDate.slice(0, 10) : dateKeyInTimezone(new Date(item.created_at));
}

function transferDelta(kind: ItemOut["kind"], isPrimary: boolean, amount: number) {
  if (kind === "LIABILITY") return isPrimary ? amount : -amount;
  return isPrimary ? -amount : amount;
}

function getTxDeltaForItem(
  tx: TransactionOut,
  itemId: number,
  itemKind: ItemOut["kind"],
  itemCurrencyCode?: string | null
): { deltaCents: number; inCurrency: boolean } | null {
  const isPrimary = tx.primary_item_id === itemId || tx.primary_card_item_id === itemId;
  const isCounter = tx.counterparty_item_id === itemId || tx.counterparty_card_item_id === itemId;
  const primaryAmountInCurrency = Boolean(itemCurrencyCode && itemCurrencyCode.toUpperCase() !== "RUB");
  if (isPrimary) {
    if (tx.direction === "INCOME") return { deltaCents: tx.amount, inCurrency: primaryAmountInCurrency };
    if (tx.direction === "EXPENSE") {
      const isOpening = tx.source === "AUTO_ITEM_OPENING";
      const amount = isOpening && itemKind === "LIABILITY" ? tx.amount : -tx.amount;
      return { deltaCents: amount, inCurrency: primaryAmountInCurrency };
    }
    if (tx.direction === "TRANSFER") return { deltaCents: transferDelta(itemKind, true, tx.amount), inCurrency: primaryAmountInCurrency };
  }
  if (isCounter && tx.direction === "TRANSFER") {
    const amount = tx.amount_counterparty ?? tx.amount;
    const inCurrency = tx.amount_counterparty != null;
    return { deltaCents: transferDelta(itemKind, false, amount), inCurrency };
  }
  return null;
}

function isMoexItem(item: ItemOut) {
  if (item.type_code === "crypto") return false;
  return Boolean(item.instrument_id);
}

function isCryptoItem(item: ItemOut) {
  return item.type_code === "crypto";
}

function getMarketPriceKey(item: ItemOut) {
  if (!item.instrument_id) return null;
  const board = item.instrument_board_id ?? (item.type_code === "crypto" ? "default" : "");
  return `${item.instrument_id}|${board}`;
}

function computeInstrumentUnitPriceCents(
  item: ItemOut,
  price: MarketPriceOut | null
) {
  if (!price) return null;
  if (price.price_cents != null) {
    if (item.type_code === "bonds") {
      return price.price_cents + (price.accint_cents ?? 0);
    }
    return price.price_cents;
  }
  if (price.price_percent_bp != null && item.face_value_cents != null) {
    const base = Math.round(
      (item.face_value_cents * price.price_percent_bp) / 10000
    );
    return base + (price.accint_cents ?? 0);
  }
  return null;
}

function findPriceOnOrBefore(
  priceByDate: Record<string, MarketPriceOut>,
  dates: string[] | undefined,
  dateKey: string
) {
  // Сначала проверяем точное совпадение даты
  if (priceByDate[dateKey]) return priceByDate[dateKey];
  if (!dates || dates.length === 0) return null;
  
  // Ищем ближайшую предыдущую дату
  let lo = 0;
  let hi = dates.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (dates[mid] <= dateKey) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best >= 0 ? priceByDate[dates[best]] : null;
}

function getRateForDate(
  ratesByDate: Record<string, FxRateOut[]>,
  dateKey: string,
  currencyCode: string,
  latestRatesByCurrency: Map<string, { dateKey: string; rate: number }>,
  todayKey: string,
  sortedRateDateKeys: string[]
) {
  if (currencyCode === "RUB") return 1;
  if (dateKey > todayKey) {
    return latestRatesByCurrency.get(currencyCode)?.rate ?? null;
  }
  // Try exact date first
  const rates = ratesByDate[dateKey];
  if (rates) {
    const match = rates.find((rate) => rate.char_code === currencyCode && rate.rate > 0);
    if (match) return match.rate;
  }
  // Fallback: binary search for nearest available date strictly BEFORE dateKey
  let lo = 0, hi = sortedRateDateKeys.length - 1;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (sortedRateDateKeys[mid] < dateKey) lo = mid + 1;
    else hi = mid - 1;
  }
  // hi is now the index of the largest key < dateKey; walk backward for a valid rate
  for (let i = hi; i >= 0; i--) {
    const fallbackRates = ratesByDate[sortedRateDateKeys[i]];
    const match = fallbackRates?.find((r) => r.char_code === currencyCode && r.rate > 0);
    if (match) return match.rate;
  }
  // Если курса до даты нет — ближайшая доступная дата после.
  for (let i = lo; i < sortedRateDateKeys.length; i++) {
    const fallbackRates = ratesByDate[sortedRateDateKeys[i]];
    const match = fallbackRates?.find((r) => r.char_code === currencyCode && r.rate > 0);
    if (match) return match.rate;
  }
  return latestRatesByCurrency.get(currencyCode)?.rate ?? null;
}

function buildDeltasByDate(
  txs: TransactionOut[],
  selectedIds: Set<number>,
  itemKindById: Map<number, ItemOut["kind"]>,
  moexItemIds: Set<number>,
  todayKey: string,
  itemsById: Map<number, ItemOut>
) {
  const map = new Map<string, Map<number, number>>();
  const addDelta = (dateKey: string, itemId: number, delta: number) => {
    if (!map.has(dateKey)) map.set(dateKey, new Map());
    const bucket = map.get(dateKey);
    if (!bucket) return;
    bucket.set(itemId, (bucket.get(itemId) ?? 0) + delta);
  };

  // Функция для получения effective_item_id (для карт это card_account_id, иначе сам item_id)
  const getEffectiveItemId = (itemId: number): number => {
    const item = itemsById.get(itemId);
    if (!item) return itemId;
    if (item.type_code === "bank_card" && item.card_account_id) {
      return item.card_account_id;
    }
    return itemId;
  };

  // Функция для нормализации выбранных ID - заменяем карты на их счета
  const normalizeSelectedIds = (candidates: number[]): number[] => {
    const effectiveIds = new Set<number>();
    candidates.forEach((id) => {
      if (selectedIds.has(id)) {
        const effectiveId = getEffectiveItemId(id);
        effectiveIds.add(effectiveId);
      }
    });
    return Array.from(effectiveIds);
  };

  txs.forEach((tx) => {
    if (tx.is_split_parent) return;
    const dateKey = toTxDateKey(tx.transaction_date);
    if (!dateKey) return;
    // Для истории баланса учитываем только фактические транзакции
    if (tx.transaction_type !== "ACTUAL") return;

    const primaryCandidates = [
      tx.primary_item_id,
      tx.primary_card_item_id ?? null,
    ].filter(Boolean) as number[];
    const counterCandidates = [
      tx.counterparty_item_id,
      tx.counterparty_card_item_id ?? null,
    ].filter(Boolean) as number[];
    
    // Нормализуем ID - заменяем карты на их счета
    const primaryEffectiveIds = normalizeSelectedIds(primaryCandidates);
    const counterEffectiveIds = normalizeSelectedIds(counterCandidates);
    
    if (primaryEffectiveIds.length === 0 && counterEffectiveIds.length === 0) return;

    // Обрабатываем primary items
    primaryEffectiveIds.forEach((itemId) => {
      if (moexItemIds.has(itemId)) return;
      let delta = 0;
      if (tx.direction === "INCOME") delta = tx.amount;
      if (tx.direction === "EXPENSE") {
        // Opening-транзакции для обязательств создаются как EXPENSE,
        // но в backend они УВЕЛИЧИВАЮТ долг (см. item_opening_service._create_income_expense).
        // Поэтому для корректной истории учитываем этот частный случай.
        const kind = itemKindById.get(itemId) ?? "ASSET";
        const isOpening = tx.source === "AUTO_ITEM_OPENING";
        delta = isOpening && kind === "LIABILITY" ? tx.amount : -tx.amount;
      }
      if (tx.direction === "TRANSFER") {
        const kind = itemKindById.get(itemId) ?? "ASSET";
        delta = transferDelta(kind, true, tx.amount);
      }
      addDelta(dateKey, itemId, delta);
    });

    // Обрабатываем counterparty items только для переводов
    // Для INCOME/EXPENSE counterparty_item_id обычно указывает на контрагента, а не на актив
    if (tx.direction === "TRANSFER") {
      const counterAmount = tx.amount_counterparty ?? tx.amount;
      counterEffectiveIds.forEach((itemId) => {
        if (moexItemIds.has(itemId)) return;
        const kind = itemKindById.get(itemId) ?? "ASSET";
        const delta = transferDelta(kind, false, counterAmount);
        addDelta(dateKey, itemId, delta);
      });
    }
  });

  return map;
}

function plannedDateKeyForLayers(
  tx: TransactionOut,
  dateKey: string,
  todayKey: string,
  layers: { planned: boolean; overdue: boolean }
): string | null {
  if (!isOpenPlannedTransaction(tx)) return null;
  const isOverdue = dateKey < todayKey;
  if (isOverdue ? !layers.overdue : !layers.planned) return null;
  return resolveOpenPlanBalanceDateKey(dateKey, todayKey);
}

function mergeDeltasByDate(
  ...maps: Map<string, Map<number, number>>[]
): Map<string, Map<number, number>> {
  const merged = new Map<string, Map<number, number>>();
  maps.forEach((map) => {
    map.forEach((bucket, dateKey) => {
      if (!merged.has(dateKey)) merged.set(dateKey, new Map());
      const target = merged.get(dateKey)!;
      bucket.forEach((delta, itemId) => {
        target.set(itemId, (target.get(itemId) ?? 0) + delta);
      });
    });
  });
  return merged;
}

function buildPlannedDeltasByDate(
  txs: TransactionOut[],
  selectedIds: Set<number>,
  itemKindById: Map<number, ItemOut["kind"]>,
  moexItemIds: Set<number>,
  todayKey: string,
  itemsById: Map<number, ItemOut>,
  layers: { planned: boolean; overdue: boolean }
) {
  const map = new Map<string, Map<number, number>>();
  const addDelta = (dateKey: string, itemId: number, delta: number) => {
    if (!map.has(dateKey)) map.set(dateKey, new Map());
    const bucket = map.get(dateKey);
    if (!bucket) return;
    bucket.set(itemId, (bucket.get(itemId) ?? 0) + delta);
  };

  const getEffectiveItemId = (itemId: number): number => {
    const item = itemsById.get(itemId);
    if (!item) return itemId;
    if (item.type_code === "bank_card" && item.card_account_id) {
      return item.card_account_id;
    }
    return itemId;
  };

  const normalizeSelectedIds = (candidates: number[]): number[] => {
    const effectiveIds = new Set<number>();
    candidates.forEach((id) => {
      if (selectedIds.has(id)) {
        effectiveIds.add(getEffectiveItemId(id));
      }
    });
    return Array.from(effectiveIds);
  };

  txs.forEach((tx) => {
    if (tx.is_split_parent) return;
    if (tx.transaction_type !== "PLANNED") return;
    const rawDateKey = toTxDateKey(tx.transaction_date);
    if (!rawDateKey) return;
    const dateKey = plannedDateKeyForLayers(tx, rawDateKey, todayKey, layers);
    if (!dateKey) return;

    const primaryCandidates = [
      tx.primary_item_id,
      tx.primary_card_item_id ?? null,
    ].filter(Boolean) as number[];
    const counterCandidates = [
      tx.counterparty_item_id,
      tx.counterparty_card_item_id ?? null,
    ].filter(Boolean) as number[];

    const primaryEffectiveIds = normalizeSelectedIds(primaryCandidates);
    const counterEffectiveIds = normalizeSelectedIds(counterCandidates);
    if (primaryEffectiveIds.length === 0 && counterEffectiveIds.length === 0) return;

    primaryEffectiveIds.forEach((itemId) => {
      if (moexItemIds.has(itemId)) return;
      let delta = 0;
      if (tx.direction === "INCOME") delta = tx.amount;
      if (tx.direction === "EXPENSE") delta = -tx.amount;
      if (tx.direction === "TRANSFER") {
        const kind = itemKindById.get(itemId) ?? "ASSET";
        delta = transferDelta(kind, true, tx.amount);
      }
      addDelta(dateKey, itemId, delta);
    });

    if (tx.direction === "TRANSFER") {
      const counterAmount = tx.amount_counterparty ?? tx.amount;
      counterEffectiveIds.forEach((itemId) => {
        if (moexItemIds.has(itemId)) return;
        const kind = itemKindById.get(itemId) ?? "ASSET";
        const delta = transferDelta(kind, false, counterAmount);
        addDelta(dateKey, itemId, delta);
      });
    }
  });

  return map;
}

function buildLotDeltasByDate(
  txs: TransactionOut[],
  selectedIds: Set<number>,
  moexItemIds: Set<number>,
  todayKey: string,
  mode: "actual" | "planned" = "actual",
  layers?: { planned: boolean; overdue: boolean }
) {
  const map = new Map<string, Map<number, number>>();
  const addDelta = (dateKey: string, itemId: number, delta: number) => {
    if (!map.has(dateKey)) map.set(dateKey, new Map());
    const bucket = map.get(dateKey);
    if (!bucket) return;
    bucket.set(itemId, (bucket.get(itemId) ?? 0) + delta);
  };

  txs.forEach((tx) => {
    if (tx.is_split_parent) return;
    let dateKey = toTxDateKey(tx.transaction_date);
    if (!dateKey) return;
    if (mode === "actual") {
      if (tx.transaction_type !== "ACTUAL") return;
    } else {
      if (tx.transaction_type !== "PLANNED") return;
      const shifted = plannedDateKeyForLayers(
        tx,
        dateKey,
        todayKey,
        layers ?? { planned: false, overdue: false }
      );
      if (!shifted) return;
      dateKey = shifted;
    }

    const primaryCandidates = [
      tx.primary_item_id,
      tx.primary_card_item_id ?? null,
    ].filter(Boolean) as number[];
    const counterCandidates = [
      tx.counterparty_item_id,
      tx.counterparty_card_item_id ?? null,
    ].filter(Boolean) as number[];
    const primarySelectedIds = primaryCandidates.filter(
      (id) => selectedIds.has(id) && moexItemIds.has(id)
    );
    const counterSelectedIds = counterCandidates.filter(
      (id) => selectedIds.has(id) && moexItemIds.has(id)
    );
    const hasRelatedMoex = tx.related_item_id != null && selectedIds.has(tx.related_item_id) && moexItemIds.has(tx.related_item_id);
    if (primarySelectedIds.length === 0 && counterSelectedIds.length === 0 && !hasRelatedMoex) return;

    primarySelectedIds.forEach((itemId) => {
      let delta = 0;
      // Позиция primary: покупка (EXPENSE) — прирост лотов (+), продажа (INCOME) — уменьшение (-)
      if (tx.direction === "INCOME") delta = -(tx.primary_quantity_lots ?? 0);
      if (tx.direction === "EXPENSE") delta = tx.primary_quantity_lots ?? 0;
      if (tx.direction === "TRANSFER") delta = -(tx.primary_quantity_lots ?? 0);
      addDelta(dateKey, itemId, delta);
    });

    if (tx.direction === "TRANSFER") {
      counterSelectedIds.forEach((itemId) => {
        const delta = tx.counterparty_quantity_lots ?? 0;
        addDelta(dateKey, itemId, delta);
      });
    }
    if (tx.related_item_id != null && selectedIds.has(tx.related_item_id) && moexItemIds.has(tx.related_item_id)) {
      const qty = tx.primary_quantity_lots ?? 0;
      const delta = tx.asset_link_type === "ASSET_PURCHASE" ? qty : -qty;
      if (delta !== 0) addDelta(dateKey, tx.related_item_id, delta);
    }
  });

  return map;
}

function buildUnitsDeltasByDate(
  txs: TransactionOut[],
  selectedIds: Set<number>,
  cryptoItemIds: Set<number>,
  todayKey: string,
  mode: "actual" | "planned" = "actual",
  layers?: { planned: boolean; overdue: boolean }
) {
  const map = new Map<string, Map<number, number>>();
  const addDelta = (dateKey: string, itemId: number, delta: number) => {
    if (!map.has(dateKey)) map.set(dateKey, new Map());
    const bucket = map.get(dateKey);
    if (!bucket) return;
    bucket.set(itemId, (bucket.get(itemId) ?? 0) + delta);
  };

  txs.forEach((tx) => {
    if (tx.is_split_parent) return;
    let dateKey = toTxDateKey(tx.transaction_date);
    if (!dateKey) return;
    if (mode === "actual") {
      if (tx.transaction_type !== "ACTUAL") return;
    } else {
      if (tx.transaction_type !== "PLANNED") return;
      const shifted = plannedDateKeyForLayers(
        tx,
        dateKey,
        todayKey,
        layers ?? { planned: false, overdue: false }
      );
      if (!shifted) return;
      dateKey = shifted;
    }

    const primaryCandidates = [
      tx.primary_item_id,
      tx.primary_card_item_id ?? null,
    ].filter(Boolean) as number[];
    const counterCandidates = [
      tx.counterparty_item_id,
      tx.counterparty_card_item_id ?? null,
    ].filter(Boolean) as number[];
    const primarySelectedIds = primaryCandidates.filter(
      (id) => selectedIds.has(id) && cryptoItemIds.has(id)
    );
    const counterSelectedIds = counterCandidates.filter(
      (id) => selectedIds.has(id) && cryptoItemIds.has(id)
    );
    const hasRelatedCrypto = tx.related_item_id != null && selectedIds.has(tx.related_item_id) && cryptoItemIds.has(tx.related_item_id);
    if (primarySelectedIds.length === 0 && counterSelectedIds.length === 0 && !hasRelatedCrypto) return;

    primarySelectedIds.forEach((itemId) => {
      let delta = 0;
      // Позиция primary: покупка (EXPENSE) — прирост единиц (+), продажа (INCOME) — уменьшение (-)
      if (tx.direction === "INCOME") delta = -(tx.primary_quantity_units ?? 0);
      if (tx.direction === "EXPENSE") delta = tx.primary_quantity_units ?? 0;
      if (tx.direction === "TRANSFER") delta = -(tx.primary_quantity_units ?? 0);
      addDelta(dateKey, itemId, delta);
    });

    if (tx.direction === "TRANSFER") {
      counterSelectedIds.forEach((itemId) => {
        const delta = tx.counterparty_quantity_units ?? 0;
        addDelta(dateKey, itemId, delta);
      });
    }
    if (tx.related_item_id != null && selectedIds.has(tx.related_item_id) && cryptoItemIds.has(tx.related_item_id)) {
      const qty = tx.primary_quantity_units ?? 0;
      const delta = tx.asset_link_type === "ASSET_PURCHASE" ? qty : -qty;
      if (delta !== 0) addDelta(dateKey, tx.related_item_id, delta);
    }
  });

  return map;
}

function AssetsDynamicsReportSkeleton() {
  return (
    <Skeleton
      className="h-[340px] w-full rounded-lg sm:h-[460px]"
      aria-hidden
    />
  );
}

function AssetsDynamicsPlatesSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-hidden>
      {[0, 1, 2].map((index) => (
        <Skeleton key={index} className="h-[84px] w-full rounded-lg" />
      ))}
    </div>
  );
}

export default function AssetsDynamicsPage() {
  const toast = useToast();
  const { data: session } = useSession();
  const { openFilters } = useSidebar();
  const { accountingStartDate } = useAccountingStart();
  const { baseCurrency } = useBaseCurrency();
  const [items, setItems] = useState<ItemOut[]>([]);
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [counterparties, setCounterparties] = useState<CounterpartyOut[]>([]);
  const [budgets, setBudgets] = useState<BudgetOut[]>([]);
  const [budgetProgress, setBudgetProgress] = useState<BudgetProgress[]>([]);
  const [transactions, setTransactions] = useState<TransactionOut[]>([]);
  const [fxRatesByDate, setFxRatesByDate] = useState<Record<string, FxRateOut[]>>(
    {}
  );
  const [marketPricesByKey, setMarketPricesByKey] = useState<
    Record<string, Record<string, MarketPriceOut>>
  >({});
  const [latestPricesByKey, setLatestPricesByKey] = useState<
    Map<string, MarketPriceOut>
  >(new Map());
  const [marketPricesLoading, setMarketPricesLoading] = useState(false);
  const [selectedItemIds, setSelectedItemIds] = useState<number[]>([]);
  const [historyPreset, setHistoryPreset] = useState<HistoryPresetKey>("last_month");
  const [forecastPreset, setForecastPreset] = useState<ForecastPresetKey>("next_month");
  const periodGranularity: ReportPeriodGranularity = "day";
  const [reportLayers, setReportLayers] = useState<ReportLayers>(DEFAULT_REPORT_LAYERS);
  const [layersFilterOpen, setLayersFilterOpen] = useState(false);
  const [rangeStart, setRangeStart] = useState("");
  const [rangeEnd, setRangeEnd] = useState("");
  const [periodSheetOpen, setPeriodSheetOpen] = useState(false);
  const [assetsFilterOpen, setAssetsFilterOpen] = useState(false);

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
      if (!next.fact && !next.planned && !next.overdue && !next.budgets) {
        return prev;
      }
      return next;
    });
  }, []);
  const [loading, setLoading] = useState(false);
  const [costHistoryRefreshKey, setCostHistoryRefreshKey] = useState(0);
  const [ratesLoading, setRatesLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [tooltipLeft, setTooltipLeft] = useState<number | null>(null);
  const [clickedChartDates, setClickedChartDates] = useState<string[]>([]);
  const [expandedSection, setExpandedSection] = useState<"assets" | "liabilities" | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const chartRef = useRef<HTMLDivElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const [chartContainerReady, setChartContainerReady] = useState(false);
  const [chartSize, setChartSize] = useState({ width: 720, height: 280 });
  const [costHistoryByItemId, setCostHistoryByItemId] = useState<Record<number, ItemCostHistoryOut>>({});
  const [loadingCostHistory, setLoadingCostHistory] = useState(false);
  const setChartRef = useCallback((el: HTMLDivElement | null) => {
    chartRef.current = el;
    setChartContainerReady(!!el);
  }, []);

  useEffect(() => {
    if (!session) return;
    let active = true;
    setLoading(true);
    setLoadFailed(false);

    Promise.all([
      fetchItems({ includeClosed: true, includeArchived: true }),
      fetchCategories().catch(() => []),
      fetchCounterparties().catch(() => []),
      fetchBudgets().catch(() => []),
      fetchBudgetProgress().catch(() => []),
    ])
      .then(([itemsData, categoriesData, counterpartiesData, budgetsData, budgetProgressData]) => {
        if (!active) return;
        setItems(itemsData);
        setCategories(Array.isArray(categoriesData) ? categoriesData : []);
        setCounterparties(counterpartiesData);
        setBudgets(budgetsData);
        setBudgetProgress(budgetProgressData);
      })
      .catch((e: any) => {
        if (!active) return;
        setLoadFailed(true);
        toast.error({
          title: "Не удалось загрузить отчёт",
          text: e?.message ?? "Попробуйте обновить страницу.",
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [session, toast]);

  const activeItems = useMemo(
    () => items.filter(isItemActive),
    [items]
  );
  const {
    items: sortedActiveItems,
    counts: itemCounts,
    getCount: getFilterItemCount,
  } = useSortedItemsByTransactionCount(activeItems, Boolean(session));
  // В графике динамики закрытые объекты нужны только в исторической части
  // (после даты закрытия их стоимость равна нулю), а удалённые в архив — не нужны.
  const sortedItems = useMemo(
    () =>
      sortItemsByTransactionCount(
        items.filter((item) => !item.archived_at),
        itemCounts
      ),
    [items, itemCounts]
  );
  const itemsById = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items]
  );
  const categoryLookup = useMemo(() => buildCategoryLookup(categories), [categories]);
  const categoryDescendantsMap = useMemo(
    () => buildCategoryDescendants(categories),
    [categories]
  );
  const counterpartiesById = useMemo(
    () => new Map(counterparties.map((cp) => [cp.id, cp])),
    [counterparties]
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
  const resolveItemEffectiveKind = useCallback(
    (item: ItemOut, balanceCents: number) => getEffectiveItemKind(item, balanceCents),
    []
  );
  const getItemDisplayInitialCents = useCallback(
    (item: ItemOut) => {
      if (item.type_code === "bank_card" && item.card_account_id) {
        const linked = itemsById.get(item.card_account_id);
        if (linked) {
          // Для элементов, созданных в день начала учета, начальное значение — начальный остаток в валюте актива
          const linkedStartKey = getItemStartKey(linked, accountingStartDate);
          const isCreatedOnStartDate = linkedStartKey === accountingStartDate;
          return linked.history_status === "NEW" && !isCreatedOnStartDate
            ? 0
            : linked.initial_balance_minor;
        }
      }
      // Для элементов, созданных в день начала учета, начальное значение — начальный остаток в валюте актива
      const itemStartKey = getItemStartKey(item, accountingStartDate);
      const isCreatedOnStartDate = itemStartKey === accountingStartDate;
      return item.history_status === "NEW" && !isCreatedOnStartDate
        ? 0
        : item.initial_balance_minor;
    },
    [itemsById, accountingStartDate]
  );
  const getEffectiveStartKey = useCallback(
    (item: ItemOut) => {
      const startKey = getItemStartKey(item, accountingStartDate);
      if (item.type_code !== "bank_card" || !item.card_account_id) {
        return startKey;
      }
      const account = itemsById.get(item.card_account_id);
      if (!account) return startKey;
      const accountStartKey = getItemStartKey(account, accountingStartDate);
      if (accountStartKey && startKey) {
        return accountStartKey > startKey ? accountStartKey : startKey;
      }
      return accountStartKey || startKey;
    },
    [accountingStartDate, itemsById]
  );
  const getCounterpartyForItemId = useCallback(
    (id: number) => {
      const cpId = itemsById.get(id)?.counterparty_id;
      if (!cpId) return null;
      return counterpartiesById.get(cpId) ?? null;
    },
    [itemsById, counterpartiesById]
  );
  const itemCounterpartyName = (id: number | null | undefined) => {
    if (!id) return "";
    const cpId = itemsById.get(id)?.counterparty_id;
    if (!cpId) return "";
    const cp = counterpartiesById.get(cpId);
    if (!cp) return "";
    return buildCounterpartyDisplayName(cp);
  };
  useEffect(() => {
    const itemIds = new Set(sortedActiveItems.map((item) => item.id));
    setSelectedItemIds((prev) => prev.filter((id) => itemIds.has(id)));
  }, [sortedActiveItems]);

  const selectedItems = useMemo(() => {
    const selected = new Set(selectedItemIds);
    return sortedItems.filter((item) => selected.has(item.id));
  }, [sortedItems, selectedItemIds]);
  const effectiveSelectedItems = useMemo(
    () => (selectedItemIds.length === 0 ? sortedItems : selectedItems),
    [selectedItemIds.length, sortedItems, selectedItems]
  );
  const moexItems = useMemo(
    () => effectiveSelectedItems.filter((item) => isMoexItem(item)),
    [effectiveSelectedItems]
  );
  const moexItemIds = useMemo(
    () => new Set(moexItems.map((item) => item.id)),
    [moexItems]
  );
  const cryptoItems = useMemo(
    () => effectiveSelectedItems.filter((item) => isCryptoItem(item)),
    [effectiveSelectedItems]
  );
  const cryptoItemIds = useMemo(
    () => new Set(cryptoItems.map((item) => item.id)),
    [cryptoItems]
  );
  const marketPriceKeyByItemId = useMemo(() => {
    const map = new Map<number, string>();
    moexItems.forEach((item) => {
      const key = getMarketPriceKey(item);
      if (key) map.set(item.id, key);
    });
    cryptoItems.forEach((item) => {
      const key = getMarketPriceKey(item);
      if (key) map.set(item.id, key);
    });
    return map;
  }, [moexItems, cryptoItems]);
  const moexPriceKeyByItemId = marketPriceKeyByItemId;

  const selectedCurrencyCodes = useMemo(() => {
    const set = new Set<string>();
    effectiveSelectedItems.forEach((item) => {
      if (item.currency_code) set.add(item.currency_code);
    });
    return Array.from(set);
  }, [effectiveSelectedItems]);

  const singleCurrencyCode =
    selectedCurrencyCodes.length === 1 ? selectedCurrencyCodes[0] : null;
  const showCurrencyColumns = Boolean(
    singleCurrencyCode && singleCurrencyCode !== baseCurrency
  );

  const todayKey = todayDateKey();
  const defaultStartKey = getRelativeDateKey(-7);
  const defaultEndKey = getRelativeDateKey(7);
  const startKeys = useMemo(
    () => effectiveSelectedItems.map((item) => getEffectiveStartKey(item)).sort(),
    [getEffectiveStartKey, effectiveSelectedItems]
  );
  const earliestStartKey = startKeys[0] ?? "";
  const rangeMinStartKey =
    startKeys.length > 0 ? startKeys[startKeys.length - 1] : "";
  const rangeStartFloor = accountingStartDate ?? "";

  useEffect(() => {
    if (effectiveSelectedItems.length === 0) {
      setRangeStart("");
      setRangeEnd("");
    }
  }, [effectiveSelectedItems.length]);

  useEffect(() => {
    if (historyPreset !== "custom") {
      setRangeStart(getHistoryPresetStart(historyPreset, accountingStartDate ?? null));
    }
  }, [historyPreset, accountingStartDate]);

  useEffect(() => {
    if (forecastPreset !== "custom") {
      setRangeEnd(getForecastPresetEnd(forecastPreset));
    }
  }, [forecastPreset]);

  const effectiveRangeStart = useMemo(() => {
    if (historyPreset === "custom") return rangeStart || "";
    return getHistoryPresetStart(historyPreset, accountingStartDate ?? null);
  }, [historyPreset, rangeStart, accountingStartDate]);

  const effectiveRangeEnd = useMemo(() => {
    if (forecastPreset === "custom") return rangeEnd || "";
    return getForecastPresetEnd(forecastPreset);
  }, [forecastPreset, rangeEnd]);

  // Транзакции за выбранный период (не весь объём за 2 года).
  const txFetchDateFrom =
    effectiveRangeStart ||
    (historyPreset === "custom"
      ? getRelativeDateKey(-30)
      : getHistoryPresetStart(historyPreset, accountingStartDate ?? null));
  // Тянем и будущие плановые операции до конца прогнозного периода.
  const forecastFetchEnd = effectiveRangeEnd || defaultEndKey;
  const txFetchDateTo =
    forecastFetchEnd && forecastFetchEnd > todayKey ? forecastFetchEnd : todayKey;

  const fetchReportTransactions = useCallback(async () => {
    const from = txFetchDateFrom || getRelativeDateKey(-30);
    const rangePromise = fetchAllTransactionsPaged({
      date_from: from,
      date_to: txFetchDateTo,
    });
    let overduePromise: Promise<TransactionOut[]> = Promise.resolve([]);
    if (reportLayers.overdue && from) {
      const startDate = parseDateKey(from);
      if (!Number.isNaN(startDate.getTime())) {
        const dayBefore = toDateKey(addDays(startDate, -1));
        overduePromise = fetchAllTransactionsPaged({
          date_to: dayBefore,
          transaction_type: ["PLANNED"],
        }).catch(() => []);
      }
    }
    const [rangeData, overdueData] = await Promise.all([
      rangePromise,
      overduePromise,
    ]);
    const seen = new Set<number>();
    return [...rangeData, ...overdueData].filter((tx) => {
      if (seen.has(tx.id)) return false;
      seen.add(tx.id);
      return true;
    });
  }, [txFetchDateFrom, txFetchDateTo, reportLayers.overdue]);

  useEffect(() => {
    if (!session || !txFetchDateFrom) return;
    let active = true;
    fetchReportTransactions()
      .then((txData) => {
        if (active) setTransactions(txData);
      })
      .catch(() => {
        if (active) setTransactions([]);
      });
    return () => {
      active = false;
    };
  }, [session, txFetchDateFrom, fetchReportTransactions]);

  usePullToRefresh(async () => {
    const [itemsData, txData, categoriesData, counterpartiesData, budgetsData, budgetProgressData] = await Promise.all([
      fetchItems({ includeClosed: true, includeArchived: true }),
      fetchReportTransactions(),
      fetchCategories().catch(() => []),
      fetchCounterparties().catch(() => []),
      fetchBudgets().catch(() => []),
      fetchBudgetProgress().catch(() => []),
    ]);
    setItems(itemsData);
    setTransactions(txData);
    setCategories(Array.isArray(categoriesData) ? categoriesData : []);
    setCounterparties(counterpartiesData);
    setBudgets(budgetsData);
    setBudgetProgress(budgetProgressData);
    setCostHistoryRefreshKey((key) => key + 1);
  });

  const rangeStartKey = useMemo(() => {
    if (effectiveSelectedItems.length === 0) return "";
    const start = effectiveRangeStart || rangeStartFloor;
    if (rangeStartFloor && start < rangeStartFloor) return rangeStartFloor;
    return start;
  }, [effectiveRangeStart, rangeStartFloor, effectiveSelectedItems.length]);

  const rangeEndKey = useMemo(() => {
    if (!rangeStartKey) return "";
    const end = effectiveRangeEnd || defaultEndKey;
    return end < rangeStartKey ? rangeStartKey : end;
  }, [defaultEndKey, effectiveRangeEnd, rangeStartKey]);

  const allSelectedAreMarketItems = useMemo(
    () =>
      effectiveSelectedItems.length > 0 &&
      effectiveSelectedItems.every((item) => isMoexItem(item) || isCryptoItem(item)),
    [effectiveSelectedItems]
  );

  useEffect(() => {
    if (!rangeStartKey || !rangeEndKey || effectiveSelectedItems.length === 0) {
      setCostHistoryByItemId({});
      return;
    }
    let cancelled = false;
    setLoadingCostHistory(true);
    const itemIds = effectiveSelectedItems.map((item) => item.id);
    Promise.allSettled(
      itemIds.map((id) => {
        const item = effectiveSelectedItems.find((i) => i.id === id);
        const dateFrom = item?.open_date
          ? (rangeStartKey > item.open_date ? rangeStartKey : item.open_date)
          : rangeStartKey;
        return fetchItemCostHistory(id, {
          date_from: dateFrom,
          date_to: rangeEndKey,
        });
      })
    )
      .then((results) => {
        if (cancelled) return;
        setCostHistoryByItemId((prev) => {
          const next: Record<number, ItemCostHistoryOut> = { ...prev };
          itemIds.forEach((id, i) => {
            const r = results[i];
            if (r?.status === "fulfilled") next[id] = r.value;
            else next[id] = { points: [] };
          });
          return next;
        });
      })
      .catch(() => {
        if (!cancelled) setCostHistoryByItemId({});
      })
      .finally(() => {
        if (!cancelled) setLoadingCostHistory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [rangeStartKey, rangeEndKey, effectiveSelectedItems, costHistoryRefreshKey]);

  const dateKeys = useMemo(() => {
    if (!rangeStartKey || !rangeEndKey) return [];
    return buildDateRange(rangeStartKey, rangeEndKey);
  }, [rangeEndKey, rangeStartKey]);

  const needsRates = useMemo(
    () =>
      effectiveSelectedItems.some(
        (item) =>
          (item.currency_code || "RUB").toUpperCase() !== baseCurrency
      ),
    [effectiveSelectedItems, baseCurrency]
  );

  const rateFetchKeys = useMemo(() => {
    if (!needsRates || dateKeys.length === 0) return [];
    const pastKeys = dateKeys.filter((dateKey) => dateKey <= todayKey);
    if (pastKeys.length === 0) return [todayKey];
    return Array.from(new Set(pastKeys));
  }, [dateKeys, needsRates, todayKey]);

  const latestRatesByCurrency = useMemo(() => {
    const latest = new Map<string, { dateKey: string; rate: number }>();
    Object.entries(fxRatesByDate).forEach(([dateKey, rates]) => {
      if (dateKey > todayKey) return;
      rates?.forEach((rate) => {
        const prev = latest.get(rate.char_code);
        if (!prev || dateKey > prev.dateKey) {
          latest.set(rate.char_code, { dateKey, rate: rate.rate });
        }
      });
    });
    return latest;
  }, [fxRatesByDate, todayKey]);

  const sortedFxRateDateKeys = useMemo(
    () => Object.keys(fxRatesByDate).sort(),
    [fxRatesByDate]
  );

  const sumTxToRubCentsForBudget = useCallback(
    (tx: TransactionOut) => {
      const dateKey = toTxDateKey(tx.transaction_date);
      if (!dateKey) return 0;
      const code = (
        itemsById.get(tx.primary_item_id)?.currency_code ?? "RUB"
      ).toUpperCase();
      const converted = convertMinorBetweenCurrencies(
        tx.amount,
        code,
        baseCurrency,
        (entryCode) =>
          getRateForDate(
            fxRatesByDate,
            dateKey,
            entryCode,
            latestRatesByCurrency,
            todayKey,
            sortedFxRateDateKeys
          )
      );
      return converted == null ? 0 : Math.abs(converted);
    },
    [
      itemsById,
      fxRatesByDate,
      latestRatesByCurrency,
      todayKey,
      sortedFxRateDateKeys,
      baseCurrency,
    ]
  );

  const budgetGapEntries = useMemo(() => {
    if (!reportLayers.budgets) return [];
    return buildCurrentBudgetGapEntries({
      budgets,
      progress: budgetProgress,
      layers: reportLayers,
      todayKey,
      categoryLookup,
      categoryDescendantsMap,
      transactions,
      toRubCents: sumTxToRubCentsForBudget,
    });
  }, [
    budgets,
    budgetProgress,
    reportLayers,
    todayKey,
    categoryLookup,
    categoryDescendantsMap,
    transactions,
    sumTxToRubCentsForBudget,
  ]);

  const budgetNetDeltaByDate = useMemo(() => {
    const map = new Map<string, number>();
    budgetGapEntries.forEach((entry) => {
      const delta =
        entry.direction === "INCOME" ? entry.gapCents : -entry.gapCents;
      map.set(entry.endKey, (map.get(entry.endKey) ?? 0) + delta);
    });
    return map;
  }, [budgetGapEntries]);

  useEffect(() => {
    if (!needsRates || rateFetchKeys.length === 0) return;

    const missingDates = rateFetchKeys.filter(
      (dateKey) => !fxRatesByDate[dateKey]
    );
    if (missingDates.length === 0) return;

    let cancelled = false;
    const loadRates = async () => {
      setRatesLoading(true);
      const next: Record<string, FxRateOut[]> = {};

      for (const dateKey of missingDates) {
        try {
          const rates = await fetchFxRates(toCbrDate(dateKey));
          if (cancelled) return;
          next[dateKey] = rates;
        } catch (e) {
          if (cancelled) return;
          next[dateKey] = [];
        }
      }

      if (!cancelled && Object.keys(next).length > 0) {
        setFxRatesByDate((prev) => ({ ...prev, ...next }));
      }
      if (!cancelled) setRatesLoading(false);
    };

    loadRates();

    return () => {
      cancelled = true;
    };
  }, [fxRatesByDate, needsRates, rateFetchKeys]);

  const marketItems = useMemo(
    () => [...moexItems, ...cryptoItems],
    [moexItems, cryptoItems]
  );

  useEffect(() => {
    if (!marketItems.length || !rangeStartKey || !rangeEndKey) return;
    const toKey = rangeEndKey < todayKey ? rangeEndKey : todayKey;
    const historyFromKey = toDateKey(addDays(parseDateKey(rangeStartKey), -14));
    if (!toKey || rangeStartKey > toKey) return;

    let cancelled = false;
    const loadPrices = async () => {
      setMarketPricesLoading(true);
      const next: Record<string, Record<string, MarketPriceOut>> = {};

      for (const item of marketItems) {
        if (!item.instrument_id) continue;
        const key = getMarketPriceKey(item);
        if (!key) continue;
        const boardId = item.instrument_board_id ?? (item.type_code === "crypto" ? "default" : undefined);
        try {
          const prices = await fetchMarketInstrumentPrices(item.instrument_id, {
            from: historyFromKey,
            to: toKey,
            boardId,
          });
          if (cancelled) return;
          const byDate: Record<string, MarketPriceOut> = {};
          prices.forEach((price) => {
            byDate[price.price_date] = price;
          });
          next[key] = byDate;
          
          // Добавляем текущую цену для сегодняшней даты, если её нет в исторических данных
          if (!byDate[todayKey]) {
            try {
              const latestPrice = await fetchMarketInstrumentPrice(
                item.instrument_id,
                item.instrument_board_id ?? undefined
              );
              if (latestPrice.price_date >= todayKey) {
                byDate[todayKey] = latestPrice;
              }
            } catch (e) {
              // Игнорируем ошибки
            }
          }
        } catch (e) {
          if (cancelled) return;
          next[key] = {};
        }
      }

      if (!cancelled && Object.keys(next).length > 0) {
        setMarketPricesByKey((prev) => ({ ...prev, ...next }));
      }
      if (!cancelled) setMarketPricesLoading(false);
    };

    loadPrices();

    return () => {
      cancelled = true;
    };
  }, [marketItems, rangeEndKey, rangeStartKey, todayKey]);

  useEffect(() => {
    if (marketItems.length === 0 && marketPricesLoading) {
      setMarketPricesLoading(false);
    }
  }, [marketItems.length, marketPricesLoading]);

  // Загружаем текущие цены для рыночных активов (MOEX и крипта, для сегодняшней даты)
  useEffect(() => {
    if (marketItems.length === 0) return;

    let cancelled = false;
    const loadLatestPrices = async () => {
      const latest = new Map<string, MarketPriceOut>();
      
      for (const item of marketItems) {
        if (!item.instrument_id) continue;
        const boardId = item.instrument_board_id ?? (item.type_code === "crypto" ? "default" : "");
        if (!boardId) continue;
        const key = getMarketPriceKey(item);
        if (!key) continue;
        
        try {
          const price = await fetchMarketInstrumentPrice(
            item.instrument_id,
            boardId
          );
          if (cancelled) return;
          latest.set(key, price);
          
          // Также добавляем текущую цену в исторические данные для сегодняшней даты
          setMarketPricesByKey((prev) => {
            const current = prev[key] || {};
            // Обновляем цену на сегодняшнюю дату, если текущая цена более свежая
            if (!current[todayKey] || price.price_date >= (current[todayKey]?.price_date || "")) {
              return {
                ...prev,
                [key]: {
                  ...current,
                  [todayKey]: price,
                },
              };
            }
            return prev;
          });
        } catch (e) {
          // Игнорируем ошибки для отдельных активов
        }
      }
      
      if (!cancelled) {
        setLatestPricesByKey(latest);
      }
    };

    loadLatestPrices();

    return () => {
      cancelled = true;
    };
  }, [marketItems, todayKey]);

  const latestMarketPriceByKey = useMemo(() => {
    const latest = new Map<string, MarketPriceOut>();
    
    // Сначала используем загруженные текущие цены (самые свежие)
    latestPricesByKey.forEach((price, key) => {
      latest.set(key, price);
    });
    
    // Затем дополняем из исторических данных, если текущей цены нет
    Object.entries(marketPricesByKey).forEach(([key, byDate]) => {
      if (latest.has(key)) return; // Уже есть текущая цена
      
      let last: MarketPriceOut | null = null;
      Object.entries(byDate).forEach(([dateKey, price]) => {
        if (dateKey > todayKey) return;
        // Используем price_date из объекта price, а не dateKey из ключа
        const priceDate = price.price_date;
        if (!last || priceDate > last.price_date) last = price;
      });
      if (last) latest.set(key, last);
    });
    
    return latest;
  }, [marketPricesByKey, latestPricesByKey, todayKey]);

  const marketPriceDatesByKey = useMemo(() => {
    const map = new Map<string, string[]>();
    Object.entries(marketPricesByKey).forEach(([key, byDate]) => {
      map.set(key, Object.keys(byDate).sort());
    });
    return map;
  }, [marketPricesByKey]);

  const dailyRows = useMemo<DailyRow[]>(() => {
    if (!effectiveSelectedItems.length || !rangeStartKey || !rangeEndKey) return [];

    const selectedIds = new Set(effectiveSelectedItems.map((item) => item.id));
    const itemKindById = new Map(effectiveSelectedItems.map((item) => [item.id, item.kind]));

    if (allSelectedAreMarketItems && effectiveSelectedItems.every((item) => costHistoryByItemId[item.id]?.points?.length)) {
      const dateKeys = buildDateRange(rangeStartKey, rangeEndKey);
      const moexItemsBranch = effectiveSelectedItems.filter((i) => isMoexItem(i));
      const cryptoItemsBranch = effectiveSelectedItems.filter((i) => isCryptoItem(i));
      const moexIdsBranch = new Set(moexItemsBranch.map((i) => i.id));
      const cryptoIdsBranch = new Set(cryptoItemsBranch.map((i) => i.id));
      const itemStartKeyById = new Map(effectiveSelectedItems.map((item) => [item.id, getEffectiveStartKey(item)]));
      const actualTxForHistoryBranch = reportLayers.fact ? transactions : [];
      const lotDeltasByDateBranch = buildLotDeltasByDate(actualTxForHistoryBranch, selectedIds, moexIdsBranch, todayKey);
      const unitsDeltasByDateBranch = buildUnitsDeltasByDate(actualTxForHistoryBranch, selectedIds, cryptoIdsBranch, todayKey);
      const plannedLotDeltasByDateBranch = buildLotDeltasByDate(
        transactions,
        selectedIds,
        moexIdsBranch,
        todayKey,
        "planned",
        reportLayers
      );
      const plannedUnitsDeltasByDateBranch = buildUnitsDeltasByDate(
        transactions,
        selectedIds,
        cryptoIdsBranch,
        todayKey,
        "planned",
        reportLayers
      );
      const combinedLotDeltasByDateBranch = mergeDeltasByDate(
        lotDeltasByDateBranch,
        plannedLotDeltasByDateBranch
      );
      const combinedUnitsDeltasByDateBranch = mergeDeltasByDate(
        unitsDeltasByDateBranch,
        plannedUnitsDeltasByDateBranch
      );
      const initialLotsByIdBranch = new Map<number, number>();
      moexItemsBranch.forEach((item) => {
        const currentLots = item.position_lots ?? 0;
        const startKeyForItem = itemStartKeyById.get(item.id) ?? "";
        let realizedDelta = 0;
        lotDeltasByDateBranch.forEach((deltaMap, dKey) => {
          if (dKey > todayKey) return;
          if (startKeyForItem && dKey < startKeyForItem) return;
          const delta = deltaMap.get(item.id);
          if (delta) realizedDelta += delta;
        });
        initialLotsByIdBranch.set(item.id, currentLots - realizedDelta);
      });
      const initialUnitsByIdBranch = new Map<number, number>();
      cryptoItemsBranch.forEach((item) => {
        const currentUnits = item.quantity_units ?? 0;
        const startKeyForItem = itemStartKeyById.get(item.id) ?? "";
        let realizedDelta = 0;
        unitsDeltasByDateBranch.forEach((deltaMap, dKey) => {
          if (dKey > todayKey) return;
          if (startKeyForItem && dKey < startKeyForItem) return;
          const delta = deltaMap.get(item.id);
          if (delta) realizedDelta += delta;
        });
        initialUnitsByIdBranch.set(item.id, currentUnits - realizedDelta);
      });
      const earliestStartKeyBranch =
        effectiveSelectedItems.reduce<string | null>((acc, item) => {
          const k = itemStartKeyById.get(item.id);
          return k && (!acc || k < acc) ? k : acc;
        }, null) ?? rangeStartKey;
      const itemsByStartDateBranch = new Map<string, ItemOut[]>();
      effectiveSelectedItems.forEach((item) => {
        const startKey = itemStartKeyById.get(item.id);
        if (!startKey) return;
        if (!itemsByStartDateBranch.has(startKey)) itemsByStartDateBranch.set(startKey, []);
        itemsByStartDateBranch.get(startKey)!.push(item);
      });
      const quantityByDate = new Map<string, Record<number, number>>();
      const lotBalancesBranch = new Map<number, number>();
      const unitsBalancesBranch = new Map<number, number>();
      const dateKeysSet = new Set(dateKeys);
      let currentDate = parseDateKey(earliestStartKeyBranch);
      const endDate = parseDateKey(rangeEndKey);
      if (currentDate > endDate) currentDate = endDate;
      for (; currentDate <= endDate; currentDate = addDays(currentDate, 1)) {
        const dateKey = toDateKey(currentDate);
        const newItems = itemsByStartDateBranch.get(dateKey) ?? [];
        newItems.forEach((item) => {
          if (isMoexItem(item)) lotBalancesBranch.set(item.id, initialLotsByIdBranch.get(item.id) ?? item.position_lots ?? 0);
          else if (isCryptoItem(item)) unitsBalancesBranch.set(item.id, initialUnitsByIdBranch.get(item.id) ?? item.quantity_units ?? 0);
        });
        if (dateKeysSet.has(dateKey)) {
          const qtyRow: Record<number, number> = {};
          effectiveSelectedItems.forEach((item) => {
            if (isMoexItem(item)) qtyRow[item.id] = lotBalancesBranch.get(item.id) ?? 0;
            else if (isCryptoItem(item)) qtyRow[item.id] = unitsBalancesBranch.get(item.id) ?? 0;
          });
          quantityByDate.set(dateKey, qtyRow);
        }
        const dayLotDeltas = combinedLotDeltasByDateBranch.get(dateKey);
        if (dayLotDeltas) dayLotDeltas.forEach((delta, itemId) => lotBalancesBranch.set(itemId, (lotBalancesBranch.get(itemId) ?? 0) + delta));
        const dayUnitsDeltas = combinedUnitsDeltasByDateBranch.get(dateKey);
        if (dayUnitsDeltas) dayUnitsDeltas.forEach((delta, itemId) => unitsBalancesBranch.set(itemId, (unitsBalancesBranch.get(itemId) ?? 0) + delta));
      }
      const rows: DailyRow[] = [];
      const pointByDateByItem = new Map<
        number,
        Map<string, { market: number | null; market_price_rub: number | null }>
      >();
      effectiveSelectedItems.forEach((item) => {
        const byDate = new Map<string, { market: number | null; market_price_rub: number | null }>();
        // p.market — в валюте актива (копейки/центы)
        (costHistoryByItemId[item.id]?.points ?? []).forEach((p) => {
          byDate.set(p.date, { market: p.market ?? null, market_price_rub: p.market_price_rub ?? null });
        });
        pointByDateByItem.set(item.id, byDate);
      });
      dateKeys.forEach((dateKey) => {
        const itemValues: Record<number, number | null> = {};
        const itemRubValues: Record<number, number | null> = {};
        const itemQuantities: Record<number, number | null> = {};
        const itemUnitPriceCents: Record<number, number | null> = {};
        const itemQuantitiesAtStart: Record<number, number | null> = {};
        const itemValuesAtStart: Record<number, number | null> = {};
        const itemRubValuesAtStart: Record<number, number | null> = {};
        const qtyRow = quantityByDate.get(dateKey);
        const dayLotDeltas = combinedLotDeltasByDateBranch.get(dateKey);
        const dayUnitsDeltas = combinedUnitsDeltasByDateBranch.get(dateKey);
        effectiveSelectedItems.forEach((item) => {
          let qty = qtyRow?.[item.id] ?? null;
          if (qty != null) {
            if (isMoexItem(item)) qty += dayLotDeltas?.get(item.id) ?? 0;
            else if (isCryptoItem(item)) qty += dayUnitsDeltas?.get(item.id) ?? 0;
          }
          itemQuantities[item.id] = qty;
          itemQuantitiesAtStart[item.id] = qtyRow?.[item.id] ?? null;
          const byDate = pointByDateByItem.get(item.id);
          const point = byDate?.get(dateKey);
          // p.market — в валюте актива (копейки/центы)
          const marketCents = point?.market ?? null;
          const currencyCode = (item.currency_code ?? "RUB").toUpperCase();
          if (marketCents != null && qty != null && qty > 0) {
            // Цена за единицу: для отображения (кол-во · цена). Для крипты — market_price_rub, для MOEX — market/qty.
            const unitPrice =
              isCryptoItem(item) && point?.market_price_rub != null
                ? point.market_price_rub
                : Math.round(marketCents / qty);
            itemUnitPriceCents[item.id] = unitPrice;
            const qtyAtStart = qtyRow?.[item.id] ?? 0;
            // Стоимость на начало дня = количество на начало × цена на дату (для строки таблицы).
            const valueAtStartCents = unitPrice * qtyAtStart;
            itemValuesAtStart[item.id] = valueAtStartCents;
            itemRubValuesAtStart[item.id] = convertMinorBetweenCurrencies(
              valueAtStartCents,
              currencyCode,
              baseCurrency,
              (entryCode) =>
                getRateForDate(
                  fxRatesByDate,
                  dateKey,
                  entryCode,
                  latestRatesByCurrency,
                  todayKey,
                  sortedFxRateDateKeys
                )
            );
          } else {
            itemUnitPriceCents[item.id] = null;
            itemValuesAtStart[item.id] = null;
            itemRubValuesAtStart[item.id] = null;
          }
        });
        let totalRubCents: number | null = 0;
        let missing = false;
        effectiveSelectedItems.forEach((item) => {
          const byDate = pointByDateByItem.get(item.id);
          const point = byDate?.get(dateKey);
          // point.market — в валюте актива (копейки/центы)
          const marketCents = point?.market ?? null;
          const qty = itemQuantities[item.id] ?? null;
          const unitPrice = itemUnitPriceCents[item.id] ?? null;
          const currencyCode = (item.currency_code ?? "RUB").toUpperCase();
          // Как на странице актива: valueFromPoint(point) = market.
          // Пересчитываем стоимость из валюты актива в базовую валюту по курсу на дату.
          const valueCents = marketCents ?? (qty != null && unitPrice != null ? unitPrice * qty : null);
          itemValues[item.id] = valueCents;
          if (valueCents == null) {
            itemRubValues[item.id] = null;
            missing = true;
            return;
          }
          const converted = convertMinorBetweenCurrencies(
            valueCents,
            currencyCode,
            baseCurrency,
            (entryCode) =>
              getRateForDate(
                fxRatesByDate,
                dateKey,
                entryCode,
                latestRatesByCurrency,
                todayKey,
                sortedFxRateDateKeys
              )
          );
          itemRubValues[item.id] = converted;
          if (converted == null) {
            missing = true;
          }
          if (itemRubValues[item.id] != null) {
            const effectiveKind = item.kind === "LIABILITY" ? "LIABILITY" : "ASSET";
            const rubForTotal = itemRubValues[item.id] ?? 0;
            const signedRub = effectiveKind === "LIABILITY" ? -rubForTotal : rubForTotal;
            totalRubCents = (totalRubCents ?? 0) + signedRub;
          } else {
            missing = true;
          }
        });
        if (missing) totalRubCents = null;
        rows.push({
          date: dateKey,
          totalRubCents,
          totalCurrencyCents: null,
          rate: null,
          itemValues,
          itemRubValues,
          itemQuantities,
          itemUnitPriceCents,
          itemQuantitiesAtStart,
          itemValuesAtStart,
          itemRubValuesAtStart,
        });
      });
      return rows;
    }

    // Для карт дельты в buildDeltasByDate привязаны к счёту (card_account_id); при применении нужно обновлять и карту
    const getEffectiveItemId = (id: number): number => {
      const it = itemsById.get(id);
      if (!it) return id;
      if (it.type_code === "bank_card" && it.card_account_id) return it.card_account_id;
      return id;
    };

    const itemStartKeyById = new Map(
      effectiveSelectedItems.map((item) => [item.id, getEffectiveStartKey(item)])
    );
    const itemsByStartDate = new Map<string, ItemOut[]>();
    effectiveSelectedItems.forEach((item) => {
      const startKey = itemStartKeyById.get(item.id);
      if (!startKey) return;
      if (!itemsByStartDate.has(startKey)) itemsByStartDate.set(startKey, []);
      itemsByStartDate.get(startKey)?.push(item);
    });

    const pointByDateByItemNonMarket = new Map<
      number,
      Map<string, { market: number | null }>
    >();
    effectiveSelectedItems.forEach((item) => {
      const byDate = new Map<string, { market: number | null }>();
      (costHistoryByItemId[item.id]?.points ?? []).forEach((p) => {
        byDate.set(p.date, { market: p.market ?? null });
      });
      pointByDateByItemNonMarket.set(item.id, byDate);
    });

    const getMarketValueForDate = (
      itemId: number,
      dateKey: string
    ): number | null => {
      const byDate = pointByDateByItemNonMarket.get(itemId);
      if (!byDate) return null;
      const exact = byDate.get(dateKey)?.market;
      if (exact != null) return exact;
      const sortedDates = Array.from(byDate.keys()).sort();
      for (let i = sortedDates.length - 1; i >= 0; i--) {
        const d = sortedDates[i]!;
        if (d <= dateKey) {
          const v = byDate.get(d)?.market;
          if (v != null) return v;
        }
      }
      return null;
    };

    const actualTxForHistory = reportLayers.fact ? transactions : [];
    const deltasByDate = buildDeltasByDate(
      actualTxForHistory,
      selectedIds,
      itemKindById,
      moexItemIds,
      todayKey,
      itemsById
    );
    const plannedDeltasByDate = buildPlannedDeltasByDate(
      transactions,
      selectedIds,
      itemKindById,
      moexItemIds,
      todayKey,
      itemsById,
      reportLayers
    );
    const combinedDeltasByDate = mergeDeltasByDate(
      deltasByDate,
      plannedDeltasByDate
    );
    const lotDeltasByDate = buildLotDeltasByDate(
      actualTxForHistory,
      selectedIds,
      moexItemIds,
      todayKey
    );
    const plannedLotDeltasByDate = buildLotDeltasByDate(
      transactions,
      selectedIds,
      moexItemIds,
      todayKey,
      "planned",
      reportLayers
    );
    const combinedLotDeltasByDate = mergeDeltasByDate(
      lotDeltasByDate,
      plannedLotDeltasByDate
    );
    const unitsDeltasByDate = buildUnitsDeltasByDate(
      actualTxForHistory,
      selectedIds,
      cryptoItemIds,
      todayKey
    );
    const plannedUnitsDeltasByDate = buildUnitsDeltasByDate(
      transactions,
      selectedIds,
      cryptoItemIds,
      todayKey,
      "planned",
      reportLayers
    );
    const combinedUnitsDeltasByDate = mergeDeltasByDate(
      unitsDeltasByDate,
      plannedUnitsDeltasByDate
    );
    const initialLotsById = new Map<number, number>();
    moexItems.forEach((item) => {
      const currentLots = item.position_lots ?? 0;
      const startKeyForItem = itemStartKeyById.get(item.id) ?? "";
      let realizedDelta = 0;
      lotDeltasByDate.forEach((deltaMap, dateKey) => {
        if (dateKey > todayKey) return;
        if (startKeyForItem && dateKey < startKeyForItem) return;
        const delta = deltaMap.get(item.id);
        if (delta) realizedDelta += delta;
      });
      initialLotsById.set(item.id, currentLots - realizedDelta);
    });
    const initialUnitsById = new Map<number, number>();
    cryptoItems.forEach((item) => {
      const currentUnits = item.quantity_units ?? 0;
      const startKeyForItem = itemStartKeyById.get(item.id) ?? "";
      let realizedDelta = 0;
      unitsDeltasByDate.forEach((deltaMap, dateKey) => {
        if (dateKey > todayKey) return;
        if (startKeyForItem && dateKey < startKeyForItem) return;
        const delta = deltaMap.get(item.id);
        if (delta) realizedDelta += delta;
      });
      initialUnitsById.set(item.id, currentUnits - realizedDelta);
    });
    const startKey = earliestStartKey || rangeStartKey;
    let startDate = parseDateKey(startKey);
    const endDate = parseDateKey(rangeEndKey);
    if (startDate > endDate) startDate = endDate;

    const amountBalances = new Map<number, number>();
    const lotBalances = new Map<number, number>();
    const unitsBalances = new Map<number, number>();
    const rows: DailyRow[] = [];

    for (
      let current = startDate;
      current <= endDate;
      current = addDays(current, 1)
    ) {
      const dateKey = toDateKey(current);
      const newItems = itemsByStartDate.get(dateKey) ?? [];
      newItems.forEach((item) => {
        if (isMoexItem(item)) {
          lotBalances.set(
            item.id,
            initialLotsById.get(item.id) ?? item.position_lots ?? 0
          );
          return;
        }
        if (isCryptoItem(item)) {
          unitsBalances.set(
            item.id,
            initialUnitsById.get(item.id) ?? item.quantity_units ?? 0
          );
          return;
        }
        amountBalances.set(
          item.id,
          reportLayers.fact
            ? getItemDisplayInitialCents(item)
            : getItemDisplayBalanceCents(item)
        );
      });

      const dayDeltas = combinedDeltasByDate.get(dateKey);
      if (dayDeltas) {
        dayDeltas.forEach((delta, itemId) => {
          const currentBalance = amountBalances.get(itemId) ?? 0;
          amountBalances.set(itemId, currentBalance + delta);
          // Дельты ключены по effective id (счёт); при выбранной карте обновляем и баланс карты
          effectiveSelectedItems.forEach((item) => {
            if (getEffectiveItemId(item.id) === itemId && item.id !== itemId) {
              const cardBalance = amountBalances.get(item.id) ?? 0;
              amountBalances.set(item.id, cardBalance + delta);
            }
          });
        });
      }

      const lotsAtStartOfDay = new Map(lotBalances);
      const unitsAtStartOfDay = new Map(unitsBalances);

      const dayLotDeltas = combinedLotDeltasByDate.get(dateKey);
      if (dayLotDeltas) {
        dayLotDeltas.forEach((delta, itemId) => {
          const currentLots =
            lotBalances.get(itemId) ?? initialLotsById.get(itemId) ?? 0;
          lotBalances.set(itemId, currentLots + delta);
        });
      }

      const dayUnitsDeltas = combinedUnitsDeltasByDate.get(dateKey);
      if (dayUnitsDeltas) {
        dayUnitsDeltas.forEach((delta, itemId) => {
          const currentUnits =
            unitsBalances.get(itemId) ?? initialUnitsById.get(itemId) ?? 0;
          unitsBalances.set(itemId, currentUnits + delta);
        });
      }

      if (dateKey < rangeStartKey) continue;

      const rateCache = new Map<string, number | null>();
      const getRate = (currency: string) => {
        if (!rateCache.has(currency)) {
          rateCache.set(
            currency,
            getRateForDate(
              fxRatesByDate,
              dateKey,
              currency,
              latestRatesByCurrency,
              todayKey,
              sortedFxRateDateKeys
            )
          );
        }
        return rateCache.get(currency) ?? null;
      };

      const itemValues: Record<number, number | null> = {};
      const itemRubValues: Record<number, number | null> = {};
      const itemQuantities: Record<number, number | null> = {};
      const itemUnitPriceCents: Record<number, number | null> = {};
      const itemQuantitiesAtStart: Record<number, number | null> = {};
      const itemValuesAtStart: Record<number, number | null> = {};
      const itemRubValuesAtStart: Record<number, number | null> = {};
      let totalRubCents: number | null = 0;
      let totalCurrencyCents: number | null = showCurrencyColumns ? 0 : null;
      let missingRubValue = false;
      let missingCurrencyValue = false;

      effectiveSelectedItems.forEach((item) => {
        const startKeyForItem = itemStartKeyById.get(item.id) ?? "";
        if (startKeyForItem && dateKey < startKeyForItem) {
          itemValues[item.id] = null;
          itemRubValues[item.id] = null;
          return;
        }

        let valueCents: number | null = null;
        let valueCurrency = item.currency_code;

        if (isMoexItem(item)) {
          const lots =
            lotBalances.get(item.id) ?? initialLotsById.get(item.id) ?? 0;
          const lotsAtStart = lotsAtStartOfDay.get(item.id) ?? initialLotsById.get(item.id) ?? 0;
          const priceKey = moexPriceKeyByItemId.get(item.id);
          let price: MarketPriceOut | null = null;
          
          if (priceKey) {
            // Для сегодняшней даты и будущих дат используем самую свежую цену
            if (dateKey >= todayKey) {
              // Сначала проверяем загруженные текущие цены
              price = latestPricesByKey.get(priceKey) ?? null;
              // Если нет текущей цены, используем последнюю из исторических
              if (!price) {
                price = latestMarketPriceByKey.get(priceKey) ?? null;
              }
            } else {
              // Для прошлых дат ищем цену на эту дату или ближайшую предыдущую
              const priceByDate = marketPricesByKey[priceKey];
              const priceDates = marketPriceDatesByKey.get(priceKey);
              if (priceByDate) {
                price = findPriceOnOrBefore(priceByDate, priceDates, dateKey);
              }
            }
          }
          
          const unitPriceCents = computeInstrumentUnitPriceCents(item, price);
          if (unitPriceCents != null) {
            const lotSize = item.lot_size ?? 1;
            valueCents = unitPriceCents * lots * lotSize;
            valueCurrency = price?.currency_code ?? item.currency_code;
            itemQuantities[item.id] = lots;
            itemUnitPriceCents[item.id] = unitPriceCents;
            itemQuantitiesAtStart[item.id] = lotsAtStart;
            const valueAtStartCents = unitPriceCents * lotsAtStart * lotSize;
            itemValuesAtStart[item.id] = valueAtStartCents;
          } else {
            itemQuantities[item.id] = lots;
            itemUnitPriceCents[item.id] = null;
            itemQuantitiesAtStart[item.id] = lotsAtStart;
            itemValuesAtStart[item.id] = null;
          }
        } else if (isCryptoItem(item)) {
          const units =
            unitsBalances.get(item.id) ?? initialUnitsById.get(item.id) ?? 0;
          const unitsAtStart = unitsAtStartOfDay.get(item.id) ?? initialUnitsById.get(item.id) ?? 0;
          const priceKey = marketPriceKeyByItemId.get(item.id);
          let price: MarketPriceOut | null = null;
          if (priceKey) {
            if (dateKey >= todayKey) {
              price = latestPricesByKey.get(priceKey) ?? null;
              if (!price) price = latestMarketPriceByKey.get(priceKey) ?? null;
            } else {
              const priceByDate = marketPricesByKey[priceKey];
              const priceDates = marketPriceDatesByKey.get(priceKey);
              if (priceByDate) {
                price = findPriceOnOrBefore(priceByDate, priceDates, dateKey);
              }
            }
          }
          const unitPriceCents = computeInstrumentUnitPriceCents(item, price);
          if (unitPriceCents != null) {
            valueCents = unitPriceCents * units;
            valueCurrency = price?.currency_code ?? item.currency_code;
            itemQuantities[item.id] = units;
            itemUnitPriceCents[item.id] = unitPriceCents;
            itemQuantitiesAtStart[item.id] = unitsAtStart;
            const valueAtStartCents = unitPriceCents * unitsAtStart;
            itemValuesAtStart[item.id] = valueAtStartCents;
          } else {
            itemQuantities[item.id] = units;
            itemUnitPriceCents[item.id] = null;
            itemQuantitiesAtStart[item.id] = unitsAtStart;
            itemValuesAtStart[item.id] = null;
          }
        } else {
          const marketCents = getMarketValueForDate(item.id, dateKey);
          valueCents =
            marketCents ??
            (amountBalances.get(item.id) ??
              (reportLayers.fact
                ? getItemDisplayInitialCents(item)
                : getItemDisplayBalanceCents(item)));
        }

        const closedDateKey = item.closed_at?.slice(0, 10) ?? null;
        if (closedDateKey && dateKey >= closedDateKey) {
          valueCents = 0;
          itemValuesAtStart[item.id] = 0;
          itemQuantities[item.id] = 0;
          itemUnitPriceCents[item.id] = null;
        }

        itemValues[item.id] = valueCents;

        if (valueCents == null) {
          itemRubValues[item.id] = null;
          missingRubValue = true;
          if (showCurrencyColumns) missingCurrencyValue = true;
          return;
        }

        const converted = convertMinorBetweenCurrencies(
          valueCents,
          valueCurrency,
          baseCurrency,
          getRate
        );
        if (converted === null) {
          itemRubValues[item.id] = null;
          missingRubValue = true;
          itemRubValuesAtStart[item.id] = null;
        } else {
          itemRubValues[item.id] = converted;
          const effectiveKind = resolveItemEffectiveKind(item, valueCents);
          const signedRub =
            effectiveKind === "LIABILITY" ? -converted : converted;
          if (totalRubCents !== null) totalRubCents += signedRub;
          if (itemValuesAtStart[item.id] != null) {
            itemRubValuesAtStart[item.id] = convertMinorBetweenCurrencies(
              itemValuesAtStart[item.id]!,
              valueCurrency,
              baseCurrency,
              getRate
            );
          } else {
            itemRubValuesAtStart[item.id] = null;
          }
        }

        if (showCurrencyColumns && singleCurrencyCode) {
          const effectiveKind = resolveItemEffectiveKind(item, valueCents);
          const signedValue =
            effectiveKind === "LIABILITY" ? -valueCents : valueCents;
          if (totalCurrencyCents !== null) totalCurrencyCents += signedValue;
        }
      });

      if (missingRubValue) totalRubCents = null;
      if (showCurrencyColumns && missingCurrencyValue) totalCurrencyCents = null;

      const rate = showCurrencyColumns && singleCurrencyCode ? getRate(singleCurrencyCode) : null;

      rows.push({
        date: dateKey,
        totalRubCents,
        totalCurrencyCents,
        rate,
        itemValues,
        itemRubValues,
        itemQuantities,
        itemUnitPriceCents,
        itemQuantitiesAtStart,
        itemValuesAtStart,
        itemRubValuesAtStart,
      });
    }

    return rows;
  }, [
    fxRatesByDate,
    getEffectiveStartKey,
    getItemDisplayBalanceCents,
    getItemDisplayInitialCents,
    reportLayers,
    latestRatesByCurrency,
    latestMarketPriceByKey,
    latestPricesByKey,
    earliestStartKey,
    rangeEndKey,
    rangeStartKey,
    resolveItemEffectiveKind,
    marketPricesByKey,
    marketPriceDatesByKey,
    moexItemIds,
    moexItems,
    moexPriceKeyByItemId,
    cryptoItemIds,
    cryptoItems,
    marketPriceKeyByItemId,
    effectiveSelectedItems,
    showCurrencyColumns,
    singleCurrencyCode,
    todayKey,
    transactions,
    allSelectedAreMarketItems,
    costHistoryByItemId,
    sortedFxRateDateKeys,
    baseCurrency,
  ]);

  const chartData = useMemo(() => {
    const assetIds = new Set(
      effectiveSelectedItems.filter((i) => i.kind === "ASSET").map((i) => i.id)
    );
    const liabilityIds = new Set(
      effectiveSelectedItems.filter((i) => i.kind === "LIABILITY").map((i) => i.id)
    );
    const hasSelectedAssets = assetIds.size > 0;
    return dailyRows.map((row) => {
      let assetsRubCents = 0;
      let liabilitiesRubCents = 0;
      Object.entries(row.itemRubValues).forEach(([idStr, cents]) => {
        const id = Number(idStr);
        if (assetIds.has(id) && cents != null) assetsRubCents += cents;
        if (liabilityIds.has(id) && cents != null) liabilitiesRubCents += cents;
      });
      const budgetDelta = budgetNetDeltaByDate.get(row.date) ?? 0;
      if (budgetDelta !== 0) {
        if (hasSelectedAssets) assetsRubCents += budgetDelta;
        else liabilitiesRubCents -= budgetDelta;
      }
      const derivedNet = assetsRubCents - liabilitiesRubCents;
      const netRubCents =
        row.totalRubCents != null
          ? row.totalRubCents + budgetDelta
          : derivedNet;
      return {
        date: row.date,
        value: netRubCents / 100,
        totalRubCents: netRubCents,
        assetsRubCents,
        liabilitiesRubCents,
        netRubCents,
        itemRubValues: row.itemRubValues,
        itemValues: row.itemValues,
      };
    });
  }, [dailyRows, effectiveSelectedItems, budgetNetDeltaByDate]);

  const chartDataForDisplay = useMemo(() => {
    if (periodGranularity === "day") {
      return chartData.map((p) => ({ ...p, label: formatDateLabel(p.date) }));
    }
    if (!rangeStartKey || !rangeEndKey) return [];
    const periods = listPeriodsInRange(rangeStartKey, rangeEndKey, periodGranularity);
    return periods
      .map((period) => {
        const inPeriod = chartData.filter(
          (p) => getPeriodKey(p.date, periodGranularity) === period.periodKey
        );
        if (inPeriod.length === 0) return null;
        const sorted = [...inPeriod].sort((a, b) => a.date.localeCompare(b.date));
        const last = sorted[sorted.length - 1];
        return { ...last, periodKey: period.periodKey, label: period.label };
      })
      .filter((p): p is NonNullable<typeof p> => p != null);
  }, [chartData, periodGranularity, rangeStartKey, rangeEndKey]);

  const hasAssets = effectiveSelectedItems.some((i) => i.kind === "ASSET");
  const hasLiabilities = effectiveSelectedItems.some((i) => i.kind === "LIABILITY");
  const showNetSeries = hasAssets && hasLiabilities;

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

  const allValues = useMemo(() => {
    const vals: number[] = [];
    chartDataForDisplay.forEach((p) => {
      if (hasAssets) vals.push(p.assetsRubCents / 100);
      if (hasLiabilities) vals.push(p.liabilitiesRubCents / 100);
      if (showNetSeries) vals.push(p.netRubCents / 100);
    });
    return vals;
  }, [chartDataForDisplay, hasAssets, hasLiabilities, showNetSeries]);
  // Масштаб строго по всем отрисованным сериям: верхняя точка — на верхней
  // границе области графика, нижняя — на нижней, без пустых полей.
  let chartMin = allValues.length
    ? allValues.reduce((min, value) => (value < min ? value : min), Infinity)
    : 0;
  let chartMax = allValues.length
    ? allValues.reduce((max, value) => (value > max ? value : max), -Infinity)
    : 0;
  if (chartMax === chartMin) {
    if (chartMax === 0) {
      chartMax = 1;
    } else {
      chartMin = Math.min(chartMin, 0);
      chartMax = Math.max(chartMax, 0);
    }
  }
  const valueToRatio = (v: number) =>
    (v - chartMin) / (chartMax - chartMin || 1);
  const zeroRatio = Math.max(0, Math.min(1, valueToRatio(0)));
  const zeroY = padding.top + innerHeight - innerHeight * zeroRatio;

  const futureStartIndex = chartDataForDisplay.findIndex((point) => point.date > todayKey);
  const splitAt = futureStartIndex === -1 ? chartDataForDisplay.length : Math.max(futureStartIndex, 0);

  const toPoints = (getValue: (p: (typeof chartDataForDisplay)[0]) => number) =>
    chartDataForDisplay.map((point, index) => {
      const progress = chartDataForDisplay.length <= 1 ? 0 : index / (chartDataForDisplay.length - 1);
      const x = padding.left + innerWidth * progress;
      const v = getValue(point);
      const y = padding.top + innerHeight - innerHeight * valueToRatio(v);
      return { x, y, value: v };
    });

  const assetsPoints = toPoints((p) => p.assetsRubCents / 100);
  const liabilitiesPoints = toPoints((p) => p.liabilitiesRubCents / 100);
  const netPoints = toPoints((p) => p.netRubCents / 100);

  const assetsPast = splitAt > 0 ? assetsPoints.slice(0, splitAt) : [];
  const assetsFuture = splitAt < chartDataForDisplay.length ? assetsPoints.slice(splitAt - 1) : [];
  const liabilitiesPast = splitAt > 0 ? liabilitiesPoints.slice(0, splitAt) : [];
  const liabilitiesFuture = splitAt < chartDataForDisplay.length ? liabilitiesPoints.slice(splitAt - 1) : [];
  const netPast = splitAt > 0 ? netPoints.slice(0, splitAt) : [];
  const netFuture = splitAt < chartDataForDisplay.length ? netPoints.slice(splitAt - 1) : [];

  const baselineValue = chartMin;
  const baselineRatio = (baselineValue - chartMin) / (chartMax - chartMin || 1);
  const baselineY = padding.top + innerHeight - innerHeight * baselineRatio;

  const assetsPastPath = buildLinePath(assetsPast);
  const assetsFuturePath = buildLinePath(assetsFuture);
  const liabilitiesPastPath = buildLinePath(liabilitiesPast);
  const liabilitiesFuturePath = buildLinePath(liabilitiesFuture);
  const netPastPath = buildLinePath(netPast);
  const netFuturePath = buildLinePath(netFuture);

  const assetsPastAreaPath = buildAreaPath(assetsPast, baselineY);
  const liabilitiesPastAreaPath = buildAreaPath(liabilitiesPast, baselineY);
  const netPastAreaPath = buildAreaPath(netPast, baselineY);

  const hoverValueForY =
    hoverIndex !== null && chartDataForDisplay.length > 0
      ? showNetSeries
        ? chartDataForDisplay[hoverIndex].netRubCents / 100
        : hasAssets
          ? chartDataForDisplay[hoverIndex].assetsRubCents / 100
          : chartDataForDisplay[hoverIndex].liabilitiesRubCents / 100
      : 0;
  const hoverPoint =
    hoverIndex !== null && chartDataForDisplay.length > 0
      ? {
          x: padding.left + innerWidth * (chartDataForDisplay.length <= 1 ? 0 : hoverIndex / (chartDataForDisplay.length - 1)),
          y: padding.top + innerHeight - innerHeight * valueToRatio(hoverValueForY),
        }
      : null;
  const hoverData = hoverIndex !== null ? chartDataForDisplay[hoverIndex] : null;
  const hoverIsFuture = hoverData ? hoverData.date > todayKey : false;

  const markerPointsForClickedDates = useMemo(() => {
    if (clickedChartDates.length === 0 || chartDataForDisplay.length === 0) return [];
    const points = showNetSeries ? netPoints : hasAssets ? assetsPoints : liabilitiesPoints;
    return clickedChartDates.map((dateKey, i) => {
      const index = chartDataForDisplay.findIndex((p) => p.date === dateKey);
      if (index === -1) return null;
      const pt = points[index];
      if (!pt) return null;
      return { dateKey, label: String(i + 1), x: pt.x, y: pt.y };
    }).filter((m): m is NonNullable<typeof m> => m != null);
  }, [clickedChartDates, chartDataForDisplay, netPoints, assetsPoints, liabilitiesPoints, showNetSeries, hasAssets]);

  const arrowFromFirstToSecond = useMemo(() => {
    if (markerPointsForClickedDates.length !== 2 || chartDataForDisplay.length === 0) return null;
    const [m1, m2] = markerPointsForClickedDates;
    const getValueRub = (p: (typeof chartDataForDisplay)[0]) =>
      showNetSeries ? p.netRubCents / 100 : hasAssets ? p.assetsRubCents / 100 : p.liabilitiesRubCents / 100;
    const point1 = chartDataForDisplay.find((p) => p.date === m1.dateKey);
    const point2 = chartDataForDisplay.find((p) => p.date === m2.dateKey);
    if (!point1 || !point2) return null;
    const value1Rub = getValueRub(point1);
    const value2Rub = getValueRub(point2);
    const growthRub = value2Rub - value1Rub;
    const growthRubCents = Math.round(growthRub * 100);
    const growthPercent =
      value1Rub !== 0 ? (growthRub / Math.abs(value1Rub)) * 100 : null;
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
  }, [markerPointsForClickedDates, chartDataForDisplay, showNetSeries, hasAssets]);

  const dayMarks = useMemo(() => {
    if (chartDataForDisplay.length < 2) return [];
    if (periodGranularity === "day") {
      return buildDayMarks(
        chartDataForDisplay[0].date,
        chartDataForDisplay[chartDataForDisplay.length - 1].date,
        width,
        padding
      );
    }
    const n = chartDataForDisplay.length;
    return chartDataForDisplay.map((p, i) => ({
      label:
        periodGranularity === "week" && "periodKey" in p && p.periodKey
          ? ((p as { periodKey: string }).periodKey.match(/W(\d{2})$/)?.[1] ?? p.label)
          : p.label,
      x:
        padding.left +
        innerWidth * (n <= 1 ? 0 : i / (n - 1)),
    }));
  }, [chartDataForDisplay, periodGranularity, width, padding, innerWidth]);

  const chartDividers = useMemo(() => {
    if (chartDataForDisplay.length <= 1) return [];
    const divs: { x: number; type: "month" | "year" }[] = [];
    const n = chartDataForDisplay.length;
    for (let i = 1; i < n; i++) {
      const prevDate = chartDataForDisplay[i - 1].date;
      const currDate = chartDataForDisplay[i].date;
      const prevYear = parseInt(prevDate.slice(0, 4), 10);
      const prevMonth = parseInt(prevDate.slice(5, 7), 10);
      const currYear = parseInt(currDate.slice(0, 4), 10);
      const currMonth = parseInt(currDate.slice(5, 7), 10);
      const progress = (n - 1) > 0 ? i / (n - 1) : 0;
      const x = padding.left + innerWidth * progress;
      if (currYear !== prevYear) divs.push({ x, type: "year" });
      else if (currMonth !== prevMonth) divs.push({ x, type: "month" });
    }
    return divs;
  }, [chartDataForDisplay, padding.left, innerWidth]);

  useEffect(() => {
    if (!chartContainerReady || !chartRef.current) return;
    const element = chartRef.current;

    const updateSize = () => {
      const rect = element.getBoundingClientRect();
      const nextWidth = Math.max(1, Math.round(rect.width));
      const nextHeight = Math.max(1, Math.round(rect.height));
      setChartSize((prev) => {
        if (prev.width === nextWidth && prev.height === nextHeight) return prev;
        return { width: nextWidth, height: nextHeight };
      });
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(element);

    return () => observer.disconnect();
  }, [chartContainerReady]);

  useEffect(() => {
    if (!hoverPoint || !chartRef.current || !tooltipRef.current) {
      setTooltipLeft(null);
      return;
    }
    const containerWidth = chartRef.current.clientWidth;
    const tooltipWidth = tooltipRef.current.offsetWidth;
    const paddingEdge = 12;
    const clamped = Math.min(
      Math.max(hoverPoint.x, tooltipWidth / 2 + paddingEdge),
      containerWidth - tooltipWidth / 2 - paddingEdge
    );
    setTooltipLeft(clamped);
  }, [hoverPoint?.x, hoverIndex, chartSize.width]);

  const handlePointerMove = (event: React.MouseEvent<SVGSVGElement>) => {
    if (!svgRef.current || chartDataForDisplay.length === 0) return;
    if (chartDataForDisplay.length === 1) {
      setHoverIndex(0);
      return;
    }
    const ctm = svgRef.current.getScreenCTM();
    if (!ctm) return;
    let svgX = 0;
    if (typeof DOMPoint !== "undefined") {
      const point = new DOMPoint(event.clientX, event.clientY);
      svgX = point.matrixTransform(ctm.inverse()).x;
    } else {
      const point = svgRef.current.createSVGPoint();
      point.x = event.clientX;
      point.y = event.clientY;
      svgX = point.matrixTransform(ctm.inverse()).x;
    }
    const clampedX = Math.min(
      Math.max(svgX, padding.left),
      width - padding.right
    );
    const progress = (clampedX - padding.left) / innerWidth;
    const index = Math.round(progress * (chartDataForDisplay.length - 1));
    setHoverIndex(Math.min(Math.max(index, 0), chartDataForDisplay.length - 1));
  };

  const handleChartClick = (event: React.MouseEvent<SVGSVGElement>) => {
    if (!svgRef.current || chartDataForDisplay.length === 0) return;
    const ctm = svgRef.current.getScreenCTM();
    if (!ctm) return;
    let svgX = 0;
    if (typeof DOMPoint !== "undefined") {
      const point = new DOMPoint(event.clientX, event.clientY);
      svgX = point.matrixTransform(ctm.inverse()).x;
    } else {
      const point = svgRef.current.createSVGPoint();
      point.x = event.clientX;
      point.y = event.clientY;
      svgX = point.matrixTransform(ctm.inverse()).x;
    }
    const clampedX = Math.min(
      Math.max(svgX, padding.left),
      width - padding.right
    );
    const progress = (clampedX - padding.left) / innerWidth;
    const index = Math.round(progress * (chartDataForDisplay.length - 1));
    const safeIndex = Math.min(Math.max(index, 0), chartDataForDisplay.length - 1);
    const date = chartDataForDisplay[safeIndex]?.date;
    if (!date) return;
    setClickedChartDates((prev) => {
      if (prev.length === 0) return [date];
      if (prev.length === 1) {
        if (prev[0] === date) return prev;
        return [prev[0], date];
      }
      return [date];
    });
  };

  const itemsFilterReset = () => setSelectedItemIds([]);
  const activeItemSelection = selectedItemIds.length > 0;

  const hasAnyFilter =
    activeItemSelection ||
    historyPreset !== "last_month" ||
    forecastPreset !== "next_month" ||
    reportLayersFilterActive;

  const resetAllFilters = useCallback(() => {
    setSelectedItemIds([]);
    setHistoryPreset("last_month");
    setForecastPreset("next_month");
    setReportLayers(DEFAULT_REPORT_LAYERS);
  }, []);

  const selectorStartKey =
    rangeStartKey || effectiveRangeStart || rangeStartFloor;
  const selectorEndKey = rangeEndKey || effectiveRangeEnd || defaultEndKey;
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
    startKey: toDateKey(addDays(todayDate, -6)),
    endKey: todayKey,
  };
  const monthRange = {
    startKey: toDateKey(new Date(todayDate.getFullYear(), todayDate.getMonth(), 1)),
    endKey: toDateKey(new Date(todayDate.getFullYear(), todayDate.getMonth() + 1, 0)),
  };
  const periodPresetValue =
    selectorStartKey === weekRange.startKey && selectorEndKey === weekRange.endKey
      ? "week"
      : selectorStartKey === monthRange.startKey && selectorEndKey === monthRange.endKey
        ? "month"
        : "custom";

  const filterChipIcon = (src: string) => (
    <Image
      src={src}
      alt=""
      width={16}
      height={16}
      unoptimized
      draggable={false}
      className="size-4 object-contain"
    />
  );

  const quickFilterBar = (
    <SimpleMobileFilterBar
      filtersActive={hasAnyFilter}
      onOpenFilters={openFilters}
    >
      <QuickFilterChip
        label={activeItemSelection ? `Активы · ${selectedItemIds.length}` : "Активы"}
        active={activeItemSelection}
        showChevron
        onClick={() => setAssetsFilterOpen(true)}
        ariaLabel="Выбрать активы и обязательства"
        icon={filterChipIcon("/images/navigation/assets.png")}
      />
      <ReportPeriodChip
        startKey={selectorStartKey}
        endKey={selectorEndKey}
        active={!periodRangeIsDefault}
        onClick={() => setPeriodSheetOpen(true)}
        icon={filterChipIcon("/images/assistant-prompts/scheduled.png")}
      />
      <QuickFilterChip
        label="Слои"
        active={reportLayersFilterActive}
        showChevron
        onClick={() => setLayersFilterOpen(true)}
        ariaLabel="Фильтр сумм отчёта: факт, планы и бюджеты"
        icon={filterChipIcon("/images/ui/filter.png")}
      />
    </SimpleMobileFilterBar>
  );

  const assetFilterOverlay = (
    <MobileFilterSearchOverlay
      open={assetsFilterOpen}
      onOpenChange={setAssetsFilterOpen}
      options={sortedActiveItems}
      getOptionLabel={(item) => item.name}
      getOptionKey={(item) => item.id}
      getOptionCount={(item) => getFilterItemCount(item.id)}
      selectedKeys={new Set<string | number>(selectedItemIds)}
      onToggleKey={(key) => {
        const id = Number(key);
        setSelectedItemIds((prev) =>
          prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
        );
      }}
      searchPlaceholder="Активы и обязательства"
      emptyMessage="Нет активов и обязательств"
      renderOption={(item) => {
        const counterparty = getCounterpartyForItemId(item.id);
        return (
          <>
            <AssetItemIcon
              item={item}
              counterparty={counterparty ?? null}
              apiBase={API_BASE}
              size={32}
              className="size-8 shrink-0 object-contain"
              fallbackIconColor={ACTIVE_TEXT_DARK}
              alt={item.name}
            />
            <span className="min-w-0 flex-1 break-words text-base">
              {item.name}
            </span>
          </>
        );
      }}
    />
  );

  const assetFilterChips = (
    <PopularFilterChips
      options={sortedActiveItems}
      getOptionKey={(item) => item.id}
      getOptionLabel={(item) => item.name}
      getOptionCount={(item) => getFilterItemCount(item.id)}
      selectedKeys={new Set<string | number>(selectedItemIds)}
      onToggleKey={(key) => {
        const id = Number(key);
        setSelectedItemIds((prev) =>
          prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
        );
      }}
      otherLabel="Другие активы"
      otherIconSrc="/images/navigation/assets.png"
      searchPlaceholder="Активы и обязательства"
      emptyMessage="Нет активов и обязательств"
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
  );

  const settingsForm = (
    <>
      <FilterSectionTitle
        title="Активы и обязательства"
        iconSrc="/images/navigation/assets.png"
        showReset={activeItemSelection}
        onReset={itemsFilterReset}
      >
        {assetFilterChips}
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
            iconSrc="/images/assistant-prompts/scheduled.png"
          />
          <QuickFilterChip
            label="Месяц"
            active={periodPresetValue === "month"}
            onClick={() => applyPeriodRange(monthRange)}
            iconSrc="/images/assistant-prompts/scheduled.png"
          />
          <QuickFilterChip
            label={formatReportPeriodChipLabel(selectorStartKey, selectorEndKey)}
            active={periodPresetValue === "custom" && !periodRangeIsDefault}
            showChevron
            onClick={() => setPeriodSheetOpen(true)}
            iconSrc="/images/assistant-prompts/scheduled.png"
          />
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
                  ? "/images/transaction-type/actual.png"
                  : option.key === "budgets"
                    ? "/images/dashboard-widgets/goals.png"
                    : option.key === "overdue"
                      ? "/images/transaction-status/unconfirmed.png"
                      : "/images/transaction-type/planned.png"
              }
            />
          ))}
        </div>
      </FilterSectionTitle>
    </>
  );

  const readoutIndex = (() => {
    if (hoverIndex != null) return hoverIndex;
    for (let i = chartDataForDisplay.length - 1; i >= 0; i -= 1) {
      if (chartDataForDisplay[i]!.date <= todayKey) return i;
    }
    return Math.max(0, chartDataForDisplay.length - 1);
  })();
  const readoutPoint = chartDataForDisplay[readoutIndex] ?? null;
  const readoutX =
    padding.left +
    innerWidth *
      (chartDataForDisplay.length <= 1
        ? 0
        : readoutIndex / (chartDataForDisplay.length - 1));

  const platePoints =
    clickedChartDates.length > 0
      ? clickedChartDates
          .map((dateKey) => chartDataForDisplay.find((p) => p.date === dateKey))
          .filter((p): p is (typeof chartDataForDisplay)[number] => p != null)
      : readoutPoint
        ? [readoutPoint]
        : [];
  const metricPlates: {
    key: "assets" | "liabilities" | "net";
    title: string;
    gradient: string;
    legendColor: string;
    positiveIsGood: boolean;
    kind?: "ASSET" | "LIABILITY";
    available: boolean;
    getValue: (point: (typeof chartDataForDisplay)[number]) => number;
  }[] = [
    {
      key: "assets",
      title: "Активы",
      gradient: ASSET_SECTION_GRADIENT,
      legendColor: ASSETS_SERIES_COLOR,
      positiveIsGood: true,
      kind: "ASSET",
      available: hasAssets,
      getValue: (point) => point.assetsRubCents,
    },
    {
      key: "liabilities",
      title: "Обязательства",
      gradient: LIABILITY_SECTION_GRADIENT,
      legendColor: LIABILITIES_SERIES_COLOR,
      positiveIsGood: false,
      kind: "LIABILITY",
      available: hasLiabilities,
      getValue: (point) => point.liabilitiesRubCents,
    },
    {
      key: "net",
      title: "Чистые активы",
      gradient: SIDEBAR_SELECTED_GRADIENT,
      legendColor: NET_SERIES_COLOR,
      positiveIsGood: true,
      available: showNetSeries,
      getValue: (point) => point.netRubCents,
    },
  ];
  const visibleMetricPlates = metricPlates.filter((plate) => plate.available);
  const platesGridClass = "flex flex-col gap-3";

  const plateRows = platePoints.map(
    (point) => dailyRows.find((row) => row.date === point.date) ?? null
  );
  const plateDates = platePoints.map((point) => point.date);
  const itemsForPlate = (kind: "ASSET" | "LIABILITY") =>
    effectiveSelectedItems.filter(
      (item) =>
        item.kind === kind &&
        (plateDates.length === 0 ||
          plateDates.some((dateKey) => getEffectiveStartKey(item) <= dateKey))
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
          <span className="whitespace-nowrap">
            {values[0] == null ? "–" : formatSignedValue(values[0], formatRub)}
          </span>
          <ArrowRight
            className="size-3.5 shrink-0 opacity-80"
            strokeWidth={1.8}
            aria-hidden
          />
          <span className="whitespace-nowrap">
            {values[1] == null ? "–" : formatSignedValue(values[1], formatRub)}
          </span>
          {renderGrowthBadge(percent, positiveIsGood)}
        </>
      );
    }
    if (values.length === 1) {
      return (
        <span className="whitespace-nowrap">
          {values[0] == null ? "–" : formatSignedValue(values[0], formatRub)}
        </span>
      );
    }
    return null;
  };

  const chartBusy =
    loading ||
    (effectiveSelectedItems.length > 0 && loadingCostHistory) ||
    (needsRates && ratesLoading);

  const visibleDayMarks =
    width >= 480 || dayMarks.length <= 3
      ? dayMarks
      : [0, Math.floor((dayMarks.length - 1) / 2), dayMarks.length - 1]
          .map((idx) => dayMarks[idx])
          .filter((m): m is (typeof dayMarks)[number] => m != null)
          .filter(
            (m, idx, arr) => arr.findIndex((other) => other.x === m.x) === idx
          );

  return (
    <>
    <ReportPage
      report="assets-dynamics"
      title="Динамика капитала"
      description="Отслеживайте изменение вашего капитала, стоимости активов, динамику долгов"
      filterBar={quickFilterBar}
    >
      {loadFailed && !chartBusy ? (
        <ReportPanel>
          <ReportEmptyState
            report="assets-dynamics"
            title="Отчёт недоступен"
            description="Попробуйте обновить страницу или выбрать другой период."
          />
        </ReportPanel>
      ) : null}

      {chartBusy ? (
        <AssetsDynamicsReportSkeleton />
      ) : (
      <ReportPanel padded>
        {loadFailed ? null : effectiveSelectedItems.length === 0 ? (
          <ReportEmptyState
            report="assets-dynamics"
            title="Пока нет активов и обязательств"
            description="Добавьте счёт, вклад, недвижимость или кредит — и здесь появится график их стоимости и чистых активов."
          />
        ) : chartDataForDisplay.length === 0 ? (
          <ReportEmptyState
            report="assets-dynamics"
            title="Нет данных за выбранный период"
            description="Измените период или выберите другие активы и обязательства."
          />
        ) : (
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
                  aria-label="График динамики стоимости активов"
                  onMouseMove={handlePointerMove}
                  onMouseLeave={() => setHoverIndex(null)}
                  onClick={handleChartClick}
                >
                  <defs>
                    <linearGradient
                      id="assetsAreaGrad"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop offset="0%" stopColor={ASSETS_SERIES_COLOR} stopOpacity="0.32" />
                      <stop offset="100%" stopColor={ASSETS_SERIES_COLOR} stopOpacity="0" />
                    </linearGradient>
                    <linearGradient
                      id="liabilitiesAreaGrad"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop offset="0%" stopColor={LIABILITIES_SERIES_COLOR} stopOpacity="0.3" />
                      <stop offset="100%" stopColor={LIABILITIES_SERIES_COLOR} stopOpacity="0" />
                    </linearGradient>
                    <linearGradient
                      id="netAreaGrad"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop offset="0%" stopColor={NET_SERIES_COLOR} stopOpacity="0.32" />
                      <stop offset="100%" stopColor={NET_SERIES_COLOR} stopOpacity="0" />
                    </linearGradient>
                    <marker
                      id="arrowheadGreen"
                      markerWidth="10"
                      markerHeight="7"
                      refX="9"
                      refY="3.5"
                      orient="auto"
                    >
                      <polygon points="0 0, 10 3.5, 0 7" fill={GREEN} />
                    </marker>
                    <marker
                      id="arrowheadRed"
                      markerWidth="10"
                      markerHeight="7"
                      refX="9"
                      refY="3.5"
                      orient="auto"
                    >
                      <polygon points="0 0, 10 3.5, 0 7" fill={RED} />
                    </marker>
                  </defs>

                  {hasAssets && assetsPastAreaPath && (
                    <path d={assetsPastAreaPath} fill="url(#assetsAreaGrad)" />
                  )}
                  {hasLiabilities && liabilitiesPastAreaPath && (
                    <path
                      d={liabilitiesPastAreaPath}
                      fill="url(#liabilitiesAreaGrad)"
                    />
                  )}
                  {showNetSeries && netPastAreaPath && (
                    <path d={netPastAreaPath} fill="url(#netAreaGrad)" />
                  )}

                  {hasAssets && assetsPastPath && (
                    <path
                      d={assetsPastPath}
                      fill="none"
                      stroke={ASSETS_SERIES_COLOR}
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                  {hasAssets && assetsFuturePath && (
                    <path
                      d={assetsFuturePath}
                      fill="none"
                      stroke={ASSETS_SERIES_COLOR}
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray="7 6"
                      opacity="0.85"
                    />
                  )}
                  {hasLiabilities && liabilitiesPastPath && (
                    <path
                      d={liabilitiesPastPath}
                      fill="none"
                      stroke={LIABILITIES_SERIES_COLOR}
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                  {hasLiabilities && liabilitiesFuturePath && (
                    <path
                      d={liabilitiesFuturePath}
                      fill="none"
                      stroke={LIABILITIES_SERIES_COLOR}
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray="7 6"
                      opacity="0.85"
                    />
                  )}
                  {showNetSeries && netPastPath && (
                    <path
                      d={netPastPath}
                      fill="none"
                      stroke={NET_SERIES_COLOR}
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                  {showNetSeries && netFuturePath && (
                    <path
                      d={netFuturePath}
                      fill="none"
                      stroke={NET_SERIES_COLOR}
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray="7 6"
                      opacity="0.85"
                    />
                  )}

                  <line
                    x1={padding.left}
                    x2={width - padding.right}
                    y1={zeroY}
                    y2={zeroY}
                    stroke={PLACEHOLDER_COLOR_DARK}
                    strokeWidth="1"
                    strokeDasharray="4 4"
                    strokeOpacity="0.35"
                  />

                  {arrowFromFirstToSecond && (() => {
                    const { x1, y1, x2, y2, growthRubCents } =
                      arrowFromFirstToSecond;
                    const inset = 14;
                    const yTop = padding.top + 8;
                    const y1Start = y1 + inset;
                    const y2End = y2 - inset;
                    const pathD = `M ${x1} ${y1Start} L ${x1} ${yTop} L ${x2} ${yTop} L ${x2} ${y2End}`;
                    const isLiabilitiesSeries =
                      !showNetSeries && !hasAssets && hasLiabilities;
                    const positiveIsGood = !isLiabilitiesSeries;
                    const arrowColor =
                      (growthRubCents >= 0) === positiveIsGood ? GREEN : RED;
                    const markerEnd =
                      (growthRubCents >= 0) === positiveIsGood
                        ? "url(#arrowheadGreen)"
                        : "url(#arrowheadRed)";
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

                  {markerPointsForClickedDates.map((m) => (
                    <g key={m.dateKey}>
                      <line
                        x1={m.x}
                        x2={m.x}
                        y1={padding.top}
                        y2={padding.top + innerHeight}
                        stroke={PLACEHOLDER_COLOR_DARK}
                        strokeDasharray="4 6"
                        strokeOpacity={0.6}
                      />
                      <circle cx={m.x} cy={m.y} r={11} fill={ACCENT2} />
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

                  {hoverIndex != null && readoutPoint && (
                    <line
                      x1={readoutX}
                      x2={readoutX}
                      y1={padding.top}
                      y2={padding.top + innerHeight}
                      stroke={PLACEHOLDER_COLOR_DARK}
                      strokeWidth="1"
                      strokeDasharray="3 3"
                      pointerEvents="none"
                    />
                  )}

                  {readoutPoint ? (
                    <>
                      {hasAssets && assetsPoints[readoutIndex] && (
                        <circle
                          cx={assetsPoints[readoutIndex]!.x}
                          cy={assetsPoints[readoutIndex]!.y}
                          r="4.5"
                          fill={ASSETS_SERIES_COLOR}
                          stroke="#14152F"
                          strokeWidth="1.5"
                        />
                      )}
                      {hasLiabilities && liabilitiesPoints[readoutIndex] && (
                        <circle
                          cx={liabilitiesPoints[readoutIndex]!.x}
                          cy={liabilitiesPoints[readoutIndex]!.y}
                          r="4.5"
                          fill={LIABILITIES_SERIES_COLOR}
                          stroke="#14152F"
                          strokeWidth="1.5"
                        />
                      )}
                      {showNetSeries && netPoints[readoutIndex] && (
                        <circle
                          cx={netPoints[readoutIndex]!.x}
                          cy={netPoints[readoutIndex]!.y}
                          r="4.5"
                          fill={NET_SERIES_COLOR}
                          stroke="#14152F"
                          strokeWidth="1.5"
                        />
                      )}
                    </>
                  ) : null}

                  {visibleDayMarks.map((mark, idx) => (
                    <text
                      key={`${mark.label}-${idx}`}
                      x={mark.x}
                      y={height - 10}
                      textAnchor={
                        idx === 0
                          ? "start"
                          : idx === visibleDayMarks.length - 1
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
              const visibleClickedDates = clickedChartDates.filter((dateKey) =>
                chartDataForDisplay.some((p) => p.date === dateKey)
              );
              const readoutDateKey = readoutPoint?.date ?? null;
              const renderDateChip = (
                dateKey: string,
                selected: boolean
              ) => {
                const label = formatFullDateLabel(dateKey);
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
                        setClickedChartDates((prev) =>
                          prev.filter((date) => date !== dateKey)
                        )
                      }
                      aria-label={`Убрать дату ${label}`}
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
              if (visibleClickedDates.length > 0) {
                return (
                  <div className="mt-3 flex flex-nowrap items-center justify-center gap-1.5 max-[350px]:gap-1 sm:gap-2">
                    {visibleClickedDates.map((dateKey, index) => (
                      <Fragment key={dateKey}>
                        {index > 0 ? (
                          <ArrowRight
                            className="size-3.5 shrink-0 text-white/60 max-[350px]:size-3 min-[460px]:size-4 sm:size-5"
                            strokeWidth={1.8}
                            aria-hidden
                          />
                        ) : null}
                        {renderDateChip(dateKey, true)}
                      </Fragment>
                    ))}
                  </div>
                );
              }
              if (!readoutDateKey) return null;
              return (
                <div className="mt-3 flex items-center justify-center">
                  {renderDateChip(readoutDateKey, false)}
                </div>
              );
            })()}
            <ReportChartHint className="mt-2">
              Нажмите на график, чтобы выбрать одну или две даты и сравнить
              остатки по активам и обязательствам.
            </ReportChartHint>
          </>
        )}
      </ReportPanel>
      )}
        {chartBusy ? (
          <AssetsDynamicsPlatesSkeleton />
        ) : !loadFailed && effectiveSelectedItems.length > 0 && chartDataForDisplay.length > 0 ? (
          <div className={platesGridClass}>
            {visibleMetricPlates.map((plate) => {
              const values = platePoints.map(plate.getValue);
              const isExpandable = plate.kind != null;
              const isExpanded = isExpandable && expandedSection === plate.key;
              const toggleExpanded = () => {
                if (!plate.kind) return;
                setExpandedSection((prev) =>
                  prev === plate.key
                    ? null
                    : (plate.key as "assets" | "liabilities")
                );
              };
              const amountFlow = (
                <div
                  className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-2 text-xl font-semibold leading-tight tabular-nums sm:text-2xl"
                  style={{ color: "rgba(255,255,255,0.95)" }}
                >
                  {renderAmountFlow(values, plate.positiveIsGood)}
                </div>
              );
              const items = plate.kind ? itemsForPlate(plate.kind) : [];
              return (
                <div key={plate.key} className="flex flex-col gap-2">
                  <h3
                    className="flex min-w-0 items-center gap-2 text-lg font-medium leading-tight sm:text-xl"
                    style={{ color: "rgba(255,255,255,0.95)" }}
                  >
                    <span
                      className="h-5 w-1 shrink-0 rounded-full"
                      style={{ backgroundColor: plate.legendColor }}
                      aria-hidden
                    />
                    {plate.title}
                  </h3>
                  {isExpandable ? (
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={toggleExpanded}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          toggleExpanded();
                        }
                      }}
                      aria-expanded={isExpanded}
                      className="w-full cursor-pointer rounded-lg px-4 py-3 text-left transition-transform active:scale-[0.995] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                      style={{ background: plate.gradient }}
                    >
                      <div className="flex min-w-0 items-center justify-between gap-3">
                        {amountFlow}
                        <IconButton
                          type="button"
                          aria-label={
                            isExpanded
                              ? `Свернуть ${plate.title.toLowerCase()}`
                              : `Раскрыть ${plate.title.toLowerCase()}`
                          }
                          aria-expanded={isExpanded}
                          onClick={(event) => {
                            event.stopPropagation();
                            toggleExpanded();
                          }}
                        >
                          <Image
                            src="/images/navigation/expand.png"
                            width={20}
                            height={20}
                            alt=""
                            unoptimized
                            draggable={false}
                            className={`size-5 shrink-0 object-contain transition-transform ${
                              isExpanded ? "rotate-180" : ""
                            }`}
                            aria-hidden
                          />
                        </IconButton>
                      </div>
                    </div>
                  ) : (
                    <div
                      className="rounded-lg px-4 py-3"
                      style={{ background: plate.gradient }}
                    >
                      {amountFlow}
                    </div>
                  )}
                  {isExpanded && plate.kind ? (
                    <div className="flex flex-col gap-2 pt-1">
                      {items.map((item) => {
                        const currencyCode = item.currency_code ?? "RUB";
                        const counterparty =
                          item.counterparty_id != null
                            ? counterpartiesById.get(item.counterparty_id) ?? null
                            : null;
                        const itemValues = plateRows.map((row) => {
                          if (!row) return null;
                          const valueCents = row.itemValues[item.id] ?? null;
                          const rubCents = row.itemRubValues[item.id] ?? null;
                          const effectiveKind =
                            valueCents != null
                              ? resolveItemEffectiveKind(item, valueCents)
                              : item.kind;
                          const signedRub =
                            rubCents != null && effectiveKind === "LIABILITY"
                              ? -rubCents
                              : rubCents;
                          if (plate.kind === "LIABILITY") {
                            return signedRub != null ? Math.abs(signedRub) : null;
                          }
                          return signedRub;
                        });
                        return (
                          <Link
                            key={item.id}
                            href={`/assets/${item.id}`}
                            className="block rounded-[10px] px-4 py-3 text-left transition-[transform,filter] hover:brightness-110 active:scale-[0.995] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
                            style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
                          >
                            <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                              <div className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-md">
                                <AssetItemIcon
                                  item={item}
                                  counterparty={counterparty ?? null}
                                  apiBase={API_BASE}
                                  size={28}
                                  className="size-7 rounded-md object-contain"
                                  fallbackIconColor={ACTIVE_TEXT_DARK}
                                  alt={itemCounterpartyName(item.id) || item.name || ""}
                                />
                              </div>
                              <div
                                className="min-w-0 flex-1 overflow-hidden"
                                style={{
                                  WebkitMaskImage:
                                    "linear-gradient(to right, #000 calc(100% - 20px), transparent 100%)",
                                  maskImage:
                                    "linear-gradient(to right, #000 calc(100% - 20px), transparent 100%)",
                                }}
                              >
                                <span
                                  className="block overflow-hidden whitespace-nowrap text-base font-medium"
                                  style={{ color: ACTIVE_TEXT_DARK }}
                                  title={item.name}
                                >
                                  {item.name}
                                </span>
                              </div>
                              <div
                                className="flex min-w-0 shrink flex-wrap items-center justify-end gap-x-1.5 gap-y-1 text-base font-medium tabular-nums"
                                style={{ color: ACTIVE_TEXT_DARK }}
                              >
                                {renderAmountFlow(itemValues, plate.positiveIsGood)}
                              </div>
                              {baseCurrency ? (
                                <CurrencyChip
                                  code={baseCurrency}
                                  className="shrink-0"
                                />
                              ) : null}
                            </div>
                          </Link>
                        );
                      })}
                      {items.length === 0 ? (
                        <p
                          className="px-1 text-sm"
                          style={{ color: PLACEHOLDER_COLOR_DARK }}
                        >
                          {plate.kind === "ASSET"
                            ? "Нет активов на выбранную дату"
                            : "Нет обязательств на выбранную дату"}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null}
    </ReportPage>
    <ReportFilterPortal active={hasAnyFilter} onReset={resetAllFilters}>
      {settingsForm}
    </ReportFilterPortal>
    <PeriodRangeSheet
      open={periodSheetOpen}
      onOpenChange={setPeriodSheetOpen}
      startKey={selectorStartKey}
      endKey={selectorEndKey}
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
    {assetFilterOverlay}
    </>
  );
}
