"use client";

import NextImage from "next/image";
import { Button } from "@/components/ui/button";
import {
  MOBILE_SHEET_BUTTON_CLASS,
  MOBILE_SHEET_PRIMARY_BUTTON_STYLE,
} from "@/lib/mobile-sheet-button-styles";

/** Глобальная кнопка «Сбросить» для панели фильтров (только в активном состоянии). */
export function FilterResetButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="authPrimary"
      onClick={onClick}
      className={MOBILE_SHEET_BUTTON_CLASS + " w-full"}
      style={MOBILE_SHEET_PRIMARY_BUTTON_STYLE}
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
