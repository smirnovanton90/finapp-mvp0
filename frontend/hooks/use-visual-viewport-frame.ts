"use client";

import { useEffect, type RefObject } from "react";

function resetDocumentScroll() {
  window.scrollTo(0, 0);
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}

/**
 * Мобильная оболочка (как .mobile-nav-root в ПОРАКУПИТЬ):
 * всегда `position:fixed; inset:0` через CSS — без сжатия под visualViewport.
 *
 * Сжимать shell под клавиатуру нельзя: на iOS PWA после blur нижняя панель
 * «залипает» выше. Подъём композера — через useKeyboardOverlap на экране ИИ.
 * Хук только сбрасывает залипший document scroll после клавиатуры.
 */
export function useVisualViewportFrame(
  ref: RefObject<HTMLElement | null>,
  enabled: boolean
) {
  useEffect(() => {
    if (!enabled) return;
    const el = ref.current;
    if (!el || typeof window === "undefined") return;

    let focusOutTimer: ReturnType<typeof setTimeout> | null = null;
    const retryTimers: ReturnType<typeof setTimeout>[] = [];

    const clearFrame = () => {
      resetDocumentScroll();
      el.style.top = "";
      el.style.bottom = "";
      el.style.height = "";
      el.style.maxHeight = "";
      el.style.transform = "";
    };

    const syncAfterBlur = () => {
      clearFrame();
      for (const ms of [50, 150, 300, 500, 800]) {
        retryTimers.push(
          setTimeout(() => {
            clearFrame();
          }, ms)
        );
      }
    };

    const onFocusOut = () => {
      if (focusOutTimer) clearTimeout(focusOutTimer);
      focusOutTimer = setTimeout(() => {
        focusOutTimer = null;
        syncAfterBlur();
      }, 50);
    };

    clearFrame();
    window.addEventListener("focusout", onFocusOut);
    window.addEventListener("orientationchange", syncAfterBlur);
    window.addEventListener("pageshow", syncAfterBlur);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") syncAfterBlur();
    });

    return () => {
      if (focusOutTimer) clearTimeout(focusOutTimer);
      retryTimers.forEach(clearTimeout);
      window.removeEventListener("focusout", onFocusOut);
      window.removeEventListener("orientationchange", syncAfterBlur);
      window.removeEventListener("pageshow", syncAfterBlur);
      clearFrame();
    };
  }, [enabled, ref]);
}
