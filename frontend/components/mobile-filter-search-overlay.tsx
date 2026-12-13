"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Image from "next/image";
import { createPortal } from "react-dom";
import { Check } from "lucide-react";
import { MobileSearchField } from "@/components/mobile-search-field";
import { IconButton } from "@/components/ui/icon-button";
import { useStableSafeAreaBottom } from "@/hooks/use-stable-safe-area-bottom";
import {
  MOBILE_SEARCH_OPTION_ROW_CLASS,
  mobileSearchOptionRowStyle,
} from "@/components/mobile-search-option-card";
import { ACCENT, ACTIVE_TEXT_DARK, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { focusMobileSearchInput } from "@/lib/focus-mobile-search-input";
import { cn } from "@/lib/utils";

export type MobileFilterSearchOverlayProps<T> = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: T[];
  getOptionLabel: (option: T) => string;
  getOptionKey: (option: T) => string | number;
  selectedKeys: ReadonlySet<string | number>;
  onToggleKey: (key: string | number) => void;
  /** Сортировка по убыванию (число связанных транзакций и т.п.). */
  getOptionCount?: (option: T) => number;
  searchPlaceholder?: string;
  emptyMessage?: string;
  noResultsMessage?: string;
  renderOption?: (option: T, selected: boolean) => ReactNode;
};

/**
 * Полноэкранный мультивыбор с поиском — тот же паттерн, что у MobileSearchSelectOverlay
 * при заведении транзакции, но с переключением нескольких пунктов и кнопкой «Показать».
 */
export function MobileFilterSearchOverlay<T>({
  open,
  onOpenChange,
  options,
  getOptionLabel,
  getOptionKey,
  selectedKeys,
  onToggleKey,
  getOptionCount,
  searchPlaceholder = "Поиск",
  emptyMessage = "Нет вариантов",
  noResultsMessage = "Ничего не найдено",
  renderOption,
}: MobileFilterSearchOverlayProps<T>) {
  const [query, setQuery] = useState("");
  const [headerVisible, setHeaderVisible] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const safeAreaBottom = useStableSafeAreaBottom();

  useLayoutEffect(() => {
    if (!open) {
      setQuery("");
      setHeaderVisible(false);
      return;
    }
    setHeaderVisible(true);
    focusMobileSearchInput(inputRef.current);
    const raf = window.requestAnimationFrame(() => {
      focusMobileSearchInput(inputRef.current);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = !q
      ? [...options]
      : options.filter((option) => getOptionLabel(option).toLowerCase().includes(q));
    if (!getOptionCount) return list;
    return list.sort((a, b) => {
      const diff = (getOptionCount(b) ?? 0) - (getOptionCount(a) ?? 0);
      if (diff !== 0) return diff;
      return getOptionLabel(a).localeCompare(getOptionLabel(b), "ru", {
        sensitivity: "base",
      });
    });
  }, [options, query, getOptionLabel, getOptionCount]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex flex-col"
      style={{
        backgroundColor: "#000",
        paddingTop: "env(safe-area-inset-top, 0px)",
      }}
      aria-modal
      aria-label={searchPlaceholder}
      role="dialog"
    >
      <header
        className="flex shrink-0 items-center gap-2 px-4 pt-4 pb-3 transition-[transform,opacity] duration-300 ease-out"
        style={{
          transform: headerVisible ? "translateY(0)" : "translateY(80px)",
          opacity: headerVisible ? 1 : 0.6,
        }}
      >
        <div className="min-w-0 flex-1">
          <MobileSearchField
            ref={inputRef}
            value={query}
            onChange={setQuery}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            autoFocus
            noTapScale
            className="w-full"
          />
        </div>
        <IconButton type="button" aria-label="Закрыть" onClick={() => onOpenChange(false)} appearance="default">
          <Image
            src="/images/chat-controls/close.png"
            alt=""
            width={20}
            height={20}
            unoptimized
            className="size-5 object-contain"
          />
        </IconButton>
      </header>

      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3"
        style={{ WebkitOverflowScrolling: "touch" }}
      >
        {filteredOptions.length === 0 ? (
          <p className="py-4 text-center text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
            {options.length === 0 ? emptyMessage : noResultsMessage}
          </p>
        ) : (
          <ul className="space-y-0" role="listbox" aria-multiselectable>
            {filteredOptions.map((option) => {
              const key = getOptionKey(option);
              const selected = selectedKeys.has(key);
              return (
                <li key={String(key)} role="option" aria-selected={selected}>
                  <button
                    type="button"
                    className={cn(
                      MOBILE_SEARCH_OPTION_ROW_CLASS,
                      "overflow-hidden transition-colors active:opacity-90"
                    )}
                    style={mobileSearchOptionRowStyle()}
                    onClick={() => onToggleKey(key)}
                  >
                    {renderOption ? (
                      <span className="flex min-w-0 flex-1 items-center gap-3">
                        {renderOption(option, selected)}
                      </span>
                    ) : (
                      <span className="min-w-0 flex-1 break-words text-base">{getOptionLabel(option)}</span>
                    )}
                    <span
                      className="grid size-6 shrink-0 place-items-center rounded-full"
                      style={{
                        backgroundColor: selected ? ACCENT : "rgba(255,255,255,0.08)",
                        color: selected ? "#fff" : "transparent",
                      }}
                      aria-hidden
                    >
                      <Check className="size-3.5" strokeWidth={2.5} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div
        className="shrink-0 px-3 pt-2"
        style={{
          paddingBottom:
            safeAreaBottom == null
              ? "max(0.75rem, env(safe-area-inset-bottom, 0px))"
              : `max(0.75rem, ${safeAreaBottom}px)`,
        }}
      >
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          className="inline-flex h-14 w-full items-center justify-center rounded-2xl border-0 text-base font-medium text-white active:scale-[0.98]"
          style={{ backgroundColor: ACCENT }}
        >
          Показать
        </button>
      </div>
    </div>,
    document.body
  );
}
