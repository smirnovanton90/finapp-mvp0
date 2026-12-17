"use client";

import {
  createContext,
  useCallback,
  useContext,
  useState,
  useEffect,
  type ReactNode,
} from "react";
import { useIsDesktop } from "@/hooks/use-media-query";
import { SIDEBAR_FILTERS_SLOT_ID, MOBILE_FILTERS_SLOT_ID } from "@/lib/sidebar-filters-slot";

type SidebarContextType = {
  isCollapsed: boolean;
  toggleSidebar: () => void;
  isFilterPanelCollapsed: boolean;
  toggleFilterPanel: () => void;
  /** Открыть/закрыть фильтры: на desktop — toggle панели сайдбара, на mobile — шторку. */
  openFilters: () => void;
  isDesktop: boolean;
  mobileFiltersOpen: boolean;
  setMobileFiltersOpen: (open: boolean) => void;
  /** Сброс всех фильтров текущей страницы (мобильная шторка). */
  mobileFiltersOnReset: (() => void) | null;
  setMobileFiltersOnReset: (handler: (() => void) | null) => void;
  /** DOM id for filters portal: sidebar slot on desktop, mobile drawer slot on mobile. */
  filtersSlotId: string;
};

const SidebarContext = createContext<SidebarContextType | undefined>(undefined);

export function SidebarProvider({ children }: { children: ReactNode }) {
  const isDesktop = useIsDesktop();
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isFilterPanelCollapsed, setIsFilterPanelCollapsed] = useState(true);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [mobileFiltersOnReset, setMobileFiltersOnResetState] = useState<(() => void) | null>(
    null
  );
  const setMobileFiltersOnReset = useCallback((handler: (() => void) | null) => {
    setMobileFiltersOnResetState(() => handler);
  }, []);

  // Загружаем состояние из localStorage при монтировании (только на десктопе)
  useEffect(() => {
    const saved = localStorage.getItem("sidebar-collapsed");
    if (saved !== null) {
      setIsCollapsed(saved === "true");
    }
    const savedFilterPanel = localStorage.getItem("filter-panel-collapsed");
    if (savedFilterPanel !== null) {
      setIsFilterPanelCollapsed(savedFilterPanel === "true");
    }
  }, []);

  // Сохраняем состояние в localStorage при изменении (десктоп)
  useEffect(() => {
    localStorage.setItem("sidebar-collapsed", String(isCollapsed));
  }, [isCollapsed]);

  useEffect(() => {
    localStorage.setItem("filter-panel-collapsed", String(isFilterPanelCollapsed));
  }, [isFilterPanelCollapsed]);

  // На мобильном при переходе на десктоп закрываем шторку фильтров
  useEffect(() => {
    if (isDesktop) {
      setMobileFiltersOpen(false);
    }
  }, [isDesktop]);

  const toggleSidebar = () => {
    setIsCollapsed((prev) => !prev);
  };

  const toggleFilterPanel = () => {
    setIsFilterPanelCollapsed((prev) => !prev);
  };

  const openFilters = useCallback(() => {
    if (isDesktop) {
      setIsFilterPanelCollapsed((prev) => !prev);
      return;
    }
    setMobileFiltersOpen(true);
  }, [isDesktop]);

  const filtersSlotId = isDesktop ? SIDEBAR_FILTERS_SLOT_ID : MOBILE_FILTERS_SLOT_ID;

  return (
    <SidebarContext.Provider
      value={{
        isCollapsed,
        toggleSidebar,
        isFilterPanelCollapsed,
        toggleFilterPanel,
        openFilters,
        isDesktop,
        mobileFiltersOpen,
        setMobileFiltersOpen,
        mobileFiltersOnReset,
        setMobileFiltersOnReset,
        filtersSlotId,
      }}
    >
      {children}
    </SidebarContext.Provider>
  );
}

export function useSidebar() {
  const context = useContext(SidebarContext);
  if (context === undefined) {
    throw new Error("useSidebar must be used within a SidebarProvider");
  }
  return context;
}

