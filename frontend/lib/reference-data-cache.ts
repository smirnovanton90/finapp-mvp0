/**
 * In-memory кэш справочников (items / categories / counterparties).
 * Убирает повторные GET при переходах между экранами.
 * Pull-to-refresh и мутации сбрасывают кэш.
 */

export type ReferenceCacheKind = "items" | "categories" | "counterparties";

type Entry<T> = {
  data: T;
  fetchedAt: number;
  etag?: string;
};

/** TTL: активы чаще меняют балансы; категории/контрагенты стабильнее. */
export const REFERENCE_STALE_MS = {
  items: 60_000,
  categories: 5 * 60_000,
  counterparties: 5 * 60_000,
} as const;

const memory = new Map<string, Entry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();

export function referenceCacheKey(
  kind: ReferenceCacheKind,
  variant: string
): string {
  return `${kind}:${variant}`;
}

export function getFreshReferenceCache<T>(
  key: string,
  staleMs: number
): T | null {
  const entry = memory.get(key) as Entry<T> | undefined;
  if (!entry) return null;
  if (Date.now() - entry.fetchedAt > staleMs) return null;
  return entry.data;
}

/** Даже просроченная запись — для ETag / 304. */
export function peekReferenceCache<T>(
  key: string
): { data: T; etag?: string; fetchedAt: number } | null {
  const entry = memory.get(key) as Entry<T> | undefined;
  if (!entry) return null;
  return { data: entry.data, etag: entry.etag, fetchedAt: entry.fetchedAt };
}

export function setReferenceCache<T>(
  key: string,
  data: T,
  etag?: string,
  fetchedAt: number = Date.now()
) {
  memory.set(key, { data, fetchedAt, etag });
}

export function invalidateReferenceCache(
  kind: ReferenceCacheKind | "all" = "all"
) {
  if (kind === "all") {
    memory.clear();
    inflight.clear();
    return;
  }
  const prefix = `${kind}:`;
  for (const key of [...memory.keys()]) {
    if (key.startsWith(prefix)) memory.delete(key);
  }
  for (const key of [...inflight.keys()]) {
    if (key.startsWith(prefix)) inflight.delete(key);
  }
}

export async function withReferenceInflight<T>(
  key: string,
  run: () => Promise<T>
): Promise<T> {
  const existing = inflight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = run().finally(() => {
    if (inflight.get(key) === promise) inflight.delete(key);
  });
  inflight.set(key, promise as Promise<unknown>);
  return promise;
}
