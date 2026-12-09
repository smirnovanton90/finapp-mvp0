"use client";

import { useMemo, useState, type ReactNode } from "react";
import Image from "next/image";
import {
  DIRECTION_CHIP_ACTIVE_COLORS,
  MobileFilterChips,
} from "@/components/mobile-filter-chips";
import { QuickFilterChip } from "@/components/quick-filter-chip";
import { PopularFilterChips } from "@/components/popular-filter-chips";
import { PeriodRangeSheet } from "@/components/period-range-sheet";
import { AssetItemIcon } from "@/components/asset-item-icon";
import { CategoryIconImage } from "@/components/category-icon-image";
import { CounterpartyIconImage } from "@/components/counterparty-icon-image";
import { buildCategoryPaths } from "@/components/category-selector";
import { AuthInput } from "@/components/ui/auth-input";
import { Switch } from "@/components/ui/switch";
import { ACCENT, ACTIVE_TEXT_DARK, SIDEBAR_TEXT_INACTIVE } from "@/lib/colors";
import { addDays, parseDateKey, toDateKey } from "@/lib/asset-item-form-constants";
import { todayDateKey } from "@/lib/timezone";
import { formatRubInput, normalizeRubOnBlur } from "@/lib/format-rub";
import { buildCounterpartyDisplayName } from "@/lib/counterparty-utils";
import {
  buildCategoryLookup,
  makeCategoryPathKey,
  type CategoryNode,
} from "@/lib/categories";
import type {
  CounterpartyIndustryOut,
  CounterpartyOut,
  ItemOut,
  TransactionChainOut,
  TransactionOut,
} from "@/lib/api";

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
  if (!dateFrom && !dateTo) return "Выбрать даты";
  const fmt = (iso: string) => {
    const [, m, d] = iso.split("-");
    return `${d}.${m}`;
  };
  if (dateFrom && dateTo) {
    if (dateFrom === dateTo) return fmt(dateFrom);
    return `${fmt(dateFrom)}–${fmt(dateTo)}`;
  }
  if (dateFrom) return `с ${fmt(dateFrom)}`;
  return `до ${fmt(dateTo)}`;
}

function countFromMap(
  map: Map<number, number> | Record<number, number> | undefined,
  id: number
) {
  if (!map) return 0;
  if (map instanceof Map) return map.get(id) ?? 0;
  return map[id] ?? 0;
}

