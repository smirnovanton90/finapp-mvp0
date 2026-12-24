"use client";

import Image from "next/image";
import { MobileFilterSearchOverlay } from "@/components/mobile-filter-search-overlay";
import { ACCENT2, ACCENT_FILL_LIGHT } from "@/lib/colors";
import { filterIconPath } from "@/lib/image-paths";

export type WidgetFilterOption = {
  key: string;
  label: string;
  description: string;
};

/** Кнопка фильтра в шапке виджета — как в полосах фильтров на других экранах. */
export function WidgetFilterButton({
  active,
  onClick,
  ariaLabel,
}: {
  active: boolean;
  onClick: () => void;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      aria-pressed={active}
      aria-haspopup="dialog"
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-[9px] text-white/85 active:scale-95"
      style={{ backgroundColor: active ? ACCENT2 : ACCENT_FILL_LIGHT }}
    >
      <Image
        src={filterIconPath()}
        alt=""
        width={20}
        height={20}
        unoptimized
        className="size-5 object-contain"
        aria-hidden
      />
    </button>
  );
}

/**
 * Диалог фильтра виджета: тот же паттерн, что селектор сущностей в фильтрах
 * (на мобилке — полноэкранный чёрный список, на десктопе — модалка).
 * Мультивыбор: выбор применяется сразу, «Готово» закрывает.
 */
export function WidgetFilterDialog({
  open,
  onOpenChange,
  title,
  options,
  selectedKeys,
  onToggleKey,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  options: WidgetFilterOption[];
  selectedKeys: ReadonlySet<string>;
  onToggleKey: (key: string) => void;
}) {
  return (
    <MobileFilterSearchOverlay
      open={open}
      onOpenChange={onOpenChange}
      options={options}
      getOptionLabel={(option) => option.label}
      getOptionKey={(option) => option.key}
      selectedKeys={selectedKeys as ReadonlySet<string | number>}
      onToggleKey={(key) => onToggleKey(String(key))}
      showSearch={false}
      title={title}
      applyLabel="Готово"
      renderOption={(option) => (
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
          <span className="text-base font-medium text-white">{option.label}</span>
          <span className="text-sm leading-4 text-white/55">{option.description}</span>
        </span>
      )}
    />
  );
}
