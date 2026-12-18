/** Источник записи: пользователь, Финатик или другой канал. */

export function isFinatikSource(source: string | null | undefined): boolean {
  const value = (source || "").toUpperCase();
  return value === "AI" || value === "AI_MCP_IMPORT";
}

export function isManualTransactionSource(source: string | null | undefined): boolean {
  const value = (source || "").toUpperCase();
  return value === "" || value === "MANUAL";
}

/** Пустой набор показывает все записи. «mine» и «finatik» можно выбрать вместе. */
export function matchesCreatorFilter(
  source: string | null | undefined,
  filter: ReadonlySet<string>,
  options?: { transaction?: boolean }
): boolean {
  if (filter.size === 0) return true;
  const finatik = isFinatikSource(source);
  if (filter.has("finatik") && finatik) return true;
  if (filter.has("mine")) {
    if (options?.transaction) return isManualTransactionSource(source);
    return !finatik;
  }
  return false;
}
