"use client";

import { useEffect, useState } from "react";

/**
 * Надёжное определение клавиатуры на iOS/Android PWA.
 * visualViewport один часто врёт (особенно с resizes-content) —
 * основной сигнал: фокус в текстовом поле + ужатие viewport относительно
 * высоты при mount/orientation.
 */
const VIEWPORT_SHRINK_PX = 80;
const FOCUS_OUT_DELAY_MS = 280;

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

export function useMobileKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    let baseline = window.visualViewport?.height ?? window.innerHeight;
    let focusOutTimer: ReturnType<typeof setTimeout> | null = null;

    const measureOpen = () => {
      const focused = isEditableTarget(document.activeElement);
      const vv = window.visualViewport;
      const current = vv?.height ?? window.innerHeight;
      const shrink = Math.max(0, baseline - current);
      // iOS иногда даёт offsetTop > 0 при клавиатуре без сильного shrink.
      const offset = vv?.offsetTop ?? 0;
      return focused || shrink > VIEWPORT_SHRINK_PX || offset > VIEWPORT_SHRINK_PX;
    };

    const apply = () => setOpen(measureOpen());

    const onFocusIn = () => {
      if (focusOutTimer) {
        clearTimeout(focusOutTimer);
        focusOutTimer = null;
      }
      if (isEditableTarget(document.activeElement)) {
        setOpen(true);
        return;
      }
      apply();
    };

    const onFocusOut = () => {
      if (focusOutTimer) clearTimeout(focusOutTimer);
      // Дать iOS время закрыть клавиатуру и восстановить viewport.
      focusOutTimer = setTimeout(() => {
        focusOutTimer = null;
        apply();
      }, FOCUS_OUT_DELAY_MS);
    };

    const onViewport = () => apply();

    const onOrientation = () => {
      baseline = window.visualViewport?.height ?? window.innerHeight;
      apply();
    };

    apply();
    window.addEventListener("focusin", onFocusIn);
    window.addEventListener("focusout", onFocusOut);
    window.addEventListener("orientationchange", onOrientation);
    window.visualViewport?.addEventListener("resize", onViewport);
    window.visualViewport?.addEventListener("scroll", onViewport);

    return () => {
      if (focusOutTimer) clearTimeout(focusOutTimer);
      window.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("focusout", onFocusOut);
      window.removeEventListener("orientationchange", onOrientation);
      window.visualViewport?.removeEventListener("resize", onViewport);
      window.visualViewport?.removeEventListener("scroll", onViewport);
    };
  }, []);

  return open;
}
