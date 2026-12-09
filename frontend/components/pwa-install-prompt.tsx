"use client";

import { useEffect } from "react";

/**
 * Service worker и режим standalone.
 * Баннер «Установить приложение» не показываем: он висел на каждом экране в браузере.
 * Установка по-прежнему доступна из меню браузера.
 */
export function PwaInstallPrompt() {
  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as { standalone?: boolean }).standalone === true;
    if (standalone) {
      document.documentElement.classList.add("standalone-pwa");
    }
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .catch(() => {});
    }
    return () => {
      document.documentElement.classList.remove("standalone-pwa");
    };
  }, []);

  return null;
}
