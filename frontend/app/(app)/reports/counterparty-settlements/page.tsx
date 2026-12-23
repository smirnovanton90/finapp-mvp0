"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { transactionDateKey } from "@/lib/timezone";
import { useSession } from "next-auth/react";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import {
  fetchCounterparties,
  fetchItems,
  fetchAllTransactionsPaged,
  fetchFxRatesBatch,
  API_BASE,
  CounterpartyOut,
  ItemOut,
  TransactionOut,
  type FxRateOut,
} from "@/lib/api";
import {
  buildCounterpartyDisplayName,
  buildCounterpartyTransactionCounts,
} from "@/lib/counterparty-utils";
import { formatAmount } from "@/lib/item-utils";
import { CounterpartySelector } from "@/components/counterparty-selector";
import { CurrencyChip } from "@/components/currency-chip";
import { DateField } from "@/components/ui/form-field";
import {
  PLACEHOLDER_COLOR_DARK,
  ACTIVE_TEXT_DARK,
  BACKGROUND_DT,
  RED,
  GREEN,
} from "@/lib/colors";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { FilterSectionTitle } from "@/components/filter-section-title";
import { PeriodRangeSheet } from "@/components/period-range-sheet";
import { QuickFilterChip } from "@/components/quick-filter-chip";
import { SimpleMobileFilterBar } from "@/components/simple-mobile-filter-bar";
import { useSidebar } from "@/components/ui/sidebar-context";
import {
  ReportChartHint,
  ReportChartReadout,
  ReportChartSkeleton,
  ReportEmptyState,
  ReportFilterPortal,
  ReportPage,
  ReportPanel,
  ReportTypeBadge,
  formatReportPeriodShort,
  useOpenReportFilters,
} from "@/components/reports/report-ui";

function toDateKey(value: string, txTimezone?: string | null) {
  return transactionDateKey(value, txTimezone);
}

function formatDateLabel(dateKey: string) {
  const [y, m, d] = dateKey.split("-");
  return `${d}.${m}.${y}`;
}

function formatSignedAmount(valueInCents: number) {
  const abs = Math.abs(valueInCents);
  const formatted = formatAmount(abs);
  return valueInCents >= 0 ? `+ ${formatted}` : `− ${formatted}`;
}

/** Конвертация рублей (копейки) в валюту по курсу и форматирование со знаком. */
function formatSignedAmountInCurrency(rubCents: number, rateRubPerUnit: number): string {
  if (rateRubPerUnit <= 0) return "—";
  const amountInCurrency = rubCents / 100 / rateRubPerUnit;
  const abs = Math.abs(amountInCurrency);
  const formatted = new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs);
  const withSign = amountInCurrency >= 0 ? `+ ${formatted}` : `− ${formatted}`;
  return withSign;
}

function balanceStatusLabel(amountCents: number): string {
  if (amountCents > 0) return "Вам должны";
  if (amountCents < 0) return "Вы должны";
  return "Задолженности нет";
}

/** Типы активов/обязательств для расчётов с контрагентом. */
const COUNTERPARTY_SETTLEMENTS_TYPE = "counterparty_settlements" as const;
const LOAN_TO_THIRD_PARTY_TYPE = "loan_to_third_party" as const;
const PRIVATE_LOAN_TYPE = "private_loan" as const;

const SOURCE_LABELS = {
  settlements: "Взаиморасчёты",
  loan_given: "Предоставленные займы",
  loan_received: "Полученные займы",
} as const;

type SourceType = keyof typeof SOURCE_LABELS;

