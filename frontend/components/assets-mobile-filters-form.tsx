"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import {
  DIRECTION_CHIP_ACTIVE_COLORS,
  MobileFilterChips,
} from "@/components/mobile-filter-chips";
import { FILTER_CHIP_ICON_SRC, QuickFilterChip } from "@/components/quick-filter-chip";
import { PopularFilterChips } from "@/components/popular-filter-chips";
import { PeriodRangeSheet } from "@/components/period-range-sheet";
import { FilterSectionTitle } from "@/components/filter-section-title";
import { CounterpartyIconImage } from "@/components/counterparty-icon-image";
import { useDisplayTimezone } from "@/components/timezone-context";
import { MobileSearchField } from "@/components/mobile-search-field";
import {
  ACTIVE_TEXT_DARK,
  GREEN,
  RED,
  SIDEBAR_TEXT_INACTIVE,
} from "@/lib/colors";
import { addDays, parseDateKey, toDateKey } from "@/lib/asset-item-form-constants";
import { todayDateKey } from "@/lib/timezone";
import { formatFilterDateChipLabel } from "@/lib/date-chip-label";
import { formatRubInput, normalizeRubOnBlur } from "@/lib/format-rub";
import { buildCounterpartyDisplayName } from "@/lib/counterparty-utils";
import { ITEM_TYPE_LABELS } from "@/lib/item-types";
import { assetIconPath } from "@/lib/image-paths";
import type { CounterpartyOut } from "@/lib/api";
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
  map: Map<string | number, number> | Record<string | number, number> | undefined,
  key: string | number
) {
  if (!map) return 0;
  if (map instanceof Map) return map.get(key) ?? 0;
  return map[key] ?? 0;
}

function toggleIdInSet(set: Set<number>, id: number): Set<number> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

function toggleStringInSet(set: Set<string>, value: string): Set<string> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

export type AssetsMobileFiltersFormProps = {
  filterType: Set<string>;
  setFilterType: (next: Set<string>) => void;
  filterStatus: Set<string>;
  setFilterStatus: (next: Set<string>) => void;
  filterName: string;
  setFilterName: (next: string) => void;
  filterAmountFrom: string;
  setFilterAmountFrom: (next: string | ((prev: string) => string)) => void;
  filterAmountTo: string;
  setFilterAmountTo: (next: string | ((prev: string) => string)) => void;
  filterDateFrom: string;
  filterDateTo: string;
  setFilterDateFrom: (next: string) => void;
  setFilterDateTo: (next: string) => void;
  filterTypeCodes: Set<string>;
  setFilterTypeCodes: (next: Set<string>) => void;
  availableTypeCodes: string[];
  typeCodeCounts?: Map<string, number> | Record<string, number>;
  filterCurrencyCodes: Set<string>;
  setFilterCurrencyCodes: (next: Set<string>) => void;
  currencyOptions: string[];
  currencyCounts?: Map<string, number> | Record<string, number>;
  counterparties: CounterpartyOut[];
  selectedCounterpartyIds: Set<number>;
  setSelectedCounterpartyIds: (next: Set<number>) => void;
  counterpartyCounts?: Map<number, number> | Record<number, number>;
  apiBase: string;
  creatorFilter: Set<string>;
  setCreatorFilter: (next: Set<string>) => void;
};

