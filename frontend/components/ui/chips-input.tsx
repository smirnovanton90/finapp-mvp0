"use client";

import * as React from "react";
import { FormField } from "@/components/ui/form-field";
import {
  getMobileSearchFieldStyle,
  MOBILE_FIELD_CONTROL_MIN_HEIGHT_CLASS,
} from "@/components/mobile-search-field";
import {
  ACCENT2,
  ACCENT_FILL_LIGHT,
  ACCENT_FILL_MEDIUM,
  ACTIVE_TEXT_DARK,
  PLACEHOLDER_COLOR_DARK,
} from "@/lib/colors";
import { cn } from "@/lib/utils";
import { X } from "lucide-react";

export interface ChipsInputProps {
  label?: string;
  /** Подсказка рядом с названием (в одной строке) */
  labelHint?: string;
  value: string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
  maxItems?: number;
  maxLengthPerItem?: number;
  className?: string;
  disabled?: boolean;
  /** Мобильный вид: как MobileSearchField, без десктопной тени/подложки FormField. */
  variant?: "default" | "mobile";
}

export function ChipsInput({
  label = "",
  labelHint,
  value,
  onChange,
  placeholder = "Введите и нажмите Enter",
  maxItems = 50,
  maxLengthPerItem = 300,
  className,
  disabled,
  variant = "default",
}: ChipsInputProps) {
  const [inputValue, setInputValue] = React.useState("");
  const [isFocused, setIsFocused] = React.useState(false);
  const [isHovered, setIsHovered] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const isMobile = variant === "mobile";

  const desktopBackground =
    isFocused || isHovered ? ACCENT_FILL_MEDIUM : ACCENT_FILL_LIGHT;
  const borderColor = isFocused ? ACCENT2 : ACCENT_FILL_MEDIUM;
  const insetBottom = `inset 0 -2px 0 0 ${borderColor}`;
  const desktopBoxShadow = isFocused
    ? `${insetBottom}, 0 8px 25px -8px ${ACCENT2}`
    : insetBottom;
  const mobileStyle = getMobileSearchFieldStyle(isFocused, value.length > 0);

  const addChip = React.useCallback(
    (text: string) => {
      const s = text.trim();
      if (!s || value.length >= maxItems) return;
      if (s.length > maxLengthPerItem) return;
      if (value.includes(s)) return;
      onChange([...value, s]);
      setInputValue("");
    },
    [value, maxItems, maxLengthPerItem, onChange]
  );

  const removeChip = React.useCallback(
    (index: number) => {
      onChange(value.filter((_, i) => i !== index));
    },
    [value, onChange]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addChip(inputValue);
    } else if (e.key === "Backspace" && !inputValue && value.length > 0) {
      removeChip(value.length - 1);
    }
  };

  const handleBlur = () => {
    setIsFocused(false);
    if (inputValue.trim()) addChip(inputValue);
  };

  const field = (
    <div
      className={cn("relative w-full cursor-text", className)}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onClick={() => inputRef.current?.focus()}
    >
      <div
        className={cn(
          "relative box-border flex flex-wrap items-center gap-2 px-3 py-2 transition-all duration-200",
          isMobile
            ? cn(MOBILE_FIELD_CONTROL_MIN_HEIGHT_CLASS, "rounded-[9px]")
            : "min-h-10 rounded-lg"
        )}
        style={
          isMobile
            ? { ...mobileStyle, borderRadius: 9 }
            : {
                backgroundColor: desktopBackground,
                borderRadius: "8px",
                boxShadow: desktopBoxShadow,
              }
        }
      >
        {value.map((chip, i) => (
          <span
            key={`${i}-${chip}`}
            className={cn(
              "inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 font-normal",
              isMobile ? "text-base" : "text-sm"
            )}
            style={{
              borderColor: ACCENT2,
              backgroundColor: "rgba(85, 68, 209, 0.15)",
              color: ACTIVE_TEXT_DARK,
            }}
          >
            <span className={cn("truncate", isMobile ? "max-w-[220px]" : "max-w-[200px]")}>
              {chip}
            </span>
            {!disabled && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  removeChip(i);
                }}
                className="rounded p-0.5 transition-colors hover:bg-white/10"
                aria-label="Удалить"
              >
                <X
                  className={isMobile ? "h-4 w-4" : "h-3.5 w-3.5"}
                  style={{ color: ACTIVE_TEXT_DARK }}
                />
              </button>
            )}
          </span>
        ))}
        {value.length < maxItems && (
          <input
            ref={inputRef}
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            onFocus={() => setIsFocused(true)}
            onBlur={handleBlur}
            disabled={disabled}
            placeholder={value.length === 0 ? placeholder : ""}
            maxLength={maxLengthPerItem}
            aria-label={label || "Синонимы"}
            className={cn(
              "min-w-[120px] flex-1 border-0 bg-transparent p-0 font-normal focus-visible:border-0 focus-visible:outline-none focus-visible:ring-0",
              isMobile
                ? "text-base placeholder:text-[rgba(197,191,241,0.6)]"
                : "auth-input text-sm"
            )}
            style={
              isMobile
                ? { color: ACTIVE_TEXT_DARK }
                : {
                    ["--auth-placeholder-color" as string]: PLACEHOLDER_COLOR_DARK,
                    color: inputValue ? ACTIVE_TEXT_DARK : PLACEHOLDER_COLOR_DARK,
                  }
            }
          />
        )}
      </div>
    </div>
  );

  if (isMobile && !label && !labelHint) {
    return field;
  }

  return (
    <FormField label={label} labelHint={labelHint}>
      {field}
    </FormField>
  );
}
