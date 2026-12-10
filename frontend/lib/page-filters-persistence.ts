/** Универсальное сохранение фильтров страницы в sessionStorage. */

export function loadPageFilters<T extends { v: number }>(
  key: string,
  version: number
): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T;
    if (!parsed || parsed.v !== version) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function savePageFilters(key: string, data: unknown) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(key, JSON.stringify(data));
  } catch {
    // ignore quota / private mode
  }
}

export function clearPageFilters(key: string) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(key);
  } catch {
    // ignore
  }
}
