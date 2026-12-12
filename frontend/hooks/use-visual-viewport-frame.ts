"use client";

import { useEffect, type RefObject } from "react";

function isEditableTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === "TEXTAREA") return true;
  if (tag !== "INPUT") return false;
  const type = ((el as HTMLInputElement).type || "text").toLowerCase();
  return ![
    "button",
    "checkbox",
    "radio",
    "file",
    "submit",
    "reset",
    "hidden",
    "range",
    "color",
  ].includes(type);
}

function resetDocumentScroll() {
  window.scrollTo(0, 0);
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}

/**
 * Мобильная оболочка (PWA/iOS):
 * - без фокуса в поле → растягиваем на весь экран (top/bottom: 0),
 *   без привязки к window.innerHeight — иначе на iPhone снизу чёрная полоса
 *   и нижнее меню «прыгает» при смене высоты;
 * - с фокусом → подстраиваемся под visualViewport, чтобы композер был над клавиатурой.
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

    const applyFullScreen = () => {
      resetDocumentScroll();
      // inset fill после того, как iOS дорастил PWA chrome до полного экрана.
      // Не используем innerHeight — на старте он короче на safe-area-inset-top
      // и закрепляет чёрную полосу снизу (нужен root height:100vh в globals.css).
      el.style.top = "0px";
      el.style.bottom = "0px";
      el.style.height = "";
      el.style.maxHeight = "";
      el.style.transform = "";
    };

    const applyKeyboardFrame = () => {
      const vv = window.visualViewport;
      if (!vv) {
        applyFullScreen();
        return;
      }
      el.style.top = `${vv.offsetTop}px`;
      el.style.bottom = "auto";
      el.style.height = `${vv.height}px`;
      el.style.maxHeight = `${vv.height}px`;
      el.style.transform = "";
    };

    const sync = () => {
      if (isEditableTarget(document.activeElement)) {
        applyKeyboardFrame();
      } else {
        applyFullScreen();
      }
    };

    const syncAfterBlur = () => {
      applyFullScreen();
      for (const ms of [50, 150, 300, 500, 800]) {
        const t = setTimeout(() => {
          if (!isEditableTarget(document.activeElement)) {
            applyFullScreen();
          }
        }, ms);
        retryTimers.push(t);
      }
    };

    const onFocusOut = () => {
      if (focusOutTimer) clearTimeout(focusOutTimer);
      focusOutTimer = setTimeout(() => {
        focusOutTimer = null;
        syncAfterBlur();
      }, 50);
    };

    const onFocusIn = () => {
      if (focusOutTimer) {
        clearTimeout(focusOutTimer);
        focusOutTimer = null;
      }
      sync();
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        syncAfterBlur();
      }
    };

    sync();
    // iOS PWA: после старта chrome дорастает до 100vh за ~0.4–0.9с — догоняем оболочку.
    for (const ms of [400, 700, 1000]) {
      retryTimers.push(setTimeout(() => {
        if (!isEditableTarget(document.activeElement)) applyFullScreen();
      }, ms));
    }
    window.visualViewport?.addEventListener("resize", sync);
    window.visualViewport?.addEventListener("scroll", sync);
    window.addEventListener("resize", sync);
    window.addEventListener("orientationchange", syncAfterBlur);
    window.addEventListener("focusin", onFocusIn);
    window.addEventListener("focusout", onFocusOut);
    window.addEventListener("pageshow", syncAfterBlur);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      if (focusOutTimer) clearTimeout(focusOutTimer);
      retryTimers.forEach(clearTimeout);
      window.visualViewport?.removeEventListener("resize", sync);
      window.visualViewport?.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
      window.removeEventListener("orientationchange", syncAfterBlur);
      window.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("focusout", onFocusOut);
      window.removeEventListener("pageshow", syncAfterBlur);
      document.removeEventListener("visibilitychange", onVisibility);
      el.style.top = "";
      el.style.bottom = "";
      el.style.height = "";
      el.style.maxHeight = "";
      el.style.transform = "";
    };
  }, [enabled, ref]);
}
