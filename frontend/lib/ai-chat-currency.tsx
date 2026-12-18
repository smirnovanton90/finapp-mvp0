"use client";

import React from "react";

import { CurrencyChip } from "@/components/currency-chip";
import { ensureAiChatAmountSpacing } from "@/lib/ai-chat-amount-spacing";
import { ACCENT2, GREEN, RED } from "@/lib/colors";

export { ensureAiChatAmountSpacing } from "@/lib/ai-chat-amount-spacing";

const CURRENCY_CODES =
  "RUB|USD|EUR|JPY|CNY|GBP|CHF|KZT|BYN|AMD|TRY|AED|UAH|PLN|CAD|AUD|SEK|NOK|CZK|HUF|" +
  "THB|HKD|SGD|INR|KRW|MXN|BRL|NZD|ILS|GEL|UZS|AZN|RON|BGN|DKK|IDR|MYR|PHP|VND";

const CURRENCY_ALT = CURRENCY_CODES;

/** Direction / separator before amount. */
const MARKER_CLASS = "+\\-−–—↔⇄~";

// Marker + optional spaces: "-100" = expense, "- 100" = name/amount separator.
const AMOUNT_THEN_CURRENCY = new RegExp(
  `([${MARKER_CLASS}])?(\\s*)(\\d(?:[\\d\\s\\u00a0]*\\d)?(?:[,.]\\d+)?)\\s+(${CURRENCY_ALT})\\b`,
  "gi"
);

const BARE_CURRENCY = new RegExp(`\\b(${CURRENCY_ALT})\\b`, "gi");

const EXPENSE_MINUS = new Set(["-", "−"]);
/** Typographic dashes treated as name/amount separators (normalized to ASCII "- "). */
const SEPARATOR_DASH = new Set(["—", "–"]);
const TRANSFER_MARK = new Set(["↔", "⇄", "~"]);

function chipTone(color: string | null): "income" | "expense" | "transfer" | undefined {
  if (color === GREEN) return "income";
  if (color === RED) return "expense";
  if (color === ACCENT2) return "transfer";
  return undefined;
}

function pushChip(
  parts: React.ReactNode[],
  code: string,
  key: string,
  tone?: "income" | "expense" | "transfer"
) {
  parts.push(
    <CurrencyChip
      key={key}
      code={code.toUpperCase()}
      tone={tone}
      className="ml-1 align-middle relative -top-px"
    />
  );
}

function contextColor(preceding: string): string | null {
  const tail = preceding.slice(-200).toLocaleLowerCase("ru").replace(/ё/g, "е");
  if (/\/assets\/\d+/.test(tail)) return GREEN;
  if (/\/categories\?id=\d+/.test(tail)) return RED;
  if (/\/counterparties\?id=\d+/.test(tail)) return GREEN;
  if (/\/transactions/.test(tail)) return null;
  if (/превысил/.test(tail)) return RED;
  if (/расход/.test(tail)) return RED;
  if (/доход/.test(tail)) return GREEN;
  if (/перевод/.test(tail)) return ACCENT2;
  if (/(обязательств|ипотек|кредит|долг|займ|ссуд|пассив|задолжен)/.test(tail)) {
    return RED;
  }
  if (
    /(счет|вклад|карт|кошел|баланс|накоп|актив|капитал|остаток|сбережен|депозит)/.test(
      tail
    )
  ) {
    return GREEN;
  }
  return null;
}

function resolveAmountColor(
  marker: string,
  markerSpaces: string,
  preceding: string
): string | null {
  if (marker === "+") return GREEN;
  if (TRANSFER_MARK.has(marker)) return ACCENT2;
  // Em/en dash, or ASCII "-" with a following space: separator, not expense.
  if (SEPARATOR_DASH.has(marker) || (marker === "-" && markerSpaces.length > 0)) {
    return contextColor(preceding) ?? GREEN;
  }
  if (EXPENSE_MINUS.has(marker)) return RED;
  // Сумма с валютой без маркера — красим по контексту, иначе как баланс (зелёный).
  return contextColor(preceding) ?? GREEN;
}

