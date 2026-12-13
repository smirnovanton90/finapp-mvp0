"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import Image from "next/image";

import { MobileTapScale } from "@/components/mobile-tap-scale";
import type { AiThreadOut } from "@/lib/api";
import {
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  PLACEHOLDER_COLOR_DARK,
} from "@/lib/colors";
import { commentIconPath } from "@/lib/image-paths";
import { cn } from "@/lib/utils";

/** Компактные карточки истории (без фиолетовой шапки). */
const STACK_OFFSET_PX = 14;
const EXPANDED_GAP_PX = 10;
const CARD_HEIGHT_PX = 72;
const EXPAND_SWIPE_PX = 200;
const TAP_MAX_PX = 10;
const EXPAND_COMMIT = 0.32;

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function formatThreadWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startThat = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dayDiff = Math.round(
    (startToday.getTime() - startThat.getTime()) / 86_400_000
  );
  const time = d.toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (dayDiff === 0) return `Сегодня, ${time}`;
  if (dayDiff === 1) return `Вчера, ${time}`;
  if (dayDiff > 1 && dayDiff < 7) {
    const weekday = d.toLocaleDateString("ru-RU", { weekday: "short" });
    return `${weekday}, ${time}`;
  }
  return d.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "short",
    year: d.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
  });
}

function HistoryCardFace({ thread }: { thread: AiThreadOut }) {
  const title = thread.title?.trim() || "Чат";
  const subtitle = formatThreadWhen(thread.updated_at || thread.created_at);

  return (
    <span
      className="flex h-full min-h-[72px] w-full items-center gap-3 px-4 py-3"
      style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
    >
      <Image
        src={commentIconPath()}
        alt=""
        width={28}
        height={28}
        unoptimized
        className="size-7 shrink-0 object-contain"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          className="truncate text-sm font-medium leading-5"
          style={{ color: ACTIVE_TEXT_DARK }}
        >
          {title}
        </span>
        <span
          className="truncate text-xs font-normal leading-4"
          style={{ color: PLACEHOLDER_COLOR_DARK }}
        >
          {subtitle || "Продолжить диалог"}
        </span>
      </span>
    </span>
  );
}

export type AiChatHistoryStackProps = {
  threads: AiThreadOut[];
  /** Как у подсказок: на мобилке — стэк, на десктопе — сетка. */
  stacked: boolean;
  disabled?: boolean;
  onSelectThread: (id: number) => void;
  /** Старт раскрытия / сборка — чтобы прятать соседний стэк. */
  onExpandChange?: (expanded: boolean) => void;
  className?: string;
};

/**
 * Стэк прошлых чатов — тот же паттерн, что у преднастроенных вопросов.
 */
