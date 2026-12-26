"use client";

import { useCallback, useState } from "react";
import { useToast } from "@/components/ui/toast";

/**
 * Состояние ошибки, которое одновременно показывает всплывающее уведомление
 * сверху. Возвращает [error, setError] — совместимо с обычным useState,
 * но повторная установка той же ошибки снова показывает уведомление.
 */
export function useToastErrorState(): [
  string | null,
  (message: string | null) => void,
] {
  const toast = useToast();
  const [error, setErrorState] = useState<string | null>(null);

  const setError = useCallback(
    (message: string | null) => {
      setErrorState(message);
      if (message) {
        toast.error({ title: "Ошибка", text: message });
      }
    },
    [toast]
  );

  return [error, setError];
}
