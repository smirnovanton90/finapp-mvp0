import type { AiChatEntityCatalog } from "@/components/ai-chat-entity-icon";
import { buildCounterpartyDisplayName } from "@/lib/counterparty-utils";

type LinkCandidate = {
  name: string;
  hrefs: string[];
};

/** е/ё взаимозаменяемы в паттерне имени. */
function escapeRegExpFoldYe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[её]/gi, "[её]");
}

function foldKey(value: string): string {
  return value.toLocaleLowerCase("ru").replace(/ё/g, "е");
}

const TYPE_WORD_RE =
  /(вклад|сч[её]т|накопительн|карт|кошел|кредитн|кредит\b|займ|ипотек|актив|обязательств)/i;

function nameHasTypeWord(name: string): boolean {
  return TYPE_WORD_RE.test(name);
}

/**
 * Одно слово имени: бренды как есть, русские — со склоняемым хвостом.
 * Так «Кредитная карта ТБанк» ловит «Кредитной карты ТБанк».
 */
function wordFlexPattern(word: string): string {
  if (/[A-Za-z0-9]/.test(word) || word.includes("-")) {
    return escapeRegExpFoldYe(word).replace(/\\-/g, "[-\\u2011\\s]?");
  }
  if (word.length <= 4) return escapeRegExpFoldYe(word);
  const cut = word.length >= 7 ? 3 : word.length >= 5 ? 2 : 1;
  const stem = word.slice(0, Math.max(3, word.length - cut));
  return `${escapeRegExpFoldYe(stem)}[\\p{L}]{0,6}`;
}

/**
 * Цельное упоминание имени (границы начала/конца матча = границы ссылки).
 * Опциональные «ёлочки» вокруг; без жадного префикса «карты»+бренд.
 */
function entityMentionPattern(name: string): RegExp {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const body = parts.map(wordFlexPattern).join("\\s+");
  // Полная фраза целиком; кавычки могут быть снаружи или отсутствовать.
  const pattern = `[«\"„“]?${body}[»\"”]?`;
  return new RegExp(`(?<![\\p{L}\\p{N}_*])${pattern}(?![\\p{L}\\p{N}_*])`, "giu");
}

function collectCandidates(catalog: AiChatEntityCatalog): LinkCandidate[] {
  const buckets = new Map<string, { name: string; hrefs: string[] }>();

  const add = (name: string | null | undefined, href: string) => {
    const trimmed = name?.trim();
    if (!trimmed || trimmed.length < 3) return;
    const key = foldKey(trimmed);
    const entry = buckets.get(key) ?? { name: trimmed, hrefs: [] };
    if (!entry.hrefs.includes(href)) entry.hrefs.push(href);
    buckets.set(key, entry);
  };

  /** Короткие имена без типа — отдельные полные формы «Вклад X», чтобы не клеить «карты»+бренд. */
  const addTypedAliases = (name: string, href: string) => {
    if (nameHasTypeWord(name)) return;
    if (/[A-Za-z0-9]/.test(name)) return; // бренды вроде ТБанк — только точное/гибкое имя
    const aliases = ["Вклад", "Счёт", "Счет", "Карта", "Кошелёк", "Кошелек"];
    for (const p of aliases) {
      add(`${p} ${name}`, href);
      add(`${p} «${name}»`, href);
      add(`${p} "${name}"`, href);
    }
  };

  for (const [id, path] of catalog.categoryLookup.idToPath.entries()) {
    const leaf = path[path.length - 1];
    add(leaf, `/categories?id=${id}`);
    if (path.length > 1) {
      add(path.join(" / "), `/categories?id=${id}`);
    }
  }

  for (const [id, item] of catalog.itemsById.entries()) {
    const href = `/assets/${id}`;
    add(item.name, href);
    addTypedAliases(item.name ?? "", href);
    if (item.name?.includes("·")) {
      const left = item.name.split("·")[0]?.trim();
      if (left) {
        add(left, href);
        addTypedAliases(left, href);
      }
    }
    for (const syn of item.synonyms ?? []) {
      add(syn, href);
      addTypedAliases(syn, href);
    }
  }

  for (const [id, counterparty] of catalog.counterpartiesById.entries()) {
    const href = `/counterparties?id=${id}`;
    add(buildCounterpartyDisplayName(counterparty), href);
    if (counterparty.name) add(counterparty.name, href);
    if (counterparty.full_name) add(counterparty.full_name, href);
    if (counterparty.entity_type === "PERSON") {
      const person = [counterparty.last_name, counterparty.first_name]
        .filter(Boolean)
        .join(" ")
        .trim();
      add(person, href);
    }
  }

  const list = Array.from(buckets.values());
  // Длинные имена первыми — полное «Кредитная карта ТБанк» раньше короткого «ТБанк».
  list.sort((a, b) => b.name.length - a.name.length || a.name.localeCompare(b.name, "ru"));
  return list.map((c) => ({ name: c.name, hrefs: c.hrefs }));
}