export function AssetsMobileFiltersForm(props: AssetsMobileFiltersFormProps) {
  const { timezone: displayTimezone } = useDisplayTimezone();
  const [calendarOpen, setCalendarOpen] = useState(false);
  const todayKey = todayDateKey(displayTimezone);
  const weekRange = useMemo(() => getWeekRangeKeys(todayKey), [todayKey]);
  const monthRange = useMemo(() => getMonthRangeKeys(todayKey), [todayKey]);

  const periodValue = useMemo(() => {
    if (!props.filterDateFrom && !props.filterDateTo) return null;
    if (
      props.filterDateFrom === weekRange.startKey &&
      props.filterDateTo === weekRange.endKey
    ) {
      return "week";
    }
    if (
      props.filterDateFrom === monthRange.startKey &&
      props.filterDateTo === monthRange.endKey
    ) {
      return "month";
    }
    return "custom";
  }, [props.filterDateFrom, props.filterDateTo, weekRange, monthRange]);

  const applyPeriod = (from: string, to: string) => {
    props.setFilterDateFrom(from);
    props.setFilterDateTo(to);
  };

  const statusIsDefault =
    props.filterStatus.size === 1 && props.filterStatus.has("active");

  const typeCodeOptions = useMemo(() => {
    return props.availableTypeCodes
      .filter((code) => {
        const count = countFromMap(props.typeCodeCounts, code);
        return count > 0 || props.filterTypeCodes.has(code);
      })
      .sort((a, b) => {
        const diff =
          countFromMap(props.typeCodeCounts, b) - countFromMap(props.typeCodeCounts, a);
        if (diff !== 0) return diff;
        const labelA = ITEM_TYPE_LABELS[a] || a;
        const labelB = ITEM_TYPE_LABELS[b] || b;
        return labelA.localeCompare(labelB, "ru", { sensitivity: "base" });
      });
  }, [props.availableTypeCodes, props.typeCodeCounts, props.filterTypeCodes]);

  const currencyChipOptions = useMemo(() => {
    return props.currencyOptions
      .filter((code) => {
        const count = countFromMap(props.currencyCounts, code);
        return count > 0 || props.filterCurrencyCodes.has(code);
      })
      .map((code) => ({ value: code, label: code }));
  }, [props.currencyOptions, props.currencyCounts, props.filterCurrencyCodes]);

  const counterpartyOptions = useMemo(() => {
    return props.counterparties
      .filter((cp) => {
        const count = countFromMap(props.counterpartyCounts, cp.id);
        return count > 0 || props.selectedCounterpartyIds.has(cp.id);
      })
      .sort((a, b) => {
        const diff =
          countFromMap(props.counterpartyCounts, b.id) -
          countFromMap(props.counterpartyCounts, a.id);
        if (diff !== 0) return diff;
        return buildCounterpartyDisplayName(a).localeCompare(
          buildCounterpartyDisplayName(b),
          "ru",
          { sensitivity: "base" }
        );
      });
  }, [props.counterparties, props.counterpartyCounts, props.selectedCounterpartyIds]);

  return (
    <div className="space-y-7 pb-4">
      <FilterSectionTitle
        title="Тип"
        iconSrc="/images/dashboard-widgets/net-worth.png"
        showReset={props.filterType.size > 0}
        onReset={() => props.setFilterType(new Set())}
      >
        <MobileFilterChips
          multiple
          options={[
            {
              value: "ASSET",
              label: "Актив",
              activeColor: DIRECTION_CHIP_ACTIVE_COLORS.INCOME,
              iconSrc: FILTER_CHIP_ICON_SRC.income,
            },
            {
              value: "LIABILITY",
              label: "Обязательство",
              activeColor: DIRECTION_CHIP_ACTIVE_COLORS.EXPENSE,
              iconSrc: FILTER_CHIP_ICON_SRC.expense,
            },
          ]}
          value={props.filterType}
          onChange={(next) =>
            props.setFilterType(
              next instanceof Set ? next : new Set(next as string[])
            )
          }
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Вид"
        iconSrc="/images/navigation/assets.png"
        showReset={props.filterTypeCodes.size > 0}
        onReset={() => props.setFilterTypeCodes(new Set())}
      >
        <PopularFilterChips
          options={typeCodeOptions}
          getOptionKey={(code) => code}
          getOptionLabel={(code) => ITEM_TYPE_LABELS[code] || code}
          getOptionCount={(code) => countFromMap(props.typeCodeCounts, code)}
          selectedKeys={props.filterTypeCodes}
          onToggleKey={(key) =>
            props.setFilterTypeCodes(toggleStringInSet(props.filterTypeCodes, String(key)))
          }
          otherLabel="Другие виды"
          otherIconSrc={FILTER_CHIP_ICON_SRC.assets}
          searchPlaceholder="Вид актива / обязательства"
          emptyMessage="Нет видов"
          renderChipIcon={(code) => {
            const src = assetIconPath(code, "png");
            if (!src) return null;
            return (
              <Image
                src={src}
                alt=""
                width={16}
                height={16}
                unoptimized
                className="size-4 shrink-0 object-contain"
              />
            );
          }}
          renderSearchOption={(code) => {
            const src = assetIconPath(code, "png");
            return (
              <>
                {src ? (
                  <Image
                    src={src}
                    alt=""
                    width={32}
                    height={32}
                    unoptimized
                    className="size-8 shrink-0 object-contain"
                  />
                ) : null}
                <span className="min-w-0 flex-1 break-words text-base">
                  {ITEM_TYPE_LABELS[code] || code}
                </span>
              </>
            );
          }}
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Статус"
        iconSrc="/images/transaction-status/confirmed.png"
        showReset={!statusIsDefault}
        onReset={() => props.setFilterStatus(new Set(["active"]))}
      >
        <MobileFilterChips
          multiple
          options={[
            {
              value: "active",
              label: "Активный",
              activeColor: GREEN,
              icon: (
                <Image
                  src="/images/transaction-status/confirmed.png"
                  alt=""
                  width={16}
                  height={16}
                  unoptimized
                  className="size-4 shrink-0 object-contain"
                />
              ),
            },
            {
              value: "closed",
              label: "Закрытый",
              icon: (
                <Image
                  src="/images/transaction-status/unconfirmed.png"
                  alt=""
                  width={16}
                  height={16}
                  unoptimized
                  className="size-4 shrink-0 object-contain"
                />
              ),
            },
            {
              value: "deleted",
              label: "Удалено",
              activeColor: RED,
              icon: (
                <Image
                  src="/images/ui/delete.png"
                  alt=""
                  width={16}
                  height={16}
                  unoptimized
                  className="size-4 shrink-0 object-contain"
                />
              ),
            },
          ]}
          value={props.filterStatus}
          onChange={(next) =>
            props.setFilterStatus(
              next instanceof Set ? next : new Set(next as string[])
            )
          }
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Название"
        iconSrc="/images/ui/search.png"
        showReset={Boolean(props.filterName)}
        onReset={() => props.setFilterName("")}
      >
        <MobileSearchField
          value={props.filterName}
          onChange={props.setFilterName}
          placeholder="Начните вводить название"
          aria-label="Название"
          showSearchIcon={false}
          noTapScale
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Сумма"
        iconSrc="/images/assets/deposit.png"
        showReset={Boolean(props.filterAmountFrom || props.filterAmountTo)}
        onReset={() => {
          props.setFilterAmountFrom("");
          props.setFilterAmountTo("");
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <div className="min-w-0 flex-1 basis-0">
            <MobileSearchField
              value={props.filterAmountFrom}
              onChange={(next) => props.setFilterAmountFrom(formatRubInput(next))}
              onBlur={() => props.setFilterAmountFrom((prev) => normalizeRubOnBlur(prev))}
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
              value={props.filterAmountTo}
              onChange={(next) => props.setFilterAmountTo(formatRubInput(next))}
              onBlur={() => props.setFilterAmountTo((prev) => normalizeRubOnBlur(prev))}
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
        title="Дата появления"
        iconSrc="/images/assistant-prompts/scheduled.png"
        showReset={Boolean(props.filterDateFrom || props.filterDateTo)}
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
            label={formatRangeChipLabel(props.filterDateFrom, props.filterDateTo)}
            active={periodValue === "custom"}
            showChevron
            onClick={() => setCalendarOpen(true)}
            iconSrc={FILTER_CHIP_ICON_SRC.period}
          />
        </div>
        <PeriodRangeSheet
          open={calendarOpen}
          onOpenChange={setCalendarOpen}
          startKey={props.filterDateFrom}
          endKey={props.filterDateTo}
          allowClear
          onClear={() => applyPeriod("", "")}
          onApply={(range) => applyPeriod(range.startKey, range.endKey)}
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Контрагент"
        iconSrc="/images/navigation/contacts.png"
        showReset={props.selectedCounterpartyIds.size > 0}
        onReset={() => props.setSelectedCounterpartyIds(new Set())}
      >
        <PopularFilterChips
          options={counterpartyOptions}
          getOptionKey={(cp) => cp.id}
          getOptionLabel={(cp) => buildCounterpartyDisplayName(cp)}
          getOptionCount={(cp) => countFromMap(props.counterpartyCounts, cp.id)}
          selectedKeys={props.selectedCounterpartyIds}
          onToggleKey={(key) =>
            props.setSelectedCounterpartyIds(
              toggleIdInSet(props.selectedCounterpartyIds, Number(key))
            )
          }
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
      </FilterSectionTitle>

      <CreatorFilterSection
        value={props.creatorFilter}
        onChange={props.setCreatorFilter}
      />

      <FilterSectionTitle
        title="Валюта"
        iconSrc="/images/assets/precious_metals.png"
        showReset={props.filterCurrencyCodes.size > 0}
        onReset={() => props.setFilterCurrencyCodes(new Set())}
      >
        {currencyChipOptions.length === 0 ? (
          <p className="text-sm" style={{ color: SIDEBAR_TEXT_INACTIVE }}>
            Нет валют.
          </p>
        ) : (
          <MobileFilterChips
            multiple
            options={currencyChipOptions}
            value={props.filterCurrencyCodes}
            onChange={(next) =>
              props.setFilterCurrencyCodes(
                next instanceof Set ? next : new Set(next as string[])
              )
            }
            defaultIconSrc={FILTER_CHIP_ICON_SRC.currency}
          />
        )}
      </FilterSectionTitle>
    </div>
  );
}
