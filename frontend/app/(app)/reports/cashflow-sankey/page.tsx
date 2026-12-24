"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { AssetItemIcon } from "@/components/asset-item-icon";
import { CurrencyChip } from "@/components/currency-chip";
import { FilterSectionTitle } from "@/components/filter-section-title";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { MobileAssetSearchOption } from "@/components/mobile-search-option-card";
import { PeriodRangeSheet } from "@/components/period-range-sheet";
import { PopularFilterChips } from "@/components/popular-filter-chips";
import { QuickFilterChip } from "@/components/quick-filter-chip";
import { SimpleMobileFilterBar } from "@/components/simple-mobile-filter-bar";
import { Skeleton } from "@/components/ui/skeleton";
import { useSidebar } from "@/components/ui/sidebar-context";
import {
  ReportEmptyState,
  ReportFilterChipIcon,
  ReportFilterPortal,
  ReportGhostButton,
  ReportPage,
  ReportPanel,
  ReportPeriodChip,
} from "@/components/reports/report-ui";
import { CashflowSankeyChart } from "@/components/reports/cashflow-sankey-chart";
import { CashflowSankeyDetails } from "@/components/reports/cashflow-sankey-details";
import {
  API_BASE,
  fetchCategories,
  fetchCounterparties,
  fetchFxRatesBatch,
  fetchItems,
  fetchTransactionsPage,
  type CategoryNode,
  type CounterpartyOut,
  type FxRateOut,
  type ItemOut,
  type TransactionOut,
} from "@/lib/api";
import { buildCategoryLookup } from "@/lib/categories";
import { buildCashflowSankey } from "@/lib/cashflow-sankey";
import {
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  ORANGE,
} from "@/lib/colors";
import { formatFilterDateChipLabel } from "@/lib/date-chip-label";
import {
  INCOME_SECTION_GRADIENT,
  LIABILITY_SECTION_GRADIENT,
} from "@/lib/gradients";
import {
  buildCategoryNodeIndex,
  buildIncomeExpenseStructure,
  getCurrentCalendarMonthRange,
  getLastFullCalendarMonthRange,
} from "@/lib/income-expense-structure";
import { formatAmount, getItemPrimaryValueCents } from "@/lib/item-utils";
import { transactionDateKey, todayDateKey } from "@/lib/timezone";
import { cn } from "@/lib/utils";

function resolveCounterpartyForItem(
  item: ItemOut,
  counterpartiesById: Map<number, CounterpartyOut>
) {
  if (item.counterparty_id == null) return null;
  return counterpartiesById.get(item.counterparty_id) ?? null;
}

function pluralOperations(count: number) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return "операция";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return "операции";
  }
  return "операций";
}

function CashflowMetricCard({
  label,
  amountRubCents,
  hint,
  background,
  valueColor = "rgba(255,255,255,0.95)",
  className,
}: {
  label: string;
  amountRubCents: number;
  hint?: string;
  background: string;
  valueColor?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col justify-center gap-1.5 rounded-[10px] px-3 py-3 sm:px-4",
        className
      )}
      style={{ background }}
    >
      <span
        className="truncate text-[11px] font-medium leading-4 sm:text-xs"
        style={{ color: "rgba(255,255,255,0.68)" }}
      >
        {label}
      </span>
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
        <span
          className="min-w-0 break-words text-[17px] font-semibold leading-tight tabular-nums sm:text-[21px]"
          style={{ color: valueColor }}
        >
          {formatAmount(amountRubCents)}
        </span>
        <CurrencyChip code="RUB" className="shrink-0" />
      </span>
      {hint ? (
        <span
          className="text-[10px] leading-3.5 sm:text-[11px]"
          style={{ color: "rgba(255,255,255,0.55)" }}
        >
          {hint}
        </span>
      ) : null}
    </div>
  );
}

function CashflowSankeySkeleton() {
  return (
    <div className="flex min-w-0 flex-col gap-4 md:gap-5" aria-hidden>
      <Skeleton className="h-11 w-full rounded-lg md:hidden" />
      <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
        <Skeleton className="h-[78px] rounded-[10px]" />
        <Skeleton className="h-[78px] rounded-[10px]" />
        <Skeleton className="col-span-2 h-[78px] rounded-[10px] sm:col-span-1" />
      </div>
      <Skeleton className="h-[430px] w-full rounded-[10px]" />
    </div>
  );
}

