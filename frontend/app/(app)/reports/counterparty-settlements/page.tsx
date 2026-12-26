"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { transactionDateKey } from "@/lib/timezone";
import { useSession } from "next-auth/react";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import {
  fetchCounterparties,
  fetchItems,
  fetchCategories,
  fetchAllTransactionsPaged,
  fetchFxRatesBatch,
  API_BASE,
  CounterpartyOut,
  FxRateOut,
  ItemOut,
  TransactionOut,
} from "@/lib/api";
import { convertMinorBetweenCurrencies, getCurrencyRateForDate } from "@/lib/currency";
import { useBaseCurrency } from "@/components/base-currency-context";
import { buildCategoryLookup } from "@/lib/categories";
import { TransactionMobileCard } from "@/components/transaction-mobile-card";
import {
  buildCounterpartyDisplayName,
  buildCounterpartyTransactionCounts,
} from "@/lib/counterparty-utils";
import { formatAmount } from "@/lib/item-utils";
import { CounterpartyIconImage } from "@/components/counterparty-icon-image";
import { MobileFilterSearchOverlay } from "@/components/mobile-filter-search-overlay";
import { CurrencyChip } from "@/components/currency-chip";
import {
  ACCENT_FILL_LIGHT_SOLID,
  PLACEHOLDER_COLOR_DARK,
  ACTIVE_TEXT_DARK,
  RED,
  GREEN,
} from "@/lib/colors";
import {
  ASSET_SECTION_GRADIENT,
  INCOME_SECTION_GRADIENT,
  LIABILITY_SECTION_GRADIENT,
} from "@/lib/gradients";
import { FilterSectionTitle } from "@/components/filter-section-title";
import { PeriodRangeSheet } from "@/components/period-range-sheet";
import { QuickFilterChip } from "@/components/quick-filter-chip";
import { SimpleMobileFilterBar } from "@/components/simple-mobile-filter-bar";
import { useSidebar } from "@/components/ui/sidebar-context";
import { useToast } from "@/components/ui/toast";
import {
  ReportEmptyState,
  ReportFilterChipIcon,
  ReportFilterPortal,
  ReportPage,
  ReportPanel,
  ReportPeriodChip,
  formatReportPeriodChipLabel,
} from "@/components/reports/report-ui";
import { Skeleton } from "@/components/ui/skeleton";

function toDateKey(value: string, txTimezone?: string | null) {
  return transactionDateKey(value, txTimezone);
}

/** Длинная дата в формате других отчётов: «24 ноября» / «24 ноября 2025». */
function formatLongDateLabel(dateKey: string, includeYear = true) {
  const [y, m, d] = dateKey.split("-").map(Number);
  if (!y || !m || !d) return dateKey;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date
    .toLocaleDateString("ru-RU", {
      day: "numeric",
      month: "long",
      ...(includeYear ? { year: "numeric" } : {}),
      timeZone: "UTC",
    })
    .replace(/\s*г\.?\s*$/i, "");
}

