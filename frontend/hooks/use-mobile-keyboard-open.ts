"use client";

import { useEffect, useState } from "react";

/**
 * Клавиатура открыта: фокус в текстовом поле И viewport реально сжат.
 * Только focus даёт ложные срабатывания на iOS после file picker
 * (textarea остаётся focused, клавиатуры нет → бар скрыт, композер у низа).
 * Только visualViewport залипает после закрытия клавиатуры — поэтому оба сигнала.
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

/** Viewport заметно короче окна — типичный признак экранной клавиатуры. */
function viewportLooksLikeKeyboard(): boolean {
  if (typeof window === "undefined") return false;
  const vv = window.visualViewport;
  if (!vv) return true; // нет API — полагаемся на focus
  const heightRatio = vv.height / Math.max(window.innerHeight, 1);
  // Клавиатура обычно съедает >20% высоты; offsetTop растёт при сдвиге layout.
  return heightRatio < 0.82 || vv.offsetTop > 40;
}

function computeKeyboardOpen(): boolean {
  const focused = isEditableTarget(document.activeElement);
  if (!focused) return false;
  return viewportLooksLikeKeyboard();
}

export function useMobileKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    let focusOutTimer: ReturnType<typeof setTimeout> | null = null;

    const apply = () => {
      const next = computeKeyboardOpen();
      setOpen(next);
      if (!next) {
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
        // Сразу показать «открыто», VV догонит на resize; иначе бар мигает.
        setOpen(true);
        window.requestAnimationFrame(apply);
        window.setTimeout(apply, 100);
        window.setTimeout(apply, 280);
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

    const onViewportChange = () => {
      apply();
    };

    // Возврат из системного меню файлов / камеры iOS.
    const onResume = () => {
      window.setTimeout(apply, 50);
      window.setTimeout(apply, 300);
      window.setTimeout(apply, 700);
    };

    apply();
    window.addEventListener("focusin", onFocusIn);
    window.addEventListener("focusout", onFocusOut);
    window.visualViewport?.addEventListener("resize", onViewportChange);
    window.visualViewport?.addEventListener("scroll", onViewportChange);
    window.addEventListener("visibilitychange", onResume);
    window.addEventListener("pageshow", onResume);
    window.addEventListener("focus", onResume);

    return () => {
      if (focusOutTimer) clearTimeout(focusOutTimer);
      window.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("focusout", onFocusOut);
      window.visualViewport?.removeEventListener("resize", onViewportChange);
      window.visualViewport?.removeEventListener("scroll", onViewportChange);
      window.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("pageshow", onResume);
      window.removeEventListener("focus", onResume);
    };
  }, []);

  return open;
}