function getRelativeDateKey(daysOffset: number) {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

type ItemBreakdownRow = {
  itemId: number;
  name: string;
  currencyCode: string;
  openingBalance: number;
  periodNet: number;
  closingBalance: number;
  sourceType: SourceType;
};

type ReportRow =
  | {
      type: "transaction";
      dateKey: string;
      comment: string;
      amountCents: number;
      sourceType: SourceType;
      itemId?: number;
      itemName?: string;
      itemCurrency?: string;
    }
  | { type: "paid_to"; amountCents: number }
  | { type: "received_from"; amountCents: number };

type ReportData = {
  rows: ReportRow[];
  openingBalance: number;
  closingBalance: number;
  openingBalanceSettlements: number;
  openingBalanceLoanGiven: number;
  openingBalanceLoanReceived: number;
  closingBalanceSettlements: number;
  closingBalanceLoanGiven: number;
  closingBalanceLoanReceived: number;
  /** Разбивка по каждому элементу (взаиморасчёты, займы выданные, займы полученные) с учётом валюты. */
  itemsBreakdown: ItemBreakdownRow[];
};

/**
 * Вычисляет дельту по сальдо для одной стороны транзакции (primary или counterparty),
 * когда эта сторона — item из нашего набора (взаиморасчёты, займы выданные, займы полученные).
 * ASSET: + = в вашу пользу; LIABILITY: инвертируем знак.
 */
function transactionDeltaForSide(
  tx: TransactionOut,
  itemId: number,
  itemsById: Map<number, ItemOut>,
  isPrimary: boolean
): number {
  const item = itemsById.get(itemId);
  if (!item) return 0;
  const amount = tx.amount ?? 0;
  // ASSET: приход = +; LIABILITY: приход = рост долга = − в «вашу пользу»
  const kindSign = item.kind === "LIABILITY" ? -1 : 1;
  let rawDelta: number;
  if (isPrimary) {
    rawDelta = tx.direction === "INCOME" ? 1 : tx.direction === "EXPENSE" ? -1 : -1;
  } else {
    rawDelta = tx.direction === "INCOME" ? -1 : tx.direction === "EXPENSE" ? 1 : 1;
  }
  return kindSign * rawDelta * amount;
}

function getSourceTypeForItem(
  itemId: number,
  itemsById: Map<number, ItemOut>,
  settlementIds: Set<number>,
  loanGivenIds: Set<number>,
  loanReceivedIds: Set<number>
): SourceType | null {
  if (settlementIds.has(itemId)) return "settlements";
  if (loanGivenIds.has(itemId)) return "loan_given";
  if (loanReceivedIds.has(itemId)) return "loan_received";
  return null;
}

function buildReportData(
  counterpartyId: number,
  rangeStartKey: string,
  rangeEndKey: string,
  transactions: TransactionOut[],
  items: ItemOut[]
): ReportData {
  const itemsById = new Map(items.map((i) => [i.id, i]));
  const settlementItems = items.filter(
    (i) =>
      i.counterparty_id === counterpartyId &&
      i.type_code === COUNTERPARTY_SETTLEMENTS_TYPE
  );
  const loanGivenItems = items.filter(
    (i) =>
      i.counterparty_id === counterpartyId &&
      i.type_code === LOAN_TO_THIRD_PARTY_TYPE
  );
  const loanReceivedItems = items.filter(
    (i) =>
      i.counterparty_id === counterpartyId &&
      i.type_code === PRIVATE_LOAN_TYPE
  );
  const settlementIds = new Set(settlementItems.map((i) => i.id));
  const loanGivenIds = new Set(loanGivenItems.map((i) => i.id));
  const loanReceivedIds = new Set(loanReceivedItems.map((i) => i.id));
  const allItemIds = new Set([
    ...settlementIds,
    ...loanGivenIds,
    ...loanReceivedIds,
  ]);

  const isRelevantTx = (tx: TransactionOut) => {
    const pid = tx.primary_item_id ?? tx.primary_card_item_id;
    const cid = tx.counterparty_item_id ?? tx.counterparty_card_item_id;
    return (pid != null && allItemIds.has(pid)) || (cid != null && allItemIds.has(cid));
  };
  const isRealized = (tx: TransactionOut) => tx.transaction_type === "ACTUAL";
  const relevantTxs = transactions.filter(
    (tx) => !tx.is_split_parent && isRelevantTx(tx) && isRealized(tx)
  );

  const txDelta = (tx: TransactionOut): number => {
    let delta = 0;
    const pid = tx.primary_item_id ?? tx.primary_card_item_id;
    const cid = tx.counterparty_item_id ?? tx.counterparty_card_item_id;
    if (pid != null && allItemIds.has(pid))
      delta += transactionDeltaForSide(tx, pid, itemsById, true);
    if (cid != null && allItemIds.has(cid))
      delta += transactionDeltaForSide(tx, cid, itemsById, false);
    return delta;
  };

  const txDeltaBySource = (tx: TransactionOut) => {
    let settlements = 0;
    let loanGiven = 0;
    let loanReceived = 0;
    const pid = tx.primary_item_id ?? tx.primary_card_item_id;
    const cid = tx.counterparty_item_id ?? tx.counterparty_card_item_id;
    if (pid != null && allItemIds.has(pid)) {
      const d = transactionDeltaForSide(tx, pid, itemsById, true);
      if (settlementIds.has(pid)) settlements += d;
      else if (loanGivenIds.has(pid)) loanGiven += d;
      else if (loanReceivedIds.has(pid)) loanReceived += d;
    }
    if (cid != null && allItemIds.has(cid)) {
      const d = transactionDeltaForSide(tx, cid, itemsById, false);
      if (settlementIds.has(cid)) settlements += d;
      else if (loanGivenIds.has(cid)) loanGiven += d;
      else if (loanReceivedIds.has(cid)) loanReceived += d;
    }
    return { settlements, loanGiven, loanReceived };
  };

  const txDeltaByItemId = (tx: TransactionOut): Map<number, number> => {
    const out = new Map<number, number>();
    const pid = tx.primary_item_id ?? tx.primary_card_item_id;
    const cid = tx.counterparty_item_id ?? tx.counterparty_card_item_id;
    if (pid != null && allItemIds.has(pid)) {
      const d = transactionDeltaForSide(tx, pid, itemsById, true);
      out.set(pid, (out.get(pid) ?? 0) + d);
    }
    if (cid != null && allItemIds.has(cid)) {
      const d = transactionDeltaForSide(tx, cid, itemsById, false);
      out.set(cid, (out.get(cid) ?? 0) + d);
    }
    return out;
  };

  const getSourceTypeForItemId = (itemId: number): SourceType => {
    if (settlementIds.has(itemId)) return "settlements";
    if (loanGivenIds.has(itemId)) return "loan_given";
    if (loanReceivedIds.has(itemId)) return "loan_received";
    return "settlements";
  };

  const beforeStart = relevantTxs.filter((tx) => {
    const key = toDateKey(tx.transaction_date, tx.timezone);
    return key && key < rangeStartKey;
  });
  const openingByItemId = new Map<number, number>();
  beforeStart.forEach((tx) => {
    txDeltaByItemId(tx).forEach((d, itemId) => {
      openingByItemId.set(itemId, (openingByItemId.get(itemId) ?? 0) + d);
    });
  });
  let openingBalanceSettlements = 0;
  let openingBalanceLoanGiven = 0;
  let openingBalanceLoanReceived = 0;
  beforeStart.forEach((tx) => {
    const by = txDeltaBySource(tx);
    openingBalanceSettlements += by.settlements;
    openingBalanceLoanGiven += by.loanGiven;
    openingBalanceLoanReceived += by.loanReceived;
  });
  const openingBalance =
    openingBalanceSettlements + openingBalanceLoanGiven + openingBalanceLoanReceived;

  const periodTxs = relevantTxs
    .filter((tx) => {
      const key = toDateKey(tx.transaction_date, tx.timezone);
      return key && key >= rangeStartKey && key <= rangeEndKey;
    })
    .sort((a, b) =>
      toDateKey(a.transaction_date, a.timezone).localeCompare(toDateKey(b.transaction_date, b.timezone))
    );

  const periodNetByItemId = new Map<number, number>();
  let periodNet = 0;
  let periodNetSettlements = 0;
  let periodNetLoanGiven = 0;
  let periodNetLoanReceived = 0;
  let periodPaid = 0;
  let periodReceived = 0;
  const transactionRows: ReportRow[] = periodTxs.map((tx) => {
    const delta = txDelta(tx);
    const by = txDeltaBySource(tx);
    const byItem = txDeltaByItemId(tx);
    byItem.forEach((d, itemId) => {
      periodNetByItemId.set(itemId, (periodNetByItemId.get(itemId) ?? 0) + d);
    });
    periodNet += delta;
    periodNetSettlements += by.settlements;
    periodNetLoanGiven += by.loanGiven;
    periodNetLoanReceived += by.loanReceived;
    if (delta < 0) periodPaid += Math.abs(delta);
    else if (delta > 0) periodReceived += delta;
    const pid = tx.primary_item_id ?? tx.primary_card_item_id;
    const cid = tx.counterparty_item_id ?? tx.counterparty_card_item_id;
    const primarySource =
      pid != null
        ? getSourceTypeForItem(pid, itemsById, settlementIds, loanGivenIds, loanReceivedIds)
        : null;
    const counterpartySource =
      cid != null
        ? getSourceTypeForItem(cid, itemsById, settlementIds, loanGivenIds, loanReceivedIds)
        : null;
    const sourceType: SourceType =
      primarySource ?? counterpartySource ?? "settlements";
    const itemId = (pid != null && allItemIds.has(pid) ? pid : cid ?? null) as number | undefined;
    const item = itemId != null ? itemsById.get(itemId) : undefined;
    return {
      type: "transaction",
      dateKey: toDateKey(tx.transaction_date, tx.timezone),
      comment: tx.comment?.trim() ?? "",
      amountCents: delta,
      sourceType,
      itemId: itemId ?? undefined,
      itemName: item?.name,
      itemCurrency: item?.currency_code,
    };
  });

  const closingBalanceSettlements = openingBalanceSettlements + periodNetSettlements;
  const closingBalanceLoanGiven = openingBalanceLoanGiven + periodNetLoanGiven;
  const closingBalanceLoanReceived = openingBalanceLoanReceived + periodNetLoanReceived;
  const closingBalance =
    closingBalanceSettlements + closingBalanceLoanGiven + closingBalanceLoanReceived;

  const allDebtItems = [
    ...settlementItems.map((i) => ({ item: i, sourceType: "settlements" as const })),
    ...loanGivenItems.map((i) => ({ item: i, sourceType: "loan_given" as const })),
    ...loanReceivedItems.map((i) => ({ item: i, sourceType: "loan_received" as const })),
  ];
  const itemsBreakdown: ItemBreakdownRow[] = allDebtItems.map(({ item, sourceType }) => {
    const opening = openingByItemId.get(item.id) ?? 0;
    const periodNet = periodNetByItemId.get(item.id) ?? 0;
    const closing = opening + periodNet;
    return {
      itemId: item.id,
      name: item.name ?? "",
      currencyCode: item.currency_code ?? "RUB",
      openingBalance: opening,
      periodNet,
      closingBalance: closing,
      sourceType,
    };
  });

  const rows: ReportRow[] = [
    ...transactionRows,
    { type: "received_from", amountCents: periodPaid },
    { type: "paid_to", amountCents: periodReceived },
  ];
  return {
    rows,
    openingBalance,
    closingBalance,
    openingBalanceSettlements,
    openingBalanceLoanGiven,
    openingBalanceLoanReceived,
    closingBalanceSettlements,
    closingBalanceLoanGiven,
    closingBalanceLoanReceived,
    itemsBreakdown,
  };
}

type BalancePoint = { dateKey: string; balance: number };

function buildBalancePoints(
  data: ReportData,
  startKey: string,
  endKey: string
): BalancePoint[] {
  const deltas = new Map<string, number>();
  data.rows.forEach((row) => {
    if (row.type !== "transaction") return;
    deltas.set(row.dateKey, (deltas.get(row.dateKey) ?? 0) + row.amountCents);
  });
  const dates = Array.from(deltas.keys())
    .filter((d) => d >= startKey && d <= endKey)
    .sort();
  const points: BalancePoint[] = [{ dateKey: startKey, balance: data.openingBalance }];
  let running = data.openingBalance;
  dates.forEach((dateKey) => {
    running += deltas.get(dateKey) ?? 0;
    const last = points[points.length - 1]!;
    if (last.dateKey === dateKey) {
      last.balance = running;
    } else {
      points.push({ dateKey, balance: running });
    }
  });
  const last = points[points.length - 1]!;
  if (last.dateKey < endKey) {
    points.push({ dateKey: endKey, balance: data.closingBalance });
  } else if (last.dateKey === endKey) {
    last.balance = data.closingBalance;
  }
  return points;
}

function dateKeyToTime(dateKey: string): number {
  const [y, m, d] = dateKey.split("-").map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

function shortDayLabel(dateKey: string, includeYear = false): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  const base = date.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "short",
  });
  return includeYear ? `${base} ${String(y ?? "").slice(2)}` : base;
}

