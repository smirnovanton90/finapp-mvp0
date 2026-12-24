"use client";

import { useMemo, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { QuickFilterChip } from "@/components/quick-filter-chip";
import { MobileFilterSearchOverlay } from "@/components/mobile-filter-search-overlay";

const DEFAULT_TOP_N = 10;

export type PopularFilterChipsProps<T> = {
  options: T[];
  getOptionKey: (option: T) => string | number;
  getOptionLabel: (option: T) => string;
  /** Подпись на чипе; по умолчанию = getOptionLabel. */
  getChipLabel?: (option: T) => string;
  /** Чем больше — тем выше в топе. */
  getOptionCount?: (option: T) => number;
  selectedKeys: ReadonlySet<string | number>;
  onToggleKey: (key: string | number) => void;
  topN?: number;
  otherLabel: string;
  /** 3D-иконка для чипа «Другие…». */
  otherIconSrc?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  noResultsMessage?: string;
  renderSearchOption?: (option: T, selected: boolean) => ReactNode;
  renderChipIcon?: (option: T) => ReactNode;
};

/**
 * Топ-N популярных вариантов чипами + «Другие…» с полноэкранным поиском.
 * Выбранные вне топа тоже показываются в ленте чипов.
 */
export function PopularFilterChips<T>({
  options,
  getOptionKey,
  getOptionLabel,
  getChipLabel,
  getOptionCount,
  selectedKeys,
  onToggleKey,
  topN = DEFAULT_TOP_N,
  otherLabel,
  otherIconSrc,
  searchPlaceholder = "Поиск",
  emptyMessage = "Нет вариантов",
  noResultsMessage = "Ничего не найдено",
  renderSearchOption,
  renderChipIcon,
}: PopularFilterChipsProps<T>) {
  const [searchOpen, setSearchOpen] = useState(false);
  const chipLabel = getChipLabel ?? getOptionLabel;

  const sortedOptions = useMemo(() => {
    if (!getOptionCount) return options;
    return [...options].sort((a, b) => {
      const diff = (getOptionCount(b) ?? 0) - (getOptionCount(a) ?? 0);
      if (diff !== 0) return diff;
      return chipLabel(a).localeCompare(chipLabel(b), "ru", {
        sensitivity: "base",
      });
    });
  }, [options, getOptionCount, chipLabel]);

  const visibleOptions = useMemo(() => {
    const top = sortedOptions.slice(0, topN);
    const topKeys = new Set(top.map(getOptionKey));
    const extras: T[] = [];
    selectedKeys.forEach((key) => {
      if (topKeys.has(key)) return;
      const option = sortedOptions.find((item) => getOptionKey(item) === key);
      if (option) extras.push(option);
    });
    return [...top, ...extras];
  }, [sortedOptions, topN, selectedKeys, getOptionKey]);

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {visibleOptions.map((option) => {
          const key = getOptionKey(option);
          return (
            <QuickFilterChip
              key={String(key)}
              label={chipLabel(option)}
              active={selectedKeys.has(key)}
              onClick={() => onToggleKey(key)}
              icon={renderChipIcon?.(option)}
            />
          );
        })}
        <QuickFilterChip
          label={otherLabel}
          showChevron
          iconSrc={otherIconSrc}
          onClick={() => {
            flushSync(() => setSearchOpen(true));
          }}
          ariaLabel={otherLabel}
        />
      </div>

      <MobileFilterSearchOverlay
        open={searchOpen}
        onOpenChange={setSearchOpen}
        options={sortedOptions}
        getOptionLabel={getOptionLabel}
        getOptionKey={getOptionKey}
        selectedKeys={selectedKeys}
        onToggleKey={onToggleKey}
        getOptionCount={getOptionCount}
        searchPlaceholder={searchPlaceholder}
        emptyMessage={emptyMessage}
        noResultsMessage={noResultsMessage}
        renderOption={
          renderSearchOption ??
          (renderChipIcon
            ? (option) => (
                <>
                  {renderChipIcon(option)}
                  <span className="min-w-0 flex-1 break-words text-base">
                    {getOptionLabel(option)}
                  </span>
                </>
              )
            : undefined)
        }
      />
    </>
  );
}
