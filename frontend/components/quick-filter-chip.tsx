"use client";

import type { ReactNode } from "react";
import Image from "next/image";
import { ChevronDown } from "lucide-react";
import { ACCENT2, ACCENT_FILL_LIGHT } from "@/lib/colors";
import { cn } from "@/lib/utils";

export type QuickFilterChipProps = {
  label: string;
  active?: boolean;
  onClick?: () => void;
  showChevron?: boolean;
  ariaLabel?: string;
  /** Цвет активной заливки. По умолчанию — как у чипа валюты RUB (#5544D1). */
  activeColor?: string;
  icon?: ReactNode;
  /** 3D-иконка чипа (путь к png из /public/images). */
  iconSrc?: string;
  className?: string;
};

/** Частые 3D-иконки для чипов фильтров (пути из /public/images). */
export const FILTER_CHIP_ICON_SRC = {
  income: "/images/transaction-kind/income.png",
  expense: "/images/transaction-kind/expense.png",
  transfer: "/images/transaction-kind/transfer.png",
  period: "/images/assistant-prompts/scheduled.png",
  calendar: "/images/ui/calendar.png",
  actual: "/images/transaction-type/actual.png",
  planned: "/images/transaction-type/planned.png",
  statusActive: "/images/transaction-status/confirmed.png",
  statusPending: "/images/transaction-status/unconfirmed.png",
  deleted: "/images/ui/delete.png",
  creator: "/images/ui/edit.png",
  currency: "/images/assets/precious_metals.png",
  amount: "/images/assets/deposit.png",
  assets: "/images/navigation/assets.png",
  contacts: "/images/navigation/contacts.png",
  categories: "/images/navigation/categories.png",
  netWorth: "/images/dashboard-widgets/net-worth.png",
  cashflow: "/images/dashboard-widgets/cashflow.png",
  goals: "/images/dashboard-widgets/goals.png",
  filter: "/images/ui/filter.png",
  settings: "/images/navigation/settings.png",
  comment: "/images/ui/comment.png",
  search: "/images/ui/search.png",
  checkpoint: "/images/ui/checkpoint.png",
  legal: "/images/counterparties/legal.png",
  person: "/images/counterparties/person.png",
  finatik: "/images/navigation/assistant.png",
} as const;

/** 3D-иконка для чипа фильтра — та же, что у раздела в панели фильтров. */
export function QuickFilterChipIcon({ src }: { src: string }) {
  return (
    <Image
      src={src}
      alt=""
      width={16}
      height={16}
      unoptimized
      draggable={false}
      className="size-4 shrink-0 object-contain"
    />
  );
}

/**
 * Базовый чип быстрых фильтров (линейка на экране транзакций и шторка фильтров).
 * h-9, radius 9px, text-sm; неактивный — как поле ввода (ACCENT_FILL_LIGHT), активный — ACCENT.
 */
export function QuickFilterChip({
  label,
  active = false,
  onClick,
  showChevron = false,
  ariaLabel,
  activeColor = ACCENT2,
  icon,
  iconSrc,
  className,
}: QuickFilterChipProps) {
  const iconNode = icon ?? (iconSrc ? <QuickFilterChipIcon src={iconSrc} /> : null);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={ariaLabel ?? label}
      className={cn(
        "inline-flex h-9 max-w-full shrink-0 items-center gap-1.5 rounded-[9px] px-3 text-sm font-medium leading-7 text-white/85 active:scale-95",
        className
      )}
      style={{ backgroundColor: active ? activeColor : ACCENT_FILL_LIGHT }}
    >
      {iconNode ? (
        <span className="inline-flex size-4 shrink-0 items-center justify-center overflow-hidden [&_img]:size-4 [&_svg]:size-4">
          {iconNode}
        </span>
      ) : null}
      <span className="min-w-0 truncate whitespace-nowrap">{label}</span>
      {showChevron ? <ChevronDown className="size-3.5 shrink-0 opacity-70" aria-hidden /> : null}
    </button>
  );
}
