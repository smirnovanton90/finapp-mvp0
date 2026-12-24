"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useAccountingStart } from "@/components/accounting-start-context";
import { useSortedItemsByTransactionCount } from "@/hooks/use-item-transaction-counts";
import { AssetItemIcon } from "@/components/asset-item-icon";
import { CurrencyChip } from "@/components/currency-chip";
import { FilterSectionTitle } from "@/components/filter-section-title";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { MobileFilterSearchOverlay } from "@/components/mobile-filter-search-overlay";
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
  formatReportPeriodChipLabel,
} from "@/components/reports/report-ui";
import { CapitalChangeWaterfallChart } from "@/components/reports/capital-change-waterfall-chart";
import { CapitalChangeFactorsDetails } from "@/components/reports/capital-change-factors-details";
import {
  API_BASE,
  fetchCapitalChangeFactors,
  fetchCounterparties,
  fetchItems,
  type CapitalChangeFactorsOut,
  type CounterpartyOut,
  type ItemOut,
} from "@/lib/api";
import {
  formatReportDateRu,
  formatSignedRubCents,
  getVisibleFactorCards,
} from "@/lib/capital-change-factors";
import { formatFilterDateChipValue } from "@/lib/date-chip-label";
import {
  ACTIVE_TEXT_DARK,
  ORANGE,
  PLACEHOLDER_COLOR_DARK,
} from "@/lib/colors";
import {
  ASSET_SECTION_GRADIENT,
  INCOME_SECTION_GRADIENT,
  LIABILITY_SECTION_GRADIENT,
  SIDEBAR_SELECTED_GRADIENT,
} from "@/lib/gradients";
import { formatAmount, getItemPrimaryValueCents, isItemActive } from "@/lib/item-utils";
import { todayDateKey } from "@/lib/timezone";
import { cn } from "@/lib/utils";

function resolveCounterpartyForItem(
  item: ItemOut,
  counterpartiesById: Map<number, CounterpartyOut>
) {
  if (item.counterparty_id == null) return null;
  return counterpartiesById.get(item.counterparty_id) ?? null;
}

type PeriodPreset = "last_month" | "current_month" | "ytd" | "all_time" | "custom";

const PRESET_OPTIONS: { value: Exclude<PeriodPreset, "custom">; label: string }[] = [
  { value: "last_month", label: "Прошлый месяц" },
  { value: "current_month", label: "Этот месяц" },
  { value: "ytd", label: "С начала года" },
  { value: "all_time", label: "За всё время" },
];

