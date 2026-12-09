"use client";

import type { CSSProperties, ReactNode } from "react";
import { X } from "lucide-react";
import { ACCENT, ACTIVE_TEXT_DARK, BACKGROUND_DT } from "@/lib/colors";
import { cn } from "@/lib/utils";

/**
 * Общая геометрия чипов приложения (как у CurrencyChip):
 * высота 24px, радиус 4px, текст 12px, обычное начертание.
 */
export const CHIP_SHELL_CLASS =
  "inline-flex h-6 max-w-full shrink-0 items-center justify-center gap-1 rounded-[4px] px-2 text-[12px] font-normal leading-none";

export type SelectionChipProps = {
  label: string;
  /** Иконка слева от текста (актив, категория, контрагент). */
  icon?: ReactNode;
  onRemove?: () => void;
  removeAriaLabel?: string;
  /** Приглушённый вид (архив / удалено). */
  muted?: boolean;
  className?: string;
  style?: CSSProperties;
};

/**
 * Единый чип выбора/фильтра: фиолетовая заливка как у валютного чипа,
 * опциональная иконка и крестик снятия.
 */
export function SelectionChip({
  label,
  icon,
  onRemove,
  removeAriaLabel,
  muted = false,
  className,
  style,
}: SelectionChipProps) {
  return (
    <span
      className={cn(CHIP_SHELL_CLASS, className)}
      style={{
        backgroundColor: muted ? "rgba(148, 163, 184, 0.35)" : ACCENT,
        color: muted ? "rgba(255,255,255,0.7)" : ACTIVE_TEXT_DARK,
        ...style,
      }}
    >
      {icon ? (
        <span className="inline-flex size-3.5 shrink-0 items-center justify-center overflow-hidden [&_img]:size-3.5 [&_svg]:size-3.5">
          {icon}
        </span>
      ) : null}
      <span className="min-w-0 truncate text-[12px] font-normal normal-case leading-none">
        {label}
      </span>
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeAriaLabel ?? `Удалить ${label}`}
          className="inline-flex size-3.5 shrink-0 items-center justify-center rounded-[2px] text-[12px] font-normal leading-none opacity-80 transition-opacity hover:opacity-100"
          style={{ color: muted ? "rgba(255,255,255,0.75)" : BACKGROUND_DT }}
        >
          <X className="size-3" strokeWidth={2.5} aria-hidden />
        </button>
      ) : null}
    </span>
  );
}
