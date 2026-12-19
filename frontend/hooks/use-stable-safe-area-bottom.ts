"use client";

import { useEffect, useState } from "react";

/** iPhone home indicator ~34px; всё выше — уже не safe-area, а сбой после клавиатуры. */
const MAX_SAFE_AREA_BOTTOM_PX = 80;

/** Последнее валидное значение: панель после клавиатуры remount-ится и иначе теряет inset. */
let cachedSafeBottom: number | null = null;

function measureSafeAreaBottom(): number | null {
  if (typeof document === "undefined") return null;
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;left:0;bottom:0;width:0;height:env(safe-area-inset-bottom,0px);visibility:hidden;pointer-events:none;z-index:-1";
  document.body.appendChild(probe);
  const next = Math.round(probe.getBoundingClientRect().height);
  document.body.removeChild(probe);
  // null — замер нельзя принимать (клавиатура / ещё не готов env).
  if (!Number.isFinite(next) || next < 0 || next > MAX_SAFE_AREA_BOTTOM_PX) {
    return null;
  }
  return next;
}

function commitSafeAreaBottom(next: number | null, previous: number | null): number | null {
  if (next == null) return previous;
  // iOS после клавиатуры иногда на кадр отдаёт 0 вместо home indicator.
  if (next === 0 && previous != null && previous > 0) return previous;
  cachedSafeBottom = next;
  return next;
}

/**
 * Читает safe-area-inset-bottom и держит последнее валидное значение.
 * Живой env() на iOS после клавиатуры иногда «раздувается» до высоты клавиатуры
 * или на remount панели отдаёт 0 — из‑за этого композер ИИ уезжает вверх.
 *
 * До первого замера возвращает null — вызывающий код должен временно
 * использовать env(), чтобы меню не стартовало с 0px и не прыгало вверх.
 */
export function useStableSafeAreaBottom(): number | null {
  const [px, setPx] = useState<number | null>(() => cachedSafeBottom);

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;

    let cancelled = false;
    const timers: number[] = [];

    const measure = () => {
      if (cancelled) return;
      setPx((prev) => commitSafeAreaBottom(measureSafeAreaBottom(), prev ?? cachedSafeBottom));
    };

    const scheduleRetries = () => {
      measure();
      for (const ms of [50, 150, 350, 700]) {
        timers.push(window.setTimeout(measure, ms));
      }
    };

    scheduleRetries();

    const onOrient = () => {
      // После поворота inset другой — кэш сбрасываем и меряем заново.
      cachedSafeBottom = null;
      setPx(null);
      window.setTimeout(scheduleRetries, 300);
    };
    const onResume = () => {
      if (document.visibilityState === "hidden") return;
      scheduleRetries();
    };

    window.addEventListener("orientationchange", onOrient);
    window.addEventListener("resize", measure);
    window.addEventListener("pageshow", onResume);
    window.addEventListener("focusout", scheduleRetries);
    document.addEventListener("visibilitychange", onResume);
    window.visualViewport?.addEventListener("resize", measure);

    return () => {
      cancelled = true;
      timers.forEach((id) => window.clearTimeout(id));
      window.removeEventListener("orientationchange", onOrient);
      window.removeEventListener("resize", measure);
      window.removeEventListener("pageshow", onResume);
      window.removeEventListener("focusout", scheduleRetries);
      document.removeEventListener("visibilitychange", onResume);
      window.visualViewport?.removeEventListener("resize", measure);
    };
  }, []);

  return px;
}
