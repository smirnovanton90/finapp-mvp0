"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

type MobileSectionsTrayContextType = {
  open: boolean;
  setOpen: (open: boolean) => void;
  openTray: () => void;
  closeTray: () => void;
};

const MobileSectionsTrayContext =
  createContext<MobileSectionsTrayContextType | undefined>(undefined);

export function MobileSectionsTrayProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const openTray = useCallback(() => setOpen(true), []);
  const closeTray = useCallback(() => setOpen(false), []);
  const value = useMemo(
    () => ({ open, setOpen, openTray, closeTray }),
    [open, openTray, closeTray]
  );

  return (
    <MobileSectionsTrayContext.Provider value={value}>
      {children}
    </MobileSectionsTrayContext.Provider>
  );
}

export function useMobileSectionsTray() {
  return useContext(MobileSectionsTrayContext);
}
