"use client";

import { useEffect, type RefObject } from "react";

/**
 * Как mobile-nav-root в ПОРАКУПИТЬ: оболочка заполняет visualViewport.
 * При открытой клавиатуре высота сжимается — низ (композер) остаётся над клавиатурой,
 * а не уезжает под accessory bar.
 */
export function useVisualViewportFrame(
  ref: RefObject<HTMLElement | null>,
  enabled: boolean
) {
  useEffect(() => {
    if (!enabled) return;
    const el = ref.current;
    if (!el || typeof window === "undefined") return;

    const vv = window.visualViewport;
    const sync = () => {
      const height = vv?.height ?? window.innerHeight;
      const offsetTop = vv?.offsetTop ?? 0;
      el.style.height = `${height}px`;
      el.style.maxHeight = `${height}px`;
      el.style.transform = offsetTop ? `translateY(${offsetTop}px)` : "";
    };

    sync();
    vv?.addEventListener("resize", sync);
    vv?.addEventListener("scroll", sync);
    window.addEventListener("orientationchange", sync);
    return () => {
      vv?.removeEventListener("resize", sync);
      vv?.removeEventListener("scroll", sync);
      window.removeEventListener("orientationchange", sync);
      el.style.height = "";
      el.style.maxHeight = "";
      el.style.transform = "";
    };
  }, [enabled, ref]);
}
