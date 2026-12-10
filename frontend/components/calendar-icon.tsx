"use client";

import Image from "next/image";
import { calendarIconPath } from "@/lib/image-paths";
import { cn } from "@/lib/utils";

/**
 * 3D-календарь — единая иконка даты по приложению.
 */
export function CalendarIcon({
  size = 18,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <Image
      src={calendarIconPath()}
      width={size}
      height={size}
      alt=""
      unoptimized
      aria-hidden
      className={cn("shrink-0 object-contain", className)}
    />
  );
}
