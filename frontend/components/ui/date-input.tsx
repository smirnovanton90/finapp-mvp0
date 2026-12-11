"use client";

import { useEffect, useRef, useState, type ClipboardEvent, type CSSProperties, type FocusEvent, type KeyboardEvent } from "react";
import { CalendarIcon } from "@/components/calendar-icon";
import { MobileTapScale } from "@/components/mobile-tap-scale";
import {
  getMobileSearchFieldStyle,
  MOBILE_FIELD_CONTROL_MIN_HEIGHT_CLASS,
} from "@/components/mobile-search-field";
import { useTheme } from "@/components/theme-provider";
import {
  ACTIVE_TEXT_DARK,
  PLACEHOLDER_COLOR_DARK,
  PLACEHOLDER_COLOR_LIGHT,
} from "@/lib/colors";
import {
  clampDateSegment,
  clampYearSegment,
  datePartsToIso,
  normalizeDateInput,
  pastedDateParts,
  splitDateInput,
  type DateParts,
} from "@/lib/format-date-input";
import { cn } from "@/lib/utils";

type DateInputProps = {
  value: string;
  onChange: (value: string) => void;
  /**
   * Полная дата зафиксирована: дописан год (4 цифры), выбор из календаря или вставка.
   * Не вызывается при правке только дня/месяца у уже заполненной даты.
   */
  onComplete?: (value: string) => void;
  onBlur?: () => void;
  disabled?: boolean;
  className?: string;
};

