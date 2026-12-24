"use client";

import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import {
  DIRECTION_CHIP_ACTIVE_COLORS,
  MobileFilterChips,
} from "@/components/mobile-filter-chips";
import { FILTER_CHIP_ICON_SRC, QuickFilterChip } from "@/components/quick-filter-chip";
import { PopularFilterChips } from "@/components/popular-filter-chips";
import { PeriodRangeSheet } from "@/components/period-range-sheet";
import { AssetItemIcon } from "@/components/asset-item-icon";
import { CategoryIconImage } from "@/components/category-icon-image";
import { CounterpartyIconImage } from "@/components/counterparty-icon-image";
import { MobileAssetSearchOption } from "@/components/mobile-search-option-card";
import { PlanVisualIcon } from "@/components/plan-card";
import { buildCategoryPaths } from "@/components/category-selector";
import { FilterSectionTitle } from "@/components/filter-section-title";
import { MobileSearchField } from "@/components/mobile-search-field";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { ACTIVE_TEXT_DARK, SIDEBAR_TEXT_INACTIVE } from "@/lib/colors";
import { addDays, parseDateKey, toDateKey } from "@/lib/asset-item-form-constants";
import { todayDateKey } from "@/lib/timezone";
import { formatFilterDateChipLabel } from "@/lib/date-chip-label";
import { formatRubInput, normalizeRubOnBlur } from "@/lib/format-rub";
import { buildCounterpartyDisplayName } from "@/lib/counterparty-utils";
import {
  buildCategoryLookup,
  makeCategoryPathKey,
  type CategoryNode,
} from "@/lib/categories";
import type {
  CounterpartyOut,
  ItemOut,
  PlanOut,
  TransactionOut,
} from "@/lib/api";
import type { PlannedDueFilter } from "@/lib/planned-due";
import { CreatorFilterSection } from "@/components/creator-filter-section";

function getWeekRangeKeys(todayKey: string) {
  const end = parseDateKey(todayKey);
  const start = addDays(end, -6);
  return { startKey: toDateKey(start), endKey: todayKey };
}

function getMonthRangeKeys(todayKey: string) {
  const today = parseDateKey(todayKey);
  const start = new Date(today.getFullYear(), today.getMonth(), 1);
  const end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
  return { startKey: toDateKey(start), endKey: toDateKey(end) };
}

function formatRangeChipLabel(dateFrom: string, dateTo: string): string {
  return formatFilterDateChipLabel(dateFrom, dateTo);
}

function countFromMap(
  map: Map<number, number> | Record<number, number> | undefined,
  id: number
) {
  if (!map) return 0;
  if (map instanceof Map) return map.get(id) ?? 0;
  return map[id] ?? 0;
}

const FACET_SKELETON_WIDTHS = [96, 132, 78, 154, 108, 88, 140, 74];
const FACET_SKELETON_FALLBACK_HEIGHT = 84;

export type FilterFacetLoading = {
  items: boolean;
  related: boolean;
  transfer: boolean;
  categories: boolean;
  plans: boolean;
  counterparties: boolean;
};

/** Держит высоту блока чипов и показывает скелетоны, пока раздел пересчитывается. */
function FacetChipSlot({ loading, children }: { loading: boolean; children: ReactNode }) {
  const contentRef = useRef<HTMLDivElement>(null);
  const heightRef = useRef(0);

  useLayoutEffect(() => {
    if (loading) return;
    const next = contentRef.current?.offsetHeight ?? 0;
    if (next > 0) heightRef.current = next;
  }, [loading, children]);

  if (loading) {
    const height = heightRef.current || FACET_SKELETON_FALLBACK_HEIGHT;
    return (
      <div
        className="flex flex-wrap content-start gap-2 overflow-hidden"
        style={{ height }}
        aria-busy="true"
        aria-live="polite"
        aria-label="Обновление фильтра"
      >
        {FACET_SKELETON_WIDTHS.map((width, index) => (
          <div key={index} className="h-9 shrink-0" style={{ width }}>
            <Skeleton className="h-full w-full" />
          </div>
        ))}
      </div>
    );
  }

  return <div ref={contentRef}>{children}</div>;
}

type CategoryFilterOption = {
  key: string;
  id: number | null;
  l1: string;
  l2: string;
  l3: string;
  /** Полный путь для поиска. */
  label: string;
  /** Только последний уровень — для чипов. */
  leafLabel: string;
  count: number;
};

type PlanFilterOption = {
  id: number;
  name: string;
  count: number;
  plan: PlanOut;
};

