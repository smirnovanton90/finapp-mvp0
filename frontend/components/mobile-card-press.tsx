"use client";

import { useRef, useState } from "react";
import { cn } from "@/lib/utils";

const TAP_MOVE_PX = 10;
const PRESS_DELAY_MS = 80;

/** Уменьшение карточки только на тап. Сдвиг пальца считается скроллом и анимацию отменяет. */
export function MobileCardPress({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  const [pressed, setPressed] = useState(false);
  const pointRef = useRef<{ x: number; y: number; id: number } | null>(null);
  const movedRef = useRef(false);
  const pressTimerRef = useRef<number | null>(null);
  const releaseTimerRef = useRef<number | null>(null);

  const clearPressTimer = () => {
    if (pressTimerRef.current != null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  };

  return (
    <div
      className={cn(
        "origin-center touch-manipulation transition-transform duration-75 ease-out motion-reduce:transition-none",
        pressed && "scale-[0.97] motion-reduce:scale-100",
        className
      )}
      onPointerDown={(event) => {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        if (
          (event.target as HTMLElement | null)?.closest(
            "[data-card-press-ignore]"
          )
        ) {
          clearPressTimer();
          pointRef.current = null;
          movedRef.current = false;
          return;
        }
        pointRef.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
        movedRef.current = false;
        clearPressTimer();
        if (releaseTimerRef.current != null) {
          window.clearTimeout(releaseTimerRef.current);
          releaseTimerRef.current = null;
        }
        pressTimerRef.current = window.setTimeout(() => {
          if (!movedRef.current) setPressed(true);
        }, PRESS_DELAY_MS);
      }}
      onPointerMove={(event) => {
        const start = pointRef.current;
        if (!start || event.pointerId !== start.id || movedRef.current) return;
        const distance = Math.hypot(event.clientX - start.x, event.clientY - start.y);
        if (distance > TAP_MOVE_PX) {
          movedRef.current = true;
          clearPressTimer();
          setPressed(false);
        }
      }}
      onPointerUp={(event) => {
        const start = pointRef.current;
        if (!start) return;
        if (event.pointerId !== start.id) return;
        clearPressTimer();
        pointRef.current = null;
        if (!movedRef.current) {
          setPressed(true);
          releaseTimerRef.current = window.setTimeout(() => setPressed(false), 90);
        } else {
          setPressed(false);
        }
        movedRef.current = false;
      }}
      onPointerCancel={() => {
        clearPressTimer();
        pointRef.current = null;
        movedRef.current = true;
        setPressed(false);
      }}
    >
      {children}
    </div>
  );
}
