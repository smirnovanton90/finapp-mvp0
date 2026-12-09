"use client";

import Image from "next/image";
import { searchIconPath } from "@/lib/image-paths";
import { cn } from "@/lib/utils";

/**
 * 3D-лупа — единая иконка поиска по приложению.
 */
export function SearchIcon({
  size = 16,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <Image
      src={searchIconPath()}
      width={size}
      height={size}
      alt=""
      unoptimized
      aria-hidden
      className={cn("shrink-0 object-contain", className)}
    />
  );
}
