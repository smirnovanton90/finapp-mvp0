"use client";

import type { CSSProperties } from "react";
import NextImage from "next/image";
import { Button } from "@/components/ui/button";

const AUTH_PRIMARY_STYLE = {
  "--auth-primary-bg":
    "linear-gradient(135deg, #483BA6 0%, #6C5DD7 57%, #6C5DD7 79%, #9487F3 100%)",
  "--auth-primary-bg-hover":
    "linear-gradient(315deg, #9487F3 0%, #6C5DD7 57%, #6C5DD7 79%, #483BA6 100%)",
} as CSSProperties;

/** Глобальная кнопка «Сбросить» для панели фильтров (только в активном состоянии). */
export function FilterResetButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="authPrimary"
      onClick={onClick}
      className="min-h-11 w-full rounded-lg border-0 text-base font-medium"
      style={AUTH_PRIMARY_STYLE}
    >
      <NextImage
        src="/images/chat-controls/close.png"
        alt=""
        width={20}
        height={20}
        unoptimized
        className="size-5 shrink-0"
        aria-hidden
      />
      Сбросить
    </Button>
  );
}
