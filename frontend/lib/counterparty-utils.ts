import { CounterpartyOut, TransactionOut } from "@/lib/api";
import { resolveApiImageUrlToBase } from "@/lib/api-image-url";
import {
  counterpartyDefaultIconPath,
  counterpartyStaticIconPath,
  counterpartyStaticIconPathById,
} from "@/lib/image-paths";

/** Контрагент общий для всех пользователей (дефолтный). */
export function isDefaultCounterparty(
  counterparty: Pick<CounterpartyOut, "owner_user_id">
): boolean {
  return counterparty.owner_user_id === null;
}

/** INN-like synonym (10/12 digits) — used for legacy static logo files. */
export function counterpartyInnLikeSynonym(
  counterparty: Pick<CounterpartyOut, "synonyms">
): string | null {
  for (const syn of counterparty.synonyms || []) {
    const digits = String(syn || "").replace(/\D/g, "");
    if (digits.length === 10 || digits.length === 12) return digits;
  }
  return null;
}

/**
 * URL-кандидаты для отображения иконки контрагента.
 * API logo/photo → static by id → static by former INN synonym → default.
 */
export function getCounterpartyImageUrlCandidates(
  counterparty: CounterpartyOut,
  apiBase: string
): string[] {
  const candidates: string[] = [];
  const apiUrl =
    counterparty.entity_type === "PERSON"
      ? counterparty.photo_url
      : counterparty.logo_url;
  if (apiUrl?.startsWith("blob:") || apiUrl?.startsWith("data:")) {
    candidates.push(apiUrl);
  } else {
    const resolved = resolveApiImageUrlToBase(apiUrl, apiBase);
    if (resolved) candidates.push(resolved);
  }

  if (counterparty.entity_type === "LEGAL") {
    const byId = counterpartyStaticIconPathById(counterparty.id);
    if (byId) candidates.push(byId);
    const inn = counterpartyInnLikeSynonym(counterparty);
    const byInn = counterpartyStaticIconPath(inn);
    if (byInn) candidates.push(byInn);
  }

  candidates.push(counterpartyDefaultIconPath(counterparty.entity_type));
  return candidates;
}

export function normalizeCounterpartySearch(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("ru");
}

export function buildCounterpartyDisplayName(
  counterparty: CounterpartyOut
): string {
  if (counterparty.entity_type === "PERSON") {
    const parts = [counterparty.last_name, counterparty.first_name].filter(Boolean);
    return parts.length > 0 ? parts.join(" ") : "Частное лицо";
  }
  return counterparty.name || "Организация";
}

export function getCounterpartyTypeLabel(
  counterparty: CounterpartyOut
): string {
  return counterparty.entity_type === "PERSON" ? "Частное лицо" : "Организация";
}

export function buildCounterpartySearchText(
  counterparty: CounterpartyOut
): string {
  const parts: string[] = [buildCounterpartyDisplayName(counterparty)];
  for (const syn of counterparty.synonyms || []) {
    if (syn?.trim()) parts.push(syn.trim());
  }
  if (counterparty.is_bank) parts.push("Банк");
  return parts.join(" ");
}

export function buildCounterpartyTransactionCounts(
  transactions: TransactionOut[]
): Map<number, number> {
  const counts = new Map<number, number>();
  transactions.forEach((tx) => {
    if (tx.counterparty_id) {
      counts.set(
        tx.counterparty_id,
        (counts.get(tx.counterparty_id) ?? 0) + 1
      );
    }
  });
  return counts;
}

export function sortCounterpartiesByTransactionCount(
  counterparties: CounterpartyOut[],
  countById: Map<number, number>
): CounterpartyOut[] {
  return [...counterparties].sort((a, b) => {
    const countA = countById.get(a.id) ?? 0;
    const countB = countById.get(b.id) ?? 0;
    if (countA !== countB) return countB - countA;

    const hasLogoA = Boolean(a.logo_url);
    const hasLogoB = Boolean(b.logo_url);
    if (hasLogoA !== hasLogoB) return hasLogoB ? 1 : -1;

    const nameA = buildCounterpartyDisplayName(a);
    const nameB = buildCounterpartyDisplayName(b);
    return nameA.localeCompare(nameB, "ru", { sensitivity: "base" });
  });
}
