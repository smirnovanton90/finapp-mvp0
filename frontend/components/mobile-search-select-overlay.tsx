"use client";

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Image from "next/image";
import { createPortal, flushSync } from "react-dom";
import { SearchIcon } from "@/components/search-icon";
import { cn } from "@/lib/utils";
import { ACTIVE_TEXT_DARK, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { focusMobileSearchInput } from "@/lib/focus-mobile-search-input";
import { IconButton } from "@/components/ui/icon-button";
import {
  MobileSearchField,
  getMobileSearchFieldStyle,
  MOBILE_FIELD_CONTROL_MIN_HEIGHT_CLASS,
} from "@/components/mobile-search-field";
import {
  MOBILE_SEARCH_OPTION_ROW_CLASS,
  mobileSearchOptionRowStyle,
} from "@/components/mobile-search-option-card";

function defaultFilter<T>(options: T[], query: string, getLabel: (t: T) => string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  return options.filter((opt) => getLabel(opt).toLowerCase().includes(q));
}

export interface MobileSearchSelectOverlayProps<T> {
  /** Текущее выбранное значение (для отображения в триггере). */
  value: T | null;
  /** Список вариантов для выбора. */
  options: T[];
  /** Текст для отображения варианта (и для фильтрации по вводу). */
  getOptionLabel: (option: T) => string;
  /** Уникальный ключ варианта (для key в списке). */
  getOptionKey?: (option: T) => string | number;
  /** Вызов при выборе варианта. */
  onSelect: (option: T) => void;
  /** Плейсхолдер пустого поля. */
  placeholder?: string;
  /** Плейсхолдер поля поиска в оверлее. */
  searchPlaceholder?: string;
  /** Кастомный рендер строки варианта. */
  renderOption?: (option: T) => React.ReactNode;
  /** Своя логика фильтрации (по умолчанию — по вхождению getOptionLabel в запрос). */
  filterOptions?: (options: T[], query: string) => T[];
  /** Сортировка по убыванию (число связанных транзакций и т.п.). */
  getOptionCount?: (option: T) => number;
  /** Заблокировано ли поле. */
  disabled?: boolean;
  /** Сообщение при пустом списке вариантов. */
  emptyMessage?: string;
  /** Сообщение при отсутствии результатов поиска. */
  noResultsMessage?: string;
  /** Дополнительный класс обёртки. */
  className?: string;
  /** Высота/классы триггера (для выравнивания с другими полями). */
  triggerClassName?: string;
  /**
   * @deprecated Триггер всегда как MobileSearchField.
   * Оставлено для совместимости вызовов.
   */
  useMobileBarSurface?: boolean;
  /** aria-label для триггера. */
  ariaLabel?: string;
  /** Кастомное отображение выбранного значения в триггере (например, иконка + название). */
  renderTriggerContent?: (option: T) => React.ReactNode;
  /** Кастомное отображение пустого триггера. */
  renderEmptyTriggerContent?: () => React.ReactNode;
  /** Открыть поиск сразу при монтировании (в т.ч. когда значение уже выбрано — для edit-field). */
  autoOpen?: boolean;
  /** Текст поиска изменился. Для списков, которые ищутся на сервере, а не среди уже загруженных вариантов. */
  onQueryChange?: (query: string) => void;
  /** Сбросить выбранное значение. Крестик внутри поля, как у MobileSearchField. */
  onClear?: () => void;
  /** Доп. пункт в начале списка (например «Добавить категорию»). */
  listHeaderAction?: {
    label: string;
    onClick: () => void;
    icon?: React.ReactNode;
  };
  /**
   * Кастомный триггер (чип в композере и т.п.).
   * Если задан — вместо стандартного MobileSearchField-триггера.
   */
  renderTrigger?: (args: {
    open: boolean;
    disabled: boolean;
    value: T | null;
    openOverlay: () => void;
  }) => React.ReactNode;
}

/**
 * Мобильный выбор из списка: триггер как MobileSearchField, по клику —
 * полноэкранный оверлей с поиском. После выбора оверлей закрывается.
 */
export function MobileSearchSelectOverlay<T>({
  value,
  options,
  getOptionLabel,
  getOptionKey,
  onSelect,
  placeholder = "Выберите",
  searchPlaceholder = "Поиск",
  renderOption,
  filterOptions: filterOptionsProp,
  getOptionCount,
  disabled = false,
  emptyMessage = "Нет вариантов",
  noResultsMessage = "Ничего не найдено",
  className,
  triggerClassName,
  ariaLabel,
  renderTriggerContent,
  renderEmptyTriggerContent,
  autoOpen = false,
  onQueryChange,
  onClear,
  listHeaderAction,
  renderTrigger,
}: MobileSearchSelectOverlayProps<T>) {
  // Сначала рисуем страницу/триггер; поиск открываем после входа шторки.
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [headerVisible, setHeaderVisible] = useState(false);
  const [triggerFocused, setTriggerFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    onQueryChange?.(query);
  }, [query, onQueryChange]);

  useEffect(() => {
    if (!autoOpen || disabled) return;
    const t = window.setTimeout(() => {
      flushSync(() => {
        setOpen(true);
        setHeaderVisible(true);
      });
      focusMobileSearchInput(inputRef.current);
    }, 320);
    return () => window.clearTimeout(t);
  }, [autoOpen, disabled]);

  const filterOptions = useMemo(
    () =>
      filterOptionsProp ??
      ((opts: T[], q: string) => defaultFilter(opts, q, getOptionLabel)),
    [filterOptionsProp, getOptionLabel]
  );

  const filteredOptions = useMemo(() => {
    const list = [...filterOptions(options, query)];
    if (!getOptionCount) return list;
    return list.sort((a, b) => {
      const diff = (getOptionCount(b) ?? 0) - (getOptionCount(a) ?? 0);
      if (diff !== 0) return diff;
      return getOptionLabel(a).localeCompare(getOptionLabel(b), "ru", {
        sensitivity: "base",
      });
    });
  }, [options, query, filterOptions, getOptionCount, getOptionLabel]);

  const hasValue = value != null;
  const displayLabel = hasValue ? getOptionLabel(value) : "";
  const triggerStyle = getMobileSearchFieldStyle(triggerFocused, hasValue);

  const openOverlay = useCallback(() => {
    if (disabled) return;
    // flushSync + focus в том же жесте — иначе iOS не поднимает клавиатуру.
    flushSync(() => {
      setOpen(true);
      setQuery("");
      setHeaderVisible(true);
    });
    focusMobileSearchInput(inputRef.current);
  }, [disabled]);

  useLayoutEffect(() => {
    if (!open) return;
    focusMobileSearchInput(inputRef.current);
    const raf = window.requestAnimationFrame(() => {
      focusMobileSearchInput(inputRef.current);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  const handleSelect = useCallback(
    (option: T) => {
      onSelect(option);
      setOpen(false);
    },
    [onSelect]
  );

  const handleClose = useCallback(() => {
    setOpen(false);
  }, []);

  const handleClear = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();
      onClear?.();
      setQuery("");
      setOpen(false);
    },
    [onClear]
  );

  useEffect(() => {
    if (!open) {
      const t = requestAnimationFrame(() => setHeaderVisible(false));
      return () => cancelAnimationFrame(t);
    }
    setHeaderVisible(true);
  }, [open]);

  const overlay = open &&
    typeof document !== "undefined" &&
    createPortal(
      <div
        className="fixed inset-0 flex flex-col z-[130]"
        style={{
          backgroundColor: "#000",
          paddingTop: "env(safe-area-inset-top, 0px)",
          paddingBottom: "env(safe-area-inset-bottom, 0px)",
        }}
        aria-modal
        aria-label={searchPlaceholder}
        role="dialog"
      >
        <header
          className="shrink-0 flex items-center gap-2 px-4 pt-4 pb-3 transition-[transform,opacity] duration-300 ease-out"
          style={{
            transform: headerVisible ? "translateY(0)" : "translateY(80px)",
            opacity: headerVisible ? 1 : 0.6,
          }}
        >
          <div className="flex-1 min-w-0">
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
          <IconButton
            type="button"
            aria-label="Закрыть"
            onClick={handleClose}
            appearance="default"
          >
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
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3"
          style={{ WebkitOverflowScrolling: "touch" }}
        >
          {filteredOptions.length === 0 && !listHeaderAction ? (
            <p
              className="text-sm py-4 text-center"
              style={{ color: PLACEHOLDER_COLOR_DARK }}
            >
              {options.length === 0 ? emptyMessage : noResultsMessage}
            </p>
          ) : (
            <ul className="space-y-0" role="listbox">
              {listHeaderAction ? (
                <li>
                  <button
                    type="button"
                    className={cn(
                      MOBILE_SEARCH_OPTION_ROW_CLASS,
                      "text-base transition-colors active:opacity-90"
                    )}
                    style={mobileSearchOptionRowStyle()}
                    onClick={() => {
                      listHeaderAction.onClick();
                      setOpen(false);
                    }}
                  >
                    {listHeaderAction.icon}
                    <span>{listHeaderAction.label}</span>
                  </button>
                </li>
              ) : null}
              {filteredOptions.length === 0 ? (
                <li>
                  <p
                    className="text-sm py-4 text-center"
                    style={{ color: PLACEHOLDER_COLOR_DARK }}
                  >
                    {options.length === 0 ? emptyMessage : noResultsMessage}
                  </p>
                </li>
              ) : (
                filteredOptions.map((option) => {
                  const key =
                    getOptionKey != null
                      ? getOptionKey(option)
                      : (getOptionLabel(option) as string | number);
                  const label = getOptionLabel(option);
                  const isSelected =
                    value != null &&
                    (getOptionKey != null
                      ? getOptionKey(value) === key
                      : getOptionLabel(value) === label);
                  return (
                    <li key={String(key)} role="option" aria-selected={isSelected}>
                      <button
                        type="button"
                        className={cn(
                          MOBILE_SEARCH_OPTION_ROW_CLASS,
                          "overflow-hidden transition-colors active:opacity-90"
                        )}
                        style={mobileSearchOptionRowStyle()}
                        onClick={() => handleSelect(option)}
                      >
                        {renderOption ? renderOption(option) : label}
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
          )}
        </div>
      </div>,
      document.body
    );

  return (
    <div
      className={cn(
        "relative min-w-0",
        renderTrigger ? "w-auto max-w-full shrink-0" : "w-full max-w-full",
        className
      )}
    >
      {renderTrigger ? (
        renderTrigger({
          open,
          disabled,
          value,
          openOverlay,
        })
      ) : (
        <>
          <button
            type="button"
            disabled={disabled}
            onClick={openOverlay}
            onFocus={() => setTriggerFocused(true)}
            onBlur={() => setTriggerFocused(false)}
            aria-label={ariaLabel ?? placeholder}
            aria-haspopup="dialog"
            aria-expanded={open}
            className={cn(
              "relative flex w-full min-w-0 max-w-full items-center gap-2 overflow-hidden rounded-[9px] py-2.5 pl-3 text-left text-base font-normal transition-[background-color,box-shadow] duration-200",
              MOBILE_FIELD_CONTROL_MIN_HEIGHT_CLASS,
              "focus:outline-none focus:ring-0",
              hasValue && onClear ? "pr-10" : "pr-3",
              disabled && "opacity-50 pointer-events-none",
              triggerClassName
            )}
            style={{
              ...triggerStyle,
              color: hasValue ? ACTIVE_TEXT_DARK : PLACEHOLDER_COLOR_DARK,
            }}
          >
            {!hasValue ? (
              renderEmptyTriggerContent ? (
                renderEmptyTriggerContent()
              ) : (
                <>
                  <SearchIcon size={18} />
                  <span className="min-w-0 flex-1 truncate font-normal">
                    {placeholder}
                  </span>
                </>
              )
            ) : renderTriggerContent ? (
              <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
                {renderTriggerContent(value)}
              </span>
            ) : (
              <span className="min-w-0 flex-1 truncate font-normal">
                {displayLabel}
              </span>
            )}
          </button>
          {hasValue && onClear && !disabled ? (
            <button
              type="button"
              onPointerDown={(event) => {
                event.preventDefault();
                event.stopPropagation();
              }}
              onClick={handleClear}
              className="absolute right-2 top-1/2 z-10 flex h-7 w-7 -translate-y-1/2 shrink-0 items-center justify-center rounded-md touch-manipulation transition-colors duration-200"
              aria-label="Очистить"
            >
              <Image
                src="/images/chat-controls/close.png"
                width={18}
                height={18}
                alt=""
                unoptimized
              />
            </button>
          ) : null}
        </>
      )}
      {overlay}
    </div>
  );
}
