"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import { flushSync } from "react-dom";
import { HorizontalScrollFade } from "@/components/horizontal-scroll-fade";
import { PeriodRangeSheet } from "@/components/period-range-sheet";
import { MobileFilterSearchOverlay } from "@/components/mobile-filter-search-overlay";
import { MobileAssetSearchOption } from "@/components/mobile-search-option-card";
import { FILTER_CHIP_ICON_SRC, QuickFilterChip } from "@/components/quick-filter-chip";
import { DIRECTION_CHIP_ACTIVE_COLORS } from "@/components/mobile-filter-chips";
import { CategoryIconImage } from "@/components/category-icon-image";
import { ACCENT2, ACCENT_FILL_LIGHT, ACTIVE_TEXT_DARK } from "@/lib/colors";
import { formatFilterDateChipLabel } from "@/lib/date-chip-label";
import { filterIconPath } from "@/lib/image-paths";
import { buildCategoryLookup, makeCategoryPathKey, type CategoryNode } from "@/lib/categories";
import type { CounterpartyOut, ItemOut } from "@/lib/api";

type Direction = "INCOME" | "EXPENSE" | "TRANSFER";

type CategoryFilterOption = {
  key: string;
  id: number | null;
  l1: string;
  l2: string;
  l3: string;
  label: string;
};

const DIRECTION_CHIPS: { key: Direction; label: string; iconSrc: string }[] = [
  { key: "INCOME", label: "Доход", iconSrc: FILTER_CHIP_ICON_SRC.income },
  { key: "EXPENSE", label: "Расход", iconSrc: FILTER_CHIP_ICON_SRC.expense },
  { key: "TRANSFER", label: "Перевод", iconSrc: FILTER_CHIP_ICON_SRC.transfer },
];

function formatDateChipLabel(dateFrom: string, dateTo: string): string {
  return formatFilterDateChipLabel(dateFrom, dateTo, { emptyLabel: "Даты" });
}

function countFromMap(
  counts: Map<number | string, number> | Record<number, number> | undefined,
  key: number | string
) {
  if (!counts) return 0;
  if (counts instanceof Map) return counts.get(key) ?? 0;
  return counts[key as number] ?? 0;
}

