"use client";

import { createPortal } from "react-dom";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ComponentType,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";

import { CirclePlus } from "lucide-react";
import { API_BASE } from "@/lib/api";
import { CategoryNode, buildCategoryLookup, makeCategoryPathKey } from "@/lib/categories";
import {
  CATEGORY_ICON_BY_NAME,
  CATEGORY_ICON_FALLBACK,
} from "@/lib/category-icons";
import { ACCENT_FILL_MEDIUM, ACTIVE_TEXT_DARK, DROPDOWN_BG, PLACEHOLDER_COLOR_DARK, SIDEBAR_TEXT_ACTIVE, SIDEBAR_TEXT_INACTIVE } from "@/lib/colors";
import { AuthInput } from "@/components/ui/auth-input";
import { MobileSearchField } from "@/components/mobile-search-field";
import { CategoryIconImage } from "@/components/category-icon-image";
import { SelectionChip } from "@/components/selection-chip";
import { useSelectorDropdownPortalContainer } from "@/components/selector-dropdown-portal-context";
import { useIsDesktop } from "@/hooks/use-media-query";

export type CategoryPathOption = {
  l1: string;
  l2: string;
  l3: string;
  label: string;
  searchKey: string;
  categoryId: number | null;
};

type CategorySelectorProps = {
  categoryNodes: CategoryNode[];
  selectedPath?: { l1: string; l2: string; l3: string } | null;
  selectedPathKeys?: Set<string>;
  onChange?: (path: { l1: string; l2: string; l3: string } | null) => void;
  onTogglePath?: (path: { l1: string; l2: string; l3: string }) => void;
  selectionMode?: "single" | "multi";
  placeholder?: string;
  emptyMessage?: string;
  noResultsMessage?: string;
  clearLabel?: string;
  disabled?: boolean;
  resetSignal?: number | string;
  ariaLabel?: string;
  required?: boolean;
  direction?: "INCOME" | "EXPENSE";
  includeArchived?: boolean;
  includeDisabled?: boolean;
  /** Макс. глубина (1, 2 или 3). При 2 не показываем категории 3-го уровня. */
  maxDepth?: number;
  showChips?: boolean;
  /** When set, shows "Добавить" as first option; on click calls this and closes dropdown. */
  onAddCategory?: () => void;
  /** Базовый URL API для отображения загруженных фото категорий. По умолчанию API_BASE. */
  apiBase?: string;
  /** Кол-во связанных транзакций по categoryId — сортировка списка по убыванию. */
  categoryCounts?: Map<number, number> | Record<number, number>;
};

const DEFAULT_EMPTY_MESSAGE = "Нет категорий.";
const DEFAULT_NO_RESULTS_MESSAGE = "Ничего не найдено";
const CATEGORY_PLACEHOLDER = "-";

function normalizeCategory(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("ru");
}

function normalizeCategoryValue(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed === CATEGORY_PLACEHOLDER) return "";
  return trimmed;
}

function formatCategoryPath(l1: string, l2: string, l3: string): string {
  const parts = [l1, l2, l3]
    .map((part) => part?.trim())
    .filter((part) => part && part !== CATEGORY_PLACEHOLDER);
  return parts.join(" / ");
}

export function buildCategoryPaths(
  categoryNodes: CategoryNode[],
  direction?: "INCOME" | "EXPENSE",
  options?: {
    includeArchived?: boolean;
    includeDisabled?: boolean;
    /** Макс. глубина путей (1, 2 или 3). При 2 не показываем категории 3-го уровня. */
    maxDepth?: number;
  }
): CategoryPathOption[] {
  const paths: CategoryPathOption[] = [];
  const categoryLookup = buildCategoryLookup(categoryNodes);
  const includeArchived = options?.includeArchived ?? false;
  const includeDisabled = options?.includeDisabled ?? false;
  const maxDepth = options?.maxDepth ?? 3;

  const matchesScope = (scope: string) => {
    if (!direction) return true;
    if (scope === "BOTH") return true;
    return scope === direction;
  };

  const walk = (nodes: CategoryNode[], trail: string[]) => {
    nodes.forEach((node) => {
      if (!includeArchived && node.archived_at) return;
      if (!includeDisabled && node.enabled === false) return;
      if (!matchesScope(node.scope)) return;

      const nextTrail = [...trail, node.name];
      const [l1, l2, l3] = nextTrail;
      const label = formatCategoryPath(
        l1 || "",
        l2 || "",
        l3 || ""
      );
      
      if (label) {
        const key = makeCategoryPathKey(
          normalizeCategoryValue(l1 || ""),
          normalizeCategoryValue(l2 || ""),
          normalizeCategoryValue(l3 || "")
        );
        const categoryId = categoryLookup.pathToId.get(key) ?? null;
        const synonymParts = (node.synonyms ?? [])
          .map((s) => normalizeCategory(String(s).trim()))
          .filter(Boolean);
        const searchKey = [normalizeCategory(label), ...synonymParts].join(" ");
        paths.push({
          l1: l1 || "",
          l2: l2 || "",
          l3: l3 || "",
          label,
          searchKey,
          categoryId,
        });
      }

      if (
        maxDepth > nextTrail.length &&
        node.children &&
        node.children.length > 0
      ) {
        walk(node.children, nextTrail);
      }
    });
  };

  walk(categoryNodes, []);
  return paths;
}

