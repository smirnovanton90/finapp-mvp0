"use client";

import type { ReactNode } from "react";
import { QuickFilterChip, QuickFilterChipIcon } from "@/components/quick-filter-chip";
import {
  ACCENT,
  TX_HEADER_EXPENSE_BG,
  TX_HEADER_INCOME_BG,
} from "@/lib/colors";
import { cn } from "@/lib/utils";

export type MobileFilterChipOption = {
  value: string;
  label: string;
  showChevron?: boolean;
  /** Кастомный цвет активной заливки (например доход/расход/перевод). */
  activeColor?: string;
  icon?: ReactNode;
  /** Путь к 3D-иконке чипа. */
  iconSrc?: string;
};

export const DIRECTION_CHIP_ACTIVE_COLORS: Record<string, string> = {
  INCOME: TX_HEADER_INCOME_BG,
  EXPENSE: TX_HEADER_EXPENSE_BG,
  TRANSFER: ACCENT,
};

export function MobileFilterChips({
  options,
  value,
  onChange,
  multiple = false,
  className,
  defaultIconSrc,
}: {
  options: MobileFilterChipOption[];
  value: string | string[] | Set<string> | null;
  onChange: (next: string | string[] | Set<string>) => void;
  multiple?: boolean;
  className?: string;
  /** 3D-иконка по умолчанию для чипов без собственной иконки. */
  defaultIconSrc?: string;
}) {
  const selected = (optionValue: string) => {
    if (value == null) return false;
    if (typeof value === "string") return value === optionValue;
    if (Array.isArray(value)) return value.includes(optionValue);
    return value.has(optionValue);
  };

  const handleClick = (optionValue: string) => {
    if (!multiple) {
      onChange(selected(optionValue) ? "" : optionValue);
      return;
    }
    const current = Array.isArray(value)
      ? [...value]
      : value instanceof Set
        ? Array.from(value)
        : [];
    const next = selected(optionValue)
      ? current.filter((item) => item !== optionValue)
      : [...current, optionValue];
    if (value instanceof Set) onChange(new Set(next));
    else onChange(next);
  };

  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {options.map((option) => (
        <QuickFilterChip
          key={option.value}
          label={option.label}
          active={selected(option.value)}
          showChevron={option.showChevron}
          activeColor={option.activeColor}
          icon={
            option.icon ??
            (option.iconSrc || defaultIconSrc ? (
              <QuickFilterChipIcon src={option.iconSrc ?? defaultIconSrc ?? ""} />
            ) : undefined)
          }
          onClick={() => handleClick(option.value)}
        />
      ))}
    </div>
  );
}