export type TransactionsMobileFiltersFormProps = {
  displayTimezone: string;
  selectedDirections: Set<TransactionOut["direction"]>;
  setSelectedDirections: (next: Set<TransactionOut["direction"]>) => void;
  amountFrom: string;
  setAmountFrom: (value: string | ((prev: string) => string)) => void;
  amountTo: string;
  setAmountTo: (value: string | ((prev: string) => string)) => void;
  dateFrom: string;
  dateTo: string;
  setDateFrom: (value: string) => void;
  setDateTo: (value: string) => void;
  currencyOptions: string[];
  selectedCurrencyCodes: Set<string>;
  toggleCurrencySelection: (code: string) => void;
  setSelectedCurrencyCodes: (next: Set<string>) => void;
  itemsForSelector: ItemOut[];
  selectedItemIds: Set<number>;
  setSelectedItemIds: (next: Set<number>) => void;
  itemFilterResetKey: number;
  resetItemFilters: () => void;
  selectedRelatedItemIds: Set<number>;
  setSelectedRelatedItemIds: (next: Set<number>) => void;
  selectedTransferDestinationItemIds: Set<number>;
  setSelectedTransferDestinationItemIds: (next: Set<number>) => void;
  getItemTypeLabel: (item: ItemOut) => string;
  resolveItemEffectiveKind: (item: ItemOut) => "ASSET" | "LIABILITY";
  getCounterpartyForItemId: (id: number | null | undefined) => CounterpartyOut | null;
  apiBase: string;
  itemBankLogoUrl: (id: number | null | undefined) => string | null;
  itemBankName: (id: number | null | undefined) => string;
  getItemDisplayBalanceCents: (item: ItemOut) => number;
  itemTxCounts: Map<number, number> | Record<number, number>;
  /** Сколько раз актив указан как связанный (related_item_id). */
  relatedItemTxCounts?: Map<number, number> | Record<number, number>;
  /** Сколько раз счёт указан второй стороной перевода (counterparty_item_id). */
  transferDestinationTxCounts?: Map<number, number> | Record<number, number>;
  categoryNodes: CategoryNode[];
  selectedCategoryFilterKeys: Set<string>;
  toggleCategoryFilterSelection: (path: { l1: string; l2: string; l3: string }) => void;
  resetCategoryFilters: () => void;
  categoryTxCounts?: Map<string, number>;
  plans: PlanOut[];
  selectedPlanIds: Set<number>;
  setSelectedPlanIds: (next: Set<number>) => void;
  setPlanPresetFilter: (
    preset: "total" | "realized" | "overdue" | "upcoming" | "deleted" | null
  ) => void;
  planMissing: boolean;
  setPlanMissing: (value: boolean) => void;
  /** Фильтр связи план↔факт: missing | present | null (все). */
  realizeLinkFilter: "missing" | "present" | null;
  setRealizeLinkFilter: (value: "missing" | "present" | null) => void;
  /** Просрочено / не просрочено. Без setter раздел не показывается. */
  dueFilter?: PlannedDueFilter | null;
  setDueFilter?: (value: PlannedDueFilter | null) => void;
  planFilterResetKey: number;
  setPlanFilterResetKey: (value: number | ((prev: number) => number)) => void;
  planTxCounts?: Map<number, number>;
  selectableCounterparties: CounterpartyOut[];
  selectedCounterpartyIds: Set<number>;
  setSelectedCounterpartyIds: (next: Set<number>) => void;
  counterpartyMissing: boolean;
  setCounterpartyMissing: (value: boolean) => void;
  resetCounterpartyFilters: () => void;
  counterpartyTxCounts: Map<number, number> | Record<number, number>;
  commentFilter: string;
  setCommentFilter: (value: string) => void;
  showConfirmed: boolean;
  setShowConfirmed: (value: boolean) => void;
  showUnconfirmed: boolean;
  setShowUnconfirmed: (value: boolean) => void;
  showActual: boolean;
  setShowActual: (value: boolean) => void;
  showPlanned: boolean;
  setShowPlanned: (value: boolean) => void;
  showPlannedRealized: boolean;
  setShowPlannedRealized: (value: boolean) => void;
  showPlannedUnrealized: boolean;
  setShowPlannedUnrealized: (value: boolean) => void;
  defaultShowActual: boolean;
  defaultShowPlannedRealized: boolean;
  defaultShowPlannedUnrealized: boolean;
  showActive: boolean;
  setShowActive: (value: boolean) => void;
  showDeleted: boolean;
  setShowDeleted: (value: boolean) => void;
  showCheckpoints: boolean;
  setShowCheckpoints: (value: boolean) => void;
  normalizeCategoryValue: (value: string) => string;
  /** Какие разделы сейчас пересчитываются и должны показать скелетон. */
  facetLoading: FilterFacetLoading;
  creatorFilter?: Set<string>;
  setCreatorFilter?: (next: Set<string>) => void;
};

