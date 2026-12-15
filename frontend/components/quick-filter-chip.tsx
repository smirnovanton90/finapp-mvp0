"use client";

import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { ACCENT, ACCENT_FILL_LIGHT } from "@/lib/colors";
import { cn } from "@/lib/utils";

export type QuickFilterChipProps = {
  label: string;
  active?: boolean;
  onClick?: () => void;
  showChevron?: boolean;
  ariaLabel?: string;
  /** Цвет активной заливки. По умолчанию акцентный фиолетовый. */
  activeColor?: string;
  icon?: ReactNode;
  className?: string;
};

/**
 * Базовый чип быстрых фильтров (линейка на экране транзакций и шторка фильтров).
 * h-9, radius 9px, text-sm; неактивный — как поле ввода (ACCENT_FILL_LIGHT), активный — ACCENT.
 */
export function QuickFilterChip({
  label,
  active = false,
  onClick,
  showChevron = false,
  ariaLabel,
  activeColor = ACCENT,
  icon,
  className,
}: QuickFilterChipProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={ariaLabel ?? label}
      className={cn(
        "inline-flex h-9 max-w-full shrink-0 items-center gap-1.5 rounded-[9px] px-3 text-sm font-medium leading-7 text-white/85 active:scale-95",
        className
      )}
      style={{ backgroundColor: active ? activeColor : ACCENT_FILL_LIGHT }}
    >
      {icon ? (
        <span className="inline-flex size-4 shrink-0 items-center justify-center overflow-hidden [&_img]:size-4 [&_svg]:size-4">
          {icon}
        </span>
      ) : null}
      <span className="min-w-0 truncate whitespace-nowrap">{label}</span>
      {showChevron ? <ChevronDown className="size-3.5 shrink-0 opacity-70" aria-hidden /> : null}
    </button>
  );
}
