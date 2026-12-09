"use client";

import { useEffect, type RefObject } from "react";

/**
 * Больше не сжимаем оболочку через visualViewport.
 * На iOS PWA это оставляло top/height «залипшими» после клавиатуры и при первом
 * запуске с домашнего экрана — меню и композер висели над чёрной дырой.
 *
 * Оболочка: position:fixed; inset:0 (как .mobile-nav-root в ПОРАКУПИТЬ).
 * Хук оставлен no-op, чтобы старые импорты не ломались, и сбрасывал
 * возможные остаточные inline-стили от предыдущих версий.
 */
export function useVisualViewportFrame(
  ref: RefObject<HTMLElement | null>,
  enabled: boolean
) {
  useEffect(() => {
    if (!enabled) return;
    const el = ref.current;
    if (!el) return;
    el.style.height = "";
    el.style.maxHeight = "";
    el.style.top = "";
    el.style.bottom = "";
    el.style.transform = "";
  }, [enabled, ref]);
}
