"use client";

import type { CSSProperties, ReactNode } from "react";
import { X } from "lucide-react";
import { CHIP_SHELL_CLASS } from "@/components/selection-chip";
import { ACCENT_FILL_MEDIUM, ACTIVE_TEXT_DARK } from "@/lib/colors";
import { cn } from "@/lib/utils";

/** Стиль чипа синонима: геометрия как у валюты; medium-заливка читается и на карточке, и на деталях. */
export const SYNONYM_CHIP_STYLE: CSSProperties = {
  backgroundColor: ACCENT_FILL_MEDIUM,
  color: ACTIVE_TEXT_DARK,
};

export type SynonymChipProps = {
  label: ReactNode;
  onRemove?: () => void;
  removeAriaLabel?: string;
  /** Приглушённый вид (системные / только для чтения). */
  muted?: boolean;
  className?: string;
  style?: CSSProperties;
};

export function SynonymChip({
  label,
  onRemove,
  removeAriaLabel = "Удалить",
  muted = false,
  className,
  style,
}: SynonymChipProps) {
  return (
    <span
      className={cn(CHIP_SHELL_CLASS, "max-w-[200px]", className)}
      style={{
        ...SYNONYM_CHIP_STYLE,
        ...(muted ? { opacity: 0.75 } : null),
        ...style,
      }}
    >
      <span className="min-w-0 truncate">{label}</span>
      {onRemove ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="rounded p-0.5 transition-colors hover:bg-white/10"
          aria-label={removeAriaLabel}
        >
          <X className="size-3.5" style={{ color: ACTIVE_TEXT_DARK }} />
        </button>
      ) : null}
    </span>
  );
}

export function SynonymChipsRow({
  synonyms,
  className,
  muted = false,
}: {
  synonyms: string[];
  className?: string;
  muted?: boolean;
}) {
  if (!synonyms.length) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {synonyms.map((chip, i) => (
        <SynonymChip key={`${i}-${chip}`} label={chip} muted={muted} />
      ))}
    </div>
  );
}