function Section({
  title,
  onReset,
  showReset,
  children,
}: {
  title: string;
  onReset?: () => void;
  showReset?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[17px] font-semibold leading-5 text-white">{title}</h3>
        {showReset && onReset ? (
          <button
            type="button"
            onClick={onReset}
            className="text-sm font-medium active:opacity-80"
            style={{ color: ACCENT }}
          >
            Сбросить
          </button>
        ) : null}
      </div>
      {children}
    </section>
  );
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

type ChainFilterOption = {
  id: number;
  name: string;
  count: number;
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
  chains: TransactionChainOut[];
  chainIdFilter: number | null;
  setChainIdFilter: (id: number | null) => void;
  setChainPresetFilter: (
    preset: "total" | "realized" | "overdue" | "upcoming" | "deleted" | null
  ) => void;
  chainMissing: boolean;
  setChainMissing: (value: boolean) => void;
  chainFilterResetKey: number;
  setChainFilterResetKey: (value: number | ((prev: number) => number)) => void;
  chainTxCounts?: Map<number, number>;
  selectableCounterparties: CounterpartyOut[];
  selectedCounterpartyIds: Set<number>;
  setSelectedCounterpartyIds: (next: Set<number>) => void;
  counterpartyMissing: boolean;
  setCounterpartyMissing: (value: boolean) => void;
  resetCounterpartyFilters: () => void;
  industries: CounterpartyIndustryOut[];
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

  const chainOptions = useMemo(() => {
    const list: ChainFilterOption[] = [];
    props.chains.forEach((chain) => {
      if (chain.deleted_at) return;
      const count = props.chainTxCounts?.get(chain.id) ?? 0;
      if (count <= 0 && props.chainIdFilter !== chain.id) return;
      list.push({
        id: chain.id,
        name: chain.name.trim() || `Цепочка #${chain.id}`,
        count,
      });
    });
    return list.sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.name.localeCompare(b.name, "ru", { sensitivity: "base" });
    });
  }, [props.chains, props.chainTxCounts, props.chainIdFilter]);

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
    <span className="flex min-h-12 w-full items-center gap-3 px-1 py-2">
      {renderItemChipIcon(item)}
      <span className="min-w-0 flex-1 break-words text-base" style={{ color: ACTIVE_TEXT_DARK }}>
        {item.name}
      </span>
    </span>
  );

  return (
    <div className="space-y-7 pb-4">
      <Section
        title="Период"
        showReset={Boolean(props.dateFrom || props.dateTo)}
        onReset={() => applyPeriod("", "")}
      >
        <div className="flex flex-wrap gap-2">
          <QuickFilterChip
            label="Неделя"
            active={periodValue === "week"}
            onClick={() => applyPeriod(weekRange.startKey, weekRange.endKey)}
          />
          <QuickFilterChip
            label="Месяц"
            active={periodValue === "month"}
            onClick={() => applyPeriod(monthRange.startKey, monthRange.endKey)}
          />
          <QuickFilterChip
            label={formatRangeChipLabel(props.dateFrom, props.dateTo)}
            active={periodValue === "custom"}
            showChevron
            onClick={() => setCalendarOpen(true)}
          />
        </div>
      </Section>

      <Section
        title="Вид транзакции"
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
            },
            {
              value: "EXPENSE",
              label: "Расход",
              activeColor: DIRECTION_CHIP_ACTIVE_COLORS.EXPENSE,
            },
            {
              value: "TRANSFER",
              label: "Перевод",
              activeColor: DIRECTION_CHIP_ACTIVE_COLORS.TRANSFER,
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
      </Section>

      <Section
        title="Сумма"
        showReset={Boolean(props.amountFrom || props.amountTo)}
        onReset={() => {
          props.setAmountFrom("");
          props.setAmountTo("");
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <div className="min-w-0 flex-1 basis-0">
            <AuthInput
              type="text"
              inputMode="decimal"
              placeholder="От"
              value={props.amountFrom}
              onChange={(e) => props.setAmountFrom(formatRubInput(e.target.value))}
              onBlur={() => props.setAmountFrom((prev) => normalizeRubOnBlur(prev))}
            />
          </div>
          <span className="shrink-0" style={{ color: SIDEBAR_TEXT_INACTIVE }}>
            —
          </span>
          <div className="min-w-0 flex-1 basis-0">
            <AuthInput
              type="text"
              inputMode="decimal"
              placeholder="До"
              value={props.amountTo}
              onChange={(e) => props.setAmountTo(formatRubInput(e.target.value))}
              onBlur={() => props.setAmountTo((prev) => normalizeRubOnBlur(prev))}
            />
          </div>
        </div>
      </Section>

      <Section
        title="Валюта"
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
          />
        )}
      </Section>

      <Section
        title="Счёт"
        showReset={props.selectedItemIds.size > 0}
        onReset={props.resetItemFilters}
      >
        <PopularFilterChips
          options={props.itemsForSelector}
          getOptionKey={(item) => item.id}
          getOptionLabel={(item) => item.name}
          getOptionCount={(item) => countFromMap(props.itemTxCounts, item.id)}
          selectedKeys={props.selectedItemIds}
          onToggleKey={(key) =>
            props.setSelectedItemIds(toggleIdInSet(props.selectedItemIds, Number(key)))
          }
          otherLabel="Другие счета"
          searchPlaceholder="Счёт"
          emptyMessage="Нет активов или обязательств"
          renderChipIcon={renderItemChipIcon}
          renderSearchOption={renderItemSearchOption}
        />
      </Section>

      <Section
        title="Связанные активы"
        showReset={props.selectedRelatedItemIds.size > 0}
        onReset={() => props.setSelectedRelatedItemIds(new Set())}
      >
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
          searchPlaceholder="Связанные активы"
          emptyMessage="Нет связанных активов"
          renderChipIcon={renderItemChipIcon}
          renderSearchOption={renderItemSearchOption}
        />
      </Section>

      <Section
        title="Куда переводится"
        showReset={props.selectedTransferDestinationItemIds.size > 0}
        onReset={() => props.setSelectedTransferDestinationItemIds(new Set())}
      >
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
          searchPlaceholder="Куда переводится"
          emptyMessage="Нет счетов назначения"
          renderChipIcon={renderItemChipIcon}
          renderSearchOption={renderItemSearchOption}
        />
      </Section>

      <Section
        title="Категории"
        showReset={props.selectedCategoryFilterKeys.size > 0}
        onReset={props.resetCategoryFilters}
      >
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
            <span className="flex min-h-12 w-full items-center gap-3 px-1 py-2">
              {opt.id != null ? (
                <CategoryIconImage
                  categoryId={opt.id}
                  categoryLookup={categoryLookup}
                  apiBase={props.apiBase}
                  size={32}
                  fallbackIconColor={ACTIVE_TEXT_DARK}
                />
              ) : null}
              <span className="min-w-0 flex-1 break-words text-base" style={{ color: ACTIVE_TEXT_DARK }}>
                {opt.label}
              </span>
            </span>
          )}
        />
      </Section>

      <Section
        title="Цепочка транзакций"
        showReset={props.chainIdFilter != null || props.chainMissing}
        onReset={() => {
          props.setChainIdFilter(null);
          props.setChainPresetFilter(null);
          props.setChainMissing(false);
          props.setChainFilterResetKey((k) => k + 1);
        }}
      >
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <QuickFilterChip
              label="Без цепочки"
              active={props.chainMissing}
              onClick={() => {
                const next = !props.chainMissing;
                props.setChainMissing(next);
                if (next) {
                  props.setChainIdFilter(null);
                  props.setChainPresetFilter(null);
                }
              }}
            />
          </div>
          <PopularFilterChips
            options={chainOptions}
            getOptionKey={(opt) => opt.id}
            getOptionLabel={(opt) => opt.name}
            getOptionCount={(opt) => opt.count}
            selectedKeys={
              props.chainIdFilter != null ? new Set([props.chainIdFilter]) : new Set()
            }
            onToggleKey={(key) => {
              const id = Number(key);
              if (props.chainIdFilter === id) {
                props.setChainIdFilter(null);
                props.setChainPresetFilter(null);
              } else {
                props.setChainIdFilter(id);
                props.setChainPresetFilter("total");
                props.setChainMissing(false);
              }
            }}
            otherLabel="Другие цепочки"
            searchPlaceholder="Цепочка транзакций"
            emptyMessage="Нет цепочек транзакций"
          />
        </div>
      </Section>

      <Section
        title="Контрагенты"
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
            />
          </div>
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
              <span className="flex min-h-12 w-full items-center gap-3 px-1 py-2">
                <CounterpartyIconImage
                  counterparty={cp}
                  apiBase={props.apiBase}
                  size={32}
                  fallbackIconColor={ACTIVE_TEXT_DARK}
                />
                <span className="min-w-0 flex-1 break-words text-base" style={{ color: ACTIVE_TEXT_DARK }}>
                  {buildCounterpartyDisplayName(cp)}
                </span>
              </span>
            )}
          />
        </div>
      </Section>

      <Section
        title="Комментарий"
        showReset={Boolean(props.commentFilter)}
        onReset={() => props.setCommentFilter("")}
      >
        <AuthInput
          type="text"
          placeholder="Введите текст"
          value={props.commentFilter}
          onChange={(e) => props.setCommentFilter(e.target.value)}
        />
      </Section>

      <Section
        title="Статус подтверждения"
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
      </Section>

      <Section
        title="Тип транзакции"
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
      </Section>

      <Section
        title="Статус"
        showReset={!props.showActive || props.showDeleted}
        onReset={() => {
          props.setShowActive(true);
          props.setShowDeleted(false);
        }}
      >
        <MobileFilterChips
          multiple
          options={[
            { value: "active", label: "Активный" },
            { value: "deleted", label: "Удалено" },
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
      </Section>

      <div className="flex items-center justify-between gap-4 pb-2">
        <span className="text-[17px] font-semibold text-white">Контрольные точки</span>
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