function resolveCategoryIcon(
  categoryId: number | null,
  categoryLookup: ReturnType<typeof buildCategoryLookup>
): ComponentType<{ className?: string; strokeWidth?: number; style?: React.CSSProperties; "aria-hidden"?: string }> {
  if (!categoryId) return CATEGORY_ICON_FALLBACK;
  const path = categoryLookup.idToPath.get(categoryId);
  if (!path || path.length === 0) return CATEGORY_ICON_FALLBACK;
  for (let depth = path.length; depth >= 1; depth -= 1) {
    const key = makeCategoryPathKey(...path.slice(0, depth));
    const targetId = categoryLookup.pathToId.get(key);
    if (!targetId) continue;
    const iconName = categoryLookup.idToIcon.get(targetId);
    if (!iconName) continue;
    const normalizedIconName = iconName.trim();
    if (!normalizedIconName) continue;
    const Icon = CATEGORY_ICON_BY_NAME[normalizedIconName];
    if (Icon) return Icon;
  }
  return CATEGORY_ICON_FALLBACK;
}

export function CategorySelector({
  categoryNodes,
  selectedPath,
  selectedPathKeys,
  onChange,
  onTogglePath,
  selectionMode = "single",
  placeholder = "Начните вводить категорию",
  emptyMessage = DEFAULT_EMPTY_MESSAGE,
  noResultsMessage = DEFAULT_NO_RESULTS_MESSAGE,
  clearLabel,
  disabled = false,
  resetSignal,
  ariaLabel,
  required = false,
  direction,
  includeArchived = false,
  includeDisabled = false,
  maxDepth,
  showChips = true,
  onAddCategory,
  apiBase = API_BASE,
  categoryCounts,
}: CategorySelectorProps) {
  const isDesktop = useIsDesktop();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const [dropdownStyle, setDropdownStyle] = useState<CSSProperties | null>(null);
  const portalContainer = useSelectorDropdownPortalContainer();

  useEffect(() => {
    if (resetSignal === undefined) return;
    setQuery("");
    setOpen(false);
  }, [resetSignal]);

  const categoryLookup = useMemo(
    () => buildCategoryLookup(categoryNodes),
    [categoryNodes]
  );

  const countById = useMemo(() => {
    if (!categoryCounts) return new Map<number, number>();
    if (categoryCounts instanceof Map) return categoryCounts;
    const map = new Map<number, number>();
    Object.entries(categoryCounts).forEach(([key, value]) => {
      map.set(Number(key), Number(value));
    });
    return map;
  }, [categoryCounts]);

  const categoryPaths = useMemo(() => {
    const paths = buildCategoryPaths(categoryNodes, direction, {
      includeArchived,
      includeDisabled,
      maxDepth,
    });
    if (countById.size === 0) return paths;
    return [...paths].sort((a, b) => {
      const countA = a.categoryId != null ? countById.get(a.categoryId) ?? 0 : 0;
      const countB = b.categoryId != null ? countById.get(b.categoryId) ?? 0 : 0;
      if (countA !== countB) return countB - countA;
      return a.label.localeCompare(b.label, "ru", { sensitivity: "base" });
    });
  }, [categoryNodes, direction, includeArchived, includeDisabled, maxDepth, countById]);

  const normalizedQuery = useMemo(() => normalizeCategory(query), [query]);
  const filteredPaths = useMemo(() => {
    if (!normalizedQuery) return categoryPaths;
    return categoryPaths.filter((path) =>
      path.searchKey.includes(normalizedQuery)
    );
  }, [categoryPaths, normalizedQuery]);

  const selectedLabel =
    selectionMode === "single" && selectedPath
      ? formatCategoryPath(selectedPath.l1, selectedPath.l2, selectedPath.l3)
      : "";
  // В multi режиме поле всегда пустое, показываем только query
  const inputValue = selectionMode === "multi" ? query : (query || selectedLabel);

  const selectedCategoryId = useMemo(() => {
    if (selectionMode === "single") {
      if (!selectedPath) return null;
      const key = makeCategoryPathKey(
        normalizeCategoryValue(selectedPath.l1),
        normalizeCategoryValue(selectedPath.l2),
        normalizeCategoryValue(selectedPath.l3)
      );
      return categoryLookup.pathToId.get(key) ?? null;
    }
    return null;
  }, [selectedPath, categoryLookup.pathToId, selectionMode]);

  const applySelection = (path: CategoryPathOption) => {
    if (disabled) return;
    if (selectionMode === "single" && onChange) {
      onChange({ l1: path.l1, l2: path.l2, l3: path.l3 });
      setQuery("");
      setOpen(false);
    } else if (selectionMode === "multi" && onTogglePath) {
      onTogglePath({ l1: path.l1, l2: path.l2, l3: path.l3 });
      setQuery("");
      setOpen(false);
    }
    anchorRef.current?.querySelector<HTMLInputElement>("input")?.blur();
  };

  const clearSelection = () => {
    if (disabled) return;
    if (selectionMode === "single" && onChange) {
      onChange(null);
      setQuery("");
      setOpen(false);
    }
    anchorRef.current?.querySelector<HTMLInputElement>("input")?.blur();
  };

  const selectedPathsSet = selectionMode === "multi" ? selectedPathKeys || new Set<string>() : null;
  const selectedPathsOptions = useMemo(() => {
    if (selectionMode !== "multi" || !selectedPathsSet) return [];
    const options: CategoryPathOption[] = [];
    selectedPathsSet.forEach((key) => {
      const option = categoryPaths.find((p) => {
        const pathKey = makeCategoryPathKey(
          normalizeCategoryValue(p.l1),
          normalizeCategoryValue(p.l2),
          normalizeCategoryValue(p.l3)
        );
        return pathKey === key;
      });
      if (option) options.push(option);
    });
    return options;
  }, [selectionMode, selectedPathsSet, categoryPaths]);

  const updateDropdownPosition = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const padding = 8;
    const maxHeight = 256;
    const spaceBelow = window.innerHeight - rect.bottom - padding;
    const spaceAbove = rect.top - padding;
    const openUp = spaceBelow < 200 && spaceAbove > spaceBelow;
    const availableSpace = Math.max(0, openUp ? spaceAbove : spaceBelow);
    const height = Math.min(maxHeight, availableSpace);
    const resolvedHeight = height > 0 ? height : maxHeight;
    setDropdownStyle({
      position: "fixed",
      left: rect.left,
      width: rect.width,
      ...(openUp
        ? { bottom: window.innerHeight - rect.top + 4 }
        : { top: rect.bottom + 4 }),
      maxHeight: resolvedHeight,
      zIndex: 9999,
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updateDropdownPosition();
  }, [open, updateDropdownPosition, filteredPaths.length, selectedPathsOptions.length]);

  useEffect(() => {
    if (!open) return;
    const handle = () => updateDropdownPosition();
    window.addEventListener("resize", handle);
    window.addEventListener("scroll", handle, true);
    return () => {
      window.removeEventListener("resize", handle);
      window.removeEventListener("scroll", handle, true);
    };
  }, [open, updateDropdownPosition]);

  const resolvedDropdownStyle: CSSProperties = dropdownStyle ?? {
    position: "fixed",
    left: 0,
    top: 0,
    width: 200,
    maxHeight: 256,
    zIndex: 9999,
  };

  const showPrefix = selectionMode === "single" && selectedPath && !query && selectedCategoryId != null;
  const inputId = useId();

  const categoryLeading =
    showPrefix && selectedCategoryId != null ? (
      <CategoryIconImage
        categoryId={selectedCategoryId}
        categoryLookup={categoryLookup}
        apiBase={apiBase}
        size={24}
        className="h-6 w-6 rounded object-contain"
        fallbackIconColor={SIDEBAR_TEXT_ACTIVE}
      />
    ) : undefined;

  const handleQueryChange = (value: string) => {
    if (disabled) return;
    setQuery(value);
    if (selectionMode === "single" && value.trim() === "" && onChange) {
      onChange(null);
    }
    setOpen(true);
  };

  const handleInputFocus = (event: FocusEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (selectionMode === "single" && selectedLabel && !query) {
      event.currentTarget.select();
    }
    setOpen(true);
  };

  const handleInputClick = (event: MouseEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (selectionMode === "single" && selectedLabel && !query) {
      event.currentTarget.select();
    }
    setOpen(true);
  };

  const handleInputBlur = (e: FocusEvent<HTMLInputElement>) => {
    const container = dropdownRef.current;
    const related = e.relatedTarget as Node | null;
    if (related && container?.contains(related)) return;
    setTimeout(() => {
      setOpen((prev) => {
        if (!prev) return prev;
        if (container && document.activeElement && container.contains(document.activeElement)) return prev;
        return false;
      });
    }, 250);
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (
      event.key === "Enter" &&
      open &&
      query.trim() &&
      filteredPaths.length > 0
    ) {
      event.preventDefault();
      applySelection(filteredPaths[0]);
    }
  };

  return (
    <div className="space-y-3" ref={anchorRef}>
      <label
        htmlFor={inputId}
        className={
          isDesktop
            ? "relative block cursor-text [&_div.relative.flex.items-center]:h-10 [&_div.relative.flex.items-center]:min-h-[40px] [&_input]:text-sm [&_input]:font-normal"
            : "relative block w-full cursor-text"
        }
      >
        {isDesktop ? (
          <AuthInput
            id={inputId}
            type="text"
            aria-label={ariaLabel}
            placeholder={placeholder}
            value={inputValue}
            disabled={disabled}
            prefixPlClass="pl-12"
            prefix={categoryLeading}
            onChange={(event) => handleQueryChange(event.target.value)}
            onFocus={handleInputFocus}
            onClick={handleInputClick}
            onBlur={handleInputBlur}
            onKeyDown={handleInputKeyDown}
          />
        ) : (
          <MobileSearchField
            id={inputId}
            value={inputValue}
            onChange={handleQueryChange}
            disabled={disabled}
            placeholder={placeholder}
            aria-label={ariaLabel ?? placeholder}
            clearAriaLabel={clearLabel ?? "Очистить категорию"}
            showSearchIcon={!categoryLeading}
            leading={categoryLeading}
            noTapScale
            onFocus={handleInputFocus}
            onClick={handleInputClick}
            onBlur={handleInputBlur}
            onKeyDown={handleInputKeyDown}
          />
        )}
        {open &&
          createPortal(
            <div
              ref={dropdownRef}
              data-selector-dropdown
              className="selector-dropdown fixed z-[9999] mt-1 w-full overflow-auto overscroll-contain rounded-lg shadow-lg"
              style={resolvedDropdownStyle}
              onPointerDown={(e) => e.stopPropagation()}
            >
            {/* Gradient border wrapper */}
            <div className="relative rounded-lg">
              {/* Stroke layer */}
              <div
                className="absolute inset-0 rounded-lg pointer-events-none z-0"
                style={{
                  padding: "1px",
                  background: "linear-gradient(to right, #7C6CF1, #6C5DD7, #5544D1)",
                  WebkitMask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
                  WebkitMaskComposite: "xor",
                  maskComposite: "exclude",
                  opacity: 1,
                }}
              />
              {/* Inner container */}
              <div className="relative rounded-lg p-1 z-10" style={{ backgroundColor: DROPDOWN_BG }}>
                {clearLabel && (
                  <button
                    type="button"
                    className="w-full rounded-md px-2 py-1.5 text-left text-sm transition-colors"
                    style={{
                      color: SIDEBAR_TEXT_ACTIVE,
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = "rgba(108, 93, 215, 0.22)";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = "transparent";
                    }}
                    onPointerDown={(event) => {
                      event.preventDefault();
                      clearSelection();
                    }}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      clearSelection();
                    }}
                  >
                    {clearLabel}
                  </button>
                )}
                {onAddCategory && (
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm transition-colors"
                    style={{ color: SIDEBAR_TEXT_ACTIVE }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = "rgba(108, 93, 215, 0.22)";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = "transparent";
                    }}
                    onPointerDown={(event) => {
                      event.preventDefault();
                      onAddCategory();
                      setOpen(false);
                    }}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      onAddCategory();
                      setOpen(false);
                    }}
                    aria-label="Добавить категорию"
                  >
                    <CirclePlus className="h-5 w-5 shrink-0" />
                    <span>Добавить</span>
                  </button>
                )}
                {categoryPaths.length === 0 ? (
                  <div className="px-2 py-1 text-sm" style={{ color: SIDEBAR_TEXT_INACTIVE }}>
                    {emptyMessage}
                  </div>
                ) : filteredPaths.length === 0 ? (
                  <div className="px-2 py-1 text-sm" style={{ color: SIDEBAR_TEXT_INACTIVE }}>
                    {noResultsMessage}
                  </div>
                ) : (
                  filteredPaths.map((path) => {
                    const pathKey = makeCategoryPathKey(
                      normalizeCategoryValue(path.l1),
                      normalizeCategoryValue(path.l2),
                      normalizeCategoryValue(path.l3)
                    );
                    const isSelected =
                      selectionMode === "single"
                        ? selectedPath &&
                          path.l1 === selectedPath.l1 &&
                          path.l2 === selectedPath.l2 &&
                          path.l3 === selectedPath.l3
                        : selectedPathsSet?.has(pathKey) ?? false;

                    const rowIconColor = isSelected ? "white" : SIDEBAR_TEXT_ACTIVE;
                    const RowFallbackIcon = path.categoryId
                      ? null
                      : resolveCategoryIcon(path.categoryId, categoryLookup);

                    return (
                      <button
                        key={`${path.l1}||${path.l2}||${path.l3}`}
                        type="button"
                        className="flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm transition-colors"
                        style={{
                          backgroundColor: isSelected ? "rgba(127, 92, 255, 0.2)" : "transparent",
                          color: isSelected ? "white" : SIDEBAR_TEXT_ACTIVE,
                        }}
                        onMouseEnter={(e) => {
                          if (!isSelected) {
                            e.currentTarget.style.backgroundColor = "rgba(108, 93, 215, 0.22)";
                          }
                        }}
                        onMouseLeave={(e) => {
                          if (!isSelected) {
                            e.currentTarget.style.backgroundColor = "transparent";
                          }
                        }}
                        onPointerDown={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          applySelection(path);
                        }}
                        onMouseDown={(event) => {
                          event.preventDefault();
                          applySelection(path);
                        }}
                      >
                        {path.categoryId ? (
                          <div className="h-6 w-6 shrink-0 rounded-sm overflow-hidden">
                            <CategoryIconImage
                              categoryId={path.categoryId}
                              categoryLookup={categoryLookup}
                              apiBase={apiBase}
                              size={24}
                              className="h-6 w-6 rounded-sm object-contain"
                              fallbackIconColor={rowIconColor}
                            />
                          </div>
                        ) : RowFallbackIcon ? (
                          <RowFallbackIcon className="h-4 w-4 shrink-0" style={{ color: rowIconColor }} aria-hidden="true" />
                        ) : (
                          <div className="h-6 w-6 shrink-0 rounded-sm" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-normal break-words">
                            {path.label}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>,
            portalContainer ?? document.body
          )}
      </label>
      {showChips && selectionMode === "multi" && selectedPathsOptions.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selectedPathsOptions.map((path) => {
            const pathKey = makeCategoryPathKey(
              normalizeCategoryValue(path.l1),
              normalizeCategoryValue(path.l2),
              normalizeCategoryValue(path.l3)
            );
            return (
              <SelectionChip
                key={pathKey}
                label={path.label}
                icon={
                  path.categoryId != null ? (
                    <CategoryIconImage
                      categoryId={path.categoryId}
                      categoryLookup={categoryLookup}
                      apiBase={apiBase ?? API_BASE}
                      size={14}
                      fallbackIconColor={ACTIVE_TEXT_DARK}
                    />
                  ) : undefined
                }
                onRemove={onTogglePath ? () => onTogglePath(path) : undefined}
                removeAriaLabel={`Удалить фильтр ${path.label}`}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
