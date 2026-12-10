"use client";

import { useEffect } from "react";
import { useSidebar } from "@/components/ui/sidebar-context";

/** Регистрирует сброс фильтров для футера мобильного drawer. */
export function usePageFiltersReset(resetAllFilters: (() => void) | null) {
  const { isDesktop, setMobileFiltersOnReset } = useSidebar();

  useEffect(() => {
    if (isDesktop || !resetAllFilters) {
      setMobileFiltersOnReset(null);
      return;
    }
    setMobileFiltersOnReset(resetAllFilters);
    return () => setMobileFiltersOnReset(null);
  }, [isDesktop, resetAllFilters, setMobileFiltersOnReset]);
}
