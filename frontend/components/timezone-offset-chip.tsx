"use client";

import { CHIP_SHELL_CLASS } from "@/components/selection-chip";
import { ACCENT } from "@/lib/colors";
import { cn } from "@/lib/utils";

/** Чип смещения UTC: та же геометрия, что у чипа валюты. */
export function TimezoneOffsetChip({
  offset,
  className,
}: {
  offset?: string | null;
  className?: string;
}) {
  const text = offset?.trim();
  if (!text) return null;

  return (
    <span
      className={cn(CHIP_SHELL_CLASS, "uppercase", className)}
      style={{ backgroundColor: ACCENT, color: "#FFFFFF" }}
    >
      {text}
    </span>
  );
}