function toggleIdInSet(prev: Set<number>, id: number) {
  const next = new Set(prev);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export function TransactionsMobileFiltersForm(props: TransactionsMobileFiltersFormProps) {
  const todayKey = todayDateKey(props.displayTimezone);
  const weekRange = useMemo(() => getWeekRangeKeys(todayKey), [todayKey]);
  const monthRange = useMemo(() => getMonthRangeKeys(todayKey), [todayKey]);
  const [calendarOpen, setCalendarOpen] = useState(false);

  const categoryLookup = useMemo(
    () => buildCategoryLookup(props.categoryNodes),
    [props.categoryNodes]
  );

  const accountOptions = useMemo(() => {
    return props.itemsForSelector.filter((item) => {
      const count = countFromMap(props.itemTxCounts, item.id);
      return count > 0 || props.selectedItemIds.has(item.id);
    });
  }, [props.itemsForSelector, props.itemTxCounts, props.selectedItemIds]);

  const categoryOptions = useMemo(() => {
    const list = buildCategoryPaths(props.categoryNodes).map((path) => {
      const key = makeCategoryPathKey(
        props.normalizeCategoryValue(path.l1),
        props.normalizeCategoryValue(path.l2),
        props.normalizeCategoryValue(path.l3)
      );
      const leafLabel = path.l3 || path.l2 || path.l1 || path.label;
      return {
        key,
        id: path.categoryId,
        l1: path.l1,
        l2: path.l2,
        l3: path.l3,
        label: path.label,
        leafLabel,
        count: props.categoryTxCounts?.get(key) ?? 0,
      } satisfies CategoryFilterOption;
    });
    // Только категории с транзакциями (+ уже выбранные), по убыванию количества.
    return list
      .filter(
        (opt) =>
          opt.count > 0 || props.selectedCategoryFilterKeys.has(opt.key)
      )
      .sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        return a.leafLabel.localeCompare(b.leafLabel, "ru", {
          sensitivity: "base",
        });
      });
  }, [
    props.categoryNodes,
    props.normalizeCategoryValue,
    props.categoryTxCounts,
    props.selectedCategoryFilterKeys,
  ]);

  const planOptions = useMemo(() => {
    const list: PlanFilterOption[] = [];
    props.plans.forEach((plan) => {
      if (plan.deleted_at) return;
      const count = props.planTxCounts?.get(plan.id) ?? 0;
      if (count <= 0 && !props.selectedPlanIds.has(plan.id)) return;
      list.push({
        id: plan.id,
        name: plan.name.trim() || `План #${plan.id}`,
        count,
        plan,
      });
    });
    return list.sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.name.localeCompare(b.name, "ru", { sensitivity: "base" });
    });
  }, [props.plans, props.planTxCounts, props.selectedPlanIds]);

  const counterpartyOptions = useMemo(() => {
    return props.selectableCounterparties
      .filter((cp) => {
        const count = countFromMap(props.counterpartyTxCounts, cp.id);
        return count > 0 || props.selectedCounterpartyIds.has(cp.id);
      })
      .sort((a, b) => {
        const countA = countFromMap(props.counterpartyTxCounts, a.id);
        const countB = countFromMap(props.counterpartyTxCounts, b.id);
        if (countB !== countA) return countB - countA;
        return buildCounterpartyDisplayName(a).localeCompare(
          buildCounterpartyDisplayName(b),
          "ru",
          { sensitivity: "base" }
        );
      });
  }, [
    props.selectableCounterparties,
    props.counterpartyTxCounts,
    props.selectedCounterpartyIds,
  ]);

  const relatedItemOptions = useMemo(() => {
    const counts = props.relatedItemTxCounts;
    return props.itemsForSelector
      .filter((item) => {
        const count = countFromMap(counts, item.id);
        return count > 0 || props.selectedRelatedItemIds.has(item.id);
      })
      .sort((a, b) => {
        const countA = countFromMap(counts, a.id);
        const countB = countFromMap(counts, b.id);
        if (countB !== countA) return countB - countA;
        return a.name.localeCompare(b.name, "ru", { sensitivity: "base" });
      });
  }, [
    props.itemsForSelector,
    props.relatedItemTxCounts,
    props.selectedRelatedItemIds,
  ]);

  const transferDestinationOptions = useMemo(() => {
    const counts = props.transferDestinationTxCounts;
    return props.itemsForSelector
      .filter((item) => {
        const count = countFromMap(counts, item.id);
        return count > 0 || props.selectedTransferDestinationItemIds.has(item.id);
      })
      .sort((a, b) => {
        const countA = countFromMap(counts, a.id);
        const countB = countFromMap(counts, b.id);
        if (countB !== countA) return countB - countA;
        return a.name.localeCompare(b.name, "ru", { sensitivity: "base" });
      });
  }, [
    props.itemsForSelector,
    props.transferDestinationTxCounts,
    props.selectedTransferDestinationItemIds,
  ]);

  const periodValue =
    props.dateFrom === weekRange.startKey && props.dateTo === weekRange.endKey
      ? "week"
      : props.dateFrom === monthRange.startKey && props.dateTo === monthRange.endKey
        ? "month"
        : props.dateFrom || props.dateTo
          ? "custom"
          : "";

  const applyPeriod = (from: string, to: string) => {
    props.setDateFrom(from);
    props.setDateTo(to);
  };

  const renderItemChipIcon = (item: ItemOut) => (
    <AssetItemIcon
      item={item}
      counterparty={props.getCounterpartyForItemId(item.id)}
      apiBase={props.apiBase}
      size={16}
      fallbackIconColor={ACTIVE_TEXT_DARK}
    />
  );

  const renderItemSearchOption = (item: ItemOut) => (
    <MobileAssetSearchOption
      item={item}
      counterparty={props.getCounterpartyForItemId(item.id)}
      apiBase={props.apiBase}
    />
  );

  return (
    <div className="space-y-7 pb-4">
      <FilterSectionTitle
        title="Период"
        iconSrc="/images/assistant-prompts/scheduled.png"
        showReset={Boolean(props.dateFrom || props.dateTo)}
        onReset={() => applyPeriod("", "")}
      >
        <div className="flex flex-wrap gap-2">
          <QuickFilterChip
            label="Неделя"
            active={periodValue === "week"}
            onClick={() => applyPeriod(weekRange.startKey, weekRange.endKey)}
            iconSrc={FILTER_CHIP_ICON_SRC.period}
          />
          <QuickFilterChip
            label="Месяц"
            active={periodValue === "month"}
            onClick={() => applyPeriod(monthRange.startKey, monthRange.endKey)}
            iconSrc={FILTER_CHIP_ICON_SRC.period}
          />
          <QuickFilterChip
            label={formatRangeChipLabel(props.dateFrom, props.dateTo)}
            active={periodValue === "custom"}
            showChevron
            onClick={() => setCalendarOpen(true)}
            iconSrc={FILTER_CHIP_ICON_SRC.period}
          />
        </div>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Вид транзакции"
        iconSrc="/images/dashboard-widgets/cashflow.png"
        showReset={props.selectedDirections.size > 0}
        onReset={() => props.setSelectedDirections(new Set())}
      >
        <MobileFilterChips
          multiple
          options={[
            {
              value: "INCOME",
              label: "Доход",
              activeColor: DIRECTION_CHIP_ACTIVE_COLORS.INCOME,
              iconSrc: FILTER_CHIP_ICON_SRC.income,
            },
            {
              value: "EXPENSE",
              label: "Расход",
              activeColor: DIRECTION_CHIP_ACTIVE_COLORS.EXPENSE,
              iconSrc: FILTER_CHIP_ICON_SRC.expense,
            },
            {
              value: "TRANSFER",
              label: "Перевод",
              activeColor: DIRECTION_CHIP_ACTIVE_COLORS.TRANSFER,
              iconSrc: FILTER_CHIP_ICON_SRC.transfer,
            },
          ]}
          value={props.selectedDirections}
          onChange={(next) =>
            props.setSelectedDirections(
              next instanceof Set
                ? (next as Set<TransactionOut["direction"]>)
                : new Set(next as TransactionOut["direction"][])
            )
          }
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Сумма"
        iconSrc="/images/assets/deposit.png"
        showReset={Boolean(props.amountFrom || props.amountTo)}
        onReset={() => {
          props.setAmountFrom("");
          props.setAmountTo("");
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <div className="min-w-0 flex-1 basis-0">
            <MobileSearchField
              value={props.amountFrom}
              onChange={(next) => props.setAmountFrom(formatRubInput(next))}
              onBlur={() => props.setAmountFrom((prev) => normalizeRubOnBlur(prev))}
              placeholder="От"
              aria-label="Сумма от"
              inputMode="decimal"
              showSearchIcon={false}
              noTapScale
            />
          </div>
          <span className="shrink-0" style={{ color: SIDEBAR_TEXT_INACTIVE }}>
            —
          </span>
          <div className="min-w-0 flex-1 basis-0">
            <MobileSearchField
              value={props.amountTo}
              onChange={(next) => props.setAmountTo(formatRubInput(next))}
              onBlur={() => props.setAmountTo((prev) => normalizeRubOnBlur(prev))}
              placeholder="До"
              aria-label="Сумма до"
              inputMode="decimal"
              showSearchIcon={false}
              noTapScale
            />
          </div>
        </div>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Валюта"
        iconSrc="/images/assets/precious_metals.png"
        showReset={props.selectedCurrencyCodes.size > 0}
        onReset={() => props.setSelectedCurrencyCodes(new Set())}
      >
        {props.currencyOptions.length === 0 ? (
          <p className="text-sm" style={{ color: SIDEBAR_TEXT_INACTIVE }}>
            Нет валют.
          </p>
        ) : (
          <MobileFilterChips
            multiple
            options={props.currencyOptions.map((code) => ({ value: code, label: code }))}
            value={props.selectedCurrencyCodes}
            onChange={(next) =>
              props.setSelectedCurrencyCodes(
                next instanceof Set ? next : new Set(next as string[])
              )
            }
            defaultIconSrc={FILTER_CHIP_ICON_SRC.currency}
          />
        )}
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Актив / пассив"
        iconSrc="/images/dashboard-widgets/net-worth.png"
        showReset={props.selectedItemIds.size > 0}
        onReset={props.resetItemFilters}
      >
        <FacetChipSlot loading={props.facetLoading.items}>
          <PopularFilterChips
            options={accountOptions}
            getOptionKey={(item) => item.id}
            getOptionLabel={(item) => item.name}
            getOptionCount={(item) => countFromMap(props.itemTxCounts, item.id)}
            selectedKeys={props.selectedItemIds}
            onToggleKey={(key) =>
              props.setSelectedItemIds(toggleIdInSet(props.selectedItemIds, Number(key)))
            }
            otherLabel="Другие"
            otherIconSrc={FILTER_CHIP_ICON_SRC.netWorth}
            searchPlaceholder="Актив / пассив"
            emptyMessage="Нет активов или обязательств"
            renderChipIcon={renderItemChipIcon}
            renderSearchOption={renderItemSearchOption}
          />
        </FacetChipSlot>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Связанные активы"
        iconSrc="/images/navigation/assets.png"
        showReset={props.selectedRelatedItemIds.size > 0}
        onReset={() => props.setSelectedRelatedItemIds(new Set())}
      >
        <FacetChipSlot loading={props.facetLoading.related}>
        <PopularFilterChips
          options={relatedItemOptions}
          getOptionKey={(item) => item.id}
          getOptionLabel={(item) => item.name}
          getOptionCount={(item) => countFromMap(props.relatedItemTxCounts, item.id)}
          selectedKeys={props.selectedRelatedItemIds}
          onToggleKey={(key) =>
            props.setSelectedRelatedItemIds(
              toggleIdInSet(props.selectedRelatedItemIds, Number(key))
            )
          }
          otherLabel="Другие активы"
          otherIconSrc={FILTER_CHIP_ICON_SRC.assets}
          searchPlaceholder="Связанные активы"
          emptyMessage="Нет связанных активов"
          renderChipIcon={renderItemChipIcon}
          renderSearchOption={renderItemSearchOption}
        />
        </FacetChipSlot>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Куда переводится"
        iconSrc="/images/assets/transfer-arrow.png"
        showReset={props.selectedTransferDestinationItemIds.size > 0}
        onReset={() => props.setSelectedTransferDestinationItemIds(new Set())}
      >
        <FacetChipSlot loading={props.facetLoading.transfer}>
        <PopularFilterChips
          options={transferDestinationOptions}
          getOptionKey={(item) => item.id}
          getOptionLabel={(item) => item.name}
          getOptionCount={(item) =>
            countFromMap(props.transferDestinationTxCounts, item.id)
          }
          selectedKeys={props.selectedTransferDestinationItemIds}
          onToggleKey={(key) =>
            props.setSelectedTransferDestinationItemIds(
              toggleIdInSet(props.selectedTransferDestinationItemIds, Number(key))
            )
          }
          otherLabel="Другие счета"
          otherIconSrc={FILTER_CHIP_ICON_SRC.transfer}
          searchPlaceholder="Куда переводится"
          emptyMessage="Нет счетов назначения"
          renderChipIcon={renderItemChipIcon}
          renderSearchOption={renderItemSearchOption}
        />
        </FacetChipSlot>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Категории"
        iconSrc="/images/navigation/categories.png"
        showReset={props.selectedCategoryFilterKeys.size > 0}
        onReset={props.resetCategoryFilters}
      >
        <FacetChipSlot loading={props.facetLoading.categories}>
        <PopularFilterChips
          options={categoryOptions}
          getOptionKey={(opt) => opt.key}
          getOptionLabel={(opt) => opt.label}
          getChipLabel={(opt) => opt.leafLabel}
          getOptionCount={(opt) => opt.count}
          selectedKeys={props.selectedCategoryFilterKeys}
          onToggleKey={(key) => {
            const option = categoryOptions.find((opt) => opt.key === key);
            if (!option) return;
            props.toggleCategoryFilterSelection({
              l1: option.l1,
              l2: option.l2,
              l3: option.l3,
            });
          }}
          otherLabel="Другие категории"
          otherIconSrc={FILTER_CHIP_ICON_SRC.categories}
          searchPlaceholder="Категория"
          emptyMessage="Нет категорий"
          renderChipIcon={(opt) =>
            opt.id != null ? (
              <CategoryIconImage
                categoryId={opt.id}
                categoryLookup={categoryLookup}
                apiBase={props.apiBase}
                size={16}
                fallbackIconColor={ACTIVE_TEXT_DARK}
              />
            ) : null
          }
          renderSearchOption={(opt) => (
            <>
              {opt.id != null ? (
                <CategoryIconImage
                  categoryId={opt.id}
                  categoryLookup={categoryLookup}
                  apiBase={props.apiBase}
                  size={32}
                  fallbackIconColor={ACTIVE_TEXT_DARK}
                />
              ) : null}
              <span className="min-w-0 flex-1 break-words text-base">{opt.label}</span>
            </>
          )}
        />
        </FacetChipSlot>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Планы платежей"
        iconSrc="/images/transaction-type/planned.png"
        showReset={props.selectedPlanIds.size > 0 || props.planMissing}
        onReset={() => {
          props.setSelectedPlanIds(new Set());
          props.setPlanPresetFilter(null);
          props.setPlanMissing(false);
          props.setPlanFilterResetKey((k) => k + 1);
        }}
      >
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <QuickFilterChip
              label="Без плана"
              active={props.planMissing}
              onClick={() => {
                const next = !props.planMissing;
                props.setPlanMissing(next);
                if (next) {
                  props.setSelectedPlanIds(new Set());
                  props.setPlanPresetFilter(null);
                }
              }}
              iconSrc={FILTER_CHIP_ICON_SRC.planned}
            />
          </div>
          <FacetChipSlot loading={props.facetLoading.plans}>
          <PopularFilterChips
            options={planOptions}
            getOptionKey={(opt) => opt.id}
            getOptionLabel={(opt) => opt.name}
            getOptionCount={(opt) => opt.count}
            selectedKeys={props.selectedPlanIds}
            onToggleKey={(key) => {
              const id = Number(key);
              const next = toggleIdInSet(props.selectedPlanIds, id);
              props.setSelectedPlanIds(next);
              if (next.size > 0) {
                props.setPlanPresetFilter("total");
                props.setPlanMissing(false);
              } else {
                props.setPlanPresetFilter(null);
              }
            }}
            otherLabel="Другие планы"
            otherIconSrc={FILTER_CHIP_ICON_SRC.planned}
            searchPlaceholder="Поиск плана"
            emptyMessage="Нет планов"
            renderChipIcon={(opt) => (
              <PlanVisualIcon plan={opt.plan} size={16} className="size-4 shrink-0" />
            )}
            renderSearchOption={(opt) => (
              <>
                <PlanVisualIcon plan={opt.plan} size={32} className="size-8 shrink-0" />
                <span className="min-w-0 flex-1 break-words text-base">{opt.name}</span>
              </>
            )}
          />
          </FacetChipSlot>
        </div>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Контрагенты"
        iconSrc="/images/navigation/contacts.png"
        showReset={props.selectedCounterpartyIds.size > 0 || props.counterpartyMissing}
        onReset={props.resetCounterpartyFilters}
      >
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <QuickFilterChip
              label="Без контрагента"
              active={props.counterpartyMissing}
              onClick={() => {
                const next = !props.counterpartyMissing;
                props.setCounterpartyMissing(next);
                if (next) props.setSelectedCounterpartyIds(new Set());
              }}
              iconSrc={FILTER_CHIP_ICON_SRC.contacts}
            />
          </div>
          <FacetChipSlot loading={props.facetLoading.counterparties}>
          <PopularFilterChips
            options={counterpartyOptions}
            getOptionKey={(cp) => cp.id}
            getOptionLabel={(cp) => buildCounterpartyDisplayName(cp)}
            getOptionCount={(cp) => countFromMap(props.counterpartyTxCounts, cp.id)}
            selectedKeys={props.selectedCounterpartyIds}
            onToggleKey={(key) => {
              props.setCounterpartyMissing(false);
              props.setSelectedCounterpartyIds(
                toggleIdInSet(props.selectedCounterpartyIds, Number(key))
              );
            }}
            otherLabel="Другие контрагенты"
            otherIconSrc={FILTER_CHIP_ICON_SRC.contacts}
            searchPlaceholder="Контрагент"
            emptyMessage="Нет контрагентов"
            renderChipIcon={(cp) => (
              <CounterpartyIconImage
                counterparty={cp}
                apiBase={props.apiBase}
                size={16}
                fallbackIconColor={ACTIVE_TEXT_DARK}
              />
            )}
            renderSearchOption={(cp) => (
              <>
                <CounterpartyIconImage
                  counterparty={cp}
                  apiBase={props.apiBase}
                  size={32}
                  fallbackIconColor={ACTIVE_TEXT_DARK}
                />
                <span className="min-w-0 flex-1 break-words text-base">
                  {buildCounterpartyDisplayName(cp)}
                </span>
              </>
            )}
          />
          </FacetChipSlot>
        </div>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Комментарий"
        iconSrc="/images/ui/comment.png"
        showReset={Boolean(props.commentFilter)}
        onReset={() => props.setCommentFilter("")}
      >
        <MobileSearchField
          value={props.commentFilter}
          onChange={props.setCommentFilter}
          placeholder="Введите текст"
          aria-label="Комментарий"
          showSearchIcon={false}
          noTapScale
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Статус подтверждения"
        iconSrc="/images/transaction-status/confirmed.png"
        showReset={!(props.showConfirmed && props.showUnconfirmed)}
        onReset={() => {
          props.setShowConfirmed(true);
          props.setShowUnconfirmed(true);
        }}
      >
        <MobileFilterChips
          multiple
          options={[
            {
              value: "confirmed",
              label: "Подтверждённые",
              icon: (
                <Image
                  src="/images/transaction-status/confirmed.png"
                  width={16}
                  height={16}
                  alt=""
                  unoptimized
                />
              ),
            },
            {
              value: "unconfirmed",
              label: "Неподтверждённые",
              icon: (
                <Image
                  src="/images/transaction-status/unconfirmed.png"
                  width={16}
                  height={16}
                  alt=""
                  unoptimized
                />
              ),
            },
          ]}
          value={[
            ...(props.showConfirmed ? ["confirmed"] : []),
            ...(props.showUnconfirmed ? ["unconfirmed"] : []),
          ]}
          onChange={(next) => {
            const values = Array.isArray(next) ? next : [];
            props.setShowConfirmed(values.includes("confirmed"));
            props.setShowUnconfirmed(values.includes("unconfirmed"));
          }}
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Тип транзакции"
        iconSrc="/images/transaction-type/actual.png"
        showReset={
          props.showActual !== props.defaultShowActual ||
          props.showPlanned !==
            (props.defaultShowPlannedRealized || props.defaultShowPlannedUnrealized)
        }
        onReset={() => {
          props.setShowActual(props.defaultShowActual);
          props.setShowPlannedRealized(props.defaultShowPlannedRealized);
          props.setShowPlannedUnrealized(props.defaultShowPlannedUnrealized);
          props.setShowPlanned(
            props.defaultShowPlannedRealized || props.defaultShowPlannedUnrealized
          );
        }}
      >
        <MobileFilterChips
          multiple
          options={[
            {
              value: "actual",
              label: "Фактическая",
              icon: (
                <Image
                  src="/images/transaction-type/actual.png"
                  width={16}
                  height={16}
                  alt=""
                  unoptimized
                />
              ),
            },
            {
              value: "planned",
              label: "Плановая",
              icon: (
                <Image
                  src="/images/transaction-type/planned.png"
                  width={16}
                  height={16}
                  alt=""
                  unoptimized
                />
              ),
            },
          ]}
          value={[
            ...(props.showActual ? ["actual"] : []),
            ...(props.showPlanned ? ["planned"] : []),
          ]}
          onChange={(next) => {
            const values = Array.isArray(next) ? next : [];
            const actual = values.includes("actual");
            const planned = values.includes("planned");
            props.setShowActual(actual);
            props.setShowPlanned(planned);
            props.setShowPlannedRealized(planned);
            props.setShowPlannedUnrealized(planned);
          }}
        />
      </FilterSectionTitle>

      {props.setDueFilter ? (
        <FilterSectionTitle
          title="Срок платежа"
          iconSrc="/images/transaction-type/planned.png"
          showReset={props.dueFilter != null}
          onReset={() => props.setDueFilter?.(null)}
        >
          <div className="flex flex-wrap gap-2">
            <QuickFilterChip
              label="Просрочено"
              active={props.dueFilter === "overdue"}
              onClick={() =>
                props.setDueFilter?.(props.dueFilter === "overdue" ? null : "overdue")
              }
              iconSrc={FILTER_CHIP_ICON_SRC.statusPending}
            />
            <QuickFilterChip
              label="Не просрочено"
              active={props.dueFilter === "not_overdue"}
              onClick={() =>
                props.setDueFilter?.(
                  props.dueFilter === "not_overdue" ? null : "not_overdue"
                )
              }
              iconSrc={FILTER_CHIP_ICON_SRC.actual}
            />
          </div>
        </FilterSectionTitle>
      ) : null}

      <FilterSectionTitle
        title="Связь план и факт"
        iconSrc="/images/transaction-type/planned.png"
        showReset={props.realizeLinkFilter != null}
        onReset={() => props.setRealizeLinkFilter(null)}
      >
        <div className="flex flex-wrap gap-2">
          <QuickFilterChip
            label="Без связи"
            active={props.realizeLinkFilter === "missing"}
            onClick={() =>
              props.setRealizeLinkFilter(
                props.realizeLinkFilter === "missing" ? null : "missing"
              )
            }
            iconSrc={FILTER_CHIP_ICON_SRC.planned}
          />
          <QuickFilterChip
            label="Есть связь"
            active={props.realizeLinkFilter === "present"}
            onClick={() =>
              props.setRealizeLinkFilter(
                props.realizeLinkFilter === "present" ? null : "present"
              )
            }
            iconSrc={FILTER_CHIP_ICON_SRC.actual}
          />
        </div>
      </FilterSectionTitle>

      {props.creatorFilter && props.setCreatorFilter ? (
        <CreatorFilterSection
          value={props.creatorFilter}
          onChange={props.setCreatorFilter}
        />
      ) : null}

      <FilterSectionTitle
        title="Статус"
        iconSrc="/images/ui/delete.png"
        showReset={!props.showActive || props.showDeleted}
        onReset={() => {
          props.setShowActive(true);
          props.setShowDeleted(false);
        }}
      >
        <MobileFilterChips
          multiple
          options={[
            { value: "active", label: "Активный", iconSrc: FILTER_CHIP_ICON_SRC.statusActive },
            { value: "deleted", label: "Удалено", iconSrc: FILTER_CHIP_ICON_SRC.deleted },
          ]}
          value={[
            ...(props.showActive ? ["active"] : []),
            ...(props.showDeleted ? ["deleted"] : []),
          ]}
          onChange={(next) => {
            const values = Array.isArray(next) ? next : [];
            props.setShowActive(values.includes("active"));
            props.setShowDeleted(values.includes("deleted"));
          }}
        />
      </FilterSectionTitle>

      <div className="flex items-center justify-between gap-4 pb-2">
        <span className="flex min-w-0 items-center gap-2 text-[17px] font-semibold leading-5 text-white">
          <Image
            src="/images/dashboard-widgets/goals.png"
            alt=""
            width={24}
            height={24}
            unoptimized
            className="size-6 shrink-0 object-contain"
          />
          Контрольные точки
        </span>
        <Switch
          checked={props.showCheckpoints}
          onCheckedChange={props.setShowCheckpoints}
          aria-label="Показывать контрольные точки"
        />
      </div>

      <PeriodRangeSheet
        open={calendarOpen}
        onOpenChange={setCalendarOpen}
        startKey={props.dateFrom || monthRange.startKey}
        endKey={props.dateTo || monthRange.endKey}
        allowClear
        elevated
        onClear={() => applyPeriod("", "")}
        onApply={(range) => applyPeriod(range.startKey, range.endKey)}
      />
    </div>
  );
}