export function TransactionsMobileFilterBar({
  filtersActive,
  selectedDirections,
  dateFrom,
  dateTo,
  accountActive,
  categoryActive,
  onOpenFilters,
  onToggleDirection,
  onChangeDates,
  items,
  selectedItemIds,
  onToggleItemId,
  getCounterpartyForItemId,
  apiBase,
  categoryNodes,
  selectedCategoryFilterKeys,
  onToggleCategoryPath,
  normalizeCategoryValue,
  itemTxCounts,
  categoryTxCounts,
  creatorFilter,
  onToggleCreator,
}: {
  filtersActive: boolean;
  selectedDirections: Set<Direction>;
  dateFrom: string;
  dateTo: string;
  accountActive: boolean;
  categoryActive: boolean;
  onOpenFilters: () => void;
  onToggleDirection: (direction: Direction) => void;
  onChangeDates: (from: string, to: string) => void;
  items: ItemOut[];
  selectedItemIds: Set<number>;
  onToggleItemId: (id: number) => void;
  getCounterpartyForItemId: (id: number | null | undefined) => CounterpartyOut | null;
  apiBase: string;
  categoryNodes: CategoryNode[];
  selectedCategoryFilterKeys: Set<string>;
  onToggleCategoryPath: (path: { l1: string; l2: string; l3: string }) => void;
  normalizeCategoryValue: (value: string) => string;
  itemTxCounts?: Map<number, number> | Record<number, number>;
  categoryTxCounts?: Map<string, number>;
  creatorFilter?: Set<string>;
  onToggleCreator?: (value: "mine" | "finatik") => void;
}) {
  const [datesOpen, setDatesOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const datesActive = Boolean(dateFrom || dateTo);

  const categoryLookup = useMemo(() => buildCategoryLookup(categoryNodes), [categoryNodes]);

  const accountOptions = useMemo(() => {
    return items
      .filter((item) => {
        const count = countFromMap(itemTxCounts, item.id);
        return count > 0 || selectedItemIds.has(item.id);
      })
      .sort((a, b) => {
        const diff = countFromMap(itemTxCounts, b.id) - countFromMap(itemTxCounts, a.id);
        if (diff !== 0) return diff;
        return a.name.localeCompare(b.name, "ru", { sensitivity: "base" });
      });
  }, [items, itemTxCounts, selectedItemIds]);

  const categoryOptions = useMemo(() => {
    const list: CategoryFilterOption[] = [];
    categoryLookup.idToPath.forEach((path, id) => {
      const l1 = path[0] ?? "";
      const l2 = path[1] ?? "";
      const l3 = path[2] ?? "";
      const key = makeCategoryPathKey(
        normalizeCategoryValue(l1),
        normalizeCategoryValue(l2),
        normalizeCategoryValue(l3)
      );
      const count = categoryTxCounts?.get(key) ?? 0;
      if (count <= 0 && !selectedCategoryFilterKeys.has(key)) return;
      const label = [l1, l2, l3].filter(Boolean).join(" / ") || l1 || "—";
      list.push({ key, id, l1, l2, l3, label });
    });
    return list.sort((a, b) => {
      const diff =
        (categoryTxCounts?.get(b.key) ?? 0) - (categoryTxCounts?.get(a.key) ?? 0);
      if (diff !== 0) return diff;
      return a.label.localeCompare(b.label, "ru", { sensitivity: "base" });
    });
  }, [
    categoryLookup,
    normalizeCategoryValue,
    categoryTxCounts,
    selectedCategoryFilterKeys,
  ]);

  const selectedItemKeys = useMemo(
    () => new Set<string | number>(Array.from(selectedItemIds)),
    [selectedItemIds]
  );

  const selectedCategoryKeys = useMemo(
    () => new Set<string | number>(Array.from(selectedCategoryFilterKeys)),
    [selectedCategoryFilterKeys]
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
            {DIRECTION_CHIPS.map((chip) => (
              <QuickFilterChip
                key={chip.key}
                label={chip.label}
                active={selectedDirections.has(chip.key)}
                activeColor={DIRECTION_CHIP_ACTIVE_COLORS[chip.key]}
                onClick={() => onToggleDirection(chip.key)}
                iconSrc={chip.iconSrc}
              />
            ))}
            <QuickFilterChip
              label={formatDateChipLabel(dateFrom, dateTo)}
              active={datesActive}
              showChevron
              onClick={() => setDatesOpen(true)}
              ariaLabel="Фильтр по датам"
              iconSrc={FILTER_CHIP_ICON_SRC.period}
            />
            <QuickFilterChip
              label="Актив / пассив"
              active={accountActive}
              showChevron
              onClick={() => {
                flushSync(() => setAccountOpen(true));
              }}
              ariaLabel="Фильтр по активу или пассиву"
              iconSrc={FILTER_CHIP_ICON_SRC.netWorth}
            />
            <QuickFilterChip
              label="Категория"
              active={categoryActive}
              showChevron
              onClick={() => {
                flushSync(() => setCategoryOpen(true));
              }}
              ariaLabel="Фильтр по категории"
              iconSrc={FILTER_CHIP_ICON_SRC.categories}
            />
            {creatorFilter && onToggleCreator ? (
              <>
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
              </>
            ) : null}
        </HorizontalScrollFade>
      </div>

      <PeriodRangeSheet
        open={datesOpen}
        onOpenChange={setDatesOpen}
        startKey={dateFrom}
        endKey={dateTo}
        allowClear
        onClear={() => onChangeDates("", "")}
        onApply={(range) => onChangeDates(range.startKey, range.endKey)}
      />

      <MobileFilterSearchOverlay
        open={accountOpen}
        onOpenChange={setAccountOpen}
        options={accountOptions}
        getOptionLabel={(item) => item.name}
        getOptionKey={(item) => item.id}
        selectedKeys={selectedItemKeys}
        onToggleKey={(key) => onToggleItemId(Number(key))}
        getOptionCount={(item) => countFromMap(itemTxCounts, item.id)}
        searchPlaceholder="Актив / пассив"
        emptyMessage="Нет активов или обязательств"
        renderOption={(item) => (
          <MobileAssetSearchOption
            item={item}
            counterparty={getCounterpartyForItemId(item.id)}
            apiBase={apiBase}
          />
        )}
      />

      <MobileFilterSearchOverlay
        open={categoryOpen}
        onOpenChange={setCategoryOpen}
        options={categoryOptions}
        getOptionLabel={(opt) => opt.label}
        getOptionKey={(opt) => opt.key}
        selectedKeys={selectedCategoryKeys}
        onToggleKey={(key) => {
          const option = categoryOptions.find((opt) => opt.key === key);
          if (!option) return;
          onToggleCategoryPath({ l1: option.l1, l2: option.l2, l3: option.l3 });
        }}
        getOptionCount={(opt) => categoryTxCounts?.get(opt.key) ?? 0}
        searchPlaceholder="Категория"
        emptyMessage="Нет категорий"
        renderOption={(opt) => (
          <>
            {opt.id != null ? (
              <CategoryIconImage
                categoryId={opt.id}
                categoryLookup={categoryLookup}
                apiBase={apiBase}
                size={32}
                fallbackIconColor={ACTIVE_TEXT_DARK}
              />
            ) : null}
            <span className="min-w-0 flex-1 break-words text-base">{opt.label}</span>
          </>
        )}
      />
    </>
  );
}
