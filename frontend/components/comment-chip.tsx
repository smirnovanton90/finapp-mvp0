"use client";

import Image from "next/image";

import { MODAL_BG } from "@/lib/colors";
import { commentIconPath } from "@/lib/image-paths";
import { cn } from "@/lib/utils";

/** Чип комментария в стиле карточек транзакций / бюджетов / планов. */
export function CommentChip({
  text,
  className,
  singleLine = false,
}: {
  text: string;
  className?: string;
  /** Одна строка с ellipsis — для широкой карточки справа. */
  singleLine?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-2 rounded-[10px] px-3 py-2 text-sm font-normal leading-4 text-white",
        singleLine ? "w-auto max-w-full" : "w-full",
        className
      )}
      style={{ backgroundColor: MODAL_BG }}
    >
      <Image
        src={commentIconPath()}
        alt=""
        width={16}
        height={16}
        unoptimized
        className="size-4 shrink-0 object-contain"
      />
      <span className={cn("min-w-0", singleLine ? "truncate" : "break-words")}>
        {text}
      </span>
    </div>
  );
}
