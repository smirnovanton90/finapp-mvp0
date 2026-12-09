"use client";

import { useEffect, useState } from "react";

/**
 * Клавиатура открыта: фокус в текстовом поле.
 * Не опираемся на «залипший» visualViewport после закрытия — иначе меню
 * скрыто/композер думает, что клавиатура ещё открыта.
 */
const FOCUS_OUT_DELAY_MS = 200;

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

    let focusOutTimer: ReturnType<typeof setTimeout> | null = null;

    const apply = () => {
      const focused = isEditableTarget(document.activeElement);
      setOpen(focused);
      if (!focused) {
        // iOS: сброс scroll убирает залипший offset visualViewport / fixed bottom.
        window.scrollTo(0, 0);
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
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
      focusOutTimer = setTimeout(() => {
        focusOutTimer = null;
        apply();
        window.setTimeout(apply, 120);
        window.setTimeout(apply, 360);
      }, FOCUS_OUT_DELAY_MS);
    };

    apply();
    window.addEventListener("focusin", onFocusIn);
    window.addEventListener("focusout", onFocusOut);

    return () => {
      if (focusOutTimer) clearTimeout(focusOutTimer);
      window.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("focusout", onFocusOut);
    };
  }, []);

  return open;
}
