"use client";

import Image from "next/image";
import type { ComponentType, ReactNode } from "react";
import type { LucideProps } from "lucide-react";
import {
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  PLACEHOLDER_COLOR_DARK,
  RED,
} from "@/lib/colors";
import { cn } from "@/lib/utils";

export type DetailAction = {
  key: string;
  label: string;
  ariaLabel: string;
  onClick: () => void;
  disabled?: boolean;
  iconSrc?: string;
  Icon?: ComponentType<LucideProps>;
  /** Размер растровой иконки. Lucide остаётся size-7. По умолчанию 28. */
  iconPx?: number;
};

type DetailActionsBarProps = {
  actions: DetailAction[];
  /** Ключ действия, которое раскрывает встроенное подтверждение. */
  confirmActionKey?: string;
  confirmOpen: boolean;
  onConfirmOpenChange: (open: boolean) => void;
  confirmMessage: ReactNode;
  onConfirm: () => void;
  confirmBusy?: boolean;
  confirmLabel?: string;
  confirmBusyLabel?: string;
};

/** Квадратные действия на экране детали и встроенное подтверждение удаления. */
export function DetailActionsBar({
  actions,
  confirmActionKey = "delete",
  confirmOpen,
  onConfirmOpenChange,
  confirmMessage,
  onConfirm,
  confirmBusy = false,
  confirmLabel = "Удалить",
  confirmBusyLabel = "Удаление…",
}: DetailActionsBarProps) {
  if (actions.length === 0) return null;

  return (
    <div className="flex w-full flex-col items-center gap-3 px-1">
      <div className="flex flex-wrap items-start justify-center gap-3">
        {actions.map((action) => {
          const LucideIcon = action.Icon;
          const isConfirm = action.key === confirmActionKey;
          const iconPx = action.iconPx ?? 28;
          return (
            <button
              key={action.key}
              type="button"
              aria-label={action.ariaLabel}
              aria-expanded={isConfirm ? confirmOpen : undefined}
              disabled={action.disabled}
              onClick={() => {
                if (!isConfirm && confirmOpen) onConfirmOpenChange(false);
                action.onClick();
              }}
              className={cn(
                "flex w-14 flex-col items-center gap-1.5 disabled:opacity-40",
                !action.disabled && "active:scale-95"
              )}
            >
              <span
                className="grid size-12 place-items-center rounded-[9px]"
                style={{
                  backgroundColor:
                    isConfirm && confirmOpen
                      ? "rgba(239, 68, 68, 0.18)"
                      : ACCENT_FILL_LIGHT_SOLID,
                }}
              >
                {action.iconSrc ? (
                  <Image
                    src={action.iconSrc}
                    width={iconPx}
                    height={iconPx}
                    alt=""
                    unoptimized
                    className="object-contain"
                    style={{ width: iconPx, height: iconPx }}
                  />
                ) : LucideIcon ? (
                  <LucideIcon
                    className="size-7"
                    strokeWidth={1.75}
                    style={{ color: ACTIVE_TEXT_DARK }}
                  />
                ) : null}
              </span>
              <span
                className="text-center text-[11px] font-medium leading-tight"
                style={{
                  color:
                    isConfirm && confirmOpen ? RED : PLACEHOLDER_COLOR_DARK,
                }}
              >
                {action.label}
              </span>
            </button>
          );
        })}
      </div>

      <div
        className={cn(
          "grid w-full overflow-hidden transition-[grid-template-rows] duration-200 ease-out",
          confirmOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
        )}
      >
        <div className="min-h-0">
          <div className="flex flex-col items-center gap-3 px-2 pb-1 pt-1">
            <p
              className="text-center text-sm font-medium"
              style={{ color: ACTIVE_TEXT_DARK }}
            >
              {confirmMessage}
            </p>
            <div className="flex w-full max-w-xs items-center justify-center gap-2">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => onConfirmOpenChange(false)}
                className="h-10 min-h-10 flex-1 rounded-[9px] text-sm font-medium disabled:opacity-40"
                style={{
                  color: ACTIVE_TEXT_DARK,
                  backgroundColor: ACCENT_FILL_LIGHT_SOLID,
                }}
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={onConfirm}
                className="h-10 min-h-10 flex-1 rounded-[9px] text-sm font-medium text-white disabled:opacity-40"
                style={{ backgroundColor: RED }}
              >
                {confirmBusy ? confirmBusyLabel : confirmLabel}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
