"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type TouchEvent,
} from "react";
import { createPortal } from "react-dom";
import { MobileAppOverlayFrame } from "@/components/mobile-app-overlay-frame";
import { PeriodRangeCalendar } from "@/components/period-range-calendar";
import { Button } from "@/components/ui/button";
import { useIsDesktop } from "@/hooks/use-media-query";
import { useMobileSheetSlide } from "@/hooks/use-mobile-sheet-slide";
import { useStableSafeAreaBottom } from "@/hooks/use-stable-safe-area-bottom";
import { ACCENT2, MODAL_BG } from "@/lib/colors";
import { cn } from "@/lib/utils";

const SHEET_BG = "#1C1B2E";
const SWIPE_CLOSE_THRESHOLD_PX = 80;

const PRIMARY_BUTTON_STYLE: CSSProperties = {
  "--auth-primary-bg":
    "linear-gradient(135deg, #483BA6 0%, #6C5DD7 57%, #6C5DD7 79%, #9487F3 100%)",
  "--auth-primary-bg-hover":
    "linear-gradient(315deg, #9487F3 0%, #6C5DD7 57%, #6C5DD7 79%, #483BA6 100%)",
} as CSSProperties;

const GLASS_BUTTON_STYLE: CSSProperties = {
  "--glass-bg": "rgba(108, 93, 215, 0.22)",
  "--glass-bg-hover": "rgba(108, 93, 215, 0.4)",
} as CSSProperties;

function toDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getCurrentMonthRangeKeys(date: Date = new Date()) {
  const start = new Date(date.getFullYear(), date.getMonth(), 1);
  const end = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  return { startKey: toDateKey(start), endKey: toDateKey(end) };
}

export type PeriodRangeSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  startKey: string;
  endKey: string;
  onApply: (range: { startKey: string; endKey: string }) => void;
  /** Показать «Сбросить» и разрешить очистку периода. */
  allowClear?: boolean;
  onClear?: () => void;
  title?: string;
  /** Когда шторка поверх другой (фильтры). */
  elevated?: boolean;
  /** Режим выбора: произвольный диапазон дат, только полные периоды или одна дата. */
  selectionMode?: "range" | "fullPeriods" | "single";
};

