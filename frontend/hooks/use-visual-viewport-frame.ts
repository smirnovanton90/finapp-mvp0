"use client";

import { useEffect, type RefObject } from "react";
import { lockMobileShellFullHeight, resetDocumentScroll } from "@/lib/ios-viewport";

/**
 * Мобильная оболочка: держим height:100vh (не inset:0 на коротком vv).
 * После клавиатуры несколько раз дожимаем полный экран — иначе нижняя панель
 * появляется «в воздухе» над чёрной полосой.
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

    const lock = () => {
      lockMobileShellFullHeight(el);
    };

    const syncAfterBlur = () => {
      lock();
      for (const ms of [50, 150, 300, 500, 800, 1200]) {
        retryTimers.push(setTimeout(lock, ms));
      }
    };

    const onFocusOut = () => {
      if (focusOutTimer) clearTimeout(focusOutTimer);
      focusOutTimer = setTimeout(() => {
        focusOutTimer = null;
        syncAfterBlur();
      }, 50);
    };

    lock();
    window.addEventListener("focusout", onFocusOut);
    window.addEventListener("resize", lock);
    window.addEventListener("orientationchange", syncAfterBlur);
    window.addEventListener("pageshow", syncAfterBlur);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") syncAfterBlur();
    });

    return () => {
      if (focusOutTimer) clearTimeout(focusOutTimer);
      retryTimers.forEach(clearTimeout);
      window.removeEventListener("focusout", onFocusOut);
      window.removeEventListener("resize", lock);
      window.removeEventListener("orientationchange", syncAfterBlur);
      window.removeEventListener("pageshow", syncAfterBlur);
      resetDocumentScroll();
      el.style.top = "";
      el.style.left = "";
      el.style.right = "";
      el.style.bottom = "";
      el.style.width = "";
      el.style.height = "";
      el.style.minHeight = "";
      el.style.maxHeight = "";
      el.style.transform = "";
      el.style.position = "";
      document.documentElement.style.height = "";
      document.documentElement.style.minHeight = "";
      document.body.style.height = "";
      document.body.style.minHeight = "";
    };
  }, [enabled, ref]);
}
