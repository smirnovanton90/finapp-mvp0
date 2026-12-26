"use client";

import React, { useRef, useCallback } from "react";
import { ArrowLeftRight, GraduationCap, Coins, Receipt } from "lucide-react";
import { cn } from "@/lib/utils";
import { ACTIVE_TEXT_DARK } from "@/lib/colors";
import { useSidebar } from "@/components/ui/sidebar-context";

/**
 * Высота нижней панели + отступ как у .bottom-nav в ПОРАКУПИТЬ.
 */
const BAR_HEIGHT_PX = 64;
const BAR_FLOAT_GAP = "env(safe-area-inset-bottom, 0px)";
const SHEET_BG = "#1C1B2E";
const SHEET_MAX_HEIGHT_PX = 280;
const SWIPE_CLOSE_THRESHOLD_PX = 50;

interface MobileAddTransactionSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSimpleTransaction: () => void;
  onLoanRepayment: () => void;
  onDebt: () => void;
  onReceipt: () => void;
  receiptRecognizing: boolean;
}

export function MobileAddTransactionSheet({
  open,
  onOpenChange,
  onSimpleTransaction,
  onLoanRepayment,
  onDebt,
  onReceipt,
  receiptRecognizing,
}: MobileAddTransactionSheetProps) {
  const { isDesktop } = useSidebar();
  const touchStartY = useRef<number>(0);
  const dragOffset = useRef<number>(0);
  const sheetRef = useRef<HTMLDivElement>(null);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (!open) return;
      touchStartY.current = e.touches[0].clientY;
      dragOffset.current = 0;
    },
    [open]
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (!open) return;
      const currentY = e.touches[0].clientY;
      const delta = currentY - touchStartY.current;
      if (delta > 0) {
        dragOffset.current = delta;
        const el = sheetRef.current;
        if (el) el.style.transform = `translateY(${delta}px)`;
      }
    },
    [open]
  );

  const handleTouchEnd = useCallback(() => {
    if (!open) return;
    const el = sheetRef.current;
    if (el) el.style.transform = "";
    if (dragOffset.current >= SWIPE_CLOSE_THRESHOLD_PX) {
      onOpenChange(false);
    }
    dragOffset.current = 0;
  }, [open, onOpenChange]);

  if (isDesktop) return null;

  return (
    <>
      <div
        className={cn(
          "fixed inset-0 z-30 bg-black/50 transition-opacity duration-300",
          open ? "opacity-100" : "opacity-0 pointer-events-none"
        )}
        aria-hidden
        onClick={() => onOpenChange(false)}
      />
      <div
        className="fixed left-0 right-0 z-40 flex flex-col pointer-events-none"
        style={{
          bottom: `calc(${BAR_HEIGHT_PX}px + ${BAR_FLOAT_GAP})`,
        }}
        role="dialog"
        aria-modal
        aria-label="Добавить транзакцию"
      >
        <div
          ref={sheetRef}
          className={cn(
            "overflow-hidden rounded-t-2xl",
            open && "border-t border-white/10 shadow-[0_-12px_32px_rgba(0,0,0,0.35)]",
            "transition-[max-height] duration-300 ease-out pointer-events-auto"
          )}
          style={{ maxHeight: open ? SHEET_MAX_HEIGHT_PX : 0, backgroundColor: SHEET_BG }}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          <div className="flex justify-center pb-1 pt-2">
            <div
              className="h-1 w-10 shrink-0 touch-none rounded-full bg-white/25"
              aria-hidden
            />
          </div>
          <div className="flex flex-col px-2 pb-2 pt-0">
            <button
              type="button"
              className="flex min-h-12 w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-base font-medium transition-colors hover:bg-white/[0.06] active:scale-[0.99] active:bg-white/10"
              style={{ color: ACTIVE_TEXT_DARK }}
              onClick={onSimpleTransaction}
            >
              <ArrowLeftRight className="size-5 shrink-0" strokeWidth={1.5} />
              <span>Простая транзакция</span>
            </button>
            <button
              type="button"
              className="flex min-h-12 w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-base font-medium transition-colors hover:bg-white/[0.06] active:scale-[0.99] active:bg-white/10"
              style={{ color: ACTIVE_TEXT_DARK }}
              onClick={onLoanRepayment}
            >
              <GraduationCap className="size-5 shrink-0" strokeWidth={1.5} />
              <span>Погашение кредита</span>
            </button>
            <button
              type="button"
              className="flex min-h-12 w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-base font-medium transition-colors hover:bg-white/[0.06] active:scale-[0.99] active:bg-white/10"
              style={{ color: ACTIVE_TEXT_DARK }}
              onClick={onDebt}
            >
              <Coins className="size-5 shrink-0" strokeWidth={1.5} />
              <span>Долг</span>
            </button>
            <button
              type="button"
              className="flex min-h-12 w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-base font-medium transition-colors hover:bg-white/[0.06] active:scale-[0.99] active:bg-white/10 disabled:opacity-50"
              style={{ color: ACTIVE_TEXT_DARK }}
              disabled={receiptRecognizing}
              onClick={onReceipt}
            >
              <Receipt className="size-5 shrink-0" strokeWidth={1.5} />
              <span>{receiptRecognizing ? "Распознавание…" : "Чек"}</span>
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
