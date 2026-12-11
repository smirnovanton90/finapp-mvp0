"use client";

import { useEffect, useState } from "react";

function measureSafeAreaBottom(): number {
  if (typeof document === "undefined") return 0;
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;left:0;bottom:0;width:0;height:env(safe-area-inset-bottom,0px);visibility:hidden;pointer-events:none;z-index:-1";
  document.body.appendChild(probe);
  const next = Math.round(probe.getBoundingClientRect().height);
  document.body.removeChild(probe);
  // Игнор заведомо «клавиатурных» значений (> 80px на телефоне).
  if (next >= 0 && next <= 80) return next;
  return 0;
}

/**
 * Читает safe-area-inset-bottom один раз (и при смене ориентации).
 * Живой env() на iOS после клавиатуры иногда «раздувается» до высоты клавиатуры.
 *
 * До первого замера возвращает null — вызывающий код должен временно
 * использовать env(), чтобы меню не стартовало с 0px и не прыгало вверх.
 */
export function useStableSafeAreaBottom(): number | null {
  const [px, setPx] = useState<number | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;

    const measure = () => {
      const next = measureSafeAreaBottom();
      setPx(next);
    };

    measure();
    const onOrient = () => {
      window.setTimeout(measure, 300);
    };
    window.addEventListener("orientationchange", onOrient);
    return () => window.removeEventListener("orientationchange", onOrient);
  }, []);

  return px;
}
