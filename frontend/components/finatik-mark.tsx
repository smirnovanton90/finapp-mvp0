"use client";

import Image from "next/image";
import { AI_ASSISTANT_ICON_PATH } from "@/lib/image-paths";
import { cn } from "@/lib/utils";

/** Круглая иконка Финатика — признак «создано Финатиком». */
export function FinatikMark({
  size = 28,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-label="Финатик"
      title="Финатик"
      className={cn(
        "grid shrink-0 place-items-center overflow-hidden rounded-full bg-[rgba(93,95,215,0.22)]",
        className
      )}
      style={{ width: size, height: size }}
    >
      <Image
        src={AI_ASSISTANT_ICON_PATH}
        alt=""
        width={size}
        height={size}
        unoptimized
        className="h-full w-full object-cover"
      />
    </span>
  );
}
