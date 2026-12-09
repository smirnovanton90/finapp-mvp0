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
      // Сравниваем с layout viewport — стабильнее «залипшего» baseline после клавиатуры.
      const layoutHeight = window.innerHeight;
      const current = vv?.height ?? layoutHeight;
      const shrinkFromLayout = Math.max(0, layoutHeight - current);
      const shrinkFromBaseline = Math.max(0, baseline - current);
      const shrink = Math.max(shrinkFromLayout, shrinkFromBaseline);
      // iOS иногда даёт offsetTop > 0 при клавиатуре без сильного shrink.
      const offset = vv?.offsetTop ?? 0;
      return focused || shrink > VIEWPORT_SHRINK_PX || offset > VIEWPORT_SHRINK_PX / 2;
    };

    const apply = () => {
      const next = measureOpen();
      setOpen(next);
      // Когда клавиатура закрыта и viewport восстановился — обновить baseline.
      if (!next) {
        const vv = window.visualViewport;
        const layoutHeight = window.innerHeight;
        const current = vv?.height ?? layoutHeight;
        if (layoutHeight - current < VIEWPORT_SHRINK_PX) {
          baseline = Math.max(layoutHeight, current);
        }
      }
    };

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
        // Повторные проверки — vv на iOS часто отстаёт.
        window.setTimeout(apply, 120);
        window.setTimeout(apply, 360);
      }, FOCUS_OUT_DELAY_MS);
    };

    const onViewport = () => apply();

    const onOrientation = () => {
      baseline = window.innerHeight;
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