export function AiChatHistoryStack({
  threads,
  stacked,
  disabled,
  onSelectThread,
  onExpandChange,
  className,
}: AiChatHistoryStackProps) {
  const [progress, setProgress] = useState(0);
  const progressRef = useRef(0);
  const animFrameRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const expandedNotifyRef = useRef(false);
  const pointerRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    startProgress: number;
    active: boolean;
    dragging: boolean;
  } | null>(null);

  progressRef.current = progress;
  const fullyOpen = progress >= 0.995;
  const count = threads.length;
  const cardH = CARD_HEIGHT_PX;

  const notifyExpand = useCallback(
    (expanded: boolean) => {
      if (expandedNotifyRef.current === expanded) return;
      expandedNotifyRef.current = expanded;
      onExpandChange?.(expanded);
    },
    [onExpandChange]
  );

  const stopAnim = useCallback(() => {
    if (animFrameRef.current != null) {
      window.cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
  }, []);

  const animateTo = useCallback(
    (target: number, durationMs = 320) => {
      stopAnim();
      if (target > 0.5) notifyExpand(true);
      const from = progressRef.current;
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / durationMs);
        const eased = 1 - (1 - t) ** 3;
        const next = lerp(from, target, eased);
        progressRef.current = next;
        setProgress(next);
        if (t < 1) {
          animFrameRef.current = window.requestAnimationFrame(tick);
        } else {
          animFrameRef.current = null;
          progressRef.current = target;
          setProgress(target);
          notifyExpand(target >= 0.995);
        }
      };
      animFrameRef.current = window.requestAnimationFrame(tick);
    },
    [notifyExpand, stopAnim]
  );

  useEffect(() => () => stopAnim(), [stopAnim]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (fullyOpen) return;
    stopAnim();
    // Не notifyExpand здесь: иначе соседний стэк схлопывается до раскрытия,
    // лейаут прыгает и жест срывается — стопка только «подъезжает» свёрнутой.
    pointerRef.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startProgress: progressRef.current,
      active: true,
      dragging: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = pointerRef.current;
    if (!start?.active || start.id !== event.pointerId) return;
    const dy = event.clientY - start.startY;
    const delta = -dy / EXPAND_SWIPE_PX;
    const next = Math.max(0, Math.min(1, start.startProgress + delta));
    if (Math.abs(dy) >= TAP_MAX_PX) {
      start.dragging = true;
      suppressClickRef.current = true;
      if (next > 0.02) notifyExpand(true);
    }
    progressRef.current = next;
    setProgress(next);
  };

  const endPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = pointerRef.current;
    if (!start?.active || start.id !== event.pointerId) return;
    pointerRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    const dx = event.clientX - start.startX;
    const dy = event.clientY - start.startY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    const wasDragging = start.dragging && absY >= TAP_MAX_PX;

    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);

    if (!wasDragging && absX < TAP_MAX_PX && absY < TAP_MAX_PX) {
      animateTo(1);
      return;
    }
    if (!wasDragging) return;

    const current = progressRef.current;
    if (current >= EXPAND_COMMIT) animateTo(1);
    else animateTo(0);
  };

  if (count === 0) return null;

  if (!stacked) {
    return (
      <div className={cn("flex w-full flex-col gap-3", className)}>
        {threads.map((t) => (
          <MobileTapScale key={t.id} className="block w-full overflow-hidden rounded-[10px]">
            <button
              type="button"
              disabled={disabled}
              onClick={() => onSelectThread(t.id)}
              className="flex w-full flex-col overflow-hidden rounded-[10px] border-0 text-left outline-none transition-opacity disabled:pointer-events-none disabled:opacity-50"
            >
              <HistoryCardFace thread={t} />
            </button>
          </MobileTapScale>
        ))}
      </div>
    );
  }

  /** В свёрнутом виде торчат максимум 4 «слоя», как у подсказок. */
  const peekCount = Math.min(count, 4);
  const collapsedH = cardH + Math.max(0, peekCount - 1) * STACK_OFFSET_PX;
  const expandedH =
    count * cardH + Math.max(0, count - 1) * EXPANDED_GAP_PX;
  const height = lerp(collapsedH, expandedH, progress);

  return (
    <div
      role="group"
      aria-label="Предыдущие чаты"
      aria-expanded={fullyOpen}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      className={cn(
        "relative w-full select-none outline-none",
        disabled && "pointer-events-none opacity-50",
        className
      )}
      style={{
        height,
        // Раскрытый список скроллится родителем (лента страницы справа).
        touchAction: fullyOpen ? "pan-y" : "none",
        overflow: "hidden",
      }}
    >
      {threads.map((t, index) => {
        const stackedTop = Math.min(index, peekCount - 1) * STACK_OFFSET_PX;
        const expandedTop = index * (cardH + EXPANDED_GAP_PX);
        const top = lerp(stackedTop, expandedTop, progress);
        const scale = lerp(1 - Math.min(index, peekCount - 1) * 0.03, 1, progress);
        const interactive = fullyOpen && !disabled;
        return (
          <div
            key={t.id}
            className={cn(
              "absolute left-0 right-0 h-[72px] overflow-hidden rounded-[10px] will-change-transform",
              // В свёрнутой стопке тень только у верхней — иначе слои дают чёрное пятно.
              index === 0 || fullyOpen
                ? "shadow-[0_4px_14px_rgba(0,0,0,0.22)]"
                : "shadow-none"
            )}
            style={{
              top,
              zIndex: count - index,
              transform: `scale(${scale})`,
              transformOrigin: "top center",
            }}
          >
            {interactive ? (
              <MobileTapScale className="block h-full w-full overflow-hidden rounded-[10px]">
                <button
                  type="button"
                  onClick={() => {
                    if (suppressClickRef.current) return;
                    onSelectThread(t.id);
                  }}
                  className="flex h-full w-full flex-col overflow-hidden rounded-[10px] border-0 text-left outline-none"
                >
                  <HistoryCardFace thread={t} />
                </button>
              </MobileTapScale>
            ) : (
              <div className="pointer-events-none flex h-full w-full flex-col">
                <HistoryCardFace thread={t} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
