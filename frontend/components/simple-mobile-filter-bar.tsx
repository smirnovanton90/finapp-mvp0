"use client";

import type { ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { ACCENT, MODAL_BG } from "@/lib/colors";

/** Горизонтальная полоса: кнопка «все фильтры» + быстрые чипы. */
export function SimpleMobileFilterBar({
  filtersActive,
  onOpenFilters,
  children,
}: {
  filtersActive: boolean;
  onOpenFilters: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="-mx-4 mb-1 mt-1 md:hidden">
      <div className="overflow-x-auto scrollbar-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="flex w-max min-w-full items-center gap-2 px-4">
          <button
            type="button"
            onClick={onOpenFilters}
            aria-label="Все фильтры"
            aria-pressed={filtersActive}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-[9px] text-white/85 active:scale-95"
            style={{ backgroundColor: filtersActive ? ACCENT : MODAL_BG }}
          >
            <SlidersHorizontal className="size-4" strokeWidth={1.75} />
          </button>
          {children}
        </div>
      </div>
    </div>
  );
}
