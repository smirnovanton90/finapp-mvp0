"use client";

import { useCallback, useEffect, useRef } from "react";

/** Пауза после выбора, чтобы пользователь увидел зафиксированный вариант. */
export const WIZARD_SELECTION_PAUSE_MS = 420;

/**
 * Откладывает переход на следующий шаг визарда после выбора пункта списка или кнопки.
 */
export function useWizardSelectionPause(delayMs = WIZARD_SELECTION_PAUSE_MS) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  return useCallback(
    (action: () => void) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        action();
      }, delayMs);
    },
    [delayMs]
  );
}
