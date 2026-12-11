"use client";

import { useMemo } from "react";
import { CirclePlus } from "lucide-react";
import { API_BASE } from "@/lib/api";
import { buildCategoryLookup, type CategoryNode } from "@/lib/categories";
import { ACTIVE_TEXT_DARK } from "@/lib/colors";
import {
  buildCategoryPaths,
  type CategoryPathOption,
} from "@/components/category-selector";
import { CategoryIconImage } from "@/components/category-icon-image";
import { CategoryPathStack } from "@/components/category-path-stack";
import { MobileSearchSelectOverlay } from "@/components/mobile-search-select-overlay";
import { categoriesNavIconPath } from "@/lib/image-paths";

function normalizePathPart(value: string) {
  const trimmed = value.trim();
  if (!trimmed || trimmed === "-") return "";
  return trimmed;
}

function pathMatches(
  option: CategoryPathOption,
  selected: { l1: string; l2: string; l3: string } | null
) {
  if (!selected) return false;
  return (
    normalizePathPart(option.l1) === normalizePathPart(selected.l1) &&
    normalizePathPart(option.l2) === normalizePathPart(selected.l2) &&
    normalizePathPart(option.l3) === normalizePathPart(selected.l3)
  );
}

export function MobileCategorySearchField({
  categoryNodes,
  selectedPath,
  onChange,
  onAddCategory,
  direction,
  disabled,
  autoOpen = false,
  placeholder = "Выберите категорию",
  searchPlaceholder = "Категория",
  ariaLabel = "Категория",
  categoryCounts,
}: {
  categoryNodes: CategoryNode[];
  selectedPath: { l1: string; l2: string; l3: string } | null;
  onChange: (path: { l1: string; l2: string; l3: string } | null) => void;
  onAddCategory?: () => void;
  direction?: "INCOME" | "EXPENSE";
  disabled?: boolean;
  autoOpen?: boolean;
  placeholder?: string;
  searchPlaceholder?: string;
  ariaLabel?: string;
  /** Кол-во связанных транзакций по categoryId — сортировка по убыванию. */
  categoryCounts?: Map<number, number> | Record<number, number>;
}) {
  const categoryLookup = useMemo(
    () => buildCategoryLookup(categoryNodes),
    [categoryNodes]
  );

  const options = useMemo(
    () => buildCategoryPaths(categoryNodes, direction),
    [categoryNodes, direction]
  );

  const value = useMemo(
    () => options.find((option) => pathMatches(option, selectedPath)) ?? null,
    [options, selectedPath]
  );

  const countById = useMemo(() => {
    if (!categoryCounts) return null;
    if (categoryCounts instanceof Map) return categoryCounts;
    const map = new Map<number, number>();
    Object.entries(categoryCounts).forEach(([key, value]) => {
      map.set(Number(key), Number(value));
    });
    return map;
  }, [categoryCounts]);

  return (
    <MobileSearchSelectOverlay
      autoOpen={autoOpen && !disabled}
      value={value}
      options={options}
      getOptionLabel={(option) => option.label}
      getOptionKey={(option) =>
        option.categoryId != null ? option.categoryId : option.label
      }
      getOptionCount={
        countById
          ? (option) =>
              option.categoryId != null ? countById.get(option.categoryId) ?? 0 : 0
          : undefined
      }
      onSelect={(option) =>
        onChange({ l1: option.l1, l2: option.l2, l3: option.l3 })
      }
      onClear={() => onChange(null)}
      disabled={disabled}
      placeholder={placeholder}
      searchPlaceholder={searchPlaceholder}
      ariaLabel={ariaLabel}
      emptyMessage="Нет категорий"
      noResultsMessage="Ничего не найдено"
      renderEmptyTriggerContent={() => (
        <>
          <img
            src={categoriesNavIconPath()}
            alt=""
            width={20}
            height={20}
            className="size-5 shrink-0 object-contain"
          />
          <span className="min-w-0 flex-1 truncate font-normal">{placeholder}</span>
        </>
      )}
      listHeaderAction={
        onAddCategory
          ? {
              label: "Добавить",
              onClick: onAddCategory,
              icon: <CirclePlus className="size-5 shrink-0" strokeWidth={1.5} />,
            }
          : undefined
      }
      renderTriggerContent={(option) => (
        <>
          {option.categoryId != null ? (
            <CategoryIconImage
              categoryId={option.categoryId}
              categoryLookup={categoryLookup}
              apiBase={API_BASE}
              size={20}
              fallbackIconColor={ACTIVE_TEXT_DARK}
            />
          ) : null}
          <CategoryPathStack levels={[option.l1, option.l2, option.l3]} compact />
        </>
      )}
      renderOption={(option) => (
        <>
          {option.categoryId != null ? (
            <CategoryIconImage
              categoryId={option.categoryId}
              categoryLookup={categoryLookup}
              apiBase={API_BASE}
              size={32}
              fallbackIconColor={ACTIVE_TEXT_DARK}
            />
          ) : null}
          <CategoryPathStack levels={[option.l1, option.l2, option.l3]} />
        </>
      )}
    />
  );
}
