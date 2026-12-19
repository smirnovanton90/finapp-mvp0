"use client";

import { useLayoutEffect, useState } from "react";

/** Зазор между низом поля ввода и верхом нижней панели. */
export const MOBILE_COMPOSER_NAV_GAP_PX = 12;

function measureBottomNavClearance(): number | null {
  if (typeof document === "undefined") return null;
  const nav = document.querySelector<HTMLElement>("[data-mobile-bottom-nav]");
  if (!nav) return null;
  const navRect = nav.getBoundingClientRect();
  if (navRect.height < 8) return null;

  const shell = document.querySelector<HTMLElement>("[data-mobile-app-shell]");
  const shellBottom = shell?.getBoundingClientRect().bottom ?? window.innerHeight;
  const clearance = Math.round(shellBottom - navRect.top);
  // Панель не может занимать пол-экрана — такой замер отбрасываем.
  if (clearance < 24 || clearance > 180) return null;
  return clearance;
}

/**
 * Расстояние от низа мобильной оболочки до верха нижней навигации.
 * Композер ИИ опирается на фактическую панель, а не на фиксированные 5.5rem + safe-area.
 */
export function useMobileBottomNavClearance(enabled: boolean): number | null {
  const [clearance, setClearance] = useState<number | null>(null);

  useLayoutEffect(() => {
    if (!enabled || typeof window === "undefined") {
      return;
    }

    let cancelled = false;
    let lastGood: number | null = null;
    const timers: number[] = [];

    const measure = () => {
      if (cancelled) return;
      const next = measureBottomNavClearance();
      // Пока панель скрыта клавиатурой, держим последний валидный зазор.
      if (next == null) {
        if (lastGood != null) setClearance(lastGood);
        return;
      }
      lastGood = next;
      setClearance(next);
    };

    const schedule = () => {
      measure();
      for (const ms of [50, 150, 350, 700]) {
        timers.push(window.setTimeout(measure, ms));
      }
    };

    schedule();

    const resizeObserver =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    const observeNav = () => {
      const nav = document.querySelector<HTMLElement>("[data-mobile-bottom-nav]");
      if (nav && resizeObserver) resizeObserver.observe(nav);
    };
    observeNav();

    const shell = document.querySelector<HTMLElement>("[data-mobile-app-shell]");
    const mutationObserver = new MutationObserver(() => {
      observeNav();
      measure();
    });
    if (shell) {
      mutationObserver.observe(shell, { childList: true });
    }

    window.addEventListener("resize", schedule);
    window.addEventListener("orientationchange", schedule);
    window.addEventListener("pageshow", schedule);
    window.addEventListener("focusout", schedule);
    window.visualViewport?.addEventListener("resize", measure);

    return () => {
      cancelled = true;
      timers.forEach((id) => window.clearTimeout(id));
      resizeObserver?.disconnect();
      mutationObserver.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("orientationchange", schedule);
      window.removeEventListener("pageshow", schedule);
      window.removeEventListener("focusout", schedule);
      window.visualViewport?.removeEventListener("resize", measure);
    };
  }, [enabled]);

  return enabled ? clearance : null;
}
