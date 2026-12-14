"use client";

import Image from "next/image";

import { MODAL_BG } from "@/lib/colors";
import { commentIconPath } from "@/lib/image-paths";

/** Чип комментария в стиле карточек транзакций / бюджетов / планов. */
export function CommentChip({ text }: { text: string }) {
  return (
    <div
      className="flex w-full min-w-0 items-center gap-2 rounded-[10px] px-3 py-2 text-sm font-normal leading-4 text-white"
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
      <span className="min-w-0 break-words">{text}</span>
    </div>
  );
}
