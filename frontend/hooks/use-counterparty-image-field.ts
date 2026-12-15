"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { validateCounterpartyImageFile } from "@/lib/counterparty-form";

export type CounterpartyImageField = {
  file: File | null;
  preview: string | null;
  error: string | null;
  /** Выбрать файл (null — сбросить к исходному изображению). */
  select: (file: File | null) => Promise<void>;
  /** Сбросить состояние; baseUrl — исходное (уже сохранённое) изображение для превью. */
  reset: (baseUrl?: string | null) => void;
  /** Заменить исходное изображение (например, после «Найти картинку»). */
  setBase: (baseUrl: string | null) => void;
};

/** Состояние загрузки логотипа/фото контрагента с валидацией и blob-превью. */
export function useCounterpartyImageField(
  kind: "logo" | "photo"
): CounterpartyImageField {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const baseRef = useRef<string | null>(null);
  const blobRef = useRef<string | null>(null);

  const revokeBlob = useCallback(() => {
    if (blobRef.current) {
      URL.revokeObjectURL(blobRef.current);
      blobRef.current = null;
    }
  }, []);

  useEffect(() => revokeBlob, [revokeBlob]);

  const reset = useCallback(
    (baseUrl: string | null = null) => {
      revokeBlob();
      baseRef.current = baseUrl;
      setFile(null);
      setError(null);
      setPreview(baseUrl);
    },
    [revokeBlob]
  );

  const setBase = useCallback(
    (baseUrl: string | null) => {
      revokeBlob();
      baseRef.current = baseUrl;
      setFile(null);
      setError(null);
      setPreview(baseUrl);
    },
    [revokeBlob]
  );

  const select = useCallback(
    async (next: File | null) => {
      setError(null);
      if (!next) {
        revokeBlob();
        setFile(null);
        setPreview(baseRef.current);
        return;
      }
      const result = await validateCounterpartyImageFile(next, kind);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      revokeBlob();
      blobRef.current = result.objectUrl;
      setFile(next);
      setPreview(result.objectUrl);
    },
    [kind, revokeBlob]
  );

  return { file, preview, error, select, reset, setBase };
}
