"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import {
  readStaticWarmFlag,
  warmAllKnownMedia,
  whenIdle,
} from "@/lib/media-cache";

/**
 * После первого экрана тихо кладёт статичные PNG и уже виденные user-фото
 * в Cache Storage через SW. Работает и без установки PWA.
 */
export function ImageCacheWarmup() {
  const isLanding = usePathname() === "/";
  useEffect(() => {
    if (isLanding) return;
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator)) return;
    if (readStaticWarmFlag()) {
      // Статика уже прогрета — догреваем только накопившиеся user-медиа.
      const cancelIdle = whenIdle(() => {
        void warmAllKnownMedia({ forceStatic: false });
      }, 4000);
      return cancelIdle;
    }

    let cancelled = false;
    const cancelIdle = whenIdle(() => {
      void (async () => {
        if (cancelled) return;
        await warmAllKnownMedia({ forceStatic: false });
      })();
    }, 3000);

    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, [isLanding]);

  return null;
}
