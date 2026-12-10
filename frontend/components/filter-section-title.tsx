"use client";

import type { ReactNode } from "react";
import Image from "next/image";
import { ACCENT } from "@/lib/colors";

/** Заголовок раздела фильтра: 3D-иконка + название + опциональный «Сбросить». */
export function FilterSectionTitle({
  title,
  iconSrc,
  onReset,
  showReset,
  children,
}: {
  title: string;
  iconSrc: string;
  onReset?: () => void;
  showReset?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex min-w-0 items-center gap-2 text-[17px] font-semibold leading-5 text-white">
          <Image
            src={iconSrc}
            alt=""
            width={24}
            height={24}
            unoptimized
            className="size-6 shrink-0 object-contain"
          />
          <span className="min-w-0">{title}</span>
        </h3>
        {showReset && onReset ? (
          <button
            type="button"
            onClick={onReset}
            className="text-sm font-medium active:opacity-80"
            style={{ color: ACCENT }}
          >
            Сбросить
          </button>
        ) : null}
      </div>
      {children}
    </section>
  );
}
