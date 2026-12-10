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
  chainIdFilter: number | null;
  /** Несколько цепочек. В старых сохранениях поля нет — тогда используется chainIdFilter. */
  selectedChainIds?: number[];
  chainMissing: boolean;
  chainPresetFilter: "total" | "realized" | "overdue" | "upcoming" | "deleted" | null;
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
