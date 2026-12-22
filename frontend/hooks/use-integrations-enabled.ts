"use client";

import { useEffect, useState } from "react";

import { fetchFeatures } from "@/lib/api";

/**
 * Клиентский выключатель внешних интеграций (FIN-198).
 * По умолчанию выключен и при ошибке запроса — безопасное состояние.
 */
export function useIntegrationsEnabled(): { checked: boolean; enabled: boolean } {
  const [state, setState] = useState({ checked: false, enabled: false });

  useEffect(() => {
    let cancelled = false;
    fetchFeatures()
      .then((features) => {
        if (cancelled) return;
        setState({ checked: true, enabled: Boolean(features.integrations_enabled) });
      })
      .catch(() => {
        if (cancelled) return;
        setState({ checked: true, enabled: false });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
