"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { ACCENT } from "@/lib/colors";
import { cn } from "@/lib/utils";

const COLLAPSED_MAX_PX = 300;

/**
 * Длинные ответы ассистента: сначала clamp, кнопка «Показать полностью».
 */
export function AiChatExpandableBody({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [needsClamp, setNeedsClamp] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      setNeedsClamp(el.scrollHeight > COLLAPSED_MAX_PX + 8);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [children]);

  return (
    <div className={cn("relative min-w-0", className)}>
      <div
        ref={ref}
        className="min-w-0 overflow-hidden transition-[max-height] duration-300 ease-out"
        style={
          !expanded && needsClamp
            ? { maxHeight: COLLAPSED_MAX_PX }
            : { maxHeight: "none" }
        }
      >
        {children}
      </div>
      {!expanded && needsClamp ? (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-8 h-12"
          style={{
            background:
              "linear-gradient(to bottom, transparent, rgba(0,0,0,0.55))",
          }}
        />
      ) : null}
      {needsClamp ? (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="relative z-[1] mt-2 text-sm font-medium transition-opacity hover:opacity-80"
          style={{ color: ACCENT }}
        >
          {expanded ? "Свернуть" : "Показать полностью"}
        </button>
      ) : null}
    </div>
  );
}
