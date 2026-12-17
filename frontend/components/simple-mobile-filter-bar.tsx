"use client";

import type { ReactNode } from "react";
import Image from "next/image";
import { ACCENT, ACCENT_FILL_LIGHT } from "@/lib/colors";
import { filterIconPath } from "@/lib/image-paths";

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
    <div className="-mx-4 mb-1 mt-1 md:mx-0">
      <div className="overflow-x-auto scrollbar-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="flex w-max min-w-full items-center gap-2 px-4 md:px-0">
          <button
            type="button"
            onClick={onOpenFilters}
            aria-label="Все фильтры"
            aria-pressed={filtersActive}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-[9px] text-white/85 active:scale-95"
            style={{ backgroundColor: filtersActive ? ACCENT : ACCENT_FILL_LIGHT }}
          >
            <Image
              src={filterIconPath()}
              alt=""
              width={20}
              height={20}
              unoptimized
              className="size-5 object-contain"
              aria-hidden
            />
          </button>
          {children}
        </div>
      </div>
    </div>
  );
}
