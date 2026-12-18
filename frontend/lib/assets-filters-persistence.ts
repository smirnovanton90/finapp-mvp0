export type PersistedAssetsFilters = {
  v: 1;
  filterType: string[];
  filterStatus: string[];
  filterName: string;
  filterAmountFrom: string;
  filterAmountTo: string;
  filterDateFrom: string;
  filterDateTo: string;
  filterCounterpartyIds: number[];
  filterTypeCodes: string[];
  filterCurrencyCodes: string[];
  filterCreator?: string[];
};

export function assetsFiltersStorageKey() {
  return "finatik.assets.filters";
}

export function loadAssetsFilters(key: string): PersistedAssetsFilters | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedAssetsFilters;
    if (!parsed || parsed.v !== 1) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveAssetsFilters(key: string, data: PersistedAssetsFilters) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(key, JSON.stringify(data));
  } catch {
    // ignore quota / private mode
  }
}

export function clearAssetsFilters(key: string) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(key);
  } catch {
    // ignore
  }
}
