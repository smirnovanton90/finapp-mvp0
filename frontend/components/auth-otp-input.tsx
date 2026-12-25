"use client";

import {
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import { getMobileSearchFieldStyle } from "@/components/mobile-search-field";

const OTP_LENGTH = 6;

function normalizeDigits(value: string): string {
  return value.replace(/\D/g, "").slice(0, OTP_LENGTH);
}

function toDigits(value: string): string[] {
  const clean = normalizeDigits(value);
  return Array.from({ length: OTP_LENGTH }, (_, index) => clean[index] ?? "");
}

export function AuthOtpInput({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const [digits, setDigits] = useState<string[]>(() => toDigits(value));
  const [previousValue, setPreviousValue] = useState(value);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);

  // Родитель может очистить/заменить код (например, после повторной отправки).
  if (value !== previousValue) {
    setPreviousValue(value);
    const normalized = normalizeDigits(value);
    if (normalized !== digits.join("")) {
      setDigits(toDigits(normalized));
    }
  }

  const focusBox = (index: number) => {
    const clamped = Math.max(0, Math.min(OTP_LENGTH - 1, index));
    const input = inputsRef.current[clamped];
    input?.focus();
    input?.select();
  };

  const commit = (next: string[]) => {
    setDigits(next);
    onChange(next.join(""));
  };

  const fillFrom = (startIndex: number, raw: string) => {
    const chars = normalizeDigits(raw).slice(0, OTP_LENGTH - startIndex).split("");
    if (chars.length === 0) return;
    const next = [...digits];
    chars.forEach((char, offset) => {
      if (startIndex + offset < OTP_LENGTH) next[startIndex + offset] = char;
    });
    commit(next);
    focusBox(startIndex + chars.length);
  };

  const handleChange = (index: number, event: ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.value.replace(/\D/g, "");
    if (!raw) {
      const next = [...digits];
      next[index] = "";
      commit(next);
      return;
    }
    if (raw.length > 1) {
      // Вставка или автозаполнение OTP из клавиатуры/системы.
      fillFrom(index, raw);
      return;
    }
    const next = [...digits];
    next[index] = raw.slice(-1);
    commit(next);
    if (index < OTP_LENGTH - 1) focusBox(index + 1);
  };

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Backspace") {
      event.preventDefault();
      const next = [...digits];
      if (next[index]) {
        next[index] = "";
        commit(next);
        if (index > 0) focusBox(index - 1);
      } else if (index > 0) {
        next[index - 1] = "";
        commit(next);
        focusBox(index - 1);
      }
      return;
    }
    if (event.key === "Delete") {
      event.preventDefault();
      const next = [...digits];
      next[index] = "";
      commit(next);
      return;
    }
    if (event.key === "ArrowLeft" && index > 0) {
      event.preventDefault();
      focusBox(index - 1);
    } else if (event.key === "ArrowRight" && index < OTP_LENGTH - 1) {
      event.preventDefault();
      focusBox(index + 1);
    }
  };

  const handlePaste = (index: number, event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    fillFrom(index, event.clipboardData.getData("text"));
  };

  const firstEmptyIndex = digits.findIndex((digit) => !digit);
  const autoFocusIndex = firstEmptyIndex === -1 ? 0 : firstEmptyIndex;

  return (
    <div
      className="grid w-full grid-cols-6 gap-2 sm:gap-3"
      role="group"
      aria-label="Код подтверждения из 6 цифр"
    >
      {digits.map((digit, index) => {
        const isFilled = Boolean(digit);
        const isFocused = focusedIndex === index;
        const boxStyle = getMobileSearchFieldStyle(isFocused || isFilled, isFilled);
        return (
          <div
            key={index}
            className="rounded-[9px] transition-[background-color,box-shadow] duration-200"
            style={{
              ...boxStyle,
              boxShadow: isFocused ? "0 0 0 1.5px rgba(185, 174, 255, 0.95)" : "none",
            }}
            onClick={() => focusBox(index)}
          >
            <input
              ref={(element) => {
                inputsRef.current[index] = element;
              }}
              value={digit}
              onChange={(event) => handleChange(index, event)}
              onKeyDown={(event) => handleKeyDown(index, event)}
              onPaste={(event) => handlePaste(index, event)}
              onFocus={(event) => {
                setFocusedIndex(index);
                event.currentTarget.select();
              }}
              onBlur={() => setFocusedIndex((current) => (current === index ? null : current))}
              onClick={(event) => event.currentTarget.select()}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={1}
              autoComplete={index === 0 ? "one-time-code" : "off"}
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              disabled={disabled}
              autoFocus={!disabled && index === autoFocusIndex}
              aria-label={`Цифра ${index + 1} из ${OTP_LENGTH}`}
              className="h-[50px] w-full cursor-pointer rounded-[9px] border-0 bg-transparent p-0 text-center text-[22px] font-semibold leading-none text-white outline-none focus-visible:outline-none disabled:cursor-not-allowed md:h-12"
              style={{ caretColor: "rgba(255, 255, 255, 0.85)" }}
            />
          </div>
        );
      })}
    </div>
  );
}
