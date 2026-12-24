"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const FADE_PX = 18;

/**
 * Горизонтальная лента с плавным затуханием у левого/правого края,
 * когда контент выходит за пределы видимой области.
 */
export function HorizontalScrollFade({
  className,
  contentClassName,
  children,
}: {
  className?: string;
  contentClassName?: string;
  children: ReactNode;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [fadeLeft, setFadeLeft] = useState(false);
  const [fadeRight, setFadeRight] = useState(false);

  const update = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    const nextLeft = el.scrollLeft > 1;
    const nextRight = max - el.scrollLeft > 1;
    setFadeLeft((prev) => (prev === nextLeft ? prev : nextLeft));
    setFadeRight((prev) => (prev === nextRight ? prev : nextRight));
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    Array.from(el.children).forEach((child) => ro.observe(child));
    window.addEventListener("resize", update);
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [update]);

  const maskImage =
    fadeLeft && fadeRight
      ? `linear-gradient(to right, transparent 0, #000 ${FADE_PX}px, #000 calc(100% - ${FADE_PX}px), transparent 100%)`
      : fadeLeft
        ? `linear-gradient(to right, transparent 0, #000 ${FADE_PX}px)`
        : fadeRight
          ? `linear-gradient(to right, #000 calc(100% - ${FADE_PX}px), transparent 100%)`
          : undefined;

  return (
    <div
      ref={scrollRef}
      className={cn(
        "overflow-x-auto scrollbar-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        className
      )}
      style={{
        ...(maskImage
          ? { WebkitMaskImage: maskImage, maskImage }
          : undefined),
      }}
    >
      <div
        className={cn(
          "flex w-max min-w-full items-center gap-2 px-4 md:px-0",
          contentClassName
        )}
      >
        {children}
      </div>
    </div>
  );
}