export default function CashflowSankeyPage() {
  const { data: session } = useSession();
  const { openFilters, isDesktop } = useSidebar();
  const todayKey = todayDateKey();
  const lastMonthRange = useMemo(
    () => getLastFullCalendarMonthRange(todayKey),
    [todayKey]
  );
  const currentMonthRange = useMemo(
    () => getCurrentCalendarMonthRange(todayKey),
    [todayKey]
  );

  const [meta, setMeta] = useState<{
    items: ItemOut[];
    categories: CategoryNode[];
    counterparties: CounterpartyOut[];
  } | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [txResult, setTxResult] = useState<{
    key: string;
    transactions: TransactionOut[];
    ratesByDate: Record<string, FxRateOut[]>;
    error: string | null;
  } | null>(null);

  const [periodMode, setPeriodMode] = useState<
    "last_month" | "current_month" | "custom"
  >("last_month");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [periodSheetOpen, setPeriodSheetOpen] = useState(false);
  const [selectedItemIds, setSelectedItemIds] = useState<Set<number>>(
    () => new Set()
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const detailsRef = useRef<HTMLDivElement | null>(null);

  const rangeStartKey =
    periodMode === "last_month"
      ? lastMonthRange.startKey
      : periodMode === "current_month"
        ? currentMonthRange.startKey
        : customStart || lastMonthRange.startKey;
  const rangeEndKey =
    periodMode === "last_month"
      ? lastMonthRange.endKey
      : periodMode === "current_month"
        ? currentMonthRange.endKey
        : customEnd || lastMonthRange.endKey;

  const items = useMemo(() => meta?.items ?? [], [meta]);
  const categories = useMemo(() => meta?.categories ?? [], [meta]);
  const counterparties = useMemo(() => meta?.counterparties ?? [], [meta]);

  const itemsById = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items]
  );
  const counterpartiesById = useMemo(
    () => new Map(counterparties.map((item) => [item.id, item])),
    [counterparties]
  );
  const categoryById = useMemo(
    () => buildCategoryNodeIndex(categories),
    [categories]
  );
  const categoryLookup = useMemo(
    () => buildCategoryLookup(categories),
    [categories]
  );

  const { itemFilterIds, cardItemFilterIds } = useMemo(() => {
    if (selectedItemIds.size === 0) {
      return {
        itemFilterIds: [] as number[],
        cardItemFilterIds: [] as number[],
      };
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
    return {
      itemFilterIds: itemIds.sort((a, b) => a - b),
      cardItemFilterIds: cardIds.sort((a, b) => a - b),
    };
  }, [selectedItemIds, itemsById]);

  const queryKey = `${rangeStartKey}|${rangeEndKey}|${itemFilterIds.join(",")}|${cardItemFilterIds.join(",")}`;

  const fetchTransactionsData = useCallback(
    async (itemsList: ItemOut[]) => {
      const all: TransactionOut[] = [];
      let cursor: string | null = null;
      for (;;) {
        const page = await fetchTransactionsPage({
          limit: 200,
          cursor,
          date_from: rangeStartKey,
          date_to: rangeEndKey,
          direction: ["INCOME", "EXPENSE"],
          transaction_type: ["ACTUAL"],
          status: ["CONFIRMED", "UNCONFIRMED"],
          item_ids: itemFilterIds.length ? itemFilterIds : undefined,
          card_item_ids: cardItemFilterIds.length
            ? cardItemFilterIds
            : undefined,
        });
        all.push(...page.items);
        if (!page.has_more || !page.next_cursor) break;
        cursor = page.next_cursor;
      }
      const itemMap = new Map(itemsList.map((item) => [item.id, item]));
      const foreignDates = new Set<string>();
      all.forEach((tx) => {
        if (tx.is_split_parent) return;
        const code = (
          itemMap.get(tx.primary_item_id)?.currency_code ?? "RUB"
        ).toUpperCase();
        if (code === "RUB") return;
        const dateKey = transactionDateKey(tx.transaction_date, tx.timezone);
        if (dateKey) foreignDates.add(dateKey);
      });
      let ratesByDate: Record<string, FxRateOut[]> = {};
      if (foreignDates.size > 0) {
        try {
          ratesByDate = await fetchFxRatesBatch(Array.from(foreignDates).sort());
        } catch {
          ratesByDate = {};
        }
      }
      return { transactions: all, ratesByDate };
    },
    [rangeStartKey, rangeEndKey, itemFilterIds, cardItemFilterIds]
  );

  useEffect(() => {
    if (!session) return;
    let active = true;
    setMetaError(null);
    Promise.all([
      fetchItems({ includeClosed: true, includeArchived: true }),
      fetchCategories(),
      fetchCounterparties().catch(() => [] as CounterpartyOut[]),
    ])
      .then(([itemsData, categoriesData, counterpartiesData]) => {
        if (!active) return;
        setMeta({
          items: itemsData,
          categories: categoriesData,
          counterparties: counterpartiesData,
        });
      })
      .catch((e: unknown) => {
        if (!active) return;
        setMetaError(
          e instanceof Error && e.message
            ? e.message
            : "Не удалось загрузить счета и категории."
        );
      });
    return () => {
      active = false;
    };
  }, [session]);

  useEffect(() => {
    if (!session || !meta) return;
    let cancelled = false;
    fetchTransactionsData(meta.items)
      .then((result) => {
        if (cancelled) return;
        setTxResult({
          key: queryKey,
          transactions: result.transactions,
          ratesByDate: result.ratesByDate,
          error: null,
        });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setTxResult({
          key: queryKey,
          transactions: [],
          ratesByDate: {},
          error:
            e instanceof Error && e.message
              ? e.message
              : "Не удалось загрузить операции за период.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [session, meta, fetchTransactionsData, queryKey]);

  usePullToRefresh(async () => {
    if (!session) return;
    try {
      const [itemsData, categoriesData, counterpartiesData] = await Promise.all([
        fetchItems({ includeClosed: true, includeArchived: true }),
        fetchCategories(),
        fetchCounterparties().catch(() => [] as CounterpartyOut[]),
      ]);
      const result = await fetchTransactionsData(itemsData);
      setMeta({
        items: itemsData,
        categories: categoriesData,
        counterparties: counterpartiesData,
      });
      setTxResult({
        key: queryKey,
        transactions: result.transactions,
        ratesByDate: result.ratesByDate,
        error: null,
      });
      setMetaError(null);
    } catch (e: unknown) {
      const message =
        e instanceof Error && e.message
          ? e.message
          : "Не удалось обновить отчёт.";
      if (!meta) setMetaError(message);
      else {
        setTxResult({
          key: queryKey,
          transactions: [],
          ratesByDate: {},
          error: message,
        });
      }
    }
  });

  const error =
    metaError ??
    (txResult && txResult.key === queryKey ? txResult.error : null);
  const loading = !error && (!session || !meta || txResult?.key !== queryKey);

  const structure = useMemo(() => {
    if (!meta || !txResult || txResult.key !== queryKey) return null;
    return buildIncomeExpenseStructure({
      transactions: txResult.transactions,
      rangeStartKey,
      rangeEndKey,
      itemsById,
      categoryById,
      ratesByDate: txResult.ratesByDate,
    });
  }, [
    meta,
    txResult,
    queryKey,
    rangeStartKey,
    rangeEndKey,
    itemsById,
    categoryById,
  ]);

  const sankey = useMemo(
    () => (structure ? buildCashflowSankey(structure) : null),
    [structure]
  );

  const selectedNode = useMemo(() => {
    if (!sankey || !selectedNodeId) return null;
    return (
      [...sankey.leftNodes, ...sankey.rightNodes].find(
        (node) => node.id === selectedNodeId
      ) ?? null
    );
  }, [sankey, selectedNodeId]);

  useEffect(() => {
    if (selectedNode && !isDesktop) {
      detailsRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }, [selectedNode, isDesktop]);

  const isDefaultPeriod =
    periodMode === "last_month" &&
    rangeStartKey === lastMonthRange.startKey &&
    rangeEndKey === lastMonthRange.endKey;
  const isLastMonthPreset =
    rangeStartKey === lastMonthRange.startKey &&
    rangeEndKey === lastMonthRange.endKey;
  const isCurrentMonthPreset =
    rangeStartKey === currentMonthRange.startKey &&
    rangeEndKey === currentMonthRange.endKey;
  const dateChanged = !isDefaultPeriod;
  const accountsChanged = selectedItemIds.size > 0;
  const hasAnyFilter = dateChanged || accountsChanged;

  const clearSelections = useCallback(() => {
    setSelectedNodeId(null);
    setHoveredNodeId(null);
  }, []);

  const applyRange = useCallback(
    (startKey: string, endKey: string) => {
      if (!startKey) return;
      const resolvedEnd = endKey || startKey;
      if (
        startKey === lastMonthRange.startKey &&
        resolvedEnd === lastMonthRange.endKey
      ) {
        setPeriodMode("last_month");
        setCustomStart("");
        setCustomEnd("");
      } else if (
        startKey === currentMonthRange.startKey &&
        resolvedEnd === currentMonthRange.endKey
      ) {
        setPeriodMode("current_month");
        setCustomStart("");
        setCustomEnd("");
      } else {
        setPeriodMode("custom");
        setCustomStart(startKey);
        setCustomEnd(resolvedEnd);
      }
      clearSelections();
    },
    [lastMonthRange, currentMonthRange, clearSelections]
  );

  const resetAllFilters = useCallback(() => {
    setPeriodMode("last_month");
    setCustomStart("");
    setCustomEnd("");
    setSelectedItemIds(new Set());
    clearSelections();
  }, [clearSelections]);

  const resetPeriod = useCallback(() => {
    setPeriodMode("last_month");
    setCustomStart("");
    setCustomEnd("");
    clearSelections();
  }, [clearSelections]);

  const setAccounts = useCallback(
    (next: Set<number>) => {
      setSelectedItemIds(next);
      clearSelections();
    },
    [clearSelections]
  );

  const getDisplayBalanceCents = useCallback(
    (item: ItemOut) => {
      if (item.type_code === "bank_card" && item.card_account_id) {
        const linked = itemsById.get(item.card_account_id);
        if (linked) return getItemPrimaryValueCents(linked);
      }
      return getItemPrimaryValueCents(item);
    },
    [itemsById]
  );

  const handleSelectNode = useCallback(
    (nodeId: string) => {
      setSelectedNodeId((prev) => (prev === nodeId ? null : nodeId));
      setHoveredNodeId(null);
    },
    []
  );

  const isEmpty = Boolean(sankey && sankey.totalFlowRubCents <= 0);
  const isPeriodDefault = isDefaultPeriod;

  const quickFilterBar = (
    <SimpleMobileFilterBar
      filtersActive={hasAnyFilter}
      onOpenFilters={openFilters}
    >
      <ReportPeriodChip
        startKey={rangeStartKey}
        endKey={rangeEndKey}
        active={dateChanged}
        onClick={() => setPeriodSheetOpen(true)}
        icon={
          <ReportFilterChipIcon src="/images/assistant-prompts/scheduled.png" />
        }
      />
    </SimpleMobileFilterBar>
  );

  const settingsForm = (
    <>
      <FilterSectionTitle
        title="Период"
        iconSrc="/images/assistant-prompts/scheduled.png"
        showReset={!isPeriodDefault}
        onReset={resetPeriod}
      >
        <div className="flex flex-wrap gap-2">
          <QuickFilterChip
            label="Прошлый месяц"
            active={isLastMonthPreset}
            onClick={() =>
              applyRange(lastMonthRange.startKey, lastMonthRange.endKey)
            }
            iconSrc="/images/assistant-prompts/scheduled.png"
          />
          <QuickFilterChip
            label="Текущий месяц"
            active={isCurrentMonthPreset}
            onClick={() =>
              applyRange(currentMonthRange.startKey, currentMonthRange.endKey)
            }
            iconSrc="/images/assistant-prompts/scheduled.png"
          />
          <QuickFilterChip
            label={formatFilterDateChipLabel(rangeStartKey, rangeEndKey)}
            active={!isLastMonthPreset && !isCurrentMonthPreset}
            showChevron
            onClick={() => setPeriodSheetOpen(true)}
            iconSrc="/images/assistant-prompts/scheduled.png"
          />
        </div>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Счета"
        iconSrc="/images/navigation/assets.png"
        showReset={accountsChanged}
        onReset={() => setAccounts(new Set())}
      >
        <PopularFilterChips
          options={items}
          getOptionKey={(item) => item.id}
          getOptionLabel={(item) => item.name}
          selectedKeys={new Set<string | number>(selectedItemIds)}
          onToggleKey={(key) => {
            const id = Number(key);
            setSelectedItemIds((prev) => {
              const next = new Set(prev);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              clearSelections();
              return next;
            });
          }}
          otherLabel="Другие счета"
          otherIconSrc="/images/navigation/assets.png"
          searchPlaceholder="Счета"
          emptyMessage="Нет счетов"
          noResultsMessage="Ничего не найдено"
          renderChipIcon={(item) => (
            <AssetItemIcon
              item={item}
              counterparty={resolveCounterpartyForItem(item, counterpartiesById)}
              apiBase={API_BASE}
              size={16}
              fallbackIconColor={ACTIVE_TEXT_DARK}
            />
          )}
          renderSearchOption={(item) => (
            <MobileAssetSearchOption
              item={item}
              counterparty={resolveCounterpartyForItem(item, counterpartiesById)}
              getBalanceCents={getDisplayBalanceCents}
              apiBase={API_BASE}
            />
          )}
        />
      </FilterSectionTitle>
    </>
  );

  const reportContent = () => {
    if (loading) return <CashflowSankeySkeleton />;
    if (error) {
      return (
        <ReportPanel>
          <ReportEmptyState
            report="cashflow-sankey"
            title="Не удалось построить отчёт"
            description={error}
          />
        </ReportPanel>
      );
    }
    if (!sankey || !structure) return null;
    if (isEmpty) {
      return (
        <ReportPanel>
          <ReportEmptyState
            report="cashflow-sankey"
            title="Нет движения денег за выбранный период"
            description="За выбранный период нет фактических доходов и расходов. Измените период или выберите другие счета."
            action={
              hasAnyFilter ? (
                <ReportGhostButton
                  onClick={resetAllFilters}
                  className="px-3 text-white/85"
                >
                  Вернуться к прошлому месяцу
                </ReportGhostButton>
              ) : undefined
            }
          />
        </ReportPanel>
      );
    }

    const balanceLabel =
      sankey.balanceRubCents > 0
        ? "Остаток за период"
        : sankey.balanceRubCents < 0
          ? "Дефицит периода"
          : "Баланс";
    const balanceAmount = Math.abs(sankey.balanceRubCents);
    const balanceColor =
      sankey.balanceRubCents > 0
        ? "#55C2A3"
        : sankey.balanceRubCents < 0
          ? ORANGE
          : ACTIVE_TEXT_DARK;
    const balanceHint =
      sankey.balanceRubCents > 0
        ? "Доходы минус расходы"
        : sankey.balanceRubCents < 0
          ? "Расходы превысили доходы"
          : "Доходы равны расходам";

    return (
      <div className="flex min-w-0 flex-col gap-4 md:gap-5">
        {sankey.missingRateCount > 0 ? (
          <div
            className="flex items-start gap-2 rounded-[10px] px-3 py-2 text-xs leading-4"
            style={{
              backgroundColor: "rgba(255,141,40,0.12)",
              color: ORANGE,
            }}
          >
            <span>
              Не удалось пересчитать в рубли {sankey.missingRateCount}{" "}
              {pluralOperations(sankey.missingRateCount)} — нет курса валюты на
              дату операции. Эти операции не учтены в диаграмме.
            </span>
          </div>
        ) : null}

        <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
          <CashflowMetricCard
            label="Доходы"
            amountRubCents={sankey.incomeRubCents}
            hint={`${sankey.incomeOperationsCount} ${pluralOperations(sankey.incomeOperationsCount)}`}
            background={INCOME_SECTION_GRADIENT}
          />
          <CashflowMetricCard
            label="Расходы"
            amountRubCents={sankey.expenseRubCents}
            hint={`${sankey.expenseOperationsCount} ${pluralOperations(sankey.expenseOperationsCount)}`}
            background={LIABILITY_SECTION_GRADIENT}
          />
          <CashflowMetricCard
            label={balanceLabel}
            amountRubCents={balanceAmount}
            hint={balanceHint}
            background={ACCENT_FILL_LIGHT_SOLID}
            valueColor={balanceColor}
            className="col-span-2 sm:col-span-1"
          />
        </div>

        <ReportPanel className="p-3 sm:p-5">
          <CashflowSankeyChart
            model={sankey}
            selectedNodeId={selectedNodeId}
            hoveredNodeId={hoveredNodeId}
            onSelectNode={handleSelectNode}
            onHoverNode={setHoveredNodeId}
            isDesktop={isDesktop}
          />
        </ReportPanel>

        {selectedNode ? (
          <div ref={detailsRef} className="scroll-mt-4">
            <ReportPanel className="p-4 sm:p-5">
              <CashflowSankeyDetails
                key={selectedNode.id}
                node={selectedNode}
                model={sankey}
                categoryLookup={categoryLookup}
                itemsById={itemsById}
                counterpartiesById={counterpartiesById}
                apiBase={API_BASE}
                rangeStartKey={rangeStartKey}
                rangeEndKey={rangeEndKey}
                onClear={clearSelections}
              />
            </ReportPanel>
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <>
      <ReportPage
        report="cashflow-sankey"
        title="Структура денежных потоков"
        description="Фактическое движение денег за период: источники доходов, общий поток, расходы и остаток"
        filterBar={quickFilterBar}
      >
        {reportContent()}
      </ReportPage>

      <ReportFilterPortal active={hasAnyFilter} onReset={resetAllFilters}>
        {settingsForm}
      </ReportFilterPortal>

      <PeriodRangeSheet
        open={periodSheetOpen}
        onOpenChange={setPeriodSheetOpen}
        startKey={rangeStartKey}
        endKey={rangeEndKey}
        onApply={(range) => {
          if (range.startKey) applyRange(range.startKey, range.endKey);
        }}
        title="Период"
        selectionMode="range"
      />
    </>
  );
}
