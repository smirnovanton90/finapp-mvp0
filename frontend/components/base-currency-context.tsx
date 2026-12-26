"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useSession } from "next-auth/react";

import { fetchUserMe, updateUserProfile } from "@/lib/api";

const STORAGE_KEY = "finapp-base-currency";

function readStoredBaseCurrency(): string {
  if (typeof window === "undefined") return "RUB";
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const code = (raw || "").trim().toUpperCase();
    return code.length === 3 ? code : "RUB";
  } catch {
    return "RUB";
  }
}

function writeStoredBaseCurrency(code: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, code);
  } catch {
    // localStorage может быть недоступен — не критично.
  }
}

type BaseCurrencyContextType = {
  baseCurrency: string;
  loading: boolean;
  refresh: () => Promise<void>;
  setBaseCurrency: (code: string) => Promise<void>;
};

const BaseCurrencyContext = createContext<BaseCurrencyContextType | undefined>(
  undefined
);

export function BaseCurrencyProvider({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  const [baseCurrency, setBaseCurrencyState] = useState<string>(() =>
    readStoredBaseCurrency()
  );
  const [loading, setLoading] = useState(false);

  const applyBaseCurrency = useCallback((value: string | null | undefined) => {
    const code = (value || "RUB").trim().toUpperCase();
    const normalized = code.length === 3 ? code : "RUB";
    setBaseCurrencyState(normalized);
    writeStoredBaseCurrency(normalized);
  }, []);

  const refresh = useCallback(async () => {
    if (status === "unauthenticated") {
      applyBaseCurrency("RUB");
      return;
    }
    if (status !== "authenticated") return;
    setLoading(true);
    try {
      const me = await fetchUserMe();
      applyBaseCurrency(me.base_currency || "RUB");
    } catch {
      // Оставляем последнее известное значение.
    } finally {
      setLoading(false);
    }
  }, [status, applyBaseCurrency]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const setBaseCurrency = useCallback(
    async (code: string) => {
      const normalized = (code || "RUB").trim().toUpperCase();
      if (normalized.length !== 3) return;
      const updated = await updateUserProfile({ base_currency: normalized });
      applyBaseCurrency(updated.base_currency || normalized);
    },
    [applyBaseCurrency]
  );

  return (
    <BaseCurrencyContext.Provider
      value={{ baseCurrency, loading, refresh, setBaseCurrency }}
    >
      {children}
    </BaseCurrencyContext.Provider>
  );
}

export function useBaseCurrency(): BaseCurrencyContextType {
  const context = useContext(BaseCurrencyContext);
  if (!context) {
    return {
      baseCurrency: readStoredBaseCurrency(),
      loading: false,
      refresh: async () => {},
      setBaseCurrency: async () => {},
    };
  }
  return context;
}
