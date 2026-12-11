"use client";

import React, { useState, forwardRef, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import Image from "next/image";
import { Input } from "@/components/ui/input";
import { MobileTapScale } from "@/components/mobile-tap-scale";
import { SearchIcon } from "@/components/search-icon";
import { ACCENT_FILL_LIGHT, ACCENT_FILL_MEDIUM, ACTIVE_TEXT_DARK } from "@/lib/colors";
import { cn } from "@/lib/utils";

/** Единая высота мобильных полей ввода/выбора (текст, селекты, чипы). */
export const MOBILE_FIELD_CONTROL_MIN_HEIGHT_PX = 48;
export const MOBILE_FIELD_CONTROL_MIN_HEIGHT_CLASS = "min-h-12";

const MULTILINE_MIN_HEIGHT_PX = MOBILE_FIELD_CONTROL_MIN_HEIGHT_PX;
const MULTILINE_MAX_HEIGHT_PX = 220;

export interface MobileSearchFieldProps {
  /** Текущее значение поля. */
  value: string;
  /** Обработчик изменения (например setState). */
  onChange: (value: string) => void;
  /** Плейсхолдер. По умолчанию "Поиск". */
  placeholder?: string;
  /** Доступность: подпись для поля (например для screen readers). */
  "aria-label"?: string;
  /** Дополнительный класс для обёртки (MobileTapScale). */
  className?: string;
  /** Не оборачивать в MobileTapScale (для использования внутри оверлея и т.п.). */
  noTapScale?: boolean;
  /** Показывать иконку лупы слева. По умолчанию true. */
  showSearchIcon?: boolean;
  /** Кастомный элемент слева вместо лупы (например CurrencyChip). */
  leading?: ReactNode;
  /** Подпись для кнопки очистки. */
  clearAriaLabel?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  id?: string;
  type?: React.HTMLInputTypeAttribute;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement | HTMLTextAreaElement>;
  onFocus?: React.FocusEventHandler<HTMLInputElement | HTMLTextAreaElement>;
  onBlur?: React.FocusEventHandler<HTMLInputElement | HTMLTextAreaElement>;
  onClick?: React.MouseEventHandler<HTMLInputElement | HTMLTextAreaElement>;
  /** Доп. классы для input (например pl-16 под CurrencyChip). */
  inputClassName?: string;
  /** Многострочный режим: textarea с переносом и авто-ростом высоты. */
  multiline?: boolean;
}

/** Стили поля поиска как у остальных полей: заливка ACCENT_FILL_LIGHT/ACCENT_FILL_MEDIUM, без обводки и подсветки. */
export function getMobileSearchFieldStyle(focused: boolean, hasValue: boolean) {
  const backgroundColor = focused || hasValue ? ACCENT_FILL_MEDIUM : ACCENT_FILL_LIGHT;
  return { backgroundColor, boxShadow: "none" };
}

/**
 * Поле поиска / текста для мобильной вёрстки: опциональная лупа слева, плейсхолдер,
 * крестик сброса при вводе, анимация при клике. Предназначено для переиспользования.
 */
export const MobileSearchField = forwardRef<
  HTMLInputElement | HTMLTextAreaElement,
  MobileSearchFieldProps
>(
  function MobileSearchField(
    {
      value,
      onChange,
      placeholder = "Поиск",
      "aria-label": ariaLabel = "Поиск",
      className,
      noTapScale = false,
      showSearchIcon = true,
      leading,
      clearAriaLabel = "Очистить",
      autoFocus = false,
      disabled = false,
      id,
      type = "text",
      inputMode,
      onKeyDown,
      onFocus,
      onBlur,
      onClick,
      inputClassName,
      multiline = false,
    },
    ref
  ) {
    const [focused, setFocused] = useState(false);
    const [multilineExpanded, setMultilineExpanded] = useState(false);
    const innerRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

    useEffect(() => {
      if (!autoFocus || disabled) return;
      const t = window.setTimeout(() => {
        const el =
          (typeof ref === "object" && ref?.current) || innerRef.current;
        el?.focus();
      }, 50);
      return () => window.clearTimeout(t);
    }, [autoFocus, disabled, ref]);

    const setRefs = (node: HTMLInputElement | HTMLTextAreaElement | null) => {
      innerRef.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) {
        (ref as React.MutableRefObject<HTMLInputElement | HTMLTextAreaElement | null>).current =
          node;
      }
    };

    useLayoutEffect(() => {
      if (!multiline) {
        setMultilineExpanded(false);
        return;
      }
      const el = innerRef.current;
      if (!el || !(el instanceof HTMLTextAreaElement)) return;
      // Сбрасываем inline-height, чтобы scrollHeight отражал реальный контент
      // при стабильном leading-snug (не leading-[48px]).
      el.style.height = "auto";
      const next = Math.min(
        Math.max(el.scrollHeight, MULTILINE_MIN_HEIGHT_PX),
        MULTILINE_MAX_HEIGHT_PX
      );
      el.style.height = `${next}px`;
      setMultilineExpanded(next > MULTILINE_MIN_HEIGHT_PX + 1);
    }, [multiline, value]);

    const hasValue = value.length > 0;
    const style = getMobileSearchFieldStyle(focused, hasValue);
    const hasLeading = Boolean(leading) || showSearchIcon;
    // Однострочный комментарий — по центру, как соседние поля; многострочный — сверху.
    const multilineSingleLine = multiline && !multilineExpanded;

    const fieldClassName = cn(
      "w-full text-base font-normal border-0 shadow-none outline-none focus-visible:ring-0 focus-visible:border-0 rounded-[9px] placeholder:text-[rgba(197,191,241,0.6)]",
      multiline
        ? "min-h-12 py-2.5 leading-snug"
        : "h-12 min-h-12 py-0",
      hasLeading ? "pl-10" : "pl-3",
      "pr-10",
      multiline && "resize-none overflow-y-auto whitespace-pre-wrap break-words",
      inputClassName
    );
    const fieldStyle = {
      color: ACTIVE_TEXT_DARK,
      backgroundColor: "transparent",
      ...(multiline ? { minHeight: MULTILINE_MIN_HEIGHT_PX } : null),
    } as const;

    const content = (
      <div
        className={cn(
          "relative flex rounded-[9px] transition-[background-color,box-shadow] duration-200",
          multiline && !multilineSingleLine
            ? "items-start"
            : cn(MOBILE_FIELD_CONTROL_MIN_HEIGHT_CLASS, "items-center"),
          disabled && "opacity-60"
        )}
        style={style}
      >
        {leading ? (
          <span
            className={cn(
              "pointer-events-none absolute left-3 flex items-center",
              multiline && !multilineSingleLine
                ? "top-2.5"
                : "top-1/2 -translate-y-1/2"
            )}
          >
            {leading}
          </span>
        ) : showSearchIcon ? (
          <SearchIcon
            size={18}
            className={cn(
              "pointer-events-none absolute left-2.5",
              multiline && !multilineSingleLine
                ? "top-3"
                : "top-1/2 -translate-y-1/2"
            )}
          />
        ) : null}
        {multiline ? (
          <textarea
            ref={setRefs as React.RefCallback<HTMLTextAreaElement>}
            id={id}
            rows={1}
            placeholder={placeholder}
            value={value}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            onClick={onClick}
            onFocus={(e) => {
              setFocused(true);
              onFocus?.(e);
            }}
            onBlur={(e) => {
              setFocused(false);
              onBlur?.(e);
            }}
            data-keep-mobile-bar=""
            className={fieldClassName}
            style={fieldStyle}
            aria-label={ariaLabel}
          />
        ) : (
          <Input
            ref={setRefs as React.RefCallback<HTMLInputElement>}
            id={id}
            type={type}
            inputMode={inputMode}
            placeholder={placeholder}
            value={value}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            onClick={onClick}
            onFocus={(e) => {
              setFocused(true);
              onFocus?.(e);
            }}
            onBlur={(e) => {
              setFocused(false);
              onBlur?.(e);
            }}
            data-keep-mobile-bar=""
            className={fieldClassName}
            style={fieldStyle}
            aria-label={ariaLabel}
          />
        )}
        {hasValue && !disabled && (
          <button
            type="button"
            onClick={() => onChange("")}
            className={cn(
              "absolute right-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-md touch-manipulation transition-colors duration-200",
              multiline && !multilineSingleLine
                ? "top-2"
                : "top-1/2 -translate-y-1/2"
            )}
            aria-label={clearAriaLabel}
          >
            <Image
              src="/images/chat-controls/close.png"
              width={18}
              height={18}
              alt=""
              unoptimized
            />
          </button>
        )}
      </div>
    );

    if (noTapScale) {
      return <div className={className ?? "w-full"}>{content}</div>;
    }
    return (
      <MobileTapScale className={className ?? "w-full"}>
        {content}
      </MobileTapScale>
    );
  }
);