function displayMarker(marker: string, markerSpaces: string): string {
  if (!marker) return "";
  if (SEPARATOR_DASH.has(marker) || (marker === "-" && markerSpaces.length > 0)) {
    return "- ";
  }
  if (marker === "−") return "-";
  if (marker === "~") return "↔";
  return marker;
}

/** Пробел перед суммой, если предыдущий символ не пробел и не открывающая скобка. */
function needsSpaceBeforeAmount(prev: string): boolean {
  if (!prev) return false;
  const last = prev[prev.length - 1] ?? "";
  if (!last || /\s/u.test(last)) return false;
  // Запятая и точка бывают десятичным разделителем: 3 021,62
  return !/[(\[{«"'/,.]/.test(last);
}

function hrefFromElement(element: React.ReactElement<{ href?: string }>): string | null {
  const href = element.props?.href;
  return typeof href === "string" && href.length > 0 ? href : null;
}

function collectEntityHrefs(node: React.ReactNode): string[] {
  const out: string[] = [];
  React.Children.forEach(node, (child) => {
    if (!React.isValidElement(child)) return;
    const el = child as React.ReactElement<{ href?: string; children?: React.ReactNode }>;
    const href = hrefFromElement(el);
    if (
      href &&
      (/^\/assets\/\d+/.test(href) ||
        /^\/categories\?id=\d+/.test(href) ||
        /^\/counterparties\?id=\d+/.test(href) ||
        /^\/transactions/.test(href))
    ) {
      out.push(href);
    }
    if (el.props?.children != null) {
      out.push(...collectEntityHrefs(el.props.children));
    }
  });
  return out;
}

/**
 * Fix spacing, strip bogus "минус", convert typographic dashes to ASCII "-".
 * Infer +/-/↔ from section labels when the model omitted markers.
 */
export function normalizeAiChatAmounts(content: string): string {
  if (!content) return content;

  let text = content;

  // **label: 1 234** RUB  →  **label:** 1 234 RUB
  // Only when bold starts with non-digit text (not bare **244** RUB).
  text = text.replace(
    new RegExp(
      `(\\*\\*[^\\d*][^*]*?)(\\d(?:[\\d\\s\\u00a0]*\\d)?(?:[,.]\\d+)?)\\*\\*(\\s*)(${CURRENCY_ALT})\\b`,
      "gi"
    ),
    "$1** $2 $4"
  );

  // label **1 234** RUB → label 1 234 RUB (space before amount; letter/digit fix below)
  text = text.replace(
    new RegExp(
      `\\*\\*(\\d(?:[\\d\\s\\u00a0]*\\d)?(?:[,.]\\d+)?)\\*\\*(\\s*)(${CURRENCY_ALT})\\b`,
      "gi"
    ),
    " $1 $3"
  );

  // Remove word "минус" before amounts
  text = text.replace(/([—–\-]?\s*)минус\s*/gi, "$1");

  // Collapse "— -100" / "— −100" into separator + amount
  text = text.replace(/([—–])\s*[-−]\s*(?=\d)/g, "$1 ");

  text = ensureAiChatAmountSpacing(text);

  // «=10 497 005 RUB» / «→1 130 000 RUB» — нормализуем пробелы вокруг знака
  text = text.replace(
    new RegExp(`([=→≈])\\s*(\\d(?:[\\d\\s\\u00a0]*\\d)?(?:[,.]\\d+)?)(\\s+${CURRENCY_ALT})\\b`, "gi"),
    "$1 $2$3"
  );

  // Typographic em/en dashes → ASCII hyphen with spaces (ban neuro-slop dashes in UI)
  text = text.replace(/\s*[—–]\s*/g, " - ");

  // Доходы: 0 RUB → +0 RUB
  text = text.replace(
    new RegExp(
      `(доход(?:ы|а|ов)?\\s*:\\s*)(?![${MARKER_CLASS}])(\\d(?:[\\d\\s\\u00a0]*\\d)?(?:[,.]\\d+)?)(\\s+${CURRENCY_ALT})\\b`,
      "gi"
    ),
    "$1+$2$3"
  );

  // Расходы: 9 380 RUB → -9 380 RUB
  text = text.replace(
    new RegExp(
      `(расход(?:ы|а|ов)?\\s*:\\s*)(?![${MARKER_CLASS}])(\\d(?:[\\d\\s\\u00a0]*\\d)?(?:[,.]\\d+)?)(\\s+${CURRENCY_ALT})\\b`,
      "gi"
    ),
    "$1-$2$3"
  );

  // Переводы…: 6 520 RUB → ↔6 520 RUB
  text = text.replace(
    new RegExp(
      `(перевод(?:ы|а|ов)?(?:\\s+между\\s+счетами)?\\s*:\\s*)(?![${MARKER_CLASS}])(\\d(?:[\\d\\s\\u00a0]*\\d)?(?:[,.]\\d+)?)(\\s+${CURRENCY_ALT})\\b`,
      "gi"
    ),
    "$1↔$2$3"
  );

  // «превысили … на 9 380 RUB» → expense minus
  text = text.replace(
    new RegExp(
      `(превысили[^\\n]{0,40}?\\sна\\s+)(?![${MARKER_CLASS}])(\\d(?:[\\d\\s\\u00a0]*\\d)?(?:[,.]\\d+)?)(\\s+${CURRENCY_ALT})\\b`,
      "gi"
    ),
    "$1-$2$3"
  );

  // Финальный проход пробелов (после подстановок +/-)
  text = ensureAiChatAmountSpacing(text);

  return text;
}

/** Rewrite a plain text fragment so currencies become CurrencyChip (chip after amount). */
export function textWithCurrencyChips(
  text: string,
  keyPrefix = "c",
  contextPrefix = ""
): React.ReactNode {
  if (!text) return text;

  const chunks: React.ReactNode[] = [];
  let last = 0;
  let n = 0;
  AMOUNT_THEN_CURRENCY.lastIndex = 0;
  for (const match of text.matchAll(AMOUNT_THEN_CURRENCY)) {
    const idx = match.index ?? 0;
    const marker = match[1] ?? "";
    const markerSpaces = match[2] ?? "";
    // Регулярка забирает пробелы перед суммой в match[2]. Без маркера их нужно
    // вернуть в текст, иначе «денег: 96» превращается в «денег:96».
    const plainEnd = !marker && markerSpaces ? idx + markerSpaces.length : idx;
    const preceding = `${contextPrefix}${text.slice(0, idx)}`;
    if (plainEnd > last) {
      let before = text.slice(last, plainEnd);
      if (plainEnd === idx && needsSpaceBeforeAmount(before)) before += " ";
      chunks.push(...bareCurrencyToChips(before, `${keyPrefix}-pre-${n}`));
    } else if (
      idx === last &&
      needsSpaceBeforeAmount(`${contextPrefix}${text.slice(0, idx)}`)
    ) {
      chunks.push(" ");
    }
    const amount = match[3];
    const code = match[4];
    const color = resolveAmountColor(marker, markerSpaces, preceding);
    const markerOut = displayMarker(marker, markerSpaces);
    const label = `${markerOut}${amount}`;
    if (color) {
      chunks.push(
        <span key={`${keyPrefix}-amt-${n}`} className="font-medium" style={{ color }}>
          {label}
        </span>
      );
    } else {
      chunks.push(label);
    }
    pushChip(chunks, code, `${keyPrefix}-chip-${n}`, chipTone(color));
    last = idx + match[0].length;
    n += 1;
    const nextChar = text.charAt(last);
    if (nextChar && /[\p{L}\p{N}]/u.test(nextChar)) {
      chunks.push(" ");
    }
  }
  if (last < text.length) {
    chunks.push(...bareCurrencyToChips(text.slice(last), `${keyPrefix}-tail`));
  }
  if (chunks.length === 0) return text;
  if (chunks.length === 1) {
    const only = chunks[0];
    if (React.isValidElement(only)) {
      return React.cloneElement(only, { key: `${keyPrefix}-only` });
    }
    return (
      <React.Fragment key={`${keyPrefix}-only`}>{only}</React.Fragment>
    );
  }
  return (
    <React.Fragment key={keyPrefix}>
      {chunks.map((node, i) =>
        React.isValidElement(node) ? (
          node.key != null ? (
            node
          ) : (
            React.cloneElement(node, { key: `${keyPrefix}-n${i}` })
          )
        ) : (
          <React.Fragment key={`${keyPrefix}-t${i}`}>{node}</React.Fragment>
        )
      )}
    </React.Fragment>
  );
}

function bareCurrencyToChips(text: string, keyPrefix: string): React.ReactNode[] {
  if (!text) return [];
  const parts: React.ReactNode[] = [];
  let last = 0;
  let n = 0;
  BARE_CURRENCY.lastIndex = 0;
  for (const match of text.matchAll(BARE_CURRENCY)) {
    const idx = match.index ?? 0;
    if (idx > last) {
      parts.push(
        <React.Fragment key={`${keyPrefix}-s${n}`}>
          {text.slice(last, idx)}
        </React.Fragment>
      );
    }
    pushChip(parts, match[1], `${keyPrefix}-${n}`);
    last = idx + match[0].length;
    n += 1;
  }
  if (last < text.length) {
    parts.push(
      <React.Fragment key={`${keyPrefix}-end`}>
        {text.slice(last)}
      </React.Fragment>
    );
  }
  return parts.length ? parts : [text];
}

/** Walk markdown children and replace currency codes in string leaves. */
export function mapChildrenWithCurrencyChips(
  children: React.ReactNode,
  keyPrefix = "n",
  inheritedContext = ""
): React.ReactNode {
  const list = React.Children.toArray(children);
  let siblingContext = inheritedContext;

  return list.map((child, index) => {
    const itemKey = `${keyPrefix}-${index}`;
    if (typeof child === "string") {
      const rendered = textWithCurrencyChips(child, itemKey, siblingContext);
      siblingContext = `${siblingContext}${child}`;
      if (React.isValidElement(rendered)) {
        return rendered.key != null
          ? rendered
          : React.cloneElement(rendered, { key: itemKey });
      }
      return <React.Fragment key={itemKey}>{rendered}</React.Fragment>;
    }
    if (typeof child === "number") {
      siblingContext = `${siblingContext}${child}`;
      return <React.Fragment key={itemKey}>{child}</React.Fragment>;
    }
    if (!React.isValidElement(child)) {
      return <React.Fragment key={itemKey}>{child}</React.Fragment>;
    }

    const element = child as React.ReactElement<{
      children?: React.ReactNode;
      href?: string;
    }>;
    if (element.type === CurrencyChip) {
      return element.key != null
        ? element
        : React.cloneElement(element, { key: itemKey });
    }

    const href = hrefFromElement(element);
    const branchContext = href ? `${siblingContext} ${href} ` : siblingContext;
    const nested = element.props?.children;
    if (nested == null) {
      siblingContext = `${branchContext}${collectEntityHrefs(element).join(" ")} `;
      return element.key != null
        ? element
        : React.cloneElement(element, { key: itemKey });
    }

    const rendered = React.cloneElement(element, {
      key: element.key ?? itemKey,
      ...element.props,
      children: mapChildrenWithCurrencyChips(
        nested,
        itemKey,
        branchContext
      ),
    });
    // Following siblings (e.g. amount cell in a table row) inherit entity links
    // discovered in this branch.
    siblingContext = `${branchContext}${collectEntityHrefs(element).join(" ")} `;
    return rendered;
  });
}
