"use client";

import Image from "next/image";
import { APP_ICON_PATH } from "@/lib/image-paths";
import { cn } from "@/lib/utils";

type BrandIconProps = {
  className?: string;
  /** Совместимость с Lucide-иконками в навбаре (игнорируется). */
  strokeWidth?: number;
  alt?: string;
  /** Приоритет загрузки (auth / empty state). */
  priority?: boolean;
};

/**
 * Иконка бренда Финатик. Можно подставлять вместо Lucide-иконки
 * там, где нужен тот же `className` (size-5 и т.п.).
 */
export function BrandIcon({
  className,
  alt = "Финатик",
  priority = false,
}: BrandIconProps) {
  return (
    <Image
      src={APP_ICON_PATH}
      alt={alt}
      width={128}
      height={128}
      priority={priority}
      unoptimized
      className={cn("shrink-0 rounded-[22%] object-cover", className)}
      aria-hidden={alt === "" ? true : undefined}
    />
  );
}