function DateInput({ value, onChange, onComplete, onBlur, disabled, className }: DateInputProps) {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const dayRef = useRef<HTMLInputElement>(null);
  const monthRef = useRef<HTMLInputElement>(null);
  const yearRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const focusedRef = useRef(false);
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [draft, setDraft] = useState<DateParts>(() => splitDateInput(value));
  const placeholder = isDark ? PLACEHOLDER_COLOR_DARK : PLACEHOLDER_COLOR_LIGHT;
  const textColor = isDark ? ACTIVE_TEXT_DARK : undefined;
  const hasValue = draft.day.length > 0 || draft.month.length > 0 || draft.year.length > 0;

  useEffect(() => {
    if (focusedRef.current) return;
    setDraft(splitDateInput(value));
  }, [value]);

  const fieldStyle = getMobileSearchFieldStyle(focused || hovered, hasValue);

  const publish = (parts: DateParts) => {
    const iso = datePartsToIso(parts);
    if (iso === null || iso === value) return;
    onChange(iso);
  };

  const commit = () => {
    const iso = normalizeDateInput(draft, value);
    if (iso === null) {
      setDraft(splitDateInput(value));
      return;
    }
    setDraft(splitDateInput(iso));
    if (iso !== value) onChange(iso);
  };

  const handleShellBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget;
    if (next instanceof Node && shellRef.current?.contains(next)) return;
    focusedRef.current = false;
    setFocused(false);
    commit();
    onBlur?.();
  };

  const focusMonth = () => {
    requestAnimationFrame(() => monthRef.current?.focus());
  };
  const focusYear = () => {
    requestAnimationFrame(() => yearRef.current?.focus());
  };

  const applyPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const parts = pastedDateParts(event.clipboardData.getData("text"));
    if (!parts) return;
    event.preventDefault();
    setDraft(parts);
    const iso = datePartsToIso(parts);
    if (iso) {
      if (iso !== value) onChange(iso);
      onComplete?.(iso);
    } else {
      publish(parts);
    }
    if (parts.day.length === 2 && parts.month.length === 2) focusYear();
    else if (parts.day.length === 2) focusMonth();
  };

  const updateDay = (raw: string) => {
    const nextDay = clampDateSegment(raw, 31);
    if (nextDay === null) return;
    const next = { ...draft, day: nextDay };
    setDraft(next);
    publish(next);
    if (nextDay.length === 2) focusMonth();
  };

  const updateMonth = (raw: string) => {
    const nextMonth = clampDateSegment(raw, 12);
    if (nextMonth === null) return;
    const next = { ...draft, month: nextMonth };
    setDraft(next);
    publish(next);
    if (nextMonth.length === 2) focusYear();
  };

  const updateYear = (raw: string) => {
    const next = { ...draft, year: clampYearSegment(raw) };
    setDraft(next);
    const iso = datePartsToIso(next);
    if (iso && next.year.length === 4) {
      if (iso !== value) onChange(iso);
      onComplete?.(iso);
      return;
    }
    publish(next);
  };

  const atEnd = (input: HTMLInputElement) =>
    input.selectionStart === input.value.length && input.selectionEnd === input.value.length;
  const atStart = (input: HTMLInputElement) =>
    input.selectionStart === 0 && input.selectionEnd === 0;

  const onDayKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "." || event.key === "/" || event.key === "ArrowRight") {
      if (event.key !== "ArrowRight" || atEnd(event.currentTarget)) {
        event.preventDefault();
        monthRef.current?.focus();
      }
    }
  };

  const onMonthKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "." || event.key === "/" || event.key === "ArrowRight") {
      if (event.key !== "ArrowRight" || atEnd(event.currentTarget)) {
        event.preventDefault();
        yearRef.current?.focus();
      }
    }
    if ((event.key === "Backspace" || event.key === "ArrowLeft") && atStart(event.currentTarget)) {
      event.preventDefault();
      dayRef.current?.focus();
    }
  };

  const onYearKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if ((event.key === "Backspace" || event.key === "ArrowLeft") && atStart(event.currentTarget)) {
      event.preventDefault();
      monthRef.current?.focus();
    }
  };

  const segmentClass =
    "auth-input shrink-0 bg-transparent border-0 p-0 m-0 text-center text-base font-normal outline-none focus-visible:outline-none";
  const segmentStyle = (filled: boolean): CSSProperties => ({
    color: filled ? textColor : placeholder,
    ["--auth-placeholder-color" as string]: placeholder,
  });

  const selectOnFocus = (event: FocusEvent<HTMLInputElement>) => {
    focusedRef.current = true;
    setFocused(true);
    event.currentTarget.select();
  };

  const openPicker = () => {
    const picker = pickerRef.current;
    if (!picker) return;
    try {
      picker.showPicker();
    } catch {
      picker.click();
    }
  };

  const fill = className?.includes("w-full") ?? false;

  return (
    <MobileTapScale className={cn(fill ? "w-full" : "w-fit", "min-w-0 max-w-full", className)}>
      <div
        ref={shellRef}
        className={cn("relative min-w-0 max-w-full", disabled && "opacity-60")}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onBlur={handleShellBlur}
      >
        <div
          className={cn(
            "relative flex min-w-0 items-center gap-2 overflow-hidden rounded-[9px] px-3 transition-[background-color,box-shadow] duration-200 box-border",
            MOBILE_FIELD_CONTROL_MIN_HEIGHT_CLASS,
            fill && "w-full"
          )}
          style={fieldStyle}
          onMouseDown={(event) => {
            if (event.target !== event.currentTarget) return;
            event.preventDefault();
            dayRef.current?.focus();
          }}
        >
          <button
            type="button"
            aria-label="Открыть календарь"
            disabled={disabled}
            className="flex size-6 shrink-0 items-center justify-center"
            onMouseDown={(event) => event.preventDefault()}
            onClick={openPicker}
          >
            <CalendarIcon size={24} />
          </button>
          <input
            ref={dayRef}
            value={draft.day}
            disabled={disabled}
            inputMode="numeric"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={2}
            placeholder={hasValue ? "" : "00"}
            aria-label="День"
            name="date-day"
            data-1p-ignore="true"
            data-lpignore="true"
            data-form-type="other"
            className={cn(segmentClass, "w-[2ch] min-w-[2ch]")}
            style={segmentStyle(draft.day.length > 0)}
            onFocus={selectOnFocus}
            onChange={(event) => updateDay(event.target.value)}
            onKeyDown={onDayKeyDown}
            onPaste={applyPaste}
          />
          <span
            className="select-none px-0 text-base leading-none"
            style={{ color: hasValue ? textColor : placeholder }}
            aria-hidden
            onMouseDown={(event) => {
              event.preventDefault();
              monthRef.current?.focus();
            }}
          >
            .
          </span>
          <input
            ref={monthRef}
            value={draft.month}
            disabled={disabled}
            inputMode="numeric"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={2}
            placeholder={hasValue ? "" : "00"}
            aria-label="Месяц"
            name="date-month"
            data-1p-ignore="true"
            data-lpignore="true"
            data-form-type="other"
            className={cn(segmentClass, "w-[2ch] min-w-[2ch]")}
            style={segmentStyle(draft.month.length > 0)}
            onFocus={selectOnFocus}
            onChange={(event) => updateMonth(event.target.value)}
            onKeyDown={onMonthKeyDown}
            onPaste={applyPaste}
          />
          <span
            className="select-none px-0 text-base leading-none"
            style={{ color: hasValue ? textColor : placeholder }}
            aria-hidden
            onMouseDown={(event) => {
              event.preventDefault();
              yearRef.current?.focus();
            }}
          >
            .
          </span>
          <input
            ref={yearRef}
            value={draft.year}
            disabled={disabled}
            inputMode="numeric"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={4}
            placeholder={hasValue ? "" : "0000"}
            aria-label="Год"
            name="date-year"
            data-1p-ignore="true"
            data-lpignore="true"
            data-form-type="other"
            className={cn(segmentClass, "w-[4ch] min-w-[4ch]")}
            style={segmentStyle(draft.year.length > 0)}
            onFocus={selectOnFocus}
            onChange={(event) => updateYear(event.target.value)}
            onKeyDown={onYearKeyDown}
            onPaste={applyPaste}
          />
          <input
            ref={pickerRef}
            type="date"
            tabIndex={-1}
            aria-hidden
            value={/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ""}
            onChange={(event) => {
              const iso = event.target.value;
              if (!iso) return;
              setDraft(splitDateInput(iso));
              if (iso !== value) onChange(iso);
              onComplete?.(iso);
            }}
            className="sr-only"
          />
        </div>
      </div>
    </MobileTapScale>
  );
}

export { DateInput };