function formatBalanceValue(value: number, signed = true): string {
  if (value === 0) return formatAmount(0);
  return signed ? formatSignedAmount(value) : formatAmount(Math.abs(value));
}

function CounterpartyBalanceChart({
  data,
  startKey,
  endKey,
}: {
  data: ReportData;
  startKey: string;
  endKey: string;
}) {
  const uid = useId().replace(/:/g, "");
  const points = useMemo(
    () => buildBalancePoints(data, startKey, endKey),
    [data, startKey, endKey]
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [size, setSize] = useState({ width: 720, height: 240 });
  const [inspectIndex, setInspectIndex] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };
    update();
    const obs = new ResizeObserver(update);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const padding = { top: 14, right: 10, bottom: 30, left: 10 };
  const geometry = useMemo(() => {
    const width = size.width;
    const height = size.height;
    const innerWidth = Math.max(1, width - padding.left - padding.right);
    const innerHeight = Math.max(1, height - padding.top - padding.bottom);
    if (points.length === 0) return null;
    const values = points.map((p) => p.balance);
    const minVal = Math.min(...values);
    const maxVal = Math.max(...values);
    const span = Math.max(maxVal - minVal, Math.max(Math.abs(maxVal), Math.abs(minVal), 1) * 0.08);
    let paddedMin = minVal - span * 0.18;
    let paddedMax = maxVal + span * 0.18;
    if (minVal === maxVal) {
      const flat = Math.max(Math.abs(maxVal) * 0.08, 1);
      paddedMin = maxVal - flat;
      paddedMax = maxVal + flat;
    }
    const paddedSpan = Math.max(paddedMax - paddedMin, 1);
    const t0 = dateKeyToTime(points[0]!.dateKey);
    const t1 = dateKeyToTime(points[points.length - 1]!.dateKey);
    const tSpan = Math.max(t1 - t0, 1);
    const coords = points.map((p, i) => {
      const timeProgress =
        points.length <= 1 ? 0 : (dateKeyToTime(p.dateKey) - t0) / tSpan;
      const fallbackProgress = points.length <= 1 ? 0 : i / (points.length - 1);
      const progress = t1 === t0 ? fallbackProgress : timeProgress;
      return {
        x: padding.left + progress * innerWidth,
        y:
          padding.top +
          innerHeight -
          ((p.balance - paddedMin) / paddedSpan) * innerHeight,
        balance: p.balance,
        dateKey: p.dateKey,
      };
    });
    const linePath = coords
      .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
      .join(" ");
    const baseline = padding.top + innerHeight;
    const areaPath =
      coords.length > 1
        ? `${linePath} L${coords[coords.length - 1]!.x.toFixed(2)} ${baseline} L${coords[0]!.x.toFixed(2)} ${baseline} Z`
        : null;
    const zeroInRange = paddedMin < 0 && paddedMax > 0;
    const zeroY = zeroInRange
      ? padding.top + innerHeight - ((0 - paddedMin) / paddedSpan) * innerHeight
      : null;

    const includeYear =
      points[0]!.dateKey.slice(0, 4) !==
      points[points.length - 1]!.dateKey.slice(0, 4);
    const marks: { x: number; label: string; anchor: "start" | "middle" | "end" }[] = [];
    if (points.length === 1) {
      marks.push({
        x: coords[0]!.x,
        label: shortDayLabel(points[0]!.dateKey, includeYear),
        anchor: "start",
      });
    } else {
      const count = width < 420 ? 2 : 4;
      const used = new Set<string>();
      for (let i = 0; i < count; i++) {
        const key =
          i === 0
            ? points[0]!.dateKey
            : i === count - 1
              ? points[points.length - 1]!.dateKey
              : (() => {
                  const t = t0 + ((t1 - t0) * i) / (count - 1);
                  const d = new Date(t);
                  const y = d.getUTCFullYear();
                  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
                  const day = String(d.getUTCDate()).padStart(2, "0");
                  return `${y}-${m}-${day}`;
                })();
        if (used.has(key)) continue;
        used.add(key);
        const px =
          padding.left + ((dateKeyToTime(key) - t0) / tSpan) * innerWidth;
        marks.push({
          x: px,
          label: shortDayLabel(key, includeYear),
          anchor: i === 0 ? "start" : i === count - 1 ? "end" : "middle",
        });
      }
    }
    return { coords, linePath, areaPath, zeroY, marks, baseline };
  }, [points, size, padding.left, padding.right, padding.top, padding.bottom]);

  const selectedIndex =
    inspectIndex != null
      ? Math.min(Math.max(inspectIndex, 0), points.length - 1)
      : points.length - 1;
  const selectedPoint = geometry?.coords[selectedIndex] ?? null;
  const selectedData = points[selectedIndex] ?? null;

  const indexFromClientX = useCallback(
    (clientX: number, clientY: number): number | null => {
      if (!svgRef.current || points.length === 0) return null;
      const ctm = svgRef.current.getScreenCTM();
      if (!ctm) return null;
      let svgX = 0;
      if (typeof DOMPoint !== "undefined") {
        svgX = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse()).x;
      } else {
        const pt = svgRef.current.createSVGPoint();
        pt.x = clientX;
        pt.y = clientY;
        svgX = pt.matrixTransform(ctm.inverse()).x;
      }
      if (!geometry || points.length === 1) return points.length === 1 ? 0 : null;
      const t0 = dateKeyToTime(points[0]!.dateKey);
      const t1 = dateKeyToTime(points[points.length - 1]!.dateKey);
      const clampedX = Math.min(
        Math.max(svgX, padding.left),
        size.width - padding.right
      );
      if (t1 === t0) {
        const progress =
          (clampedX - padding.left) /
          Math.max(1, size.width - padding.left - padding.right);
        return Math.round(progress * (points.length - 1));
      }
      const progress = Math.max(
        0,
        Math.min(1, (clampedX - padding.left) / Math.max(1, size.width - padding.left - padding.right))
      );
      let nearest = 0;
      let nearestDist = Infinity;
      geometry.coords.forEach((p, i) => {
        const dist = Math.abs(p.x - (padding.left + progress * (size.width - padding.left - padding.right)));
        if (dist < nearestDist) {
          nearestDist = dist;
          nearest = i;
        }
      });
      return nearest;
    },
    [geometry, padding.left, padding.right, points, size.width]
  );

  const inspectAt = useCallback(
    (clientX: number, clientY: number) => {
      const next = indexFromClientX(clientX, clientY);
      if (next != null) setInspectIndex(next);
    },
    [indexFromClientX]
  );

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<SVGSVGElement>) => {
      if (points.length === 0) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        const current = inspectIndex ?? points.length - 1;
        const delta = event.key === "ArrowLeft" ? -1 : 1;
        setInspectIndex(Math.min(Math.max(current + delta, 0), points.length - 1));
      }
      if (event.key === "Home") {
        event.preventDefault();
        setInspectIndex(0);
      }
      if (event.key === "Escape" || event.key === "End") {
        event.preventDefault();
        setInspectIndex(null);
      }
    },
    [inspectIndex, points.length]
  );

  if (!geometry || points.length === 0) return null;

  const lineColor = data.closingBalance < 0 ? RED : "#8D7BFF";
  const balanceTone = selectedData
    ? selectedData.balance > 0
      ? GREEN
      : selectedData.balance < 0
        ? RED
        : ACTIVE_TEXT_DARK
    : ACTIVE_TEXT_DARK;

  return (
    <div className="relative w-full min-w-0">
      <ReportChartReadout
        dateLabel={selectedData ? formatDateLabel(selectedData.dateKey) : ""}
        sublabel={selectedData ? balanceStatusLabel(selectedData.balance) : undefined}
        right={
          selectedData ? (
            <span
              className="inline-flex items-center gap-1.5 font-medium"
              style={{ color: balanceTone }}
            >
              {formatBalanceValue(selectedData.balance)}
              <CurrencyChip code="RUB" className="shrink-0" />
            </span>
          ) : null
        }
      />
      <div
        ref={containerRef}
        className="relative h-[220px] w-full min-w-0 sm:h-[260px]"
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${size.width} ${size.height}`}
          className="h-full w-full cursor-crosshair outline-none focus-visible:ring-2 focus-visible:ring-[#7F5CFF]/70"
          style={{ overflow: "visible", touchAction: "pan-y" }}
          role="img"
          tabIndex={0}
          aria-label="График остатка расчётов с контрагентом. Стрелки влево и вправо показывают остаток на дату."
          onPointerDown={(e) => {
            setDragging(true);
            e.currentTarget.setPointerCapture(e.pointerId);
            inspectAt(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (e.pointerType === "mouse" || dragging) inspectAt(e.clientX, e.clientY);
          }}
          onPointerUp={(e) => {
            setDragging(false);
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
            if (e.pointerType !== "mouse") setInspectIndex(null);
          }}
          onPointerCancel={(e) => {
            setDragging(false);
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") setInspectIndex(null);
          }}
          onKeyDown={onKeyDown}
        >
          <defs>
            <linearGradient id={`cp-balance-area-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={lineColor} stopOpacity="0.28" />
              <stop offset="100%" stopColor={lineColor} stopOpacity="0" />
            </linearGradient>
          </defs>
          {geometry.zeroY != null ? (
            <line
              x1={padding.left}
              x2={size.width - padding.right}
              y1={geometry.zeroY}
              y2={geometry.zeroY}
              stroke={PLACEHOLDER_COLOR_DARK}
              strokeOpacity="0.35"
              strokeDasharray="4 5"
            />
          ) : null}
          {geometry.areaPath ? (
            <path d={geometry.areaPath} fill={`url(#cp-balance-area-${uid})`} />
          ) : null}
          {geometry.coords.length > 1 ? (
            <path
              d={geometry.linePath}
              fill="none"
              stroke={lineColor}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}
          {inspectIndex != null && selectedPoint ? (
            <line
              x1={selectedPoint.x}
              x2={selectedPoint.x}
              y1={padding.top}
              y2={geometry.baseline}
              stroke={PLACEHOLDER_COLOR_DARK}
              strokeWidth="1"
              strokeDasharray="3 3"
              pointerEvents="none"
            />
          ) : null}
          {selectedPoint ? (
            <circle
              cx={selectedPoint.x}
              cy={selectedPoint.y}
              r="4.5"
              fill={selectedPoint.balance < 0 ? RED : lineColor}
              stroke="#14152F"
              strokeWidth="1.5"
            />
          ) : null}
          {geometry.marks.map((mark, i) => (
            <text
              key={`${mark.label}-${i}`}
              x={mark.x}
              y={size.height - 8}
              textAnchor={mark.anchor}
              fill={PLACEHOLDER_COLOR_DARK}
              fontSize="12"
            >
              {mark.label}
            </text>
          ))}
        </svg>
      </div>
      <ReportChartHint>
        Наведите на график или проведите пальцем, чтобы увидеть остаток на дату
      </ReportChartHint>
    </div>
  );
}

