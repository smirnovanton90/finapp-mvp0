"use client";

import { useEffect, useState } from "react";

const MIN_OVERLAP_PX = 60;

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

/**
 * Высота перекрытия клавиатуры (px) только пока фокус в поле ввода.
 * Без фокуса всегда 0 — даже если visualViewport «залип» на iOS.
 */
export function useKeyboardOverlap(enabled: boolean): number {
  const [overlap, setOverlap] = useState(0);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") {
      setOverlap(0);
      return;
    }

    const measure = () => {
      if (!isEditableTarget(document.activeElement)) {
        setOverlap(0);
        return;
      }
      const vv = window.visualViewport;
      if (!vv) {
        setOverlap(0);
        return;
      }
      // Нижний край layout − нижний край visual viewport.
      const next = Math.max(0, window.innerHeight - (vv.height + vv.offsetTop));
      setOverlap(next >= MIN_OVERLAP_PX ? Math.round(next) : 0);
    };

    const onFocusOut = () => {
      // Сразу сбрасываем; iOS может ещё держать vv сжатым.
      setOverlap(0);
      const resetScroll = () => {
        window.scrollTo(0, 0);
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
        measure();
      };
      window.setTimeout(resetScroll, 50);
      window.setTimeout(resetScroll, 150);
      window.setTimeout(resetScroll, 350);
      window.setTimeout(resetScroll, 600);
    };

    measure();
    window.visualViewport?.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("scroll", measure);
    window.addEventListener("resize", measure);
    window.addEventListener("focusin", measure);
    window.addEventListener("focusout", onFocusOut);

    return () => {
      window.visualViewport?.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
      window.removeEventListener("focusin", measure);
      window.removeEventListener("focusout", onFocusOut);
      setOverlap(0);
    };
  }, [enabled]);

  return overlap;
}
