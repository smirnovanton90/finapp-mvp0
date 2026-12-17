"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Секция дня со sticky-датой (на desktop без заливки).
 * Растворение карточек — класс tx-list-card-fade (opacity через view-timeline), без цветного оверлея.
 */
export function StickyDaySection({
  label,
  isDesktop,
  children,
}: {
  label: string;
  isDesktop: boolean;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <h2
        className={cn(
          "sticky py-2 text-[22px] font-semibold leading-[23px] tracking-[-0.3px] text-white/95",
          "top-[4.25rem]",
          isDesktop
            ? "z-20 bg-transparent tx-list-date-fade"
            : "z-20 -mx-4 bg-black px-4"
        )}
      >
        {label}
      </h2>
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  );
}
