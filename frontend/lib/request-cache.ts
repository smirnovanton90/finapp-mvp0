/**
 * Short-lived in-memory cache + in-flight dedupe for client requests.
 *
 * Chat history can render many cards at once, and each card needs the same
 * reference data (items, categories, counterparties, FX rates). Without
 * coalescing, opening a long chat fires dozens of identical API requests in
 * parallel and exhausts the backend DB pool.
 */

type CacheEntry<T> = {
  value: T;
  expiresAt: number;
};

const cache = new Map<string, CacheEntry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();

export function cachedRequest<T>(
  key: string,
  loader: () => Promise<T>,
  ttlMs = 10_000
): Promise<T> {
  if (ttlMs > 0) {
    const hit = cache.get(key);
    if (hit && hit.expiresAt > Date.now()) {
      return Promise.resolve(hit.value as T);
    }
  }

  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;

  const request = loader().then((value) => {
    if (ttlMs > 0) {
      cache.set(key, { value, expiresAt: Date.now() + ttlMs });
    }
    return value;
  });
  inflight.set(key, request);
  const clearInflight = () => {
    if (inflight.get(key) === request) inflight.delete(key);
  };
  void request.then(clearInflight, clearInflight);
  return request;
}
