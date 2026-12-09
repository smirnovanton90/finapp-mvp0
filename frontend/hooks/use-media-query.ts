"use client";

import { useState, useEffect } from "react";

const DESKTOP_BREAKPOINT_PX = 768;

/**
 * Matches Tailwind md breakpoint (min-width: 768px).
 * true = desktop (sidebar visible in flow), false = mobile (drawer).
 * На клиенте сразу читаем matchMedia — иначе первый кадр с дефолтом desktop
 * даёт скачок margin/padding (экран «сужается» при открытии).
 * SSR: true, чтобы не мигал мобильный лэйаут на десктопе.
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => {
    if (typeof window === "undefined") return true;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    const mql = window.matchMedia(query);
    setMatches(mql.matches);
    const handler = (e: MediaQueryListEvent) => setMatches(e.matches);
    mql.addEventListener("change", handler);
    return () => mql.removeEventListener("change", handler);
  }, [query]);

  return matches;
}

export function useIsDesktop(): boolean {
  return useMediaQuery(`(min-width: ${DESKTOP_BREAKPOINT_PX}px)`);
}

export { DESKTOP_BREAKPOINT_PX };
