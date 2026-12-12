"use client";

import { useEffect } from "react";

const OVERLAY_OPEN_CLASS = "mobile-overlay-open";

function resetViewportScroll() {
  window.scrollTo(0, 0);
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}

/**
 * Блокировка скролла под fullscreen-оверлеем — как html.modal-open в ПОРАКУПИТЬ.
 * Только overflow:hidden, БЕЗ body { position:fixed }: на iOS PWA fixed body
 * после закрытия оставляет нижнюю панель «в воздухе» над чёрной полосой.
 */
export function useMobileOverlayScrollLock(locked: boolean) {
  useEffect(() => {
    if (!locked || typeof document === "undefined") return;

    const root = document.documentElement;
    root.classList.add(OVERLAY_OPEN_CLASS);
    resetViewportScroll();

    return () => {
      root.classList.remove(OVERLAY_OPEN_CLASS);
      resetViewportScroll();
      // iOS: после снятия lock догоняем layout / fixed bottom nav.
      window.requestAnimationFrame(() => {
        resetViewportScroll();
        window.dispatchEvent(new Event("resize"));
      });
      window.setTimeout(() => {
        resetViewportScroll();
        window.dispatchEvent(new Event("resize"));
      }, 50);
      window.setTimeout(() => {
        resetViewportScroll();
        window.dispatchEvent(new Event("resize"));
      }, 300);
    };
  }, [locked]);
}
