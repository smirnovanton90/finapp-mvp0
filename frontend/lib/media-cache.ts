/**
 * Кэш медиа на устройстве (Cache Storage через SW).
 * Работает и в браузере, и в установленном PWA — установка не обязательна.
 */

import {
  getAssetWarmupUrls,
  getCategoryWarmupUrls,
  getPriorityWarmupUrls,
} from "@/lib/image-cache-warmup-urls";

const USER_MEDIA_KEY = "finatik-user-media-urls-v6";
const STATIC_WARMUP_FLAG = "finatik-image-warmup-v6";
const MAX_STORED_USER_URLS = 400;
const BATCH_SIZE = 12;
const BATCH_GAP_MS = 80;

export function isUserMediaUrl(url: string): boolean {
  try {
    const u = new URL(url, "https://local.invalid");
    const path = u.pathname;
    return (
      /\/items\/\d+\/photo$/i.test(path) ||
      /\/plans\/\d+\/photo$/i.test(path) ||
      /\/counterparties\/\d+\/(photo|logo)$/i.test(path) ||
      /\/categories\/\d+\/photo$/i.test(path)
    );
  } catch {
    return false;
  }
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

export function whenIdle(cb: () => void, timeoutMs = 2500) {
  if (typeof window === "undefined") return () => {};
  const ric = window.requestIdleCallback?.bind(window);
  if (ric) {
    const id = ric(() => cb(), { timeout: timeoutMs });
    return () => window.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(cb, Math.min(timeoutMs, 1200));
  return () => window.clearTimeout(id);
}

function readUserMediaUrls(): string[] {
  try {
    const raw = localStorage.getItem(USER_MEDIA_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((u): u is string => typeof u === "string");
  } catch {
    return [];
  }
}

function writeUserMediaUrls(urls: string[]) {
  try {
    localStorage.setItem(
      USER_MEDIA_KEY,
      JSON.stringify(urls.slice(-MAX_STORED_USER_URLS))
    );
  } catch {
    // private mode / quota
  }
}

/** Запоминает URL загруженного пользователем фото/лого, чтобы прогреть при install/idle. */
export function rememberUserMediaUrl(url: string | null | undefined) {
  if (!url || typeof window === "undefined") return;
  if (url.startsWith("blob:") || url.startsWith("data:")) return;
  if (!isUserMediaUrl(url)) return;
  const existing = readUserMediaUrls();
  if (existing.includes(url)) return;
  existing.push(url);
  writeUserMediaUrls(existing);
}

export function rememberUserMediaUrls(urls: Array<string | null | undefined>) {
  for (const url of urls) rememberUserMediaUrl(url);
}

export function readStaticWarmFlag(): boolean {
  try {
    return localStorage.getItem(STATIC_WARMUP_FLAG) === "1";
  } catch {
    return false;
  }
}

export function writeStaticWarmFlag() {
  try {
    localStorage.setItem(STATIC_WARMUP_FLAG, "1");
  } catch {
    // ignore
  }
}

export async function postWarmToSw(urls: string[]) {
  if (typeof window === "undefined") return;
  if (!("serviceWorker" in navigator) || urls.length === 0) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const worker = reg.active ?? navigator.serviceWorker.controller;
    if (!worker) return;
    for (let i = 0; i < urls.length; i += BATCH_SIZE) {
      const batch = urls.slice(i, i + BATCH_SIZE);
      worker.postMessage({ type: "WARM_CACHE", urls: batch });
      await sleep(BATCH_GAP_MS);
      if (document.visibilityState === "hidden") {
        await new Promise<void>((resolve) => {
          const onVisible = () => {
            if (document.visibilityState === "visible") {
              document.removeEventListener("visibilitychange", onVisible);
              resolve();
            }
          };
          document.addEventListener("visibilitychange", onVisible);
        });
      }
    }
  } catch {
    // SW недоступен
  }
}

/** Статичные иконки приложения (nav/ui/categories PNG). */
export async function warmStaticAssets(options?: { force?: boolean }) {
  if (!options?.force && readStaticWarmFlag()) return;
  await postWarmToSw(getPriorityWarmupUrls());
  await postWarmToSw(getAssetWarmupUrls());
  await postWarmToSw(getCategoryWarmupUrls());
  writeStaticWarmFlag();
}

/** Пользовательские фото/лого, которые уже встречались в UI. */
export async function warmCollectedUserMedia() {
  await postWarmToSw(readUserMediaUrls());
}

/** Полный прогрев: статика + известные пользовательские медиа. */
export async function warmAllKnownMedia(options?: { forceStatic?: boolean }) {
  await warmStaticAssets({ force: options?.forceStatic });
  await warmCollectedUserMedia();
}