function lookupHrefByLabel(
  label: string,
  candidates: LinkCandidate[]
): string | null {
  const folded = foldKey(label.replace(/[«»„“”"]/g, "").trim());
  if (!folded) return null;
  for (const c of candidates) {
    if (foldKey(c.name) === folded) return c.hrefs[0] ?? null;
  }
  // Гибкое: все слова стем-имени входят в label
  for (const c of candidates) {
    const re = entityMentionPattern(c.name);
    re.lastIndex = 0;
    const m = re.exec(label);
    if (m && m[0] && foldKey(m[0]).length >= Math.min(folded.length, foldKey(c.name).length) * 0.7) {
      return c.hrefs[0] ?? null;
    }
  }
  return null;
}

/**
 * Оборачивает упоминания активов/пассивов, контрагентов и категорий в markdown-ссылки,
 * чтобы UI показал иконку перед названием (без «чипа»).
 */
export function enrichAiChatContentWithEntityLinks(
  content: string,
  catalog: AiChatEntityCatalog | null | undefined
): string {
  if (!content || !catalog) return content;

  const protectedLinks: string[] = [];
  let working = content.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (full) => {
    const idx = protectedLinks.length;
    protectedLinks.push(full);
    return `\u0000%L${idx}%\u0000`;
  });

  const protectedCode: string[] = [];
  working = working.replace(/```[\s\S]*?```/g, (full) => {
    const idx = protectedCode.length;
    protectedCode.push(full);
    return `\u0000%C${idx}%\u0000`;
  });
  working = working.replace(/`[^`\n]+`/g, (full) => {
    const idx = protectedCode.length;
    protectedCode.push(full);
    return `\u0000%C${idx}%\u0000`;
  });

  const candidates = collectCandidates(catalog);

  // Явные границы [[…]] / [[…|href]] — цельный чип по помеченному фрагменту.
  working = working.replace(
    /\[\[([^\]|]+?)(?:\|([^\]]+))?\]\]/g,
    (_full, rawLabel: string, rawHref?: string) => {
      const label = String(rawLabel).trim();
      const href =
        (rawHref ? String(rawHref).trim() : "") ||
        lookupHrefByLabel(label, candidates) ||
        "";
      if (!label) return _full;
      if (!href) {
        // Не смогли сопоставить — оставляем текст без скобок, без битой ссылки.
        return label;
      }
      const link = `[${label}](${href})`;
      const idx = protectedLinks.length;
      protectedLinks.push(link);
      return `\u0000%L${idx}%\u0000`;
    }
  );

  for (const candidate of candidates) {
    let occurrence = 0;
    const re = entityMentionPattern(candidate.name);
    working = working.replace(re, (match) => {
      const href = candidate.hrefs[occurrence % candidate.hrefs.length];
      occurrence += 1;
      const link = `[${match}](${href})`;
      const idx = protectedLinks.length;
      protectedLinks.push(link);
      return `\u0000%L${idx}%\u0000`;
    });
  }

  working = working.replace(/\u0000%C(\d+)%\u0000/g, (_, i) => protectedCode[Number(i)] ?? "");
  working = working.replace(/\u0000%L(\d+)%\u0000/g, (_, i) => protectedLinks[Number(i)] ?? "");
  return working;
}