function parseDateKey(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function toDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addDaysKey(dateKey: string, days: number) {
  const date = parseDateKey(dateKey);
  date.setDate(date.getDate() + days);
  return toDateKey(date);
}

function getPresetRange(
  preset: Exclude<PeriodPreset, "custom">,
  todayKey: string,
  accountingStartDate: string | null
) {
  const today = parseDateKey(todayKey);
  if (preset === "last_month") {
    const prevMonthFirst = new Date(
      today.getFullYear(),
      today.getMonth() - 1,
      1
    );
    const prevMonthLast = new Date(today.getFullYear(), today.getMonth(), 0);
    return {
      startKey: addDaysKey(toDateKey(prevMonthFirst), -1),
      endKey: toDateKey(prevMonthLast),
    };
  }
  if (preset === "current_month") {
    const firstOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    return {
      startKey: addDaysKey(toDateKey(firstOfMonth), -1),
      endKey: todayKey,
    };
  }
  if (preset === "ytd") {
    return {
      startKey: `${today.getFullYear() - 1}-12-31`,
      endKey: todayKey,
    };
  }
  return {
    startKey:
      accountingStartDate ||
      `${today.getFullYear() - 5}-01-01`,
    endKey: todayKey,
  };
}

function MetricCard({
  label,
  mobileLabel,
  valueRubCents,
  signed,
  background,
  className,
}: {
  label: string;
  mobileLabel?: string;
  valueRubCents: number;
  signed?: boolean;
  background: string;
  className?: string;
}) {
  const valueText = signed
    ? formatSignedRubCents(valueRubCents, formatAmount)
    : formatAmount(valueRubCents);
  return (
    <div
      className={cn(
        "flex w-full min-w-0 flex-row items-center justify-between gap-3 rounded-[12px] px-4 py-3 sm:px-5 sm:py-4",
        className
      )}
      style={{ background }}
    >
      <span
        className="min-w-0 flex-1 truncate text-sm font-medium leading-5 sm:hidden"
        style={{ color: "rgba(255,255,255,0.78)" }}
      >
        {mobileLabel ?? label}
      </span>
      <span
        className="hidden min-w-0 flex-1 truncate text-base font-medium leading-5 sm:block"
        style={{ color: "rgba(255,255,255,0.78)" }}
      >
        {label}
      </span>
      <span className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <span
          className="whitespace-nowrap text-lg font-semibold leading-6 tabular-nums sm:text-2xl sm:leading-8"
          style={{ color: "rgba(255,255,255,0.95)" }}
        >
          {valueText}
        </span>
        <CurrencyChip code="RUB" className="shrink-0" />
      </span>
    </div>
  );
}

function CapitalChangeFactorsSkeleton() {
  return (
    <div className="flex min-w-0 flex-col gap-4 md:gap-5" aria-hidden>
      <Skeleton className="h-11 w-full rounded-lg md:hidden" />
      <Skeleton className="h-[56px] w-full rounded-[12px] sm:h-[68px]" />
      <div className="min-w-0 overflow-hidden rounded-[12px]">
        <Skeleton className="h-[56px] w-full rounded-none sm:h-[68px]" />
        <Skeleton className="h-[400px] w-full rounded-none" />
      </div>
      <Skeleton className="h-[56px] w-full rounded-[12px] sm:h-[68px]" />
      <div className="flex flex-col gap-2.5">
        <Skeleton className="h-[78px] w-full rounded-[10px]" />
        <Skeleton className="h-[78px] w-full rounded-[10px]" />
        <Skeleton className="h-[78px] w-full rounded-[10px]" />
      </div>
    </div>
  );
}

export default function CapitalChangeFactorsPage() {
  const { data: session } = useSession();
  const { openFilters } = useSidebar();
  const { accountingStartDate } = useAccountingStart();
  const searchParams = useSearchParams();
  const todayKey = todayDateKey();
  const dateFromParam = searchParams.get("date_from") ?? "";
  const dateToParam = searchParams.get("date_to") ?? "";
  const hasCustomPeriodParam =
    /^\d{4}-\d{2}-\d{2}$/.test(dateFromParam) &&
    /^\d{4}-\d{2}-\d{2}$/.test(dateToParam);

  const [preset, setPreset] = useState<PeriodPreset>(() =>
    hasCustomPeriodParam ? "custom" : "last_month"
  );
  const [customStart, setCustomStart] = useState(() =>
    hasCustomPeriodParam ? dateFromParam : ""
  );
  const [customEnd, setCustomEnd] = useState(() =>
    hasCustomPeriodParam ? dateToParam : ""
  );
  const [periodSheetOpen, setPeriodSheetOpen] = useState(false);
  const [assetFilterOverlayOpen, setAssetFilterOverlayOpen] = useState(false);
  const [selectedItemIds, setSelectedItemIds] = useState<Set<number>>(
    () => new Set()
  );

  const [reportState, setReportState] = useState<{
    key: string;
    data: CapitalChangeFactorsOut | null;
    error: string | null;
  } | null>(null);
  const [meta, setMeta] = useState<{
    items: ItemOut[];
    counterparties: CounterpartyOut[];
  }>({ items: [], counterparties: [] });
  const [expandedFactorKey, setExpandedFactorKey] = useState<
    string | null | undefined
  >(undefined);

  const presetRange = useMemo(
    () => getPresetRange(preset === "custom" ? "last_month" : preset, todayKey, accountingStartDate),
    [preset, todayKey, accountingStartDate]
  );
  const startKey =
    preset === "custom"
      ? customStart || presetRange.startKey
      : presetRange.startKey;
  const endKey =
    preset === "custom"
      ? customEnd || presetRange.endKey
      : presetRange.endKey;
  const selectedItemIdsList = useMemo(
    () => Array.from(selectedItemIds).sort((a, b) => a - b),
    [selectedItemIds]
  );
  const queryKey = `${startKey}|${endKey}|${selectedItemIdsList.join(",")}`;

  const loadReport = useCallback(async () => {
    try {
      const data = await fetchCapitalChangeFactors(
        startKey,
        endKey,
        selectedItemIdsList
      );
      setReportState({ key: queryKey, data, error: null });
      setExpandedFactorKey(undefined);
    } catch (e: unknown) {
      setReportState({
        key: queryKey,
        data: null,
        error:
          e instanceof Error && e.message
            ? e.message
            : "Не удалось загрузить факторы изменения капитала.",
      });
    }
  }, [startKey, endKey, selectedItemIdsList, queryKey]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    fetchCapitalChangeFactors(startKey, endKey, selectedItemIdsList)
      .then((data) => {
        if (!active) return;
        setReportState({ key: queryKey, data, error: null });
        setExpandedFactorKey(undefined);
      })
      .catch((e: unknown) => {
        if (!active) return;
        setReportState({
          key: queryKey,
          data: null,
          error:
            e instanceof Error && e.message
              ? e.message
              : "Не удалось загрузить факторы изменения капитала.",
        });
      });
    return () => {
      active = false;
    };
  }, [session, startKey, endKey, selectedItemIdsList, queryKey]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    Promise.all([
      fetchItems({ includeClosed: true, includeArchived: true }).catch(
        () => [] as ItemOut[]
      ),
      fetchCounterparties().catch(() => [] as CounterpartyOut[]),
    ]).then(([items, counterparties]) => {
      if (!active) return;
      setMeta({ items, counterparties });
    });
    return () => {
      active = false;
    };
  }, [session]);

  usePullToRefresh(async () => {
    if (!session) return;
    await loadReport();
  });

  const currentState = reportState?.key === queryKey ? reportState : null;
  const report = currentState?.data ?? null;
  const error = currentState?.error ?? null;
  const loading = Boolean(session) && !currentState;

  const itemsById = useMemo(
    () => new Map(meta.items.map((item) => [item.id, item])),
    [meta.items]
  );
  const counterpartiesById = useMemo(
    () => new Map(meta.counterparties.map((item) => [item.id, item])),
    [meta.counterparties]
  );
  const activeMetaItems = useMemo(
    () => meta.items.filter(isItemActive),
    [meta.items]
  );
  const {
    items: sortedFilterItems,
    getCount: getFilterItemCount,
  } = useSortedItemsByTransactionCount(activeMetaItems, Boolean(session));

  const resetPeriod = useCallback(() => {
    setPreset("last_month");
    setCustomStart("");
    setCustomEnd("");
  }, []);

  const resetAllFilters = useCallback(() => {
    setPreset("last_month");
    setCustomStart("");
    setCustomEnd("");
    setSelectedItemIds(new Set());
  }, []);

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

  const periodChanged = preset !== "last_month";
  const accountsChanged = selectedItemIds.size > 0;
  const hasAnyFilter = periodChanged || accountsChanged;

  const quickFilterBar = (
    <SimpleMobileFilterBar
      filtersActive={hasAnyFilter}
      onOpenFilters={openFilters}
    >
      <QuickFilterChip
        label={accountsChanged ? `Активы · ${selectedItemIds.size}` : "Активы"}
        active={accountsChanged}
        showChevron
        onClick={() => setAssetFilterOverlayOpen(true)}
        ariaLabel="Фильтр по активам и обязательствам"
        icon={
          <ReportFilterChipIcon src="/images/navigation/assets.png" />
        }
      />
      <ReportPeriodChip
        startKey={startKey}
        endKey={endKey}
        label={formatReportPeriodChipLabel(startKey, endKey)}
        active={periodChanged}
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
        showReset={periodChanged}
        onReset={resetPeriod}
      >
        <div className="flex flex-wrap gap-2">
          {PRESET_OPTIONS.map((option) => (
            <QuickFilterChip
              key={option.value}
              label={option.label}
              active={preset === option.value}
              onClick={() => setPreset(option.value)}
              iconSrc="/images/assistant-prompts/scheduled.png"
            />
          ))}
          <ReportPeriodChip
            startKey={startKey}
            endKey={endKey}
            label={
              preset === "custom"
                ? formatReportPeriodChipLabel(startKey, endKey)
                : "Выбрать даты"
            }
            active={preset === "custom"}
            onClick={() => setPeriodSheetOpen(true)}
            icon={
              <ReportFilterChipIcon src="/images/assistant-prompts/scheduled.png" />
            }
          />
        </div>
        <p
          className="mt-2 text-sm leading-5"
          style={{ color: PLACEHOLDER_COLOR_DARK }}
        >
          Капитал сравнивается на выбранные даты; вклады факторов учитывают
          операции между ними.
        </p>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Активы и обязательства"
        iconSrc="/images/navigation/assets.png"
        showReset={accountsChanged}
        onReset={() => setSelectedItemIds(new Set())}
      >
        <PopularFilterChips
          options={sortedFilterItems}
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
          }}
          otherLabel="Другие активы и обязательства"
          otherIconSrc="/images/navigation/assets.png"
          searchPlaceholder="Активы и обязательства"
          emptyMessage="Нет активов и обязательств"
          noResultsMessage="Ничего не найдено"
          renderChipIcon={(item) => (
            <AssetItemIcon
              item={item}
              counterparty={resolveCounterpartyForItem(
                item,
                counterpartiesById
              )}
              apiBase={API_BASE}
              size={16}
              fallbackIconColor={ACTIVE_TEXT_DARK}
            />
          )}
          renderSearchOption={(item) => (
            <MobileAssetSearchOption
              item={item}
              counterparty={resolveCounterpartyForItem(
                item,
                counterpartiesById
              )}
              getBalanceCents={getDisplayBalanceCents}
              apiBase={API_BASE}
            />
          )}
        />
      </FilterSectionTitle>
    </>
  );

  const isEmpty = Boolean(
    report &&
      (!report.has_data ||
        (report.opening_rub_cents === 0 &&
          report.closing_rub_cents === 0 &&
          report.factors.every((factor) => factor.amount_rub_cents === 0)))
  );
  const periodBeforeAccountingStart = Boolean(
    accountingStartDate && endKey < accountingStartDate
  );
  const emptyDescription = periodBeforeAccountingStart
    ? `Выбранный период раньше начала учёта (${formatReportDateRu(
        accountingStartDate ?? ""
      )}). Выберите другой период.`
    : accountsChanged
      ? startKey === endKey
        ? `На ${formatReportDateRu(
            startKey
          )} нет данных по выбранным активам и обязательствам. Измените фильтр или период.`
        : `На ${formatReportDateRu(
            startKey
          )} и ${formatReportDateRu(
            endKey
          )} нет данных по выбранным активам и обязательствам. Измените фильтр или период.`
      : startKey === endKey
        ? `На ${formatReportDateRu(
            startKey
          )} нет данных о капитале. Выберите другой период или добавьте активы и операции.`
        : `На ${formatReportDateRu(
            startKey
          )} и ${formatReportDateRu(
            endKey
          )} нет данных о капитале. Выберите другой период или добавьте активы и операции.`;
  const unvaluedCount = report
    ? new Set(report.unvalued_items.map((item) => item.id)).size
    : 0;
  const unexplainedFactor = report?.factors.find(
    (factor) => factor.key === "unexplained"
  );
  const unexplainedAmount = unexplainedFactor?.amount_rub_cents ?? 0;
  const visibleFactors = report ? getVisibleFactorCards(report) : [];
  const showFactors = Boolean(report && visibleFactors.length > 0);
  const effectiveExpandedFactorKey =
    expandedFactorKey === undefined
      ? visibleFactors[0]?.key ?? null
      : expandedFactorKey;

  return (
    <>
      <ReportPage
        report="capital-change-factors"
        title="Факторы изменения капитала"
        description="Каскадная диаграмма: что изменило чистый капитал между двумя датами и за счёт каких объектов и операций"
        filterBar={quickFilterBar}
      >
        {loading ? <CapitalChangeFactorsSkeleton /> : null}

        {!loading && error ? (
          <ReportPanel>
            <ReportEmptyState
              report="capital-change-factors"
              title="Не удалось построить отчёт"
              description={error}
            />
          </ReportPanel>
        ) : null}

        {!loading && !error && report && isEmpty ? (
          <ReportPanel>
            <ReportEmptyState
              report="capital-change-factors"
              title="Нет данных за выбранный период"
              description={emptyDescription}
              action={
                hasAnyFilter ? (
                  <ReportGhostButton
                    onClick={resetAllFilters}
                    className="px-3 text-white/85"
                  >
                    Сбросить фильтры
                  </ReportGhostButton>
                ) : undefined
              }
            />
          </ReportPanel>
        ) : null}

        {!loading && !error && report && !isEmpty ? (
          <div className="flex min-w-0 flex-col gap-4 md:gap-5">
            {unvaluedCount > 0 ? (
              <div
                className="flex items-start gap-2 rounded-[10px] px-4 py-3 text-sm leading-5"
                style={{
                  backgroundColor: "rgba(255,141,40,0.12)",
                  color: ORANGE,
                }}
              >
                <span>
                  Не удалось оценить {unvaluedCount} объектов на выбранные
                  даты — они не вошли в расчёт.
                </span>
              </div>
            ) : null}

            <MetricCard
              label={`Капитал на ${formatReportDateRu(startKey)}`}
              mobileLabel={`На ${formatFilterDateChipValue(startKey)}`}
              valueRubCents={report.opening_rub_cents}
              background={ASSET_SECTION_GRADIENT}
            />

            <div className="min-w-0 overflow-hidden rounded-[12px]">
              <MetricCard
                label="Изменение за период"
                valueRubCents={report.change_rub_cents}
                signed
                background={
                  report.change_rub_cents > 0
                    ? INCOME_SECTION_GRADIENT
                    : report.change_rub_cents < 0
                      ? LIABILITY_SECTION_GRADIENT
                      : SIDEBAR_SELECTED_GRADIENT
                }
                className="rounded-none"
              />
              <ReportPanel padded className="rounded-none">
                <CapitalChangeWaterfallChart
                  report={report}
                  activeFactorKey={effectiveExpandedFactorKey}
                  onSelectFactor={setExpandedFactorKey}
                />
              </ReportPanel>
            </div>

            <MetricCard
              label={`Капитал на ${formatReportDateRu(endKey)}`}
              mobileLabel={`На ${formatFilterDateChipValue(endKey)}`}
              valueRubCents={report.closing_rub_cents}
              background={SIDEBAR_SELECTED_GRADIENT}
            />

            {unexplainedAmount !== 0 ? (
              <div
                className="flex items-start gap-2 rounded-[10px] px-4 py-3 text-sm leading-5"
                style={{
                  backgroundColor: "rgba(255,141,40,0.12)",
                  color: ORANGE,
                }}
              >
                <span>
                  Необъяснённая разница:{" "}
                  <span className="font-semibold tabular-nums">
                    {formatSignedRubCents(unexplainedAmount, formatAmount)} ₽
                  </span>
                  . Данных недостаточно, чтобы разложить её по факторам —
                  подробности ниже.
                </span>
              </div>
            ) : null}

            {showFactors ? (
              <>
                <div className="flex min-w-0 items-center gap-2 px-0.5">
                  <h2
                    className="text-xl font-semibold leading-6 sm:text-2xl"
                    style={{ color: ACTIVE_TEXT_DARK }}
                  >
                    Факторы и детализация
                  </h2>
                </div>

                <CapitalChangeFactorsDetails
                  report={report}
                  expandedFactorKey={effectiveExpandedFactorKey}
                  onToggleFactor={setExpandedFactorKey}
                  apiBase={API_BASE}
                  itemsById={itemsById}
                  counterpartiesById={counterpartiesById}
                  dateFromKey={report.date_from}
                  dateToKey={report.date_to}
                />
              </>
            ) : null}
          </div>
        ) : null}
      </ReportPage>

      <ReportFilterPortal active={hasAnyFilter} onReset={resetAllFilters}>
        {settingsForm}
      </ReportFilterPortal>

      <PeriodRangeSheet
        open={periodSheetOpen}
        onOpenChange={setPeriodSheetOpen}
        startKey={startKey}
        endKey={endKey}
        onApply={(range) => {
          if (!range.startKey) return;
          setCustomStart(range.startKey);
          setCustomEnd(range.endKey || range.startKey);
          setPreset("custom");
        }}
        title="Период"
        selectionMode="range"
      />

      <MobileFilterSearchOverlay
        open={assetFilterOverlayOpen}
        onOpenChange={setAssetFilterOverlayOpen}
        options={sortedFilterItems}
        getOptionLabel={(item) => item.name}
        getOptionKey={(item) => item.id}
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
        }}
        searchPlaceholder="Активы и обязательства"
        emptyMessage="Нет активов и обязательств"
        noResultsMessage="Ничего не найдено"
        renderOption={(item) => (
          <>
            <AssetItemIcon
              item={item}
              counterparty={resolveCounterpartyForItem(
                item,
                counterpartiesById
              )}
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
        )}
      />
    </>
  );
}
