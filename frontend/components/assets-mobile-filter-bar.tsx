"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import { flushSync } from "react-dom";
import { HorizontalScrollFade } from "@/components/horizontal-scroll-fade";
import { PeriodRangeSheet } from "@/components/period-range-sheet";
import { MobileFilterSearchOverlay } from "@/components/mobile-filter-search-overlay";
import { DIRECTION_CHIP_ACTIVE_COLORS } from "@/components/mobile-filter-chips";
import { FILTER_CHIP_ICON_SRC, QuickFilterChip } from "@/components/quick-filter-chip";
import { CounterpartyIconImage } from "@/components/counterparty-icon-image";
import { ACCENT2, ACCENT_FILL_LIGHT, ACTIVE_TEXT_DARK } from "@/lib/colors";
import { buildCounterpartyDisplayName } from "@/lib/counterparty-utils";
import { formatFilterDateChipLabel } from "@/lib/date-chip-label";
import { ITEM_TYPE_LABELS } from "@/lib/item-types";
import { assetIconPath, filterIconPath } from "@/lib/image-paths";
import type { CounterpartyOut } from "@/lib/api";

function formatDateChipLabel(dateFrom: string, dateTo: string): string {
  return formatFilterDateChipLabel(dateFrom, dateTo, { emptyLabel: "Дата" });
}

function countFromMap(
  counts: Map<string | number, number> | Record<string | number, number> | undefined,
  key: string | number
) {
  if (!counts) return 0;
  if (counts instanceof Map) return counts.get(key) ?? 0;
  return counts[key] ?? 0;
}

