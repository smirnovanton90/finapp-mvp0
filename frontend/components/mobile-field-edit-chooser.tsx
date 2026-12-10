"use client";

import { ChevronRight } from "lucide-react";
import { MobileBottomSheet } from "@/components/mobile-bottom-sheet";
import { ACTIVE_TEXT_DARK, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";

export type MobileFieldEditOption = {
  id: string;
  label: string;
  valueLabel?: string | null;
  disabled?: boolean;
};

/** Bottom sheet «Что изменить?» — список полей для точечного edit. */
export function MobileFieldEditChooser({
  open,
  title = "Что изменить?",
  options,
  onClose,
  onSelect,
}: {
  open: boolean;
  title?: string;
  options: MobileFieldEditOption[];
  onClose: () => void;
  onSelect: (id: string) => void;
}) {
  if (!open) return null;

  return (
    <MobileBottomSheet title={title} onClose={onClose}>
      <div className="flex flex-col gap-1 px-1 pb-4">
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            disabled={option.disabled}
            onClick={() => {
              if (option.disabled) return;
              onSelect(option.id);
            }}
            className="flex min-h-14 w-full items-center gap-3 rounded-lg px-3 py-3 text-left transition-opacity active:opacity-80 disabled:opacity-40"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-base font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
                {option.label}
              </span>
              {option.valueLabel ? (
                <span className="mt-0.5 block truncate text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                  {option.valueLabel}
                </span>
              ) : null}
            </span>
            <ChevronRight className="size-5 shrink-0" style={{ color: PLACEHOLDER_COLOR_DARK }} strokeWidth={1.5} />
          </button>
        ))}
      </div>
    </MobileBottomSheet>
  );
}
