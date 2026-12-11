"use client";

import { useEffect, useState } from "react";

const DEFAULT_DURATION_MS = 320;

/**
 * Enter/exit для fullscreen-шторки: опускается сверху (translateY).
 * Пока идёт exit, shouldRender остаётся true.
 */
export function useMobileSheetSlide(open: boolean, durationMs = DEFAULT_DURATION_MS) {
  const [shouldRender, setShouldRender] = useState(open);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (open) {
      setShouldRender(true);
      // Всегда стартуем с «закрыто», чтобы enter не пропускался
      // (например после быстрого re-open или remount с open=true).
      setEntered(false);
      if (reduced) {
        const id = requestAnimationFrame(() => setEntered(true));
        return () => cancelAnimationFrame(id);
      }
      const id = requestAnimationFrame(() => {
        requestAnimationFrame(() => setEntered(true));
      });
      return () => cancelAnimationFrame(id);
    }

    setEntered(false);
    if (reduced) {
      setShouldRender(false);
      return;
    }
    const t = window.setTimeout(() => setShouldRender(false), durationMs);
    return () => window.clearTimeout(t);
  }, [open, durationMs]);

  return {
    shouldRender,
    entered,
    /** Классы transform + transition для панели. */
    panelClassName: entered ? "translate-y-0" : "-translate-y-full",
    durationMs,
  };
}
