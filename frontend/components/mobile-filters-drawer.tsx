"use client";

import { useCallback, useEffect, useRef, useState, type TouchEvent } from "react";
import { useSidebar } from "@/components/ui/sidebar-context";
import { Button } from "@/components/ui/button";
import { MOBILE_FILTERS_SLOT_ID } from "@/lib/sidebar-filters-slot";
import {
  MOBILE_SHEET_BUTTON_CLASS,
  MOBILE_SHEET_GLASS_BUTTON_STYLE,
  MOBILE_SHEET_PRIMARY_BUTTON_STYLE,
} from "@/lib/mobile-sheet-button-styles";
import { useStableSafeAreaBottom } from "@/hooks/use-stable-safe-area-bottom";
import { cn } from "@/lib/utils";

const SHEET_BG = "#1C1B2E";
const SWIPE_CLOSE_THRESHOLD_PX = 80;

export function MobileFiltersDrawer() {
  const {
    isDesktop,
    mobileFiltersOpen,
    setMobileFiltersOpen,
    mobileFiltersOnReset,
  } = useSidebar();
  const safeAreaBottom = useStableSafeAreaBottom();
  const sheetRef = useRef<HTMLDivElement>(null);
  const touchStartY = useRef(0);
  const dragOffset = useRef(0);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (mobileFiltersOpen) {
      document.body.style.overflow = "hidden";
      const id = requestAnimationFrame(() => setEntered(true));
      return () => {
        cancelAnimationFrame(id);
        document.body.style.overflow = "";
      };
    }
    setEntered(false);
    document.body.style.overflow = "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileFiltersOpen]);

  const close = useCallback(() => {
    setMobileFiltersOpen(false);
  }, [setMobileFiltersOpen]);

  const handleHeaderTouchStart = useCallback((e: TouchEvent) => {
    touchStartY.current = e.touches[0].clientY;
    dragOffset.current = 0;
  }, []);

  const handleHeaderTouchMove = useCallback((e: TouchEvent) => {
    const currentY = e.touches[0].clientY;
    const delta = currentY - touchStartY.current;
    if (delta > 0) {
      dragOffset.current = delta;
      const sheet = sheetRef.current;
      if (sheet) sheet.style.transform = `translateY(${delta}px)`;
    }
  }, []);

  const handleHeaderTouchEnd = useCallback(() => {
    const sheet = sheetRef.current;
    if (sheet) sheet.style.transform = "";
    if (dragOffset.current >= SWIPE_CLOSE_THRESHOLD_PX) {
      close();
    }
    dragOffset.current = 0;
  }, [close]);

  if (isDesktop) return null;

  return (
    <>
      <div
        className={cn(
          "fixed inset-0 z-40 bg-black/50 transition-opacity md:hidden",
          mobileFiltersOpen ? "opacity-100" : "opacity-0 pointer-events-none"
        )}
        aria-hidden
        onClick={close}
      />
      <aside
        ref={sheetRef}
        className={cn(
          "fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col rounded-t-2xl shadow-xl transition-transform duration-300 ease-out md:hidden",
          mobileFiltersOpen && entered ? "translate-y-0" : "translate-y-full",
          !mobileFiltersOpen && "pointer-events-none"
        )}
        style={{ backgroundColor: SHEET_BG }}
        aria-modal
        aria-label="Фильтры"
        role="dialog"
      >
        <div
          className="relative shrink-0 touch-none px-4 pb-2 pt-3"
          onTouchStart={handleHeaderTouchStart}
          onTouchMove={handleHeaderTouchMove}
          onTouchEnd={handleHeaderTouchEnd}
        >
          <div className="mx-auto h-1 w-10 rounded-full bg-white/25" aria-hidden />
        </div>

        <div
          id={MOBILE_FILTERS_SLOT_ID}
          className="scrollbar-dropdown min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pb-4 pt-1"
        />

        <div
          className="shrink-0 px-4 pt-2"
          style={{
            paddingBottom:
              safeAreaBottom == null
                ? "max(0.75rem, env(safe-area-inset-bottom, 0px))"
                : `max(0.75rem, ${safeAreaBottom}px)`,
          }}
        >
          <div className={cn("grid gap-2", mobileFiltersOnReset ? "grid-cols-2" : "grid-cols-1")}>
            {mobileFiltersOnReset ? (
              <Button
                type="button"
                variant="glass"
                onClick={() => {
                  mobileFiltersOnReset();
                  close();
                }}
                className={MOBILE_SHEET_BUTTON_CLASS}
                style={MOBILE_SHEET_GLASS_BUTTON_STYLE}
              >
                Сбросить
              </Button>
            ) : null}
            <Button
              type="button"
              variant="authPrimary"
              onClick={close}
              className={MOBILE_SHEET_BUTTON_CLASS}
              style={MOBILE_SHEET_PRIMARY_BUTTON_STYLE}
            >
              Показать
            </Button>
          </div>
        </div>
      </aside>
    </>
  );
}
