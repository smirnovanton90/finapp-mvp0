import type { TransactionOut } from "@/lib/api";

export type PersistedTxFilters = {
  v: 1;
  dateFrom: string;
  dateTo: string;
  amountFrom: string;
  amountTo: string;
  selectedDirections: TransactionOut["direction"][];
  selectedCurrencyCodes: string[];
  selectedItemIds: number[];
  selectedRelatedItemIds: number[];
  selectedTransferDestinationItemIds: number[];
  selectedCategoryFilterKeys: string[];
  /** @deprecated use planIdFilter */
  chainIdFilter?: number | null;
  planIdFilter: number | null;
  /** Несколько планов. В старых сохранениях — selectedChainIds. */
  selectedChainIds?: number[];
  selectedPlanIds?: number[];
  /** @deprecated use planMissing */
  chainMissing?: boolean;
  planMissing: boolean;
  /** Фильтр связи план↔факт: нет связи / есть связь. */
  realizeLinkFilter?: "missing" | "present" | null;
  /** Открытые плановые: просрочены или ещё не наступили. */
  dueFilter?: "overdue" | "not_overdue" | null;
  /** @deprecated use planPresetFilter */
  chainPresetFilter?: "total" | "realized" | "overdue" | "upcoming" | "deleted" | null;
  planPresetFilter: "total" | "realized" | "overdue" | "upcoming" | "deleted" | null;
  selectedCounterpartyIds: number[];
  counterpartyMissing: boolean;
  commentFilter: string;
  showConfirmed: boolean;
  showUnconfirmed: boolean;
  showActual: boolean;
  showPlanned: boolean;
  showPlannedRealized: boolean;
  showPlannedUnrealized: boolean;
  showActive: boolean;
  showDeleted: boolean;
  showCheckpoints: boolean;
  transactionIdsFilter: number[];
  creatorFilter?: string[];
};

export function txFiltersStorageKey(view: string) {
  return `finatik.transactions.filters.${view}`;
}

export function loadTxFilters(key: string): PersistedTxFilters | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedTxFilters;
    if (!parsed || parsed.v !== 1) return null;
    // migrate chain → plan fields
    if (parsed.planIdFilter == null && parsed.chainIdFilter != null) {
      parsed.planIdFilter = parsed.chainIdFilter;
    }
    if (parsed.selectedPlanIds == null && parsed.selectedChainIds) {
      parsed.selectedPlanIds = parsed.selectedChainIds;
    }
    if (parsed.planMissing == null && parsed.chainMissing != null) {
      parsed.planMissing = parsed.chainMissing;
    }
    if (parsed.planPresetFilter == null && parsed.chainPresetFilter != null) {
      parsed.planPresetFilter = parsed.chainPresetFilter;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveTxFilters(key: string, data: PersistedTxFilters) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(key, JSON.stringify(data));
  } catch {
    // ignore quota / private mode
  }
}

export function clearTxFilters(key: string) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(key);
  } catch {
    // ignore
  }
}