export function PeriodRangeSheet({
  open,
  onOpenChange,
  startKey,
  endKey,
  onApply,
  allowClear = false,
  onClear,
  title = "Период",
  elevated = false,
  selectionMode = "range",
}: PeriodRangeSheetProps) {
  const isDesktop = useIsDesktop();
  const safeAreaBottom = useStableSafeAreaBottom();
  const sheetRef = useRef<HTMLDivElement>(null);
  const touchStartY = useRef(0);
  const dragOffset = useRef(0);
  const [mounted, setMounted] = useState(false);
  const [calendarKey, setCalendarKey] = useState(0);
  const [calendarViewMode, setCalendarViewMode] = useState<"days" | "months">(
    "days"
  );
  const [draftStart, setDraftStart] = useState(startKey);
  const [draftEnd, setDraftEnd] = useState(endKey);
  const { shouldRender, panelClassName, durationMs } = useMobileSheetSlide(
    open,
    300,
    isDesktop ? "top" : "bottom"
  );

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    setDraftStart(startKey);
    setDraftEnd(selectionMode === "single" ? startKey : endKey);
    setCalendarViewMode("days");
    setCalendarKey((key) => key + 1);
  }, [open, startKey, endKey, selectionMode]);

  useEffect(() => {
    if (!shouldRender) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [shouldRender]);

  const close = useCallback(() => {
    onOpenChange(false);
  }, [onOpenChange]);

  const apply = useCallback(
    (range: { startKey: string; endKey: string }) => {
      if (!range.startKey) return;
      const resolved = {
        startKey: range.startKey,
        endKey:
          selectionMode === "single"
            ? range.startKey
            : range.endKey || range.startKey,
      };
      onApply(resolved);
      onOpenChange(false);
    },
    [onApply, onOpenChange, selectionMode]
  );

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

  if (!mounted || !shouldRender || typeof document === "undefined") return null;

  const canApply = Boolean(draftStart);
  const zIndex = elevated ? 80 : 70;

  const calendarBlock = (
    <PeriodRangeCalendar
      key={calendarKey}
      startKey={draftStart}
      endKey={draftEnd}
      selectionMode={selectionMode}
      viewMode={calendarViewMode}
      onChange={(range) => {
        setDraftStart(range.startKey);
        setDraftEnd(selectionMode === "single" ? range.startKey : range.endKey);
      }}
    />
  );

  const viewModeSwitcher = (
    <div
      className="inline-flex items-center gap-0.5 rounded-[9px] p-0.5"
      style={{ backgroundColor: "rgba(93, 95, 215, 0.22)" }}
      role="group"
      aria-label="Режим календаря"
    >
      {(["days", "months"] as const).map((mode) => {
        const active = calendarViewMode === mode;
        return (
          <button
            key={mode}
            type="button"
            aria-pressed={active}
            onClick={() => setCalendarViewMode(mode)}
            className="inline-flex h-8 items-center rounded-[7px] px-2 text-xs font-medium transition-colors"
            style={{
              backgroundColor: active ? ACCENT2 : "transparent",
              color: active ? "#FFFFFF" : "rgba(255,255,255,0.6)",
            }}
          >
            {mode === "days" ? "Дни" : "Месяцы"}
          </button>
        );
      })}
    </div>
  );

  const currentMonthButton = (
    <button
      type="button"
      onClick={() => {
        if (selectionMode === "single") {
          const todayKey = toDateKey(new Date());
          setDraftStart(todayKey);
          setDraftEnd(todayKey);
          setCalendarKey((key) => key + 1);
          return;
        }
        if (calendarViewMode === "months") {
          const year = new Date().getFullYear();
          setDraftStart(`${year}-01-01`);
          setDraftEnd(`${year}-12-31`);
        } else {
          const month = getCurrentMonthRangeKeys();
          setDraftStart(month.startKey);
          setDraftEnd(month.endKey);
        }
        setCalendarKey((key) => key + 1);
      }}
      className="whitespace-nowrap text-sm font-medium text-violet-400 transition-opacity active:opacity-80"
    >
      {selectionMode === "single"
        ? "Сегодня"
        : calendarViewMode === "months"
          ? "Текущий год"
          : "Текущий месяц"}
    </button>
  );

  const actions = (
    <div className={cn("grid gap-2", allowClear ? "grid-cols-2" : "grid-cols-1")}>
      {allowClear ? (
        <Button
          type="button"
          variant="glass"
          onClick={() => {
            onClear?.();
            close();
          }}
          className="min-h-12 rounded-lg border-0 text-base font-medium"
          style={GLASS_BUTTON_STYLE}
        >
          Сбросить
        </Button>
      ) : null}
      <Button
        type="button"
        variant="authPrimary"
        disabled={!canApply}
        onClick={() => apply({ startKey: draftStart, endKey: draftEnd })}
        className="min-h-12 rounded-lg border-0 text-base font-medium"
        style={PRIMARY_BUTTON_STYLE}
      >
        Показать
      </Button>
    </div>
  );

  if (isDesktop) {
    return createPortal(
      <MobileAppOverlayFrame
        ariaLabel={title}
        panelClassName={panelClassName}
        durationMs={durationMs}
        zIndex={zIndex}
        onBackdropClick={close}
      >
        <div className="flex shrink-0 items-center gap-3 px-5 pb-2 pt-5">
          <div className="flex min-w-0 flex-1 justify-start">
            {selectionMode === "single" ? null : viewModeSwitcher}
          </div>
          <h2 className="shrink-0 text-center text-lg font-semibold text-white">
            {title}
          </h2>
          <div className="flex min-w-0 flex-1 justify-end">
            {currentMonthButton}
          </div>
        </div>
        <div className="scrollbar-dropdown min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-5 pb-4 pt-2">
          {calendarBlock}
        </div>
        <div
          className="shrink-0 px-5 pt-2 pb-5"
          style={{ backgroundColor: `var(--mobile-overlay-surface, ${MODAL_BG})` }}
        >
          {actions}
        </div>
      </MobileAppOverlayFrame>,
      document.body
    );
  }

  return createPortal(
    <>
      <div
        className={cn(
          "fixed inset-0 bg-black/50 transition-opacity",
          elevated ? "z-[70]" : "z-[60]",
          open ? "opacity-100" : "opacity-0 pointer-events-none"
        )}
        style={{ transitionDuration: `${durationMs}ms` }}
        aria-hidden
        onClick={close}
      />
      <aside
        ref={sheetRef}
        className={cn(
          "fixed inset-x-0 bottom-0 flex max-h-[92dvh] flex-col rounded-t-2xl shadow-xl transition-transform ease-out",
          elevated ? "z-[80]" : "z-[70]",
          panelClassName,
          !open && "pointer-events-none"
        )}
        style={{
          backgroundColor: SHEET_BG,
          transitionDuration: `${durationMs}ms`,
        }}
        aria-modal
        aria-label={title}
        role="dialog"
      >
        <div
          className="relative shrink-0 touch-none px-4 pb-2 pt-3"
          onTouchStart={handleHeaderTouchStart}
          onTouchMove={handleHeaderTouchMove}
          onTouchEnd={handleHeaderTouchEnd}
        >
          <div className="mx-auto h-1 w-10 rounded-full bg-white/25" aria-hidden />
          <div className="flex items-center gap-2 pt-4">
            <div className="flex min-w-0 flex-1 justify-start">
              {selectionMode === "single" ? null : viewModeSwitcher}
            </div>
            <h2 className="shrink-0 text-center text-lg font-semibold text-white">
              {title}
            </h2>
            <div className="flex min-w-0 flex-1 justify-end">
              {currentMonthButton}
            </div>
          </div>
        </div>

        <div className="scrollbar-dropdown min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pb-4 pt-2">
          {calendarBlock}
        </div>

        <div
          className="shrink-0 px-4 pt-2"
          style={{
            paddingBottom:
              safeAreaBottom == null
                ? "max(0.75rem, env(safe-area-inset-bottom, 0px))"
                : `max(0.75rem, ${safeAreaBottom}px)`,
          }}
        >
          {actions}
        </div>
      </aside>
    </>,
    document.body
  );
}
