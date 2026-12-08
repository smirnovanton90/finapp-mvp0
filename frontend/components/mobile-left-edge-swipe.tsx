"use client";

import { useEffect, useRef } from "react";

type MobileLeftEdgeSwipeProps = {
  enabled: boolean;
  open: boolean;
  onOpen: () => void;
  onClose?: () => void;
  /** Width of the left edge that starts an open-gesture. */
  edgeWidthPx?: number;
  /** Horizontal travel required to commit open/close. */
  thresholdPx?: number;
};

/**
 * Opens a left drawer with a swipe from the screen edge; closes with a swipe left
 * while the drawer is open. Uses capture-phase listeners so nested scrollers
 * do not swallow the gesture.
 *
 * touchmove is non-passive so we can preventDefault and block iOS back-swipe
 * when the user is clearly opening the drawer from the left edge.
 */
export function MobileLeftEdgeSwipe({
  enabled,
  open,
  onOpen,
  onClose,
  edgeWidthPx = 40,
  thresholdPx = 48,
}: MobileLeftEdgeSwipeProps) {
  const openRef = useRef(open);
  const onOpenRef = useRef(onOpen);
  const onCloseRef = useRef(onClose);
  openRef.current = open;
  onOpenRef.current = onOpen;
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!enabled) return;

    let startX = 0;
    let startY = 0;
    let mode: "open" | "close" | null = null;
    let locked = false;

    const onStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch) return;
      if (event.touches.length > 1) {
        mode = null;
        locked = false;
        return;
      }
      startX = touch.clientX;
      startY = touch.clientY;
      locked = false;
      if (openRef.current) {
        mode = "close";
        return;
      }
      mode = touch.clientX <= edgeWidthPx ? "open" : null;
    };

    const onMove = (event: TouchEvent) => {
      if (!mode) return;
      const touch = event.touches[0];
      if (!touch) return;
      const dx = touch.clientX - startX;
      const dy = Math.abs(touch.clientY - startY);
      if (dy > 72 && !locked) {
        mode = null;
        return;
      }
      // Горизонтальный жест от края — не отдаём его системе (iOS back).
      if (mode === "open" && dx > 8 && dx > dy) {
        locked = true;
        if (event.cancelable) event.preventDefault();
      }
      if (mode === "close" && dx < -8 && Math.abs(dx) > dy) {
        locked = true;
        if (event.cancelable) event.preventDefault();
      }
    };

    const onEnd = (event: TouchEvent) => {
      if (!mode) return;
      const touch = event.changedTouches[0];
      const currentMode = mode;
      mode = null;
      locked = false;
      if (!touch) return;
      const dx = touch.clientX - startX;
      const dy = Math.abs(touch.clientY - startY);
      if (dy > 72) return;
      if (currentMode === "open" && dx >= thresholdPx) {
        onOpenRef.current();
      } else if (currentMode === "close" && dx <= -thresholdPx) {
        onCloseRef.current?.();
      }
    };

    const onCancel = () => {
      mode = null;
      locked = false;
    };

    document.addEventListener("touchstart", onStart, { capture: true, passive: true });
    document.addEventListener("touchmove", onMove, { capture: true, passive: false });
    document.addEventListener("touchend", onEnd, { capture: true, passive: true });
    document.addEventListener("touchcancel", onCancel, { capture: true, passive: true });
    return () => {
      document.removeEventListener("touchstart", onStart, true);
      document.removeEventListener("touchmove", onMove, true);
      document.removeEventListener("touchend", onEnd, true);
      document.removeEventListener("touchcancel", onCancel, true);
    };
  }, [enabled, edgeWidthPx, thresholdPx]);

  if (!enabled || open) return null;

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-y-0 left-0 z-[45] md:hidden"
      style={{ width: edgeWidthPx }}
    />
  );
}
