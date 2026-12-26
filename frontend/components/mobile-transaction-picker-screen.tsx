"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { buildCounterpartyDisplayName } from "@/lib/counterparty-utils";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type TouchEvent,
} from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { Check } from "lucide-react";

import { buildCategoryPaths } from "@/components/category-selector";
import { useBaseCurrency } from "@/components/base-currency-context";
import { MobileAppOverlayFrame } from "@/components/mobile-app-overlay-frame";
import { MobileSearchField } from "@/components/mobile-search-field";
import { useMobileWizardOpen } from "@/components/mobile-wizard-open-context";
import { SearchIcon } from "@/components/search-icon";
import { useDisplayTimezone } from "@/components/timezone-context";
import { TransactionMobileCard } from "@/components/transaction-mobile-card";
import { TransactionsMobileFilterBar } from "@/components/transactions-mobile-filter-bar";
import {
  TransactionsMobileFiltersForm,
  type FilterFacetLoading,
} from "@/components/transactions-mobile-filters-form";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { useMobileSheetSlide } from "@/hooks/use-mobile-sheet-slide";
import { useStableSafeAreaBottom } from "@/hooks/use-stable-safe-area-bottom";
import {
  API_BASE,
  fetchCategories,
  fetchCounterparties,
  fetchFxRates,
  fetchItems,
  fetchPlans,
  fetchTransactionFilterFacets,
  fetchTransactionsPage,
  type CounterpartyOut,
  type FetchTransactionsPageParams,
  type ItemOut,
  type PlanOut,
  type TransactionOut,
  type TransactionType,
} from "@/lib/api";
import { buildCategoryLookup, makeCategoryPathKey, type CategoryNode } from "@/lib/categories";
import {
  ACCENT,
  ACCENT_FILL_LIGHT,
  ACTIVE_TEXT_DARK,
  MODAL_BG,
  PLACEHOLDER_COLOR_DARK,
} from "@/lib/colors";
import { getCounterpartyImageUrlCandidates } from "@/lib/counterparty-utils";
import { getItemTypeLabel } from "@/lib/item-types";
import {
  getEffectiveItemKind,
  getItemPrimaryValueCents,
} from "@/lib/item-utils";
import {
  MOBILE_SHEET_BUTTON_CLASS,
  MOBILE_SHEET_GLASS_BUTTON_STYLE,
  MOBILE_SHEET_PRIMARY_BUTTON_STYLE,
} from "@/lib/mobile-sheet-button-styles";
import { todayDateKey } from "@/lib/timezone";
import { cn } from "@/lib/utils";

export type TransactionPickerMode = "single" | "multi";

export type TransactionPickerPreset = {
  /** Жёсткий фильтр типа; если не задан — оба. */
  transactionTypes?: TransactionType[];
  /** Жёсткий фильтр направления (например, только INCOME для плана дохода). */
  directions?: Array<TransactionOut["direction"]>;
  status?: FetchTransactionsPageParams["status"];
  planMissing?: boolean;
  /**
   * Фильтр связи план↔факт при открытии.
   * По умолчанию `"missing"` (только без связи). `null` — все.
   */
  realizeLinkFilter?: "missing" | "present" | null;
  excludeIds?: number[];
  /** Уже выбранные транзакции (для multi — начальный set). */
  initialSelected?: TransactionOut[];
  /** @deprecated предпочтите initialSelected */
  initialSelectedIds?: number[];
};

const CATEGORY_PLACEHOLDER = "-";
const SHEET_BG = "#1C1B2E";
const SWIPE_CLOSE_THRESHOLD_PX = 80;
/** Как на экране транзакций: страницы по 50, догрузка по скроллу. */
const PAGE_SIZE = 50;
const EMPTY_FACET_LOADING: FilterFacetLoading = {
  items: false,
  related: false,
  transfer: false,
  categories: false,
  plans: false,
  counterparties: false,
};
const LOADING_FACETS: FilterFacetLoading = {
  items: true,
  related: true,
  transfer: true,
  categories: true,
  plans: true,
  counterparties: true,
};

function parseAmountFilter(value: string) {
  const cleaned = value.trim().replace(/\s/g, "").replace(",", ".");
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  return Math.round(num * 100);
}

function formatDateSectionHeader(dateKey: string): string {
  if (!dateKey) return "";
  const date = new Date(dateKey + "T12:00:00");
  if (Number.isNaN(date.getTime())) return dateKey;
  const currentYear = Number(todayDateKey().slice(0, 4));
  const year = date.getFullYear();
  if (year === currentYear) {
    return date.toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
  }
  const withYear = date.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return withYear.replace(/\s*г\.?\s*$/i, "");
}

function toCountMap(
  rows: { id: number; count: number }[] | undefined
): Map<number, number> {
  const map = new Map<number, number>();
  for (const row of rows ?? []) map.set(row.id, row.count);
  return map;
}

function txDateKey(tx: TransactionOut) {
  return (tx.transaction_date || "").slice(0, 10);
}

