const CURRENCY_CODES =
  "RUB|USD|EUR|JPY|CNY|GBP|CHF|KZT|BYN|AMD|TRY|AED|UAH|PLN|CAD|AUD|SEK|NOK|CZK|HUF|" +
  "THB|HKD|SGD|INR|KRW|MXN|BRL|NZD|ILS|GEL|UZS|AZN|RON|BGN|DKK|IDR|MYR|PHP|VND";

/** Плейсхолдер без буквы перед цифрой — иначе правило «буква+цифра» превращает S0 в «S 0». */
const PH_OPEN = "\u0000%";
const PH_CLOSE = "%\u0000";

/**
 * Пробелы вокруг сумм: не «активы:10», не «:**6», не «00RUB».
 * Markdown-ссылки и код защищены — иначе ломается ?id=1268.
 */
export function ensureAiChatAmountSpacing(content: string): string {
  if (!content) return content;

  const protectedChunks: string[] = [];
  const protect = (full: string) => {
    const idx = protectedChunks.length;
    protectedChunks.push(full);
    return `${PH_OPEN}${idx}${PH_CLOSE}`;
  };

  let text = content.replace(/```[\s\S]*?```/g, protect);
  text = text.replace(/`[^`\n]+`/g, protect);
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, protect);

  text = text.replace(/[：；]/g, (c) => (c === "：" ? ":" : ";"));

  // **Итого:**6 → **Итого:** 6
  text = text.replace(/\*\*(?=[\d+\-−–—↔⇄~])/g, "** ");

  // Итого:6
  text = text.replace(/[:;](?=\*{0,2}\d)/g, "$& ");
  // ≈100 / →100 — но НЕ id=1268
  text = text.replace(/([≈→↔⇄~])(?=\d)/g, "$1 ");
  text = text.replace(/(?<![\p{L}\p{N}_])=(?=\d)/gu, "= ");
  text = text.replace(/([—–])(?=\d)/g, "$1 ");

  // буква/скобка/кавычка + цифра, в том числе после markdown-разметки
  text = text.replace(/(\p{L}|[\)\]»“”"']|\*{1,2}|_{1,2})(?=\d)/gu, "$1 ");
  text = text.replace(/(\d)(?=\*{1,2}|_{1,2})/gu, "$1 ");

  // цифра + буква / валютный код
  text = text.replace(/(\d)(?=\p{L})/gu, "$1 ");
  // буква сразу после суммы с валютой уже закрыта правилом выше; отдельно страхуем «RUBСлово»
  text = text.replace(new RegExp(`\\b(${CURRENCY_CODES})(?=\\p{L})`, "giu"), "$1 ");
  text = text.replace(new RegExp(`(\\d)(?=${CURRENCY_CODES})\\b`, "gi"), "$1 ");

  text = text.replace(/[^\S\n]{2,}/g, " ");

  text = text.replace(/\u0000%(\d+)%\u0000/g, (_, i) => protectedChunks[Number(i)] ?? "");

  // Пробел между концом ссылки и цифрой: ](url)100 → ](url) 100
  text = text.replace(/(\]\([^)]+\))(?=\d)/g, "$1 ");

  return text;
}
