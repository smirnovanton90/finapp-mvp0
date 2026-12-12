"use client";

import { useEffect } from "react";
import { forceOverlaysContentViewport } from "@/lib/ios-viewport";
import { warmAllKnownMedia } from "@/lib/media-cache";

/**
 * Service worker и режим standalone.
 * Баннер «Установить приложение» не показываем: он висел на каждом экране в браузере.
 * Установка по-прежнему доступна из меню браузера.
 *
 * На beforeinstallprompt / appinstalled — агрессивный прогрев статики и user-фото
 * в Cache Storage (браузер не даёт блокировать install до конца скачивания).
 */
export function PwaInstallPrompt() {
  useEffect(() => {
    // iOS PWA часто кеширует старый viewport meta — дожимаем overlays-content.
    forceOverlaysContentViewport();

    // iOS иногда отдаёт display-mode: fullscreen, а не standalone.
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches ||
      (window.navigator as { standalone?: boolean }).standalone === true;
    if (standalone) {
      document.documentElement.classList.add("standalone-pwa");
    }
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .catch(() => {});
    }

    const onInstallIntent = () => {
      void warmAllKnownMedia({ forceStatic: true });
    };

    window.addEventListener("beforeinstallprompt", onInstallIntent);
    window.addEventListener("appinstalled", onInstallIntent);

    // Уже установлено — один раз догреваем при старте standalone.
    if (standalone) {
      void warmAllKnownMedia({ forceStatic: false });
    }

    return () => {
      document.documentElement.classList.remove("standalone-pwa");
      window.removeEventListener("beforeinstallprompt", onInstallIntent);
      window.removeEventListener("appinstalled", onInstallIntent);
    };
  }, []);

  return null;
}
