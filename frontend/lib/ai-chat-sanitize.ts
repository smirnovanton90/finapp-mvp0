import { ensureAiChatAmountSpacing } from "@/lib/ai-chat-amount-spacing";

/**
 * Чистит ответ модели перед рендером: id в тексте, склейки со ссылками.
 */

/** Убрать «id 45» / «(id 45)» из подписи markdown-ссылки. */
function cleanLinkLabel(label: string): string {
  return label
    .replace(/\s*[\(\[]\s*id\s*[:#]?\s*\d+\s*[\)\]]/gi, "")
    .replace(/\s*\bid\s*[:#]?\s*\d+\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Санитизация пользовательского текста ответа AI-чата.
 * Код-блоки и уже собранные ссылки защищаются плейсхолдерами.
 */
export function sanitizeAiChatContent(content: string): string {
  if (!content) return content;

  const protectedCode: string[] = [];
  let text = content.replace(/```[\s\S]*?```/g, (full) => {
    const idx = protectedCode.length;
    protectedCode.push(full);
    return `\u0000%C${idx}%\u0000`;
  });
  text = text.replace(/`[^`\n]+`/g, (full) => {
    const idx = protectedCode.length;
    protectedCode.push(full);
    return `\u0000%C${idx}%\u0000`;
  });

  // Транзакции → текст; активы, контрагенты и категории оставляем ссылками (для иконок).
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_full, label: string, href: string) => {
    const clean = cleanLinkLabel(label) || label.trim();
    const path = String(href || "").trim();
    const normalized = path.startsWith("/") ? path : path.replace(/^https?:\/\/[^/]+/, "");
    const isAsset = /\/assets\/\d+/i.test(normalized);
    const isCounterparty = /\/counterparties(\?|$)/i.test(normalized);
    const isCategory = /\/categories(\?|$)/i.test(normalized);
    if (isAsset || isCounterparty || isCategory) {
      return `[${clean}](${normalized.startsWith("/") ? normalized : `/${normalized}`})`;
    }
    if (/\/transactions(\/|\?|$)/i.test(normalized)) {
      return clean;
    }
    return `[${clean}](${path})`;
  });

  // [[название|/categories?id=1]] → markdown-ссылка; иначе просто текст.
  text = text.replace(/\[\[([^\]|]+?)(?:\|([^\]]+))?\]\]/g, (_full, label: string, href?: string) => {
    const clean = cleanLinkLabel(String(label)) || String(label).trim();
    const path = String(href || "").trim();
    if (
      /\/assets\/\d+/i.test(path) ||
      /\/counterparties(\?|$)/i.test(path) ||
      /\/categories(\?|$)/i.test(path)
    ) {
      return `[${clean}](${path.startsWith("/") ? path : `/${path}`})`;
    }
    return clean;
  });

  // Проза: (id 45), [id 45], id: 45, id 45 — но не трогаем ?id= в URL (ссылки уже целые).
  text = text.replace(/\s*[\(\[]\s*id\s*[:#]?\s*\d+\s*[\)\]]/gi, "");
  text = text.replace(/(^|[^/?&=\w])id\s*[:#]?\s*\d+\b/gi, "$1");

  text = text.replace(/\u0000%C(\d+)%\u0000/g, (_, i) => protectedCode[Number(i)] ?? "");
  return ensureAiChatAmountSpacing(text);
}
