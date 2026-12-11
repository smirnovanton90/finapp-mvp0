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
import { PeriodRangeCalendar } from "@/components/period-range-calendar";
import { Button } from "@/components/ui/button";
import { useStableSafeAreaBottom } from "@/hooks/use-stable-safe-area-bottom";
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
}: PeriodRangeSheetProps) {
  const safeAreaBottom = useStableSafeAreaBottom();
  const sheetRef = useRef<HTMLDivElement>(null);
  const touchStartY = useRef(0);
  const dragOffset = useRef(0);
  const [mounted, setMounted] = useState(false);
  const [entered, setEntered] = useState(false);
  const [calendarKey, setCalendarKey] = useState(0);
  const [draftStart, setDraftStart] = useState(startKey);
  const [draftEnd, setDraftEnd] = useState(endKey);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) {
      setEntered(false);
      return;
    }
    setDraftStart(startKey);
    setDraftEnd(endKey);
    setCalendarKey((key) => key + 1);
    const id = requestAnimationFrame(() => setEntered(true));
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      cancelAnimationFrame(id);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, startKey, endKey]);

  const close = useCallback(() => {
    onOpenChange(false);
  }, [onOpenChange]);

  const apply = useCallback(
    (range: { startKey: string; endKey: string }) => {
      if (!range.startKey) return;
      const resolved = {
        startKey: range.startKey,
        endKey: range.endKey || range.startKey,
      };
      onApply(resolved);
      onOpenChange(false);
    },
    [onApply, onOpenChange]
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

  if (!mounted || (!open && !entered)) return null;

  const overlayZ = elevated ? "z-[70]" : "z-[60]";
  const sheetZ = elevated ? "z-[80]" : "z-[70]";
  const canApply = Boolean(draftStart);

  return createPortal(
    <>
      <div
        className={cn(
          "fixed inset-0 bg-black/50 transition-opacity",
          overlayZ,
          open && entered ? "opacity-100" : "opacity-0 pointer-events-none"
        )}
        aria-hidden
        onClick={close}
      />
      <aside
        ref={sheetRef}
        className={cn(
          "fixed inset-x-0 bottom-0 flex max-h-[92dvh] flex-col rounded-t-2xl shadow-xl transition-transform duration-300 ease-out",
          sheetZ,
          open && entered ? "translate-y-0" : "translate-y-full",
          !open && "pointer-events-none"
        )}
        style={{ backgroundColor: SHEET_BG }}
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
          <h2 className="pt-4 text-center text-lg font-semibold text-white">{title}</h2>
        </div>

        <div className="scrollbar-dropdown min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pb-4 pt-2">
          <PeriodRangeCalendar
            key={calendarKey}
            startKey={draftStart}
            endKey={draftEnd}
            onChange={(range) => {
              setDraftStart(range.startKey);
              setDraftEnd(range.endKey);
            }}
          />
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={() => {
                const month = getCurrentMonthRangeKeys();
                setDraftStart(month.startKey);
                setDraftEnd(month.endKey);
                setCalendarKey((key) => key + 1);
              }}
              className="text-sm font-medium text-violet-400 transition-opacity active:opacity-80"
            >
              Текущий месяц
            </button>
          </div>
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
        </div>
      </aside>
    </>,
    document.body
  );
}
