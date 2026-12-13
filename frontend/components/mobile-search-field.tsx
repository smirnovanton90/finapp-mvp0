"use client";

import React, {
  useState,
  forwardRef,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";
import Image from "next/image";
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
  /** Кастомный элемент слева вместо лупы (например CurrencyChip у суммы). */
  leading?: ReactNode;
  /**
   * @deprecated Больше не нужен: leading в потоке, отступ от реальной ширины.
   */
  leadingWide?: boolean;
  /** Кастомный элемент справа перед кнопкой очистки. */
  trailing?: ReactNode;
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
  /** Доп. классы для input. */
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
      leadingWide: _leadingWide = false,
      trailing,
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

    useLayoutEffect(() => {
      if (!autoFocus || disabled) return;
      const el =
        (typeof ref === "object" && ref?.current) || innerRef.current;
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
    }, [autoFocus, disabled, ref]);

    const setRefs = (node: HTMLInputElement | HTMLTextAreaElement | null) => {
      innerRef.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) {
        (ref as React.MutableRefObject<HTMLInputElement | HTMLTextAreaElement | null>).current =
          node;
      }
    };

    const hasValue = value.length > 0;
    const style = getMobileSearchFieldStyle(focused, hasValue);
    const hasLeading = Boolean(leading) || showSearchIcon;
    const hasTrailing = Boolean(trailing);
    // Однострочный комментарий — по центру, как соседние поля; многострочный — сверху.
    const multilineSingleLine = multiline && !multilineExpanded;

    useLayoutEffect(() => {
      if (!multiline) {
        setMultilineExpanded(false);
        return;
      }
      const el = innerRef.current;
      if (!el || !(el instanceof HTMLTextAreaElement)) return;
      // Сначала считаем высоту в «многострочном» leading, чтобы порог раскрытия был стабильным.
      const prevLeading = el.style.lineHeight;
      const prevPaddingTop = el.style.paddingTop;
      const prevPaddingBottom = el.style.paddingBottom;
      el.style.height = "auto";
      el.style.lineHeight = "1.375";
      el.style.paddingTop = "10px";
      el.style.paddingBottom = "10px";
      const contentHeight = el.scrollHeight;
      el.style.lineHeight = prevLeading;
      el.style.paddingTop = prevPaddingTop;
      el.style.paddingBottom = prevPaddingBottom;
      const expanded = contentHeight > MULTILINE_MIN_HEIGHT_PX + 1;
      setMultilineExpanded(expanded);
      const next = Math.min(
        Math.max(contentHeight, MULTILINE_MIN_HEIGHT_PX),
        MULTILINE_MAX_HEIGHT_PX
      );
      el.style.height = `${expanded ? next : MULTILINE_MIN_HEIGHT_PX}px`;
    }, [multiline, value]);

    const fieldClassName = cn(
      "min-w-0 flex-1 text-base font-normal border-0 shadow-none outline-none focus-visible:ring-0 focus-visible:border-0 rounded-[9px] placeholder:text-[rgba(197,191,241,0.6)]",
      multiline
        ? cn(
            "min-h-12 resize-none overflow-y-auto whitespace-pre-wrap break-words",
            multilineSingleLine
              ? "h-12 py-0 leading-[48px]"
              : "py-2.5 leading-snug"
          )
        : "h-12 min-h-12 py-0",
      // Leading в потоке — без «магического» pl под абсолютную иконку.
      hasLeading ? "pl-0" : "pl-3",
      hasTrailing ? "pr-24" : "pr-10",
      inputClassName
    );
    const fieldStyle = {
      color: ACTIVE_TEXT_DARK,
      backgroundColor: "transparent",
      ...(multiline ? { minHeight: MULTILINE_MIN_HEIGHT_PX } : null),
    } as const;

    const leadingNode = leading ? (
      <span
        className={cn(
          "pointer-events-none flex shrink-0 items-center pl-3 pr-2",
          multiline && !multilineSingleLine ? "pt-2.5" : null
        )}
      >
        {leading}
      </span>
    ) : showSearchIcon ? (
      <span
        className={cn(
          "pointer-events-none flex shrink-0 items-center pl-2.5 pr-2",
          multiline && !multilineSingleLine ? "pt-3" : null
        )}
      >
        <SearchIcon size={18} />
      </span>
    ) : null;

    const focusField = () => {
      if (disabled) return;
      innerRef.current?.focus();
    };

    const content = (
      <div
        className={cn(
          "relative flex min-w-0 max-w-full cursor-text overflow-hidden rounded-[9px] transition-[background-color,box-shadow] duration-200",
          multiline && !multilineSingleLine
            ? "items-start"
            : cn(MOBILE_FIELD_CONTROL_MIN_HEIGHT_CLASS, "items-center"),
          disabled && "opacity-60"
        )}
        style={style}
        onClick={focusField}
      >
        {leadingNode}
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
          <input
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
        {trailing ? (
          <span
            className={cn(
              "pointer-events-none absolute right-10 flex items-center",
              multiline && !multilineSingleLine
                ? "top-2.5"
                : "top-1/2 -translate-y-1/2"
            )}
          >
            {trailing}
          </span>
        ) : null}
        {hasValue && !disabled && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onChange("");
            }}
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