function BalanceSummaryBlock({
  title,
  dateLabel,
  amount,
  settlements,
  loanGiven,
  loanReceived,
  highlight = false,
}: {
  title: string;
  dateLabel: string;
  amount: number;
  settlements?: number;
  loanGiven?: number;
  loanReceived?: number;
  highlight?: boolean;
}) {
  const color = amount > 0 ? GREEN : amount < 0 ? RED : ACTIVE_TEXT_DARK;
  const hasBreakdown =
    settlements != null && loanGiven != null && loanReceived != null;
  const breakdown =
    hasBreakdown
      ? [
          { label: SOURCE_LABELS.settlements, value: settlements! },
          { label: SOURCE_LABELS.loan_given, value: loanGiven! },
          { label: SOURCE_LABELS.loan_received, value: loanReceived! },
        ]
      : [];
  return (
    <div
      className="flex min-w-0 flex-col gap-2 rounded-[10px] px-4 py-3.5"
      style={{ backgroundColor: highlight ? "rgba(93,95,215,0.16)" : BACKGROUND_DT }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>
          {title}
        </span>
        <span className="text-[11px] tabular-nums" style={{ color: PLACEHOLDER_COLOR_DARK }}>
          {dateLabel}
        </span>
      </div>
      <div className="flex flex-col gap-0.5">
        <span className="text-[11px]" style={{ color: PLACEHOLDER_COLOR_DARK }}>
          {balanceStatusLabel(amount)}
        </span>
        <span
          className="inline-flex flex-wrap items-center gap-1.5 text-[19px] font-semibold leading-tight tabular-nums sm:text-[20px]"
          style={{ color }}
        >
          {formatBalanceValue(amount)}
          <CurrencyChip code="RUB" className="shrink-0" />
        </span>
      </div>
      {breakdown.length > 0 ? (
        <div className="mt-1 flex flex-col gap-1 border-t border-white/10 pt-2">
          {breakdown.map((item) => (
            <div
              key={item.label}
              className="flex items-center justify-between gap-2 text-[12px] leading-4"
            >
              <span className="min-w-0 truncate" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                {item.label}
              </span>
              <span
                className="inline-flex shrink-0 items-center gap-1 tabular-nums"
                style={{
                  color:
                    item.value > 0
                      ? GREEN
                      : item.value < 0
                        ? RED
                        : ACTIVE_TEXT_DARK,
                }}
              >
                {formatBalanceValue(item.value)}
                <CurrencyChip code="RUB" className="shrink-0" />
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default function CounterpartySettlementsPage() {
  const { data: session } = useSession();
  const { openFilters } = useSidebar();
  const openFiltersPanel = useOpenReportFilters();
  const [periodSheetOpen, setPeriodSheetOpen] = useState(false);
  const [counterparties, setCounterparties] = useState<CounterpartyOut[]>([]);
  const [items, setItems] = useState<ItemOut[]>([]);
  const [transactions, setTransactions] = useState<TransactionOut[]>([]);
  const [selectedCounterpartyIds, setSelectedCounterpartyIds] = useState<number[]>([]);
  const [rangeStart, setRangeStart] = useState(() => getRelativeDateKey(-30));
  const [rangeEnd, setRangeEnd] = useState(() => getRelativeDateKey(0));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fxRatesByDate, setFxRatesByDate] = useState<Record<string, FxRateOut[]>>({});

  const defaultStartKey = getRelativeDateKey(-30);
  const defaultEndKey = getRelativeDateKey(0);

  const rangeStartKey = rangeStart || defaultStartKey;
  const rangeEndKey = rangeEnd || defaultEndKey;
  const rangeEndResolved =
    !rangeEndKey || rangeEndKey < rangeStartKey ? rangeStartKey : rangeEndKey;

  useEffect(() => {
    if (!session) return;
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      fetchCounterparties(),
      fetchItems({ includeClosed: true }),
      fetchAllTransactionsPaged({
        date_from: rangeStartKey,
        date_to: rangeEndResolved,
      }),
    ])
      .then(([cpData, itemsData, txData]) => {
        if (!active) return;
        setCounterparties(cpData);
        setItems(itemsData);
        setTransactions(txData);
      })
      .catch((e: unknown) => {
        if (!active) return;
        setError(
          e instanceof Error ? e.message : "Не удалось загрузить данные."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session, rangeStartKey, rangeEndResolved]);

  usePullToRefresh(async () => {
    const [cpData, itemsData, txData] = await Promise.all([
      fetchCounterparties(),
      fetchItems({ includeClosed: true }),
      fetchAllTransactionsPaged({
        date_from: rangeStartKey,
        date_to: rangeEndResolved,
      }),
    ]);
    setCounterparties(cpData);
    setItems(itemsData);
    setTransactions(txData);
  });

  const counterpartyCounts = useMemo(
    () => buildCounterpartyTransactionCounts(transactions),
    [transactions]
  );

  const selectedId = selectedCounterpartyIds[0] ?? null;
  const debtItemsForSelected = useMemo(() => {
    if (selectedId == null) return [];
    return items.filter(
      (i) =>
        i.counterparty_id === selectedId &&
        (i.type_code === COUNTERPARTY_SETTLEMENTS_TYPE ||
          i.type_code === LOAN_TO_THIRD_PARTY_TYPE ||
          i.type_code === PRIVATE_LOAN_TYPE)
    );
  }, [selectedId, items]);

  const reportData = useMemo((): ReportData | null => {
    if (selectedId == null || !rangeStartKey || !rangeEndResolved)
      return null;
    return buildReportData(
      selectedId,
      rangeStartKey,
      rangeEndResolved,
      transactions,
      items
    );
  }, [selectedId, rangeStartKey, rangeEndResolved, transactions, items]);

  const reportDateKeys = useMemo(() => {
    if (!reportData) return [];
    const keys = new Set<string>();
    keys.add(rangeStartKey);
    keys.add(rangeEndResolved);
    reportData.rows.forEach((r) => {
      if (r.type === "transaction" && r.dateKey) keys.add(r.dateKey);
    });
    return Array.from(keys);
  }, [reportData, rangeStartKey, rangeEndResolved]);

  useEffect(() => {
    if (reportDateKeys.length === 0) return;
    let cancelled = false;
    fetchFxRatesBatch(reportDateKeys)
      .then((rates) => {
        if (!cancelled) setFxRatesByDate(rates ?? {});
      })
      .catch(() => {
        if (!cancelled) setFxRatesByDate({});
      });
    return () => {
      cancelled = true;
    };
  }, [reportDateKeys.join(",")]);

  const getRateForDate = useCallback(
    (dateKey: string, currencyCode: string): number | null => {
      const rates = fxRatesByDate[dateKey];
      if (!rates) return null;
      const r = rates.find((x) => x.char_code === currencyCode);
      return r?.rate ?? null;
    },
    [fxRatesByDate]
  );

  const hasReport = reportData != null;
  const hasNoDebtItems = selectedId != null && debtItemsForSelected.length === 0 && !loading;
  const transactionRows = useMemo(
    () =>
      (reportData?.rows ?? []).filter(
        (row): row is ReportRow & { type: "transaction" } => row.type === "transaction"
      ),
    [reportData]
  );
  const receivedFromRow = reportData?.rows.find(
    (row): row is ReportRow & { type: "received_from" } => row.type === "received_from"
  );
  const paidToRow = reportData?.rows.find(
    (row): row is ReportRow & { type: "paid_to" } => row.type === "paid_to"
  );
  const selectedCounterparty =
    selectedId != null
      ? counterparties.find((c) => c.id === selectedId) ?? null
      : null;

  const renderCurrencyAmount = (row: ReportRow & { type: "transaction" }) => {
    if (!row.itemCurrency || row.itemCurrency === "RUB") {
      return <span style={{ color: PLACEHOLDER_COLOR_DARK }}>—</span>;
    }
    const rate = getRateForDate(row.dateKey, row.itemCurrency);
    if (rate == null) {
      return <span style={{ color: PLACEHOLDER_COLOR_DARK }}>—</span>;
    }
    const color =
      row.amountCents > 0 ? GREEN : row.amountCents < 0 ? RED : ACTIVE_TEXT_DARK;
    return (
      <span className="inline-flex items-center gap-1.5 tabular-nums" style={{ color }}>
        {formatSignedAmountInCurrency(row.amountCents, rate)}
        <CurrencyChip code={row.itemCurrency} className="shrink-0" />
      </span>
    );
  };

  const rangeIsDefault =
    rangeStartKey === defaultStartKey && rangeEndResolved === defaultEndKey;
  const hasAnyFilter = selectedId != null || !rangeIsDefault;

  const resetAllFilters = useCallback(() => {
    setSelectedCounterpartyIds([]);
    setRangeStart(getRelativeDateKey(-30));
    setRangeEnd(getRelativeDateKey(0));
  }, []);

  const quickFilterBar = (
    <SimpleMobileFilterBar
      filtersActive={hasAnyFilter}
      onOpenFilters={openFilters}
    >
      <QuickFilterChip
        label={
          selectedCounterparty
            ? buildCounterpartyDisplayName(selectedCounterparty)
            : "Контрагент"
        }
        active={selectedId != null}
        showChevron
        onClick={openFiltersPanel}
        ariaLabel="Выбрать контрагента"
      />
      <QuickFilterChip
        label={formatReportPeriodShort(rangeStartKey, rangeEndResolved)}
        active={!rangeIsDefault}
        showChevron
        onClick={() => setPeriodSheetOpen(true)}
        ariaLabel="Выбрать период"
      />
    </SimpleMobileFilterBar>
  );

  const settingsForm = (
    <>
      <FilterSectionTitle
        title="Контрагент"
        iconSrc="/images/navigation/contacts.png"
        showReset={selectedId != null}
        onReset={() => setSelectedCounterpartyIds([])}
      >
        <CounterpartySelector
          counterparties={counterparties}
          selectedIds={selectedCounterpartyIds}
          onChange={setSelectedCounterpartyIds}
          selectionMode="single"
          placeholder="Начните вводить название"
          emptyMessage="Нет контрагентов"
          noResultsMessage="Ничего не найдено"
          clearLabel="Сбросить"
          counterpartyCounts={counterpartyCounts}
          apiBase={API_BASE}
          showChips={false}
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Период"
        iconSrc="/images/ui/calendar.png"
        showReset={!rangeIsDefault}
        onReset={() => {
          setRangeStart(defaultStartKey);
          setRangeEnd(defaultEndKey);
        }}
      >
        <div className="grid gap-4">
          <DateField
            label="Дата от"
            value={rangeStartKey}
            onChange={(e) => {
              const next = e.target.value;
              setRangeStart(next);
              if (rangeEnd && next && rangeEnd < next) setRangeEnd(next);
            }}
          />
          <DateField
            label="Дата до"
            min={rangeStartKey || undefined}
            value={rangeEndResolved}
            onChange={(e) => setRangeEnd(e.target.value || rangeStartKey)}
          />
        </div>
      </FilterSectionTitle>
    </>
  );

  return (
    <>
    <ReportPage
      report="counterparty-settlements"
      title="Расчёты с контрагентом"
      description="Задолженность и движение расчётов с контрагентом: поступления, платежи и остаток"
      filterBar={quickFilterBar}
    >
      {error ? (
        <ReportPanel>
          <ReportEmptyState
            report="counterparty-settlements"
            title="Не удалось построить отчёт"
            description={error}
          />
        </ReportPanel>
      ) : loading && !hasReport ? (
        <ReportPanel padded>
          <ReportChartSkeleton heightClass="h-[220px] sm:h-[260px]" />
        </ReportPanel>
      ) : !hasReport ? (
        <ReportPanel>
          {hasNoDebtItems ? (
            <ReportEmptyState
              report="counterparty-settlements"
              title="Нет взаиморасчётов"
              description="У выбранного контрагента нет долгов и займов. Создайте операцию «Долги» с этим контрагентом — отчёт появится автоматически."
            />
          ) : (
            <ReportEmptyState
              report="counterparty-settlements"
              title="Выберите контрагента"
              description="Покажем, сколько вам должны или сколько вы должны, движение расчётов и остаток на выбранную дату."
            />
          )}
        </ReportPanel>
      ) : reportData ? (
        <>
          <ReportPanel padded>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h2
                  className="text-[16px] font-semibold leading-snug"
                  style={{ color: ACTIVE_TEXT_DARK }}
                >
                  {selectedCounterparty
                    ? buildCounterpartyDisplayName(selectedCounterparty)
                    : "Расчёты"}
                </h2>
                <p
                  className="mt-0.5 text-xs leading-4"
                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                >
                  {formatDateLabel(rangeStartKey)} — {formatDateLabel(rangeEndResolved)}
                </p>
              </div>
              <ReportTypeBadge
                tone={
                  reportData.closingBalance > 0
                    ? "income"
                    : reportData.closingBalance < 0
                      ? "expense"
                      : "default"
                }
              >
                {balanceStatusLabel(reportData.closingBalance)}
              </ReportTypeBadge>
            </div>

            <div className="mt-4 grid gap-3 lg:grid-cols-3">
              <BalanceSummaryBlock
                title="Входящее сальдо"
                dateLabel={formatDateLabel(rangeStartKey)}
                amount={reportData.openingBalance}
                settlements={reportData.openingBalanceSettlements}
                loanGiven={reportData.openingBalanceLoanGiven}
                loanReceived={reportData.openingBalanceLoanReceived}
              />
              <div
                className="flex min-w-0 flex-col gap-2 rounded-[10px] px-4 py-3.5"
                style={{ backgroundColor: BACKGROUND_DT }}
              >
                <span
                  className="text-xs font-medium"
                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                >
                  Оборот за период
                </span>
                <div className="flex flex-1 flex-col justify-between gap-1.5">
                  <div className="flex items-center justify-between gap-2 text-[13px] leading-4">
                    <span style={{ color: PLACEHOLDER_COLOR_DARK }}>Вы получили</span>
                    <span
                      className="inline-flex items-center gap-1 tabular-nums"
                      style={{
                        color: (receivedFromRow?.amountCents ?? 0) > 0 ? RED : ACTIVE_TEXT_DARK,
                      }}
                    >
                      {(receivedFromRow?.amountCents ?? 0) > 0
                        ? formatSignedAmount(-(receivedFromRow?.amountCents ?? 0))
                        : formatAmount(0)}
                      <CurrencyChip code="RUB" className="shrink-0" />
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[13px] leading-4">
                    <span style={{ color: PLACEHOLDER_COLOR_DARK }}>Вы заплатили</span>
                    <span
                      className="inline-flex items-center gap-1 tabular-nums"
                      style={{
                        color: (paidToRow?.amountCents ?? 0) > 0 ? GREEN : ACTIVE_TEXT_DARK,
                      }}
                    >
                      {(paidToRow?.amountCents ?? 0) > 0
                        ? formatSignedAmount(paidToRow?.amountCents ?? 0)
                        : formatAmount(0)}
                      <CurrencyChip code="RUB" className="shrink-0" />
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 border-t border-white/10 pt-2 text-[13px] leading-4">
                    <span style={{ color: PLACEHOLDER_COLOR_DARK }}>Изменение остатка</span>
                    <span
                      className="inline-flex items-center gap-1 tabular-nums"
                      style={{
                        color:
                          reportData.closingBalance - reportData.openingBalance > 0
                            ? GREEN
                            : reportData.closingBalance - reportData.openingBalance < 0
                              ? RED
                              : ACTIVE_TEXT_DARK,
                      }}
                    >
                      {formatSignedAmount(
                        reportData.closingBalance - reportData.openingBalance
                      )}
                      <CurrencyChip code="RUB" className="shrink-0" />
                    </span>
                  </div>
                </div>
              </div>
              <BalanceSummaryBlock
                title="Исходящее сальдо"
                dateLabel={formatDateLabel(rangeEndResolved)}
                amount={reportData.closingBalance}
                settlements={reportData.closingBalanceSettlements}
                loanGiven={reportData.closingBalanceLoanGiven}
                loanReceived={reportData.closingBalanceLoanReceived}
                highlight
              />
            </div>

            <div className="mt-5 border-t border-white/10 pt-4">
              <CounterpartyBalanceChart
                data={reportData}
                startKey={rangeStartKey}
                endKey={rangeEndResolved}
              />
            </div>
          </ReportPanel>

          <ReportPanel padded>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2
                  className="text-[16px] font-semibold leading-snug"
                  style={{ color: ACTIVE_TEXT_DARK }}
                >
                  Операции за период
                </h2>
                <p
                  className="mt-0.5 text-xs leading-4"
                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                >
                  {transactionRows.length > 0
                    ? `Найдено операций: ${transactionRows.length}`
                    : "Операций за выбранный период нет"}
                </p>
              </div>
            </div>

            {transactionRows.length === 0 ? (
              <div
                className="mt-4 rounded-[9px] px-4 py-6 text-center text-sm"
                style={{ backgroundColor: BACKGROUND_DT, color: PLACEHOLDER_COLOR_DARK }}
              >
                За выбранный период расчётов с контрагентом не было. Измените даты или
                выберите другого контрагента.
              </div>
            ) : (
              <>
                <div className="mt-4 hidden overflow-x-auto md:block">
                  <Table className="min-w-full">
                    <TableHeader>
                      <TableRow className="border-border/70">
                        <TableHead className="h-9 pl-3 text-xs font-medium">Дата</TableHead>
                        <TableHead className="h-9 text-xs font-medium">Источник</TableHead>
                        <TableHead className="h-9 text-xs font-medium">Долг / элемент</TableHead>
                        <TableHead className="h-9 text-xs font-medium">Комментарий</TableHead>
                        <TableHead className="h-9 text-right text-xs font-medium">
                          Сумма в валюте
                        </TableHead>
                        <TableHead className="h-9 pr-3 text-right text-xs font-medium">
                          Сумма (RUB)
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {transactionRows.map((row, index) => {
                        const isPos = row.amountCents > 0;
                        const isNeg = row.amountCents < 0;
                        return (
                          <TableRow
                            key={`tx-${index}`}
                            className="border-b border-white/10"
                            style={{ backgroundColor: "transparent" }}
                          >
                            <TableCell
                              className="whitespace-nowrap py-2.5 pl-3 text-[13px]"
                              style={{ color: ACTIVE_TEXT_DARK }}
                            >
                              {formatDateLabel(row.dateKey)}
                            </TableCell>
                            <TableCell
                              className="py-2.5 text-[13px]"
                              style={{ color: PLACEHOLDER_COLOR_DARK }}
                            >
                              {SOURCE_LABELS[row.sourceType]}
                            </TableCell>
                            <TableCell
                              className="max-w-[160px] py-2.5 text-[13px]"
                              style={{ color: PLACEHOLDER_COLOR_DARK }}
                            >
                              {row.itemName != null
                                ? `${row.itemName}${row.itemCurrency ? ` (${row.itemCurrency})` : ""}`
                                : "—"}
                            </TableCell>
                            <TableCell
                              className="max-w-[260px] py-2.5 text-[13px]"
                              style={{ color: PLACEHOLDER_COLOR_DARK }}
                            >
                              <span className="line-clamp-2">{row.comment || "—"}</span>
                            </TableCell>
                            <TableCell className="whitespace-nowrap py-2.5 text-right text-[13px]">
                              {renderCurrencyAmount(row)}
                            </TableCell>
                            <TableCell
                              className="whitespace-nowrap py-2.5 pr-3 text-right text-[13px] font-medium"
                              style={{
                                color: isPos ? GREEN : isNeg ? RED : ACTIVE_TEXT_DARK,
                              }}
                            >
                              <span className="inline-flex items-center gap-1.5 tabular-nums">
                                {formatSignedAmount(row.amountCents)}
                                <CurrencyChip code="RUB" className="shrink-0" />
                              </span>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>

                <div className="mt-4 flex flex-col gap-2 md:hidden">
                  {transactionRows.map((row, index) => {
                    const isPos = row.amountCents > 0;
                    const isNeg = row.amountCents < 0;
                    return (
                      <div
                        key={`m-tx-${index}`}
                        className="flex flex-col gap-2 rounded-[10px] px-3 py-3"
                        style={{ backgroundColor: BACKGROUND_DT }}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div
                              className="text-[13px] font-medium"
                              style={{ color: ACTIVE_TEXT_DARK }}
                            >
                              {formatDateLabel(row.dateKey)}
                            </div>
                            <div
                              className="mt-0.5 text-[11px]"
                              style={{ color: PLACEHOLDER_COLOR_DARK }}
                            >
                              {SOURCE_LABELS[row.sourceType]}
                              {row.itemName ? ` · ${row.itemName}` : ""}
                            </div>
                          </div>
                          <span
                            className="inline-flex shrink-0 items-center gap-1.5 text-[14px] font-medium tabular-nums"
                            style={{ color: isPos ? GREEN : isNeg ? RED : ACTIVE_TEXT_DARK }}
                          >
                            {formatSignedAmount(row.amountCents)}
                            <CurrencyChip code="RUB" className="shrink-0" />
                          </span>
                        </div>
                        {row.itemCurrency && row.itemCurrency !== "RUB" ? (
                          <div className="flex items-center justify-between gap-2 text-[12px]">
                            <span style={{ color: PLACEHOLDER_COLOR_DARK }}>В валюте</span>
                            {renderCurrencyAmount(row)}
                          </div>
                        ) : null}
                        {row.comment ? (
                          <p
                            className="text-[12px] leading-snug"
                            style={{ color: PLACEHOLDER_COLOR_DARK }}
                          >
                            {row.comment}
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </ReportPanel>

          {reportData.itemsBreakdown.length > 0 ? (
            <ReportPanel padded>
              <h2
                className="text-[16px] font-semibold leading-snug"
                style={{ color: ACTIVE_TEXT_DARK }}
              >
                По элементам расчётов
              </h2>
              <div className="mt-3 flex flex-col">
                {reportData.itemsBreakdown.map((row, index) => (
                  <div
                    key={row.itemId}
                    className="flex items-start justify-between gap-3 py-2.5"
                    style={
                      index === reportData.itemsBreakdown.length - 1
                        ? undefined
                        : { borderBottom: "1px solid rgba(255,255,255,0.08)" }
                    }
                  >
                    <div className="min-w-0">
                      <div
                        className="truncate text-[13px]"
                        style={{ color: ACTIVE_TEXT_DARK }}
                      >
                        {row.name}
                      </div>
                      <div
                        className="mt-0.5 text-[11px]"
                        style={{ color: PLACEHOLDER_COLOR_DARK }}
                      >
                        {SOURCE_LABELS[row.sourceType]} · {row.currencyCode}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div
                        className="inline-flex items-center gap-1.5 text-[13px] font-medium tabular-nums"
                        style={{
                          color:
                            row.closingBalance > 0
                              ? GREEN
                              : row.closingBalance < 0
                                ? RED
                                : ACTIVE_TEXT_DARK,
                        }}
                      >
                        {formatBalanceValue(row.closingBalance)}
                        <CurrencyChip code={row.currencyCode || "RUB"} className="shrink-0" />
                      </div>
                      <div
                        className="mt-0.5 text-[11px] tabular-nums"
                        style={{ color: PLACEHOLDER_COLOR_DARK }}
                      >
                        изменение {formatBalanceValue(row.periodNet)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </ReportPanel>
          ) : null}
        </>
      ) : null}

    </ReportPage>
    <ReportFilterPortal active={hasAnyFilter} onReset={resetAllFilters}>
      {settingsForm}
    </ReportFilterPortal>
    <PeriodRangeSheet
      open={periodSheetOpen}
      onOpenChange={setPeriodSheetOpen}
      startKey={rangeStartKey}
      endKey={rangeEndResolved}
      onApply={(range) => {
        setRangeStart(range.startKey);
        setRangeEnd(range.endKey || range.startKey);
      }}
      title="Период"
    />
    </>
  );
}
