"use client";

import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { flushSync } from "react-dom";
import { User } from "lucide-react";
import { BaseCurrencyChipPicker } from "@/components/base-currency-chip-picker";
import { MobileSearchField } from "@/components/mobile-search-field";
import { SearchIcon } from "@/components/search-icon";
import { useCurrentUserPortrait } from "@/hooks/use-current-user-portrait";
import { ACCENT, MODAL_BG } from "@/lib/colors";
import { addIconPath } from "@/lib/image-paths";
import { cn } from "@/lib/utils";

export function MobileProfileHeader({
  searchOpen = false,
  onToggleSearch,
  searchValue = "",
  onSearchChange,
  searchAriaLabel = "Поиск",
  showSearch = true,
  onAdd,
  addAriaLabel = "Добавить",
  beforeAdd,
  afterName,
  showBaseCurrency = true,
  trailing,
  below,
  className,
  style,
}: {
  searchOpen?: boolean;
  onToggleSearch?: () => void;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchAriaLabel?: string;
  /** Показывать кнопку и поле поиска (по умолчанию да). */
  showSearch?: boolean;
  /** Кнопка добавления сущности справа (фиолетовая, 3D-плюс). */
  onAdd?: () => void;
  addAriaLabel?: string;
  /** Действия сразу слева от кнопки «+» (после поиска). */
  beforeAdd?: ReactNode;
  /** Элемент сразу после имени пользователя. */
  afterName?: ReactNode;
  /** Чип выбора базовой валюты (по умолчанию показывается). */
  showBaseCurrency?: boolean;
  /** Доп. действия справа (после поиска/добавления) — например закрытие шита. */
  trailing?: ReactNode;
  /** Контент под строкой профиля (внутри sticky-шапки). */
  below?: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  const { photoUrl: userPhotoUrl, displayName, initial: avatarLetter } =
    useCurrentUserPortrait();
  const searchInputRef = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    if (!showSearch || !searchOpen) return;
    const el = searchInputRef.current;
    if (!el) return;
    try {
      el.focus({ preventScroll: true });
    } catch {
      el.focus();
    }
    const raf = window.requestAnimationFrame(() => {
      try {
        el.focus({ preventScroll: true });
      } catch {
        el.focus();
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [searchOpen, showSearch]);

  const searchActive = searchOpen || searchValue.trim().length > 0;

  return (
    <header
      data-screen-header
      className={cn(
        // Sticky шапка: на mobile — чёрная подложка, на desktop — без заливки.
        "sticky top-0 z-30 -mx-4 bg-black px-4 pb-2 pt-4",
        "md:mx-0 md:bg-transparent md:px-0",
        className
      )}
      style={style}
    >
      <div className="flex items-center gap-3">
        <Link
          href="/cabinet"
          aria-label="Открыть личный кабинет"
          className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-full bg-[rgba(93,95,215,0.22)] text-base font-semibold text-white"
        >
          {userPhotoUrl ? (
            <img src={userPhotoUrl} alt="" className="h-full w-full object-cover" />
          ) : avatarLetter ? (
            avatarLetter
          ) : (
            <User className="size-5" />
          )}
        </Link>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <p className="min-w-0 truncate text-[22px] font-semibold leading-[26px] tracking-[-0.4px] text-white">
            {displayName || "Профиль"}
          </p>
          {afterName}
        </div>
        {showBaseCurrency ? <BaseCurrencyChipPicker /> : null}
        {showSearch && onToggleSearch && onSearchChange ? (
          <button
            type="button"
            aria-label={searchOpen ? "Скрыть поиск" : searchAriaLabel}
            aria-pressed={searchOpen}
            onClick={() => {
              // flushSync — чтобы сразу сфокусировать поле и поднять клавиатуру.
              flushSync(() => {
                onToggleSearch?.();
              });
            }}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-[9px] text-white/85 active:scale-95"
            style={{ backgroundColor: searchActive ? ACCENT : MODAL_BG }}
          >
            <SearchIcon size={20} />
          </button>
        ) : null}
        {beforeAdd}
        {onAdd ? (
          <button
            type="button"
            aria-label={addAriaLabel}
            onClick={onAdd}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-[9px] active:scale-95"
            style={{ backgroundColor: ACCENT }}
          >
            <Image
              src={addIconPath()}
              width={22}
              height={22}
              alt=""
              unoptimized
              className="size-[22px] object-contain"
            />
          </button>
        ) : null}
        {trailing}
      </div>
      {showSearch && searchOpen ? (
        <div className="pt-3">
          <MobileSearchField
            ref={searchInputRef}
            value={searchValue}
            onChange={onSearchChange ?? (() => {})}
            placeholder="Поиск"
            aria-label={searchAriaLabel}
            autoFocus
            className="w-full"
          />
        </div>
      ) : null}
      {below ? <div className="pt-3">{below}</div> : null}
    </header>
  );
}
