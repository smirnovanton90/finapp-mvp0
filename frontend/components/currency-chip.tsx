"use client";

import React, { type CSSProperties } from "react";
import { ACCENT, ACTIVE_TEXT_DARK, BACKGROUND_DT, GREEN, RED } from "@/lib/colors";
import { cn } from "@/lib/utils";

/**
 * Единственная отрисовка чипа валюты.
 *
 * Геометрия одна и та же на десктопе и в мобильной вёрстке:
 * высота 24px, радиус 4px, текст 12px, обычное начертание.
 *
 * Раскраска:
 * - `tone` — цвет операции, не валюты. Сплошная заливка.
 *   income — зелёный фон и тёмный текст;
 *   expense — красный фон и тёмный текст;
 *   transfer — акцентный фон и светлый текст.
 *   В этом режиме RUB показывается как RUR.
 *   У перевода отдельного цвета нет: списание — expense, зачисление — income.
 * - без `tone` — сплошная заливка цветом валюты.
 *   Текст белый на тёмном фоне и тёмный на светлом, чтобы чип читался
 *   и на тёмной карточке, и на ярком градиенте заголовка.
 *   Неизвестная валюта — сплошной акцентный фиолетовый.
 *   Тот же оттенок отдаёт getCurrencyChartColor для графиков.
 */

/** Сплошной цвет шильдика валюты. Текст подбирается по яркости фона. */
const CURRENCY_SOLID_COLORS: Record<string, string> = {
  RUB: "#5544D1",
  USD: "#2E7D32",
  EUR: "#003399",
  JPY: "#BC002D",
  CNY: "#DE2910",
  THB: "#1B8F6A",
  KZT: "#00AFCA",
  GBP: "#9CA3AF",
  CHF: "#E86A62",
  AED: "#D4A017",
};

/** Цвет линии/заливки графика в валюте актива — тот же, что заливка шильдика. */
export const CURRENCY_CHART_COLORS: Record<string, string> = CURRENCY_SOLID_COLORS;

const FALLBACK_SOLID_COLOR = ACCENT;
/** Ниже этого порога яркости на чипе белый текст, выше — тёмный. */
const LIGHT_TEXT_LUMINANCE = 0.22;

const CHIP_SHELL_CLASS =
  "inline-flex h-6 shrink-0 items-center justify-center rounded-[4px] px-2 text-xs font-normal uppercase leading-none";

export type CurrencyChipTone = "income" | "expense" | "transfer";

const TONE_STYLE: Record<CurrencyChipTone, CSSProperties> = {
  income: { backgroundColor: GREEN, color: BACKGROUND_DT },
  expense: { backgroundColor: RED, color: BACKGROUND_DT },
  transfer: { backgroundColor: ACCENT, color: ACTIVE_TEXT_DARK },
};

function channelLuminance(channel: number) {
  const value = channel / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string) {
  const normalized = hex.replace("#", "");
  const r = channelLuminance(parseInt(normalized.slice(0, 2), 16));
  const g = channelLuminance(parseInt(normalized.slice(2, 4), 16));
  const b = channelLuminance(parseInt(normalized.slice(4, 6), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function currencyPaint(code: string): CSSProperties {
  const backgroundColor = CURRENCY_SOLID_COLORS[code.toUpperCase()] ?? FALLBACK_SOLID_COLOR;
  const color = relativeLuminance(backgroundColor) > LIGHT_TEXT_LUMINANCE ? BACKGROUND_DT : "#FFFFFF";
  return { backgroundColor, color };
}

function currencyChipText(code: string, tone?: CurrencyChipTone) {
  const value = code.trim().toUpperCase();
  if (tone && value === "RUB") return "RUR";
  return value;
}

/** Цвет для графика в валюте актива (как у шильдика). Для неизвестной валюты — null. */
export function getCurrencyChartColor(code: string | null | undefined): string | null {
  if (!code) return null;
  return CURRENCY_CHART_COLORS[code.toUpperCase()] ?? null;
}

export interface CurrencyChipProps {
  code?: string | null;
  /** Цвет операции. Без него чип красится по коду валюты. */
  tone?: CurrencyChipTone;
  className?: string;
  style?: CSSProperties;
}

export function CurrencyChip({ code, tone, className, style }: CurrencyChipProps) {
  if (!code || code.trim() === "" || code.trim() === "-") return null;

  return (
    <span
      className={cn(CHIP_SHELL_CLASS, className)}
      style={{ ...(tone ? TONE_STYLE[tone] : currencyPaint(code)), ...style }}
    >
      {currencyChipText(code, tone)}
    </span>
  );
}
