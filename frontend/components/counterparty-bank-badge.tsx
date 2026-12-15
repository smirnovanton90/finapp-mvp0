"use client";

import { CHIP_SHELL_CLASS } from "@/components/selection-chip";
import { ACCENT, ACTIVE_TEXT_DARK } from "@/lib/colors";
import { cn } from "@/lib/utils";

/** Бейдж «Банк» для контрагентов с is_bank = true. */
export function CounterpartyBankBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(CHIP_SHELL_CLASS, className)}
      style={{ backgroundColor: ACCENT, color: ACTIVE_TEXT_DARK }}
    >
      Банк
    </span>
  );
}
