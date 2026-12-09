"use client";

import { useEffect, useState } from "react";

/**
 * Читает safe-area-inset-bottom один раз (и при смене ориентации).
 * Живой env() на iOS после клавиатуры иногда «раздувается» до высоты клавиатуры.
 */
export function useStableSafeAreaBottom(): number {
  const [px, setPx] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;

    const measure = () => {
      const probe = document.createElement("div");
      probe.style.cssText =
        "position:fixed;left:0;bottom:0;width:0;height:env(safe-area-inset-bottom,0px);visibility:hidden;pointer-events:none;z-index:-1";
      document.body.appendChild(probe);
      const next = Math.round(probe.getBoundingClientRect().height);
      document.body.removeChild(probe);
      // Игнор заведомо «клавиатурных» значений (> 80px на телефоне).
      if (next >= 0 && next <= 80) {
        setPx(next);
      }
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