function LocalFiltersSheet({
  open,
  onClose,
  onReset,
  children,
}: {
  open: boolean;
  onClose: () => void;
  onReset: () => void;
  children: React.ReactNode;
}) {
  const safeAreaBottom = useStableSafeAreaBottom();
  const sheetRef = useRef<HTMLDivElement>(null);
  const touchStartY = useRef(0);
  const dragOffset = useRef(0);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (!open) {
      setEntered(false);
      return;
    }
    const id = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(id);
  }, [open]);

  const handleHeaderTouchStart = useCallback((e: TouchEvent) => {
    touchStartY.current = e.touches[0].clientY;
    dragOffset.current = 0;
  }, []);

  const handleHeaderTouchMove = useCallback((e: TouchEvent) => {
    const currentY = e.touches[0].clientY;
    const delta = currentY - touchStartY.current;
    if (delta > 0) {
      dragOffset.current = delta;
      const sheet = sheetRef.current;
      if (sheet) sheet.style.transform = `translateY(${delta}px)`;
    }
  }, []);

  const handleHeaderTouchEnd = useCallback(() => {
    const sheet = sheetRef.current;
    if (sheet) sheet.style.transform = "";
    if (dragOffset.current >= SWIPE_CLOSE_THRESHOLD_PX) onClose();
    dragOffset.current = 0;
  }, [onClose]);

  if (!open && !entered) return null;

  return (
    <>
      <div
        className={cn(
          "absolute inset-0 z-40 bg-black/50 transition-opacity",
          open && entered ? "opacity-100" : "opacity-0 pointer-events-none"
        )}
        aria-hidden
        onClick={onClose}
      />
      <aside
        ref={sheetRef}
        className={cn(
          "absolute inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col rounded-t-2xl shadow-xl transition-transform duration-300 ease-out",
          open && entered ? "translate-y-0" : "translate-y-full",
          !open && "pointer-events-none"
        )}
        style={{ backgroundColor: SHEET_BG }}
        aria-modal
        aria-label="Фильтры"
        role="dialog"
      >
        <div
          className="relative shrink-0 touch-none px-4 pb-2 pt-3"
          onTouchStart={handleHeaderTouchStart}
          onTouchMove={handleHeaderTouchMove}
          onTouchEnd={handleHeaderTouchEnd}
        >
          <div className="mx-auto h-1 w-10 rounded-full bg-white/25" aria-hidden />
        </div>
        <div className="scrollbar-dropdown min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pb-4 pt-1">
          {children}
        </div>
        <div
          className="shrink-0 px-4 pt-2"
          style={{
            paddingBottom:
              safeAreaBottom == null
                ? "max(0.75rem, env(safe-area-inset-bottom, 0px))"
                : `max(0.75rem, ${safeAreaBottom}px)`,
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="glass"
              onClick={() => {
                onReset();
                onClose();
              }}
              className={MOBILE_SHEET_BUTTON_CLASS}
              style={MOBILE_SHEET_GLASS_BUTTON_STYLE}
            >
              Сбросить
            </Button>
            <Button
              type="button"
              variant="authPrimary"
              onClick={onClose}
              className={MOBILE_SHEET_BUTTON_CLASS}
              style={MOBILE_SHEET_PRIMARY_BUTTON_STYLE}
            >
              Показать
            </Button>
          </div>
        </div>
      </aside>
    </>
  );
}

export function MobileTransactionPickerScreen({
  open,
  mode,
  title,
  description,
  primaryLabel,
  preset,
  onClose,
  onConfirm,
}: {
  open: boolean;
  mode: TransactionPickerMode;
  title: string;
  description?: string;
  primaryLabel?: string;
  preset?: TransactionPickerPreset;
  onClose: () => void;
  onConfirm: (selected: TransactionOut[]) => void | Promise<void>;
}) {
  const { timezone: displayTimezone } = useDisplayTimezone();
  const setMobileWizardOpen = useMobileWizardOpen()?.setMobileWizardOpen;
  const { shouldRender, panelClassName, durationMs } = useMobileSheetSlide(open);
  const safeAreaBottom = useStableSafeAreaBottom();

  const lockedTypes = preset?.transactionTypes;
  const lockedDirections = preset?.directions;
  const defaultShowActual =
    !lockedTypes || lockedTypes.includes("ACTUAL");
  const defaultShowPlanned =
    !lockedTypes || lockedTypes.includes("PLANNED");
  const lockedStatus = preset?.status;
  const defaultPlanMissing = Boolean(preset?.planMissing);
  const defaultRealizeLinkFilter: "missing" | "present" | null =
    preset?.realizeLinkFilter === undefined
      ? "missing"
      : preset.realizeLinkFilter;

  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [selectedDirections, setSelectedDirections] = useState<
    Set<TransactionOut["direction"]>
  >(() => new Set());
  const [amountFrom, setAmountFrom] = useState("");
  const [amountTo, setAmountTo] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [selectedCurrencyCodes, setSelectedCurrencyCodes] = useState<Set<string>>(
    () => new Set()
  );
  const [selectedItemIds, setSelectedItemIds] = useState<Set<number>>(() => new Set());
  const [itemFilterResetKey, setItemFilterResetKey] = useState(0);
  const [selectedRelatedItemIds, setSelectedRelatedItemIds] = useState<Set<number>>(
    () => new Set()
  );
  const [selectedTransferDestinationItemIds, setSelectedTransferDestinationItemIds] =
    useState<Set<number>>(() => new Set());
  const [selectedCategoryFilterKeys, setSelectedCategoryFilterKeys] = useState<
    Set<string>
  >(() => new Set());
  const [selectedPlanIds, setSelectedPlanIds] = useState<Set<number>>(() => new Set());
  const [planPresetFilter, setPlanPresetFilter] = useState<
    "total" | "realized" | "overdue" | "upcoming" | "deleted" | null
  >(null);
  const [planMissing, setPlanMissing] = useState(defaultPlanMissing);
  const [realizeLinkFilter, setRealizeLinkFilter] = useState<
    "missing" | "present" | null
  >(defaultRealizeLinkFilter);
  const [planFilterResetKey, setPlanFilterResetKey] = useState(0);
  const [selectedCounterpartyIds, setSelectedCounterpartyIds] = useState<Set<number>>(
    () => new Set()
  );
  const [counterpartyMissing, setCounterpartyMissing] = useState(false);
  const [commentFilter, setCommentFilter] = useState("");
  const [showConfirmed, setShowConfirmed] = useState(true);
  const [showUnconfirmed, setShowUnconfirmed] = useState(true);
  const [showActual, setShowActual] = useState(defaultShowActual);
  const [showPlanned, setShowPlanned] = useState(defaultShowPlanned);
  const [showPlannedRealized, setShowPlannedRealized] = useState(false);
  const [showPlannedUnrealized, setShowPlannedUnrealized] = useState(defaultShowPlanned);
  const [showActive, setShowActive] = useState(true);
  const [showDeleted, setShowDeleted] = useState(false);
  const [showCheckpoints, setShowCheckpoints] = useState(false);

  const [items, setItems] = useState<ItemOut[]>([]);
  const [counterparties, setCounterparties] = useState<CounterpartyOut[]>([]);
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [plans, setPlans] = useState<PlanOut[]>([]);
  const [txs, setTxs] = useState<TransactionOut[]>([]);
  const [txCursor, setTxCursor] = useState<string | null>(null);
  const [hasMoreTxs, setHasMoreTxs] = useState(false);
  const [loading, setLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [refsLoading, setRefsLoading] = useState(false);
  const [error, setError] = useToastErrorState();
  const [busy, setBusy] = useState(false);
  const txRequestIdRef = useRef(0);
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const [facetLoading, setFacetLoading] =
    useState<FilterFacetLoading>(EMPTY_FACET_LOADING);
  const [itemTxCounts, setItemTxCounts] = useState<Map<number, number>>(() => new Map());
  const [relatedItemTxCounts, setRelatedItemTxCounts] = useState<Map<number, number>>(
    () => new Map()
  );
  const [transferDestinationTxCounts, setTransferDestinationTxCounts] = useState<
    Map<number, number>
  >(() => new Map());
  const [categoryIdCounts, setCategoryIdCounts] = useState<Map<number, number>>(
    () => new Map()
  );
  const [planTxCounts, setPlanTxCounts] = useState<Map<number, number>>(() => new Map());
  const [counterpartyTxCounts, setCounterpartyTxCounts] = useState<Map<number, number>>(
    () => new Map()
  );
  const [selectedById, setSelectedById] = useState<Map<number, TransactionOut>>(
    () => new Map()
  );
  const { baseCurrency } = useBaseCurrency();
  const [rateByCode, setRateByCode] = useState<Record<string, number>>({ RUB: 1 });

  const getRubEquivalentCents = (tx: TransactionOut, code: string) => {
    const normalized = code.toUpperCase();
    if (normalized === baseCurrency) return tx.amount;
    const fromRate = normalized === "RUB" ? 1 : rateByCode[normalized];
    const baseRate = baseCurrency === "RUB" ? 1 : rateByCode[baseCurrency];
    if (!fromRate || !baseRate || fromRate <= 0 || baseRate <= 0) return null;
    return Math.round((tx.amount * fromRate) / baseRate);
  };

  const exclude = useMemo(
    () => new Set(preset?.excludeIds ?? []),
    [preset?.excludeIds]
  );

  const applyPresetDefaults = useCallback(() => {
    setSelectedDirections(new Set(lockedDirections ?? []));
    setAmountFrom("");
    setAmountTo("");
    setDateFrom("");
    setDateTo("");
    setSelectedCurrencyCodes(new Set());
    setSelectedItemIds(new Set());
    setItemFilterResetKey((k) => k + 1);
    setSelectedRelatedItemIds(new Set());
    setSelectedTransferDestinationItemIds(new Set());
    setSelectedCategoryFilterKeys(new Set());
    setSelectedPlanIds(new Set());
    setPlanPresetFilter(null);
    setPlanMissing(defaultPlanMissing);
    setRealizeLinkFilter(defaultRealizeLinkFilter);
    setPlanFilterResetKey((k) => k + 1);
    setSelectedCounterpartyIds(new Set());
    setCounterpartyMissing(false);
    setCommentFilter("");
    setShowConfirmed(true);
    setShowUnconfirmed(true);
    setShowActual(defaultShowActual);
    setShowPlanned(defaultShowPlanned);
    setShowPlannedRealized(false);
    setShowPlannedUnrealized(defaultShowPlanned);
    setShowActive(true);
    setShowDeleted(false);
    setShowCheckpoints(false);
    setSearch("");
    setSearchOpen(false);
  }, [
    defaultPlanMissing,
    defaultRealizeLinkFilter,
    defaultShowActual,
    defaultShowPlanned,
    lockedDirections,
  ]);

  useEffect(() => {
    if (!open) return;
    applyPresetDefaults();
    setError(null);
    setBusy(false);
    setFiltersOpen(false);
    const initial = new Map<number, TransactionOut>();
    if (preset?.initialSelected?.length) {
      for (const tx of preset.initialSelected) initial.set(tx.id, tx);
    } else {
      for (const id of preset?.initialSelectedIds ?? []) {
        initial.set(id, { id } as TransactionOut);
      }
    }
    setSelectedById(initial);
  }, [open, applyPresetDefaults, preset?.initialSelected, preset?.initialSelectedIds]);

  useEffect(() => {
    if (!shouldRender) return;
    setMobileWizardOpen?.(true);
    return () => setMobileWizardOpen?.(false);
  }, [shouldRender, setMobileWizardOpen]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetchFxRates()
      .then((rates) => {
        if (cancelled) return;
        const next: Record<string, number> = { RUB: 1 };
        rates.forEach((rate) => {
          next[rate.char_code] = rate.rate;
        });
        setRateByCode(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open]);

  // Enforce locked transaction types from preset.
  useEffect(() => {
    if (!open || !lockedTypes) return;
    if (!lockedTypes.includes("ACTUAL") && showActual) setShowActual(false);
    if (!lockedTypes.includes("PLANNED") && showPlanned) {
      setShowPlanned(false);
      setShowPlannedRealized(false);
      setShowPlannedUnrealized(false);
    }
  }, [open, lockedTypes, showActual, showPlanned]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setRefsLoading(true);
    void (async () => {
      try {
        const [loadedItems, cps, cats, loadedPlans] = await Promise.all([
          fetchItems({ includeArchived: true, includeClosed: true }),
          fetchCounterparties({ include_deleted: true }),
          fetchCategories(),
          fetchPlans().catch(() => [] as PlanOut[]),
        ]);
        if (cancelled) return;
        setItems(loadedItems);
        setCounterparties(cps);
        setCategories(cats);
        setPlans(loadedPlans);
      } catch (cause) {
        if (!cancelled) {
          setError(
            cause instanceof Error ? cause.message : "Не удалось загрузить справочники"
          );
        }
      } finally {
        if (!cancelled) setRefsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  const normalizeCategoryValue = useCallback((value: string) => {
    const trimmed = value.trim();
    if (!trimmed || trimmed === CATEGORY_PLACEHOLDER) return "";
    return trimmed;
  }, []);

  const categoryLookup = useMemo(
    () => buildCategoryLookup(categories),
    [categories]
  );

  const filterCategoryPaths = useMemo(
    () => buildCategoryPaths(categories),
    [categories]
  );

  const categoryFilterPathByKey = useMemo(() => {
    return new Map(
      filterCategoryPaths.map((option) => [
        makeCategoryPathKey(
          normalizeCategoryValue(option.l1),
          normalizeCategoryValue(option.l2),
          normalizeCategoryValue(option.l3)
        ),
        option,
      ])
    );
  }, [filterCategoryPaths, normalizeCategoryValue]);

  const selectedCategoryFilterOptions = useMemo(() => {
    const options: { l1: string; l2: string; l3: string }[] = [];
    selectedCategoryFilterKeys.forEach((key) => {
      const option = categoryFilterPathByKey.get(key);
      if (option) options.push(option);
    });
    return options;
  }, [selectedCategoryFilterKeys, categoryFilterPathByKey]);

  const categoryFilterIds = useMemo(() => {
    if (selectedCategoryFilterOptions.length === 0) return [] as number[];
    const ids: number[] = [];
    categoryLookup.idToPath.forEach((path, id) => {
      const [l1 = "", l2 = "", l3 = ""] = path;
      const matches = selectedCategoryFilterOptions.some((option) => {
        if (option.l1 !== l1) return false;
        if (option.l2 !== CATEGORY_PLACEHOLDER && option.l2 !== l2) return false;
        if (option.l3 !== CATEGORY_PLACEHOLDER && option.l3 !== l3) return false;
        return true;
      });
      if (matches) ids.push(id);
    });
    return ids;
  }, [categoryLookup.idToPath, selectedCategoryFilterOptions]);

  const categoryTxCounts = useMemo(() => {
    const map = new Map<string, number>();
    categoryIdCounts.forEach((count, id) => {
      const path = categoryLookup.idToPath.get(id);
      if (!path) return;
      const key = makeCategoryPathKey(
        normalizeCategoryValue(path[0] ?? ""),
        normalizeCategoryValue(path[1] ?? ""),
        normalizeCategoryValue(path[2] ?? "")
      );
      map.set(key, (map.get(key) ?? 0) + count);
    });
    return map;
  }, [categoryIdCounts, categoryLookup.idToPath, normalizeCategoryValue]);

  const getCategoryLines = useCallback(
    (categoryId: number | null): [string, string, string] => {
      if (categoryId == null) {
        return [CATEGORY_PLACEHOLDER, CATEGORY_PLACEHOLDER, CATEGORY_PLACEHOLDER];
      }
      const path = categoryLookup.idToPath.get(categoryId) ?? [];
      return [
        path[0] || CATEGORY_PLACEHOLDER,
        path[1] || CATEGORY_PLACEHOLDER,
        path[2] || CATEGORY_PLACEHOLDER,
      ];
    },
    [categoryLookup.idToPath]
  );

  const itemsById = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items]
  );
  const counterpartiesById = useMemo(
    () => new Map(counterparties.map((cp) => [cp.id, cp])),
    [counterparties]
  );
  const selectableCounterparties = useMemo(
    () => counterparties.filter((cp) => !cp.deleted_at),
    [counterparties]
  );
  const currencyOptions = useMemo(() => {
    const values = new Set<string>();
    items.forEach((item) => {
      if (item.currency_code) values.add(item.currency_code);
    });
    return Array.from(values).sort((a, b) => a.localeCompare(b, "ru"));
  }, [items]);

  const getItemCounterparty = useCallback(
    (id: number | null | undefined) => {
      if (!id) return null;
      const cpId = itemsById.get(id)?.counterparty_id;
      if (!cpId) return null;
      return counterpartiesById.get(cpId) ?? null;
    },
    [itemsById, counterpartiesById]
  );

  const itemBankLogoUrl = useCallback(
    (id: number | null | undefined) => {
      const cp = getItemCounterparty(id);
      if (!cp) return null;
      return getCounterpartyImageUrlCandidates(cp, API_BASE)[0] ?? null;
    },
    [getItemCounterparty]
  );

  const itemBankName = useCallback(
    (id: number | null | undefined) => {
      if (!id) return "";
      const cpId = itemsById.get(id)?.counterparty_id;
      if (!cpId) return "";
      const cp = counterpartiesById.get(cpId);
      if (!cp) return "";
      return buildCounterpartyDisplayName(cp);
    },
    [itemsById, counterpartiesById]
  );

  const getItemDisplayBalanceCents = useCallback(
    (item: ItemOut) => {
      if (item.type_code === "bank_card" && item.card_account_id) {
        const linked = itemsById.get(item.card_account_id);
        if (linked) return getItemPrimaryValueCents(linked);
      }
      return getItemPrimaryValueCents(item);
    },
    [itemsById]
  );

  const resolveItemEffectiveKind = useCallback(
    (item: ItemOut) => getEffectiveItemKind(item, item.current_value_rub),
    []
  );

  const itemName = useCallback(
    (id: number | null | undefined) => {
      if (!id) return "-";
      return itemsById.get(id)?.name ?? `#${id}`;
    },
    [itemsById]
  );

  const statusFilter = useMemo(() => {
    if (lockedStatus?.length) return lockedStatus;
    const values: TransactionOut["status"][] = [];
    const allowConfirmed = showActual || (showPlanned && showPlannedUnrealized);
    if (allowConfirmed) {
      if (showConfirmed) values.push("CONFIRMED");
      if (showUnconfirmed) values.push("UNCONFIRMED");
    }
    if (showPlanned && showPlannedRealized) values.push("REALIZED");
    return values;
  }, [
    lockedStatus,
    showActual,
    showConfirmed,
    showPlanned,
    showPlannedRealized,
    showPlannedUnrealized,
    showUnconfirmed,
  ]);

  const transactionTypeFilter = useMemo(() => {
    if (lockedTypes?.length) return lockedTypes;
    const values: TransactionType[] = [];
    if (showActual) values.push("ACTUAL");
    if (showPlanned) values.push("PLANNED");
    return values;
  }, [lockedTypes, showActual, showPlanned]);

  const directionFilter = useMemo(() => {
    if (lockedDirections?.length) return lockedDirections;
    if (selectedDirections.size === 0) return undefined;
    return Array.from(selectedDirections);
  }, [lockedDirections, selectedDirections]);

  const { itemFilterIds, cardItemFilterIds } = useMemo(() => {
    if (selectedItemIds.size === 0) {
      return { itemFilterIds: [] as number[], cardItemFilterIds: [] as number[] };
    }
    const itemIds: number[] = [];
    const cardIds: number[] = [];
    selectedItemIds.forEach((id) => {
      const item = itemsById.get(id);
      if (item?.type_code === "bank_card" && item.card_account_id) cardIds.push(id);
      else itemIds.push(id);
    });
    return { itemFilterIds: itemIds, cardItemFilterIds: cardIds };
  }, [itemsById, selectedItemIds]);

  const currencyItemIds = useMemo(() => {
    if (selectedCurrencyCodes.size === 0) return [] as number[];
    return items
      .filter((item) => selectedCurrencyCodes.has(item.currency_code))
      .map((item) => item.id);
  }, [items, selectedCurrencyCodes]);

  const queryParams = useMemo((): Omit<FetchTransactionsPageParams, "limit" | "cursor"> => {
    const includeDeleted = showActive && showDeleted;
    const deletedOnly = showDeleted && !showActive;
    return {
      include_deleted: includeDeleted || undefined,
      deleted_only: deletedOnly || undefined,
      date_from: dateFrom || undefined,
      date_to: dateTo || undefined,
      status: statusFilter.length ? statusFilter : undefined,
      direction: directionFilter,
      transaction_type: transactionTypeFilter.length ? transactionTypeFilter : undefined,
      item_ids: itemFilterIds.length ? itemFilterIds : undefined,
      card_item_ids: cardItemFilterIds.length ? cardItemFilterIds : undefined,
      currency_item_ids: currencyItemIds.length ? currencyItemIds : undefined,
      category_ids: categoryFilterIds.length ? categoryFilterIds : undefined,
      counterparty_ids:
        counterpartyMissing || selectedCounterpartyIds.size === 0
          ? undefined
          : Array.from(selectedCounterpartyIds),
      counterparty_missing: counterpartyMissing || undefined,
      plan_ids:
        planMissing || selectedPlanIds.size === 0
          ? undefined
          : Array.from(selectedPlanIds),
      plan_missing: planMissing || undefined,
      realize_link_missing: realizeLinkFilter === "missing" || undefined,
      realize_link_present: realizeLinkFilter === "present" || undefined,
      comment_query: commentFilter.trim() || undefined,
      search_query: search.trim() || undefined,
      related_item_ids:
        selectedRelatedItemIds.size > 0
          ? Array.from(selectedRelatedItemIds)
          : undefined,
      transfer_destination_item_ids:
        selectedTransferDestinationItemIds.size > 0
          ? Array.from(selectedTransferDestinationItemIds)
          : undefined,
      min_amount: parseAmountFilter(amountFrom) ?? undefined,
      max_amount: parseAmountFilter(amountTo) ?? undefined,
    };
  }, [
    amountFrom,
    amountTo,
    cardItemFilterIds,
    categoryFilterIds,
    commentFilter,
    counterpartyMissing,
    currencyItemIds,
    dateFrom,
    dateTo,
    directionFilter,
    itemFilterIds,
    planMissing,
    realizeLinkFilter,
    search,
    selectedCounterpartyIds,
    selectedPlanIds,
    selectedRelatedItemIds,
    selectedTransferDestinationItemIds,
    showActive,
    showDeleted,
    statusFilter,
    transactionTypeFilter,
  ]);

  const queryDisabled =
    (!showActive && !showDeleted) ||
    statusFilter.length === 0 ||
    transactionTypeFilter.length === 0;

  const loadList = useCallback(
    async ({
      cursor = null,
      append = false,
    }: {
      cursor?: string | null;
      append?: boolean;
    } = {}) => {
      if (!open || queryDisabled) {
        setTxs([]);
        setTxCursor(null);
        setHasMoreTxs(false);
        setLoading(false);
        setIsLoadingMore(false);
        return;
      }
      const requestId = (txRequestIdRef.current += 1);
      if (append) {
        setIsLoadingMore(true);
      } else {
        setLoading(true);
        setIsLoadingMore(false);
      }
      setError(null);
      try {
        const page = await fetchTransactionsPage({
          ...queryParams,
          limit: PAGE_SIZE,
          cursor: cursor ?? undefined,
        });
        if (requestId !== txRequestIdRef.current) return;
        const list = page.items.filter((tx) => !exclude.has(tx.id));
        setTxs((prev) => (append ? [...prev, ...list] : list));
        setTxCursor(page.next_cursor);
        setHasMoreTxs(page.has_more);
        setSelectedById((prev) => {
          if (prev.size === 0) return prev;
          const next = new Map(prev);
          for (const tx of list) {
            if (next.has(tx.id)) next.set(tx.id, tx);
          }
          return next;
        });
      } catch (cause) {
        if (requestId !== txRequestIdRef.current) return;
        if (!append) setTxs([]);
        setError(
          cause instanceof Error ? cause.message : "Не удалось загрузить операции"
        );
      } finally {
        if (requestId !== txRequestIdRef.current) return;
        if (append) {
          setIsLoadingMore(false);
        } else {
          setLoading(false);
        }
      }
    },
    [open, queryDisabled, queryParams, exclude]
  );

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => void loadList({ append: false }), 220);
    return () => window.clearTimeout(t);
  }, [open, loadList]);

  const handleLoadMore = useCallback(() => {
    if (!hasMoreTxs || isLoadingMore || loading || !txCursor) return;
    void loadList({ cursor: txCursor, append: true });
  }, [hasMoreTxs, isLoadingMore, loading, txCursor, loadList]);

  useEffect(() => {
    if (!open || queryDisabled) return;
    let cancelled = false;
    setFacetLoading(LOADING_FACETS);
    void fetchTransactionFilterFacets(queryParams)
      .then((facets) => {
        if (cancelled) return;
        setItemTxCounts(toCountMap(facets.items));
        setRelatedItemTxCounts(toCountMap(facets.related_items));
        setTransferDestinationTxCounts(toCountMap(facets.transfer_destinations));
        setCategoryIdCounts(toCountMap(facets.categories));
        setPlanTxCounts(toCountMap(facets.plans));
        setCounterpartyTxCounts(toCountMap(facets.counterparties));
      })
      .catch(() => {
        /* facets optional */
      })
      .finally(() => {
        if (!cancelled) setFacetLoading(EMPTY_FACET_LOADING);
      });
    return () => {
      cancelled = true;
    };
  }, [open, queryDisabled, queryParams]);

  const daySections = useMemo(() => {
    const byDay = new Map<string, TransactionOut[]>();
    for (const tx of txs) {
      const key = txDateKey(tx) || "unknown";
      const bucket = byDay.get(key);
      if (bucket) bucket.push(tx);
      else byDay.set(key, [tx]);
    }
    return Array.from(byDay.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([dateKey, dayTxs]) => ({
        dateKey,
        txs: dayTxs.sort((a, b) =>
          (b.transaction_date || "").localeCompare(a.transaction_date || "")
        ),
      }));
  }, [txs]);

  useEffect(() => {
    if (!open || !hasMoreTxs || loading) return;
    const el = loadMoreSentinelRef.current;
    const root = listScrollRef.current;
    if (!el || !root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) handleLoadMore();
      },
      { root, rootMargin: "240px", threshold: 0 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [open, hasMoreTxs, handleLoadMore, txs.length, loading]);

  const hasAnyFilter = useMemo(() => {
    return Boolean(
      dateFrom ||
        dateTo ||
        selectedDirections.size > 0 ||
        amountFrom ||
        amountTo ||
        selectedCurrencyCodes.size > 0 ||
        selectedItemIds.size > 0 ||
        selectedRelatedItemIds.size > 0 ||
        selectedTransferDestinationItemIds.size > 0 ||
        selectedCategoryFilterKeys.size > 0 ||
        selectedPlanIds.size > 0 ||
        planMissing !== defaultPlanMissing ||
        realizeLinkFilter !== defaultRealizeLinkFilter ||
        selectedCounterpartyIds.size > 0 ||
        counterpartyMissing ||
        commentFilter.trim() ||
        search.trim() ||
        showActual !== defaultShowActual ||
        showPlanned !== defaultShowPlanned ||
        !showConfirmed ||
        !showUnconfirmed ||
        showDeleted ||
        !showActive
    );
  }, [
    amountFrom,
    amountTo,
    commentFilter,
    counterpartyMissing,
    dateFrom,
    dateTo,
    defaultPlanMissing,
    defaultRealizeLinkFilter,
    defaultShowActual,
    defaultShowPlanned,
    planMissing,
    realizeLinkFilter,
    search,
    selectedCategoryFilterKeys,
    selectedCounterpartyIds,
    selectedCurrencyCodes,
    selectedDirections,
    selectedItemIds,
    selectedPlanIds,
    selectedRelatedItemIds,
    selectedTransferDestinationItemIds,
    showActive,
    showActual,
    showConfirmed,
    showDeleted,
    showPlanned,
    showUnconfirmed,
  ]);

  const toggleDirectionFilter = (direction: TransactionOut["direction"]) => {
    if (lockedDirections?.length) return;
    setSelectedDirections((prev) => {
      const next = new Set(prev);
      if (next.has(direction)) next.delete(direction);
      else next.add(direction);
      return next;
    });
  };

  const toggleCurrencySelection = (code: string) => {
    setSelectedCurrencyCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const toggleCategoryFilterSelection = (path: {
    l1: string;
    l2: string;
    l3: string;
  }) => {
    const key = makeCategoryPathKey(
      normalizeCategoryValue(path.l1),
      normalizeCategoryValue(path.l2),
      normalizeCategoryValue(path.l3)
    );
    setSelectedCategoryFilterKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const resetItemFilters = () => {
    setSelectedItemIds(new Set());
    setItemFilterResetKey((k) => k + 1);
  };

  const resetCategoryFilters = () => setSelectedCategoryFilterKeys(new Set());
  const resetCounterpartyFilters = () => {
    setSelectedCounterpartyIds(new Set());
    setCounterpartyMissing(false);
  };

  const toggle = (tx: TransactionOut) => {
    if (mode === "single") {
      setSelectedById(new Map([[tx.id, tx]]));
      return;
    }
    setSelectedById((prev) => {
      const next = new Map(prev);
      if (next.has(tx.id)) next.delete(tx.id);
      else next.set(tx.id, tx);
      return next;
    });
  };

  const confirm = async () => {
    const chosen = Array.from(selectedById.values()).filter((tx) =>
      Boolean(tx.transaction_date)
    );
    if (chosen.length === 0) {
      setError(mode === "single" ? "Выберите операцию" : "Выберите хотя бы одну операцию");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onConfirm(mode === "single" ? chosen.slice(0, 1) : chosen);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось сохранить");
    } finally {
      setBusy(false);
    }
  };

  const count = selectedById.size;
  const baseLabel =
    primaryLabel ??
    (mode === "single"
      ? "Выбрать"
      : count > 0
        ? `Прикрепить (${count})`
        : "Прикрепить");
  const label =
    primaryLabel && mode === "multi" && count > 0
      ? `${primaryLabel} (${count})`
      : baseLabel;

  if (!shouldRender || typeof document === "undefined") return null;

  const content = (
    <MobileAppOverlayFrame
      ariaLabel={title}
      panelClassName={panelClassName}
      durationMs={durationMs}
      onBackdropClick={onClose}
    >
      <div className="relative flex min-h-0 flex-1 flex-col">
        <header className="flex shrink-0 items-start gap-2 px-4 pb-1 pt-4">
          <div className="min-w-0 flex-1 pt-1">
            <h2
              className="text-[22px] font-semibold leading-[26px] tracking-[-0.4px]"
              style={{ color: ACTIVE_TEXT_DARK }}
            >
              {title}
            </h2>
            {description ? (
              <p className="mt-1.5 text-sm leading-5" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                {description}
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              aria-label={searchOpen ? "Скрыть поиск" : "Поиск транзакций"}
              aria-pressed={searchOpen}
              onClick={() => {
                setSearchOpen((prev) => {
                  if (prev) setSearch("");
                  return !prev;
                });
              }}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-[9px] text-white/85 transition-colors active:scale-95"
              style={{ backgroundColor: searchOpen ? ACCENT : ACCENT_FILL_LIGHT }}
            >
              <SearchIcon size={20} />
            </button>
            <IconButton
              type="button"
              aria-label="Закрыть"
              onClick={onClose}
              appearance="default"
              className="size-9"
            >
              <Image
                src="/images/chat-controls/close.png"
                alt=""
                width={20}
                height={20}
                unoptimized
                className="size-5 object-contain"
              />
            </IconButton>
          </div>
        </header>

        {searchOpen ? (
          <div className="shrink-0 px-4 pb-1 pt-1">
            <MobileSearchField
              value={search}
              onChange={setSearch}
              placeholder="Поиск"
              aria-label="Поиск транзакций"
              autoFocus
              className="w-full"
            />
          </div>
        ) : null}

        <div className="shrink-0 px-4">
          <TransactionsMobileFilterBar
            filtersActive={hasAnyFilter}
            selectedDirections={selectedDirections}
            dateFrom={dateFrom}
            dateTo={dateTo}
            accountActive={selectedItemIds.size > 0}
            categoryActive={selectedCategoryFilterKeys.size > 0}
            onOpenFilters={() => setFiltersOpen(true)}
            onToggleDirection={toggleDirectionFilter}
            onChangeDates={(from, to) => {
              setDateFrom(from);
              setDateTo(to);
            }}
            items={items}
            selectedItemIds={selectedItemIds}
            onToggleItemId={(id) => {
              setSelectedItemIds((prev) => {
                const next = new Set(prev);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              });
            }}
            getCounterpartyForItemId={getItemCounterparty}
            apiBase={API_BASE}
            categoryNodes={categories}
            selectedCategoryFilterKeys={selectedCategoryFilterKeys}
            onToggleCategoryPath={toggleCategoryFilterSelection}
            normalizeCategoryValue={normalizeCategoryValue}
            itemTxCounts={itemTxCounts}
            categoryTxCounts={categoryTxCounts}
          />
        </div>

        <div
          ref={listScrollRef}
          className="scrollbar-dropdown min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-4 pb-4 pt-2"
        >
          {loading || refsLoading ? (
            <p className="py-10 text-center text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
              Загрузка…
            </p>
          ) : daySections.length === 0 ? (
            <p className="py-10 text-center text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
              {hasAnyFilter
                ? "Отсутствуют транзакции, подходящие под установленные фильтры"
                : "Нет операций"}
            </p>
          ) : (
            <div className="flex flex-col gap-8">
              {daySections.map(({ dateKey, txs: dayTxs }) => (
                <section key={dateKey} className="flex flex-col gap-3">
                  <h2 className="text-[22px] font-semibold leading-[23px] tracking-[-0.3px] text-white/95">
                    {formatDateSectionHeader(dateKey)}
                  </h2>
                  <div className="flex flex-col gap-3">
                    {dayTxs.map((tx) => {
                      const selected = selectedById.has(tx.id);
                      return (
                        <div
                          key={tx.id}
                          className="relative rounded-[12px] border-2 p-px transition-colors"
                          style={{
                            borderColor: selected ? ACCENT : "transparent",
                          }}
                        >
                          {mode === "multi" || selected ? (
                            <span
                              className="pointer-events-none absolute -right-1.5 -top-2 z-10 grid size-6 place-items-center rounded-full border-2"
                              style={{
                                backgroundColor: selected ? ACCENT : MODAL_BG,
                                borderColor: selected ? ACCENT : "rgba(255,255,255,0.22)",
                                color: "#fff",
                              }}
                              aria-hidden
                            >
                              {selected ? (
                                <Check className="size-3.5" strokeWidth={3} />
                              ) : null}
                            </span>
                          ) : null}
                          <TransactionMobileCard
                            tx={tx}
                            counterparty={
                              tx.counterparty_id != null
                                ? counterpartiesById.get(tx.counterparty_id) ?? null
                                : null
                            }
                            itemName={itemName}
                            categoryLookup={categoryLookup}
                            getCategoryLines={getCategoryLines}
                            itemsById={itemsById}
                            getItemCounterparty={getItemCounterparty}
                            apiBase={API_BASE}
                            getRubEquivalentCents={getRubEquivalentCents}
                            onActivate={() => toggle(tx)}
                            actionsDisabled
                            dateContext="list"
                          />
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
              {hasMoreTxs ? (
                <div
                  ref={loadMoreSentinelRef}
                  className="flex h-10 items-center justify-center"
                  aria-hidden={!isLoadingMore}
                >
                  {isLoadingMore ? (
                    <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                      Загрузка…
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}
        </div>

        <div
          className="shrink-0 border-t border-white/10 px-4 pt-3"
          style={{
            paddingBottom:
              safeAreaBottom == null
                ? "max(0.75rem, env(safe-area-inset-bottom, 0px))"
                : `max(0.75rem, ${safeAreaBottom}px)`,
          }}
        >
          <Button
            type="button"
            variant="authPrimary"
            disabled={busy || count === 0}
            onClick={() => void confirm()}
            className={MOBILE_SHEET_BUTTON_CLASS + " w-full"}
            style={MOBILE_SHEET_PRIMARY_BUTTON_STYLE}
          >
            {busy ? "Сохранение…" : label}
          </Button>
        </div>

        <LocalFiltersSheet
          open={filtersOpen}
          onClose={() => setFiltersOpen(false)}
          onReset={applyPresetDefaults}
        >
          <TransactionsMobileFiltersForm
            displayTimezone={displayTimezone}
            selectedDirections={selectedDirections}
            setSelectedDirections={setSelectedDirections}
            amountFrom={amountFrom}
            setAmountFrom={setAmountFrom}
            amountTo={amountTo}
            setAmountTo={setAmountTo}
            dateFrom={dateFrom}
            dateTo={dateTo}
            setDateFrom={setDateFrom}
            setDateTo={setDateTo}
            currencyOptions={currencyOptions}
            selectedCurrencyCodes={selectedCurrencyCodes}
            toggleCurrencySelection={toggleCurrencySelection}
            setSelectedCurrencyCodes={setSelectedCurrencyCodes}
            itemsForSelector={items}
            selectedItemIds={selectedItemIds}
            setSelectedItemIds={setSelectedItemIds}
            itemFilterResetKey={itemFilterResetKey}
            resetItemFilters={resetItemFilters}
            selectedRelatedItemIds={selectedRelatedItemIds}
            setSelectedRelatedItemIds={setSelectedRelatedItemIds}
            selectedTransferDestinationItemIds={selectedTransferDestinationItemIds}
            setSelectedTransferDestinationItemIds={setSelectedTransferDestinationItemIds}
            getItemTypeLabel={getItemTypeLabel}
            resolveItemEffectiveKind={resolveItemEffectiveKind}
            getCounterpartyForItemId={getItemCounterparty}
            apiBase={API_BASE}
            itemBankLogoUrl={itemBankLogoUrl}
            itemBankName={itemBankName}
            getItemDisplayBalanceCents={getItemDisplayBalanceCents}
            itemTxCounts={itemTxCounts}
            relatedItemTxCounts={relatedItemTxCounts}
            transferDestinationTxCounts={transferDestinationTxCounts}
            categoryNodes={categories}
            selectedCategoryFilterKeys={selectedCategoryFilterKeys}
            toggleCategoryFilterSelection={toggleCategoryFilterSelection}
            resetCategoryFilters={resetCategoryFilters}
            categoryTxCounts={categoryTxCounts}
            plans={plans}
            selectedPlanIds={selectedPlanIds}
            setSelectedPlanIds={setSelectedPlanIds}
            setPlanPresetFilter={setPlanPresetFilter}
            planMissing={planMissing}
            setPlanMissing={setPlanMissing}
            realizeLinkFilter={realizeLinkFilter}
            setRealizeLinkFilter={setRealizeLinkFilter}
            planFilterResetKey={planFilterResetKey}
            setPlanFilterResetKey={setPlanFilterResetKey}
            planTxCounts={planTxCounts}
            selectableCounterparties={selectableCounterparties}
            selectedCounterpartyIds={selectedCounterpartyIds}
            setSelectedCounterpartyIds={setSelectedCounterpartyIds}
            counterpartyMissing={counterpartyMissing}
            setCounterpartyMissing={setCounterpartyMissing}
            resetCounterpartyFilters={resetCounterpartyFilters}
            counterpartyTxCounts={counterpartyTxCounts}
            facetLoading={facetLoading}
            commentFilter={commentFilter}
            setCommentFilter={setCommentFilter}
            showConfirmed={showConfirmed}
            setShowConfirmed={setShowConfirmed}
            showUnconfirmed={showUnconfirmed}
            setShowUnconfirmed={setShowUnconfirmed}
            showActual={showActual}
            setShowActual={
              lockedTypes && !lockedTypes.includes("ACTUAL")
                ? () => undefined
                : setShowActual
            }
            showPlanned={showPlanned}
            setShowPlanned={
              lockedTypes && !lockedTypes.includes("PLANNED")
                ? () => undefined
                : setShowPlanned
            }
            showPlannedRealized={showPlannedRealized}
            setShowPlannedRealized={setShowPlannedRealized}
            showPlannedUnrealized={showPlannedUnrealized}
            setShowPlannedUnrealized={setShowPlannedUnrealized}
            defaultShowActual={defaultShowActual}
            defaultShowPlannedRealized={false}
            defaultShowPlannedUnrealized={defaultShowPlanned}
            showActive={showActive}
            setShowActive={setShowActive}
            showDeleted={showDeleted}
            setShowDeleted={setShowDeleted}
            showCheckpoints={showCheckpoints}
            setShowCheckpoints={setShowCheckpoints}
            normalizeCategoryValue={normalizeCategoryValue}
          />
        </LocalFiltersSheet>
      </div>
    </MobileAppOverlayFrame>
  );

  return createPortal(content, document.body);
}