function formatSignedAmount(valueInCents: number) {
  const abs = Math.abs(valueInCents);
  const formatted = formatAmount(abs);
  return valueInCents >= 0 ? `+ ${formatted}` : `− ${formatted}`;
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

function dateKeyFromLocalDate(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Первый день текущего календарного месяца. */
function getMonthStartDateKey() {
  const now = new Date();
  return dateKeyFromLocalDate(new Date(now.getFullYear(), now.getMonth(), 1));
}

/** Заголовок карточки сальдо: «На 1 декабря» (год — если не текущий) или «На сегодня». */
function formatOnDateTitle(dateKey: string, todayKey: string) {
  if (dateKey === todayKey) return "На сегодня";
  const includeYear = dateKey.slice(0, 4) !== todayKey.slice(0, 4);
  return `На ${formatLongDateLabel(dateKey, includeYear)}`;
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
      tx: TransactionOut;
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

type TransactionReportRow = Extract<ReportRow, { type: "transaction" }>;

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
  const amount = isPrimary
    ? tx.amount ?? 0
    : tx.amount_counterparty ?? tx.amount ?? 0;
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
  items: ItemOut[],
  ratesByDate: Record<string, FxRateOut[]>,
  baseCurrency: string
): ReportData {
  const itemsById = new Map(items.map((i) => [i.id, i]));
  const toBaseDelta = (tx: TransactionOut, itemId: number, delta: number): number => {
    const item = itemsById.get(itemId);
    const currency = (item?.currency_code ?? "RUB").toUpperCase();
    const dateKey = toDateKey(tx.transaction_date, tx.timezone);
    if (currency === baseCurrency || !dateKey) return delta;
    const converted = convertMinorBetweenCurrencies(
      Math.abs(delta),
      currency,
      baseCurrency,
      (code) => getCurrencyRateForDate(ratesByDate, dateKey, code)
    );
    if (converted == null) return 0;
    return delta < 0 ? -converted : converted;
  };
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
      delta += toBaseDelta(tx, pid, transactionDeltaForSide(tx, pid, itemsById, true));
    if (cid != null && allItemIds.has(cid))
      delta += toBaseDelta(tx, cid, transactionDeltaForSide(tx, cid, itemsById, false));
    return delta;
  };

  const txDeltaBySource = (tx: TransactionOut) => {
    let settlements = 0;
    let loanGiven = 0;
    let loanReceived = 0;
    const pid = tx.primary_item_id ?? tx.primary_card_item_id;
    const cid = tx.counterparty_item_id ?? tx.counterparty_card_item_id;
    if (pid != null && allItemIds.has(pid)) {
      const d = toBaseDelta(tx, pid, transactionDeltaForSide(tx, pid, itemsById, true));
      if (settlementIds.has(pid)) settlements += d;
      else if (loanGivenIds.has(pid)) loanGiven += d;
      else if (loanReceivedIds.has(pid)) loanReceived += d;
    }
    if (cid != null && allItemIds.has(cid)) {
      const d = toBaseDelta(tx, cid, transactionDeltaForSide(tx, cid, itemsById, false));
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
      tx,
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

function formatBalanceValue(value: number, signed = true): string {
  if (value === 0) return formatAmount(0);
  return signed ? formatSignedAmount(value) : formatAmount(Math.abs(value));
}

function BalanceSummaryBlock({
  title,
  amount,
  settlements,
  loanGiven,
  loanReceived,
}: {
  title: string;
  amount: number;
  settlements?: number;
  loanGiven?: number;
  loanReceived?: number;
}) {
  const { baseCurrency } = useBaseCurrency();
  const color = amount > 0 ? GREEN : amount < 0 ? RED : ACTIVE_TEXT_DARK;
  const headerGradient =
    amount > 0
      ? INCOME_SECTION_GRADIENT
      : amount < 0
        ? LIABILITY_SECTION_GRADIENT
        : ASSET_SECTION_GRADIENT;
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
    <div className="flex min-w-0 flex-col overflow-hidden rounded-[10px]">
      <div
        className="flex items-center justify-between gap-2 px-5 py-4"
        style={{ background: headerGradient }}
      >
        <span
          className="min-w-0 truncate text-lg font-medium sm:text-xl"
          style={{ color: ACTIVE_TEXT_DARK }}
        >
          {title}
        </span>
        <span
          className="inline-flex shrink-0 flex-wrap items-center justify-end gap-1.5 text-right text-lg font-semibold tabular-nums sm:text-xl"
          style={{ color }}
        >
          {formatBalanceValue(amount)}
          <CurrencyChip code={baseCurrency} className="shrink-0" />
        </span>
      </div>
      <div
        className="flex flex-1 flex-col px-5 py-4"
        style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
      >
        {breakdown.length > 0 ? (
          <div className="flex flex-col gap-2">
            {breakdown.map((item) => (
              <div
                key={item.label}
                className="flex items-center justify-between gap-2 text-base leading-5"
              >
                <span className="min-w-0 truncate" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                  {item.label}
                </span>
                <span
                  className="inline-flex shrink-0 items-center gap-1 text-base tabular-nums"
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
                  <CurrencyChip code={baseCurrency} className="shrink-0" />
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function CounterpartySettlementsSkeleton() {
  const balanceCard = (key: string) => (
    <div
      key={key}
      className="flex min-w-0 flex-col overflow-hidden rounded-[10px]"
      style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
      aria-hidden
    >
      <Skeleton className="h-[60px] w-full rounded-none" />
      <div className="flex flex-col gap-3 px-5 py-4">
        {[0, 1, 2].map((row) => (
          <div key={row} className="flex items-center justify-between gap-3">
            <Skeleton className="h-4 w-36 max-w-[60%] rounded-[4px]" />
            <Skeleton className="h-4 w-16 rounded-[4px]" />
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      {balanceCard("opening")}
      <div className="flex min-w-0 flex-col gap-3" aria-hidden>
        <Skeleton className="h-[60px] w-full rounded-[10px]" />
        <Skeleton className="h-[60px] w-full rounded-[10px]" />
      </div>
      {balanceCard("closing")}
    </div>
  );
}

export default function CounterpartySettlementsPage() {
  const toast = useToast();
  const { data: session } = useSession();
  const { openFilters } = useSidebar();
  const { baseCurrency } = useBaseCurrency();
  const [fxRatesByDate, setFxRatesByDate] = useState<Record<string, FxRateOut[]>>({});
  const [periodSheetOpen, setPeriodSheetOpen] = useState(false);
  const [counterpartySelectorOpen, setCounterpartySelectorOpen] = useState(false);
  const [counterparties, setCounterparties] = useState<CounterpartyOut[]>([]);
  const [items, setItems] = useState<ItemOut[]>([]);
  const [transactions, setTransactions] = useState<TransactionOut[]>([]);
  const [categoryNodes, setCategoryNodes] = useState<
    Awaited<ReturnType<typeof fetchCategories>>
  >([]);
  const [selectedCounterpartyIds, setSelectedCounterpartyIds] = useState<number[]>([]);
  const [rangeStart, setRangeStart] = useState(() => getMonthStartDateKey());
  const [rangeEnd, setRangeEnd] = useState(() => getRelativeDateKey(0));
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [expandedTurnover, setExpandedTurnover] = useState({
    received: false,
    paid: false,
  });

  const defaultStartKey = getMonthStartDateKey();
  const defaultEndKey = getRelativeDateKey(0);
  const todayKey = defaultEndKey;

  const rangeStartKey = rangeStart || defaultStartKey;
  const rangeEndKey = rangeEnd || defaultEndKey;
  const rangeEndResolved =
    !rangeEndKey || rangeEndKey < rangeStartKey ? rangeStartKey : rangeEndKey;

  useEffect(() => {
    if (!session) return;
    let active = true;
    setLoading(true);
    setLoadFailed(false);
    Promise.all([
      fetchCounterparties(),
      fetchItems({ includeClosed: true }),
      fetchAllTransactionsPaged({
        date_from: rangeStartKey,
        date_to: rangeEndResolved,
      }),
      fetchCategories({ includeArchived: true }),
    ])
      .then(([cpData, itemsData, txData, categoriesData]) => {
        if (!active) return;
        setCounterparties(cpData);
        setItems(itemsData);
        setTransactions(txData);
        setCategoryNodes(categoriesData);
      })
      .catch((e: unknown) => {
        if (!active) return;
        setLoadFailed(true);
        toast.error({
          title: "Не удалось загрузить данные отчёта",
          text: e instanceof Error ? e.message : "Попробуйте ещё раз.",
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session, rangeStartKey, rangeEndResolved, toast, baseCurrency]);

  useEffect(() => {
    if (transactions.length === 0) {
      setFxRatesByDate({});
      return;
    }
    const itemMap = new Map(items.map((item) => [item.id, item]));
    const dates = new Set<string>();
    transactions.forEach((tx) => {
      const itemIds = [
        tx.primary_item_id,
        tx.primary_card_item_id,
        tx.counterparty_item_id,
        tx.counterparty_card_item_id,
      ];
      const hasForeignCurrency = itemIds.some((itemId) => {
        if (itemId == null) return false;
        const code = (itemMap.get(itemId)?.currency_code ?? "RUB").toUpperCase();
        return code !== baseCurrency;
      });
      if (!hasForeignCurrency) return;
      const dateKey = toDateKey(tx.transaction_date, tx.timezone);
      if (dateKey) dates.add(dateKey);
    });
    if (dates.size === 0) {
      setFxRatesByDate({});
      return;
    }
    let cancelled = false;
    fetchFxRatesBatch(Array.from(dates).sort())
      .then((rates) => {
        if (!cancelled) setFxRatesByDate(rates ?? {});
      })
      .catch(() => {
        if (!cancelled) setFxRatesByDate({});
      });
    return () => {
      cancelled = true;
    };
  }, [transactions, items, baseCurrency]);

  usePullToRefresh(async () => {
    try {
      const [cpData, itemsData, txData, categoriesData] = await Promise.all([
        fetchCounterparties(),
        fetchItems({ includeClosed: true }),
        fetchAllTransactionsPaged({
          date_from: rangeStartKey,
          date_to: rangeEndResolved,
        }),
        fetchCategories({ includeArchived: true }),
      ]);
      setCounterparties(cpData);
      setItems(itemsData);
      setTransactions(txData);
      setCategoryNodes(categoriesData);
      setLoadFailed(false);
    } catch (e: unknown) {
      toast.error({
        title: "Не удалось обновить отчёт",
        text: e instanceof Error ? e.message : "Попробуйте ещё раз.",
      });
    }
  });

  const categoryLookup = useMemo(
    () => buildCategoryLookup(categoryNodes),
    [categoryNodes]
  );
  const itemsById = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items]
  );
  const counterpartiesById = useMemo(
    () => new Map(counterparties.map((cp) => [cp.id, cp])),
    [counterparties]
  );
  const itemName = useCallback(
    (id: number | null | undefined) =>
      id != null ? itemsById.get(id)?.name ?? "" : "",
    [itemsById]
  );
  const getItemCounterparty = useCallback(
    (id: number | null | undefined): CounterpartyOut | null => {
      if (!id) return null;
      const cpId = itemsById.get(id)?.counterparty_id;
      if (!cpId) return null;
      return counterpartiesById.get(cpId) ?? null;
    },
    [itemsById, counterpartiesById]
  );
  const getCategoryLines = useCallback(
    (categoryId: number | null): [string, string, string] => {
      if (!categoryId) return ["-", "-", "-"];
      const parts = categoryLookup.idToPath.get(categoryId) ?? [];
      return [parts[0] || "-", parts[1] || "-", parts[2] || "-"];
    },
    [categoryLookup]
  );

  const counterpartyCounts = useMemo(
    () => buildCounterpartyTransactionCounts(transactions),
    [transactions]
  );

  const selectedId = selectedCounterpartyIds[0] ?? null;
  const selectableCounterparties = useMemo(
    () => counterparties.filter((cp) => !cp.deleted_at),
    [counterparties]
  );
  const popularCounterparties = useMemo(() => {
    const sorted = [...selectableCounterparties].sort((a, b) => {
      const diff =
        (counterpartyCounts.get(b.id) ?? 0) -
        (counterpartyCounts.get(a.id) ?? 0);
      if (diff !== 0) return diff;
      return buildCounterpartyDisplayName(a).localeCompare(
        buildCounterpartyDisplayName(b),
        "ru",
        { sensitivity: "base" }
      );
    });
    const top = sorted.slice(0, 10);
    if (
      selectedId != null &&
      !top.some((cp) => cp.id === selectedId)
    ) {
      const selected = selectableCounterparties.find(
        (cp) => cp.id === selectedId
      );
      if (selected) return [...top, selected];
    }
    return top;
  }, [counterpartyCounts, selectableCounterparties, selectedId]);
  const toggleCounterpartySelection = useCallback((key: string | number) => {
    const id = Number(key);
    if (!Number.isFinite(id)) return;
    setSelectedCounterpartyIds((prev) => (prev[0] === id ? [] : [id]));
  }, []);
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
      items,
      fxRatesByDate,
      baseCurrency
    );
  }, [
    selectedId,
    rangeStartKey,
    rangeEndResolved,
    transactions,
    items,
    fxRatesByDate,
    baseCurrency,
  ]);

  const getRubEquivalentCents = (tx: TransactionOut, code: string) => {
    const normalized = code.toUpperCase();
    if (tx.direction === "TRANSFER" || normalized === baseCurrency) return null;
    const dateKey = transactionDateKey(tx.transaction_date, tx.timezone);
    if (!dateKey) return null;
    return convertMinorBetweenCurrencies(
      tx.amount,
      normalized,
      baseCurrency,
      (entryCode) => getCurrencyRateForDate(fxRatesByDate, dateKey, entryCode)
    );
  };

  const hasReport = reportData != null;
  const hasNoDebtItems = selectedId != null && debtItemsForSelected.length === 0 && !loading;
  const periodTransactions =
    reportData?.rows.filter(
      (row): row is TransactionReportRow => row.type === "transaction"
    ) ?? [];
  const receivedTransactions = periodTransactions.filter(
    (row) => row.amountCents < 0
  );
  const paidTransactions = periodTransactions.filter(
    (row) => row.amountCents > 0
  );
  const receivedTotal = receivedTransactions.reduce(
    (sum, row) => sum + Math.abs(row.amountCents),
    0
  );
  const paidTotal = paidTransactions.reduce(
    (sum, row) => sum + row.amountCents,
    0
  );
  const selectedCounterparty =
    selectedId != null
      ? counterparties.find((c) => c.id === selectedId) ?? null
      : null;

  const rangeIsDefault =
    rangeStartKey === defaultStartKey && rangeEndResolved === defaultEndKey;
  const hasAnyFilter = selectedId != null || !rangeIsDefault;

  const todayDate = new Date();
  const weekRange = {
    startKey: getRelativeDateKey(-6),
    endKey: getRelativeDateKey(0),
  };
  const monthRange = {
    startKey: dateKeyFromLocalDate(
      new Date(todayDate.getFullYear(), todayDate.getMonth(), 1)
    ),
    endKey: dateKeyFromLocalDate(
      new Date(todayDate.getFullYear(), todayDate.getMonth() + 1, 0)
    ),
  };
  const periodPresetValue =
    rangeStartKey === weekRange.startKey && rangeEndResolved === weekRange.endKey
      ? "week"
      : rangeStartKey === monthRange.startKey &&
          rangeEndResolved === monthRange.endKey
        ? "month"
        : "custom";

  const resetAllFilters = useCallback(() => {
    setSelectedCounterpartyIds([]);
    setRangeStart(getMonthStartDateKey());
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
        onClick={() => setCounterpartySelectorOpen(true)}
        ariaLabel="Выбрать контрагента"
        icon={<ReportFilterChipIcon src="/images/navigation/contacts.png" />}
      />
      <ReportPeriodChip
        startKey={rangeStartKey}
        endKey={rangeEndResolved}
        active={!rangeIsDefault}
        onClick={() => setPeriodSheetOpen(true)}
        icon={<ReportFilterChipIcon src="/images/assistant-prompts/scheduled.png" />}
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
        <div className="flex flex-wrap gap-2">
          {popularCounterparties.map((cp) => (
            <QuickFilterChip
              key={cp.id}
              label={buildCounterpartyDisplayName(cp)}
              active={selectedId === cp.id}
              onClick={() => toggleCounterpartySelection(cp.id)}
              icon={
                <CounterpartyIconImage
                  counterparty={cp}
                  apiBase={API_BASE}
                  size={16}
                  fallbackIconColor={ACTIVE_TEXT_DARK}
                />
              }
            />
          ))}
          <QuickFilterChip
            label="Другие контрагенты"
            showChevron
            onClick={() => setCounterpartySelectorOpen(true)}
            icon={<ReportFilterChipIcon src="/images/navigation/contacts.png" />}
          />
        </div>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Период"
        iconSrc="/images/assistant-prompts/scheduled.png"
        showReset={!rangeIsDefault}
        onReset={() => {
          setRangeStart(defaultStartKey);
          setRangeEnd(defaultEndKey);
        }}
      >
        <div className="flex flex-wrap gap-2">
          <QuickFilterChip
            label="Неделя"
            active={periodPresetValue === "week"}
            onClick={() => {
              setRangeStart(weekRange.startKey);
              setRangeEnd(weekRange.endKey);
            }}
            iconSrc="/images/assistant-prompts/scheduled.png"
          />
          <QuickFilterChip
            label="Месяц"
            active={periodPresetValue === "month"}
            onClick={() => {
              setRangeStart(monthRange.startKey);
              setRangeEnd(monthRange.endKey);
            }}
            iconSrc="/images/assistant-prompts/scheduled.png"
          />
          <QuickFilterChip
            label={formatReportPeriodChipLabel(rangeStartKey, rangeEndResolved)}
            active={periodPresetValue === "custom" && !rangeIsDefault}
            showChevron
            onClick={() => setPeriodSheetOpen(true)}
            iconSrc="/images/assistant-prompts/scheduled.png"
          />
        </div>
      </FilterSectionTitle>
    </>
  );

  const turnoverGroups = [
    {
      key: "received" as const,
      label: "Вы получили",
      rows: receivedTransactions,
      total: receivedTotal,
      totalLabel:
        receivedTotal > 0
          ? formatSignedAmount(-receivedTotal)
          : formatAmount(0),
      tone: receivedTotal > 0 ? RED : ACTIVE_TEXT_DARK,
      gradient: LIABILITY_SECTION_GRADIENT,
    },
    {
      key: "paid" as const,
      label: "Вы заплатили",
      rows: paidTransactions,
      total: paidTotal,
      totalLabel:
        paidTotal > 0 ? formatSignedAmount(paidTotal) : formatAmount(0),
      tone: paidTotal > 0 ? GREEN : ACTIVE_TEXT_DARK,
      gradient: INCOME_SECTION_GRADIENT,
    },
  ];

  return (
    <>
    <ReportPage
      report="counterparty-settlements"
      title="Расчёты с контрагентом"
      description="Отслеживайте полную историю расчётов с вашими контрагентами"
      filterBar={quickFilterBar}
    >
      {loadFailed ? (
        <ReportPanel>
          <ReportEmptyState
            report="counterparty-settlements"
            title="Отчёт недоступен"
            description="Попробуйте обновить страницу или выбрать другой период."
          />
        </ReportPanel>
      ) : loading && !hasReport ? (
        <CounterpartySettlementsSkeleton />
      ) : !hasReport ? (
        hasNoDebtItems ? (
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
        )
      ) : reportData ? (
        <div className="flex flex-col gap-6">
              <BalanceSummaryBlock
                title={formatOnDateTitle(rangeStartKey, todayKey)}
                amount={reportData.openingBalance}
                settlements={reportData.openingBalanceSettlements}
                loanGiven={reportData.openingBalanceLoanGiven}
                loanReceived={reportData.openingBalanceLoanReceived}
              />
              <div className="flex min-w-0 flex-col gap-3">
                {turnoverGroups.map((group) => {
                  const isOpen = expandedTurnover[group.key];
                  return (
                    <div
                      key={group.key}
                      className="flex min-w-0 flex-col gap-2"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedTurnover((prev) => ({
                            ...prev,
                            [group.key]: !prev[group.key],
                          }))
                        }
                        aria-expanded={isOpen}
                        className="flex w-full items-center justify-between gap-2 rounded-[10px] px-5 py-4 text-left"
                        style={{ background: group.gradient }}
                      >
                        <span
                          className="min-w-0 truncate text-lg font-medium sm:text-xl"
                          style={{ color: ACTIVE_TEXT_DARK }}
                        >
                          {group.label}
                        </span>
                        <span
                          className="ml-auto inline-flex shrink-0 items-center gap-1.5 text-lg font-semibold tabular-nums sm:text-xl"
                          style={{ color: group.tone }}
                        >
                          {group.totalLabel}
                          <CurrencyChip code={baseCurrency} className="shrink-0" />
                        </span>
                        <Image
                          src="/images/navigation/expand.png"
                          alt=""
                          width={20}
                          height={20}
                          unoptimized
                          draggable={false}
                          className={`size-5 shrink-0 object-contain transition-transform ${
                            isOpen ? "rotate-180" : ""
                          }`}
                        />
                      </button>
                      {isOpen ? (
                        group.rows.length === 0 ? (
                          <p
                            className="px-1 text-base"
                            style={{ color: PLACEHOLDER_COLOR_DARK }}
                          >
                            Операций нет
                          </p>
                        ) : (
                          group.rows.map((row) => (
                            <TransactionMobileCard
                              key={row.tx.id}
                              tx={row.tx}
                              counterparty={
                                row.tx.counterparty_id
                                  ? counterpartiesById.get(row.tx.counterparty_id) ??
                                    null
                                  : null
                              }
                              itemName={itemName}
                              categoryLookup={categoryLookup}
                              getCategoryLines={getCategoryLines}
                              itemsById={itemsById}
                              getItemCounterparty={getItemCounterparty}
                              apiBase={API_BASE}
                              getRubEquivalentCents={getRubEquivalentCents}
                            />
                          ))
                        )
                      ) : null}
                    </div>
                  );
                })}
              </div>
              <BalanceSummaryBlock
                title={formatOnDateTitle(rangeEndResolved, todayKey)}
                amount={reportData.closingBalance}
                settlements={reportData.closingBalanceSettlements}
                loanGiven={reportData.closingBalanceLoanGiven}
                loanReceived={reportData.closingBalanceLoanReceived}
              />
            </div>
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
    <MobileFilterSearchOverlay
      open={counterpartySelectorOpen}
      onOpenChange={setCounterpartySelectorOpen}
      options={selectableCounterparties}
      getOptionKey={(cp) => cp.id}
      getOptionLabel={(cp) => buildCounterpartyDisplayName(cp)}
      selectedKeys={new Set<string | number>(selectedId != null ? [selectedId] : [])}
      onToggleKey={toggleCounterpartySelection}
      getOptionCount={(cp) => counterpartyCounts.get(cp.id) ?? 0}
      searchPlaceholder="Контрагент"
      emptyMessage="Нет контрагентов"
      noResultsMessage="Ничего не найдено"
      renderOption={(cp) => (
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
    </>
  );
}