export function AssetsMobileFilterBar({
  filtersActive,
  filterType,
  onToggleType,
  filterDateFrom,
  filterDateTo,
  onChangeDates,
  typeActive,
  counterpartyActive,
  onOpenFilters,
  availableTypeCodes,
  selectedTypeCodes,
  onToggleTypeCode,
  typeCodeCounts,
  counterparties,
  selectedCounterpartyIds,
  onToggleCounterpartyId,
  counterpartyCounts,
  apiBase,
  creatorFilter,
  onToggleCreator,
}: {
  filtersActive: boolean;
  filterType: Set<string>;
  onToggleType: (kind: "ASSET" | "LIABILITY") => void;
  filterDateFrom: string;
  filterDateTo: string;
  onChangeDates: (from: string, to: string) => void;
  typeActive: boolean;
  counterpartyActive: boolean;
  onOpenFilters: () => void;
  availableTypeCodes: string[];
  selectedTypeCodes: Set<string>;
  onToggleTypeCode: (code: string) => void;
  typeCodeCounts?: Map<string, number> | Record<string, number>;
  counterparties: CounterpartyOut[];
  selectedCounterpartyIds: Set<number>;
  onToggleCounterpartyId: (id: number) => void;
  counterpartyCounts?: Map<number, number> | Record<number, number>;
  apiBase: string;
  creatorFilter: Set<string>;
  onToggleCreator: (value: "mine" | "finatik") => void;
}) {
  const [datesOpen, setDatesOpen] = useState(false);
  const [typeOpen, setTypeOpen] = useState(false);
  const [counterpartyOpen, setCounterpartyOpen] = useState(false);
  const datesActive = Boolean(filterDateFrom || filterDateTo);

  const typeOptions = useMemo(() => {
    return availableTypeCodes
      .filter((code) => {
        const count = countFromMap(typeCodeCounts, code);
        return count > 0 || selectedTypeCodes.has(code);
      })
      .sort((a, b) => {
        const diff =
          countFromMap(typeCodeCounts, b) - countFromMap(typeCodeCounts, a);
        if (diff !== 0) return diff;
        const labelA = ITEM_TYPE_LABELS[a] || a;
        const labelB = ITEM_TYPE_LABELS[b] || b;
        return labelA.localeCompare(labelB, "ru", { sensitivity: "base" });
      });
  }, [availableTypeCodes, typeCodeCounts, selectedTypeCodes]);

  const counterpartyOptions = useMemo(() => {
    return counterparties
      .filter((cp) => {
        const count = countFromMap(counterpartyCounts, cp.id);
        return count > 0 || selectedCounterpartyIds.has(cp.id);
      })
      .sort((a, b) => {
        const diff =
          countFromMap(counterpartyCounts, b.id) -
          countFromMap(counterpartyCounts, a.id);
        if (diff !== 0) return diff;
        return buildCounterpartyDisplayName(a).localeCompare(
          buildCounterpartyDisplayName(b),
          "ru",
          { sensitivity: "base" }
        );
      });
  }, [counterparties, counterpartyCounts, selectedCounterpartyIds]);

  const selectedTypeKeys = useMemo(
    () => new Set<string | number>(Array.from(selectedTypeCodes)),
    [selectedTypeCodes]
  );
  const selectedCounterpartyKeys = useMemo(
    () => new Set<string | number>(Array.from(selectedCounterpartyIds)),
    [selectedCounterpartyIds]
  );

  return (
    <>
      <div className="-mx-4 mb-1 mt-1 md:mx-0">
        <HorizontalScrollFade>
            <button
              type="button"
              onClick={onOpenFilters}
              aria-label="Все фильтры"
              aria-pressed={filtersActive}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-[9px] text-white/85 active:scale-95"
              style={{ backgroundColor: filtersActive ? ACCENT2 : ACCENT_FILL_LIGHT }}
            >
              <Image
                src={filterIconPath()}
                alt=""
                width={20}
                height={20}
                unoptimized
                className="size-5 object-contain"
                aria-hidden
              />
            </button>
            <QuickFilterChip
              label="Актив"
              active={filterType.has("ASSET")}
              activeColor={DIRECTION_CHIP_ACTIVE_COLORS.INCOME}
              onClick={() => onToggleType("ASSET")}
              iconSrc={FILTER_CHIP_ICON_SRC.income}
            />
            <QuickFilterChip
              label="Пассив"
              active={filterType.has("LIABILITY")}
              activeColor={DIRECTION_CHIP_ACTIVE_COLORS.EXPENSE}
              onClick={() => onToggleType("LIABILITY")}
              iconSrc={FILTER_CHIP_ICON_SRC.expense}
            />
            <QuickFilterChip
              label={formatDateChipLabel(filterDateFrom, filterDateTo)}
              active={datesActive}
              showChevron
              onClick={() => setDatesOpen(true)}
              ariaLabel="Фильтр по дате появления"
              iconSrc={FILTER_CHIP_ICON_SRC.period}
            />
            <QuickFilterChip
              label="Вид"
              active={typeActive}
              showChevron
              onClick={() => {
                flushSync(() => setTypeOpen(true));
              }}
              ariaLabel="Фильтр по виду"
              iconSrc={FILTER_CHIP_ICON_SRC.assets}
            />
            <QuickFilterChip
              label="Контрагент"
              active={counterpartyActive}
              showChevron
              onClick={() => {
                flushSync(() => setCounterpartyOpen(true));
              }}
              ariaLabel="Фильтр по контрагенту"
              iconSrc={FILTER_CHIP_ICON_SRC.contacts}
            />
            <QuickFilterChip
              label="Мои"
              active={creatorFilter.size === 1 && creatorFilter.has("mine")}
              onClick={() => onToggleCreator("mine")}
              iconSrc={FILTER_CHIP_ICON_SRC.creator}
            />
            <QuickFilterChip
              label="Финатик"
              active={creatorFilter.size === 1 && creatorFilter.has("finatik")}
              onClick={() => onToggleCreator("finatik")}
              iconSrc={FILTER_CHIP_ICON_SRC.finatik}
            />
        </HorizontalScrollFade>
      </div>

      <PeriodRangeSheet
        open={datesOpen}
        onOpenChange={setDatesOpen}
        startKey={filterDateFrom}
        endKey={filterDateTo}
        allowClear
        onClear={() => onChangeDates("", "")}
        onApply={(range) => onChangeDates(range.startKey, range.endKey)}
      />

      <MobileFilterSearchOverlay
        open={typeOpen}
        onOpenChange={setTypeOpen}
        options={typeOptions}
        getOptionLabel={(code) => ITEM_TYPE_LABELS[code] || code}
        getOptionKey={(code) => code}
        selectedKeys={selectedTypeKeys}
        onToggleKey={(key) => onToggleTypeCode(String(key))}
        getOptionCount={(code) => countFromMap(typeCodeCounts, code)}
        searchPlaceholder="Вид актива / обязательства"
        emptyMessage="Нет видов"
        renderOption={(code) => {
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

      <MobileFilterSearchOverlay
        open={counterpartyOpen}
        onOpenChange={setCounterpartyOpen}
        options={counterpartyOptions}
        getOptionLabel={(cp) => buildCounterpartyDisplayName(cp)}
        getOptionKey={(cp) => cp.id}
        selectedKeys={selectedCounterpartyKeys}
        onToggleKey={(key) => onToggleCounterpartyId(Number(key))}
        getOptionCount={(cp) => countFromMap(counterpartyCounts, cp.id)}
        searchPlaceholder="Контрагент"
        emptyMessage="Нет контрагентов"
        renderOption={(cp) => (
          <>
            <CounterpartyIconImage
              counterparty={cp}
              apiBase={apiBase}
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
