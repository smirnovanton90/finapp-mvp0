/**
 * Экспорт пользовательских данных в CSV и импорт из ранее экспортированного файла.
 * Секции: контрагенты (добавленные пользователем), категории (добавленные пользователем),
 * активы/обязательства, планы, транзакции, бюджеты.
 */

import {
  fetchUserMe,
  fetchItems,
  fetchCounterparties,
  fetchCategories,
  fetchTransactionsPage,
  fetchPlans,
  fetchBudgets,
  fetchBalanceCheckpointsForItems,
  fetchItemMarketValues,
  fetchNotificationSettings,
  fetchPlanSnapshots,
  fetchPlanSnapshot,
  setAccountingStartDate,
  updateUserProfile,
  updateNotificationSettings,
  updateCounterpartySynonyms,
  createCounterparty,
  updateCounterpartyDeletedAt,
  createCategory,
  updateCategoryVisibility,
  updateCategoryIcon,
  updateCategoryArchivedAt,
  createItem,
  updateItemClosedAt,
  updateItemArchivedAt,
  createPlan,
  updatePlanClosedAt,
  createTransaction,
  deleteTransaction,
  createBudget,
  updateBudgetDeletedAt,
  updateBudgetReminders,
  createBalanceCheckpoint,
  createItemMarketValue,
  importPlanSnapshots,
  invalidateReferenceCache,
  type ItemOut,
  type CounterpartyOut,
  type CategoryNode,
  type TransactionOut,
  type PlanOut,
  type BudgetOut,
  type CounterpartyCreate,
  type CategoryCreate,
  type ItemCreate,
  type TransactionCreate,
  type BudgetCreate,
  type CategoryScope,
  type TransactionDirection,
  type TransactionType,
  type TransactionStatus,
  type ItemKind,
  type CardKind,
  type BudgetPeriod,
  type NotificationSettingsUpdate,
  type PlanSnapshotListItem,
  type PlanSnapshotImportItem,
  type UserProfileUpdate,
} from "@/lib/api";

const SECTION_ACCOUNTING_START_DATE = "[ACCOUNTING_START_DATE]";
const SECTION_PROFILE = "[PROFILE_SETTINGS]";
const SECTION_COUNTERPARTIES = "[COUNTERPARTIES]";
const SECTION_CATEGORIES = "[CATEGORIES]";
const SECTION_ITEMS = "[ITEMS]";
const SECTION_ITEM_MARKET_VALUES = "[ITEM_MARKET_VALUES]";
const SECTION_PLANS = "[PLANS]";
/** Старый заголовок секции планов в ранее выгруженных файлах. */
const SECTION_TRANSACTION_CHAINS = "[TRANSACTION_CHAINS]";
const SECTION_TRANSACTIONS = "[TRANSACTIONS]";
const SECTION_BUDGETS = "[BUDGETS]";
/** Старый заголовок секции бюджетов в ранее выгруженных файлах. */
const SECTION_GOALS = "[GOALS]";
const SECTION_BALANCE_CHECKPOINTS = "[BALANCE_CHECKPOINTS]";
const SECTION_PLAN_SNAPSHOTS = "[PLAN_SNAPSHOTS]";

const UTF8_BOM = "\uFEFF";

function csvEscape(val: string): string {
  const s = String(val ?? "");
  if (s.includes(",") || s.includes("\n") || s.includes('"')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function csvRow(arr: (string | number | boolean | null | undefined)[]): string {
  return arr.map((v) => csvEscape(v == null ? "" : String(v))).join(",");
}

/** Собрать все категории (дерево) в плоский список; только с owner_user_id. */
function flattenUserCategories(nodes: CategoryNode[]): CategoryNode[] {
  const out: CategoryNode[] = [];
  function walk(list: CategoryNode[]) {
    for (const n of list) {
      if (n.owner_user_id != null) {
        out.push({ ...n, children: undefined });
      }
      if (n.children?.length) walk(n.children);
    }
  }
  walk(nodes);
  return out;
}

/** Собрать все категории дерева в плоский список (и пользовательские, и системные). */
function flattenAllCategories(nodes: CategoryNode[]): CategoryNode[] {
  const out: CategoryNode[] = [];
  function walk(list: CategoryNode[]) {
    for (const n of list) {
      out.push({ ...n, children: undefined });
      if (n.children?.length) walk(n.children);
    }
  }
  walk(nodes);
  return out;
}

/** Собрать id категорий, на которые ссылаются транзакции и бюджеты, плюс все их предки. */
function getCategoryIdsToExport(
  allCategoriesFlat: CategoryNode[],
  transactions: { category_id?: number | null }[],
  _plans: unknown[],
  goals: { category_id: number }[]
): Set<number> {
  const byId = new Map(allCategoriesFlat.map((c) => [c.id, c]));
  const referenced = new Set<number>();
  for (const t of transactions) {
    if (t.category_id != null) referenced.add(t.category_id);
  }
  for (const g of goals) {
    referenced.add(g.category_id);
  }
  const toExport = new Set<number>(referenced);
  for (const id of referenced) {
    let c = byId.get(id);
    while (c?.parent_id != null) {
      toExport.add(c.parent_id);
      c = byId.get(c.parent_id);
    }
  }
  return toExport;
}

/** Сортировка категорий: сначала корневые, потом по parent_id. */
function sortCategoriesForImport(cats: CategoryNode[]): CategoryNode[] {
  const byId = new Map(cats.map((c) => [c.id, c]));
  const roots = cats.filter((c) => c.parent_id == null);
  const result: CategoryNode[] = [];
  function add(n: CategoryNode) {
    result.push(n);
    cats.filter((c) => c.parent_id === n.id).forEach(add);
  }
  roots.forEach(add);
  cats.filter((c) => c.parent_id != null && !result.includes(c)).forEach(add);
  return result;
}

/** Строит полный путь категории от корня: "Уровень1 > Уровень2 > Уровень3". */
function buildCategoryFullPathMap(
  sortedCats: { id: number; name: string; parent_id?: number | null }[]
): Map<number, string> {
  const byId = new Map(sortedCats.map((c) => [c.id, c]));
  const pathById = new Map<number, string>();
  for (const c of sortedCats) {
    const path: string[] = [c.name.trim()];
    let p: number | null | undefined = c.parent_id;
    while (p != null) {
      const parent = byId.get(p);
      if (!parent) break;
      path.unshift(parent.name.trim());
      p = parent.parent_id;
    }
    pathById.set(c.id, path.join(" > "));
  }
  return pathById;
}

/** Плоский список категорий для поиска по имени и parent_id. */
function flattenCategoriesForLookup(nodes: CategoryNode[]): { id: number; name: string; parent_id: number | null }[] {
  const out: { id: number; name: string; parent_id: number | null }[] = [];
  function walk(list: CategoryNode[]) {
    for (const n of list) {
      out.push({ id: n.id, name: n.name, parent_id: n.parent_id ?? null });
      if (n.children?.length) walk(n.children);
    }
  }
  walk(nodes);
  return out;
}

type CategoryFlatWithPath = {
  id: number;
  name: string;
  parent_id: number | null;
  full_path: string;
  owner_user_id: number | null;
  enabled: boolean;
  icon_override: string | null;
};

/** Плоский список категорий с полным путём "Уровень1 > Уровень2 > Уровень3" для поиска по полному совпадению. */
function flattenCategoriesWithFullPath(nodes: CategoryNode[], parentPath: string[] = []): CategoryFlatWithPath[] {
  const out: CategoryFlatWithPath[] = [];
  function walk(list: CategoryNode[], path: string[]) {
    for (const n of list) {
      const fullPath = [...path, n.name.trim()].join(" > ");
      out.push({
        id: n.id,
        name: n.name,
        parent_id: n.parent_id ?? null,
        full_path: fullPath,
        owner_user_id: n.owner_user_id ?? null,
        enabled: n.enabled !== false,
        icon_override: n.icon_override ?? null,
      });
      if (n.children?.length) walk(n.children, [...path, n.name.trim()]);
    }
  }
  walk(nodes, parentPath);
  return out;
}

/** Полный путь категории из строки CSV: из колонки full_path или по цепочке parent_id. */
function getCategoryFullPathFromRow(
  catRows: Array<Record<string, string>>,
  row: Record<string, string>
): string {
  const fromCol = str(row.full_path).trim();
  if (fromCol) return fromCol;
  const byId = new Map<number, Record<string, string>>();
  for (const r of catRows) {
    const id = num(r.id);
    if (id != null) byId.set(id, r);
  }
  const path: string[] = [str(row.name).trim() || "Категория"];
  let p: number | null = num(row.parent_id);
  while (p != null) {
    const parent = byId.get(p);
    if (!parent) break;
    path.unshift(str(parent.name).trim() || "Категория");
    p = num(parent.parent_id);
  }
  return path.join(" > ");
}

/** Ищет существующую категорию по полному пути (все уровни, точное совпадение). */
function findExistingCategoryByFullPath(
  flat: CategoryFlatWithPath[],
  fullPath: string
): CategoryFlatWithPath | null {
  const norm = fullPath.trim();
  return flat.find((c) => c.full_path === norm) ?? null;
}

/** Ищет среди существующих категорий одну с тем же именем и тем же parent_id (как на бэкенде). */
function findExistingCategory(
  flat: { id: number; name: string; parent_id: number | null }[],
  name: string,
  parentId: number | null
): { id: number; name: string; parent_id: number | null } | null {
  const nameNorm = name.trim();
  return (
    flat.find(
      (c) => c.name === nameNorm && (c.parent_id === parentId || (c.parent_id == null && parentId == null))
    ) ?? null
  );
}

/** Ключ актива для поиска дубликата: kind + type_code + name + currency + counterparty (для банковских типов). */
function itemMatchKey(
  kind: string,
  typeCode: string,
  name: string,
  currencyCode: string,
  counterpartyId: number | null
): string {
  return `${kind}|${typeCode}|${name.trim()}|${currencyCode}|${counterpartyId ?? ""}`;
}

/** Ищет среди существующих активов/обязательств один с теми же kind, type_code, name, currency_code и counterparty_id. */
function findExistingItem(
  flat: { id: number; kind: string; type_code: string; name: string; currency_code: string; counterparty_id: number | null }[],
  kind: string,
  typeCode: string,
  name: string,
  currencyCode: string,
  counterpartyId: number | null
): { id: number } | null {
  const key = itemMatchKey(kind, typeCode, name, currencyCode, counterpartyId);
  return (
    flat.find(
      (i) =>
        itemMatchKey(i.kind, i.type_code, i.name, i.currency_code, i.counterparty_id) === key
    ) ?? null
  );
}

const PROFILE_NOTIFICATION_PREFIX = "notifications.";
const PROFILE_NOTIFICATION_BOOL_KEYS = new Set([
  "actualization_reminders_enabled",
  "planned_payment_reminders_enabled",
  "budget_reminders_enabled",
  "upcoming_payment_reminders_enabled",
  "deposit_reminders_enabled",
  "period_summary_reminders_enabled",
]);
const PROFILE_NOTIFICATION_NUMBER_KEYS = new Set([
  "actualization_reminder_hour",
  "planned_payment_reminder_hour",
  "upcoming_payment_reminder_hour",
  "upcoming_payment_horizon_days",
  "budget_reminder_hour",
  "deposit_reminder_hour",
  "deposit_reminder_advance_days",
  "period_summary_hour",
  "period_summary_weekday",
]);

function parseEntitySource(
  raw: string
): "MANUAL" | "AI" | "IMPORTED" | undefined {
  const value = str(raw).trim().toUpperCase();
  if (value === "MANUAL" || value === "AI" || value === "IMPORTED") return value;
  return undefined;
}

function parseTransactionSource(
  raw: string
): NonNullable<TransactionCreate["source"]> | undefined {
  const value = str(raw).trim().toUpperCase();
  if (
    value === "AUTO_ITEM_OPENING" ||
    value === "AUTO_ITEM_CLOSING" ||
    value === "AUTO_ITEM_COMMISSION" ||
    value === "MANUAL" ||
    value === "TBANK_IMPORT" ||
    value === "AI_MCP_IMPORT"
  ) {
    return value;
  }
  return undefined;
}

function parseJsonArray<T>(raw: string): T[] | null {
  const text = raw.trim();
  if (!text) return null;
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? (parsed as T[]) : null;
  } catch {
    return null;
  }
}

function parseDecimalRuToCents(raw: string): number | null {
  const cleaned = raw.replace(/\s+/g, "").replace(",", ".");
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

function parseOpeningCommentNumbers(comment: string): { priceCents?: number; accintCents?: number } {
  const out: { priceCents?: number; accintCents?: number } = {};
  const priceMatch = comment.match(/по\s+цене\s+([\d\s]+(?:[.,]\d+)?)/i);
  if (priceMatch) {
    const cents = parseDecimalRuToCents(priceMatch[1]);
    if (cents != null) out.priceCents = cents;
  }
  const accintMatch = comment.match(/НКД\s*[-–—]?\s*([\d\s]+(?:[.,]\d+)?)/i);
  if (accintMatch) {
    const cents = parseDecimalRuToCents(accintMatch[1]);
    if (cents != null) out.accintCents = cents;
  }
  return out;
}

function getOpeningTxQuantity(
  itemId: number,
  openingTx: TransactionOut,
  typeCode: string
): number {
  const isPrimary = openingTx.primary_item_id === itemId;
  if (typeCode === "crypto") {
    const value = isPrimary
      ? openingTx.primary_quantity_units
      : openingTx.counterparty_quantity_units;
    return Number(value || 0);
  }
  const value = isPrimary
    ? openingTx.primary_quantity_lots
    : openingTx.counterparty_quantity_lots;
  return Number(value || 0);
}

function computeOpeningFieldsForExport(
  item: ItemOut,
  transactions: TransactionOut[]
): {
  openingDeals: string;
  openingPriceCents: string;
  openingAccintMinor: string;
} {
  const deals = Array.isArray(item.opening_deals) ? item.opening_deals : [];
  const openingTx =
    transactions.find(
      (t) =>
        t.related_item_id === item.id &&
        (t.source === "AUTO_ITEM_OPENING" || (t.comment ?? "").trim().startsWith("Открытие: "))
    ) ?? null;
  const lotSize = item.lot_size ?? 1;
  const dealsTotal = deals.reduce(
    (sum, d) => sum + (Number(d.quantity_lots) || 0) * (Number(d.price_cents) || 0) * lotSize,
    0
  );
  const typeCode = (item.type_code || "").toLowerCase();
  let openingPriceCents: number | null = null;
  let openingAccintMinor: number | null = null;

  if (typeCode === "bonds") {
    openingAccintMinor = 0;
    if (openingTx) {
      const parsed = parseOpeningCommentNumbers((openingTx.comment ?? "").trim());
      if (parsed.accintCents != null) {
        openingAccintMinor = parsed.accintCents;
      } else if (deals.length > 0) {
        openingAccintMinor = Math.max(0, Number(openingTx.amount || 0) - dealsTotal);
      }
      if (parsed.priceCents != null) openingPriceCents = parsed.priceCents;
    }
  }
  if (openingPriceCents == null && openingTx) {
    const openingQty = getOpeningTxQuantity(item.id, openingTx, typeCode);
    if (typeCode === "crypto") {
      const units = openingQty || Number(item.quantity_units || 0);
      if (units > 0) openingPriceCents = Math.round(Number(openingTx.amount || 0) / units);
    } else if (deals.length === 0) {
      const lots = openingQty || Number(item.position_lots || 0);
      const units = lots * lotSize;
      if (units > 0) {
        const comments = parseOpeningCommentNumbers((openingTx.comment ?? "").trim());
        if (comments.priceCents != null) {
          openingPriceCents = comments.priceCents;
        } else {
          const total = Math.max(0, Number(openingTx.amount || 0) - (openingAccintMinor ?? 0));
          openingPriceCents = Math.round(total / units);
        }
      }
    }
  }
  return {
    openingDeals: deals.length > 0 ? JSON.stringify(deals) : "",
    openingPriceCents:
      openingPriceCents != null && Number.isFinite(openingPriceCents)
        ? String(Math.max(0, Math.round(openingPriceCents)))
        : "",
    openingAccintMinor:
      openingAccintMinor != null && Number.isFinite(openingAccintMinor)
        ? String(Math.max(0, Math.round(openingAccintMinor)))
        : "",
  };
}

/** Изменение количества лотов/единиц MOEX/crypto-актива фактическими импортируемыми операциями. */
function computePositionDeltaForItem(
  oldItemId: number,
  rows: Array<Record<string, string>>
): { lots: number; units: number } {
  let lots = 0;
  let units = 0;
  for (const row of rows) {
    if (num(row.id) == null) continue;
    if (str(row.deleted_at).trim()) continue;
    if (str(row.balance_applied).trim().toLowerCase() === "false") continue;
    if ((str(row.transaction_type) || "ACTUAL").toUpperCase() !== "ACTUAL") continue;
    if (str(row.is_split_parent).toLowerCase() === "true") continue;
    const direction = (str(row.direction) || "").toUpperCase();
    const primaryId = num(row.primary_item_id);
    const counterpartyId = num(row.counterparty_item_id);
    const relatedId = num(row.related_item_id);
    if (direction === "TRANSFER") {
      if (primaryId === oldItemId) {
        lots -= num(row.primary_quantity_lots) ?? 0;
        units -= num(row.primary_quantity_units) ?? 0;
      }
      if (counterpartyId === oldItemId) {
        lots += num(row.counterparty_quantity_lots) ?? 0;
        units += num(row.counterparty_quantity_units) ?? 0;
      }
    } else if (direction === "INCOME" || direction === "EXPENSE") {
      const sign = direction === "INCOME" ? 1 : -1;
      if (primaryId === oldItemId) {
        lots += sign * (num(row.primary_quantity_lots) ?? 0);
        units += sign * (num(row.primary_quantity_units) ?? 0);
      }
      if (relatedId === oldItemId && primaryId !== oldItemId) {
        lots += (direction === "EXPENSE" ? 1 : -1) * (num(row.primary_quantity_lots) ?? 0);
        units += (direction === "EXPENSE" ? 1 : -1) * (num(row.primary_quantity_units) ?? 0);
      }
    }
  }
  return { lots, units };
}

/** Порядок направления для сортировки при восстановлении из резервной копии: сначала доходы, потом переводы, затем расходы — чтобы не получать отрицательное сальдо в течение дня. */
const TRANSACTION_DIRECTION_ORDER: Record<string, number> = {
  INCOME: 0,
  TRANSFER: 1,
  EXPENSE: 2,
};

/** Для перевода возвращает (receiver_old_id, sender_old_id): кто получает, кто отправляет. По правилам бэкенда: ASSET теряет, LIABILITY получает. */
function getTransferReceiverSender(
  row: Record<string, string>,
  itemRows: Array<Record<string, string>>
): { receiverOldId: number; senderOldId: number } | null {
  const primaryId = num(row.primary_item_id);
  const counterpartyId = num(row.counterparty_item_id);
  if (primaryId == null || counterpartyId == null) return null;
  const primaryRow = itemRows.find((r) => num(r.id) === primaryId);
  const kind = primaryRow ? str(primaryRow.kind).toUpperCase() : "ASSET";
  const isPrimaryReceiver = kind === "LIABILITY";
  return {
    receiverOldId: isPrimaryReceiver ? primaryId : counterpartyId,
    senderOldId: isPrimaryReceiver ? counterpartyId : primaryId,
  };
}

/** Транзакции, которые бэкенд пересоздаёт сам при создании актива (открытие/план закрытия вклада). */
function isAutoRecreatedTransaction(row: Record<string, string>): boolean {
  const comment = str(row.comment).trim();
  const source = str(row.source).trim().toUpperCase();
  const txType = str(row.transaction_type).trim().toUpperCase();
  const hasSourceColumn = source !== "";
  if (source === "AUTO_ITEM_OPENING") return true;
  if (!hasSourceColumn) {
    if (comment.startsWith("Открытие: ")) return true;
    if (/^Покупка\s+\d+\s+облигаций/.test(comment) && num(row.related_item_id) != null) return true;
  }
  if (
    txType === "PLANNED" &&
    (source === "AUTO_ITEM_CLOSING" ||
      (!hasSourceColumn && comment.startsWith("Закрытие: ")))
  ) {
    return true;
  }
  return false;
}

/** Сортирует транзакции для импорта: по дню по возрастанию, внутри дня — доходы → переводы → расходы; внутри переводов — сначала переводы НА счёт, потом СО счёта; родительские транзакции (split parent) всегда перед дочерними. */
function sortTransactionsForImport(
  rows: Array<Record<string, string>>,
  itemRows?: Array<Record<string, string>>
): Array<Record<string, string>> {
  const baseSorted = [...rows].sort((a, b) => {
    const rawA = str(a.transaction_date).trim();
    const rawB = str(b.transaction_date).trim();
    const dateOnlyA = rawA.slice(0, 10);
    const dateOnlyB = rawB.slice(0, 10);
    if (dateOnlyA !== dateOnlyB) return dateOnlyA.localeCompare(dateOnlyB);
    const dirA = TRANSACTION_DIRECTION_ORDER[str(a.direction)] ?? 2;
    const dirB = TRANSACTION_DIRECTION_ORDER[str(b.direction)] ?? 2;
    if (dirA !== dirB) return dirA - dirB;
    if (str(a.direction) === "TRANSFER" && str(b.direction) === "TRANSFER" && itemRows?.length) {
      const rsA = getTransferReceiverSender(a, itemRows);
      const rsB = getTransferReceiverSender(b, itemRows);
      if (rsA && rsB) {
        if (rsA.receiverOldId !== rsB.receiverOldId) return rsA.receiverOldId - rsB.receiverOldId;
        if (rsA.senderOldId !== rsB.senderOldId) return rsA.senderOldId - rsB.senderOldId;
      }
    }
    return rawA.slice(0, 19).localeCompare(rawB.slice(0, 19));
  });
  // Топологическая стабилизация: дочерние части сплита всегда после родителя,
  // даже если у них отличается время/направление.
  const ids = new Set<number>();
  for (const r of baseSorted) {
    const id = num(r.id);
    if (id != null) ids.add(id);
  }
  const emitted = new Set<number>();
  const pooled = [...baseSorted];
  const ordered: Array<Record<string, string>> = [];
  while (pooled.length > 0) {
    let pickIdx = pooled.findIndex((r) => {
      const parentId = num(r.parent_transaction_id);
      if (parentId == null) return true;
      if (!ids.has(parentId)) return true;
      return emitted.has(parentId);
    });
    if (pickIdx < 0) pickIdx = 0;
    const [row] = pooled.splice(pickIdx, 1);
    ordered.push(row);
    const id = num(row.id);
    if (id != null) emitted.add(id);
  }
  return ordered;
}

/** Загрузить все транзакции постранично. */
export async function fetchAllTransactions(): Promise<TransactionOut[]> {
  const all: TransactionOut[] = [];
  let cursor: string | null = null;
  const limit = 200;
  for (;;) {
    const page = await fetchTransactionsPage({
      limit,
      cursor,
      include_deleted: true,
    });
    all.push(...page.items);
    if (!page.has_more || !page.next_cursor) break;
    cursor = page.next_cursor;
  }
  return all;
}

export type ExportDataResult = {
  csv: string;
  filename: string;
};

/** Собрать все данные и вернуть CSV-строку для скачивания. */
export async function buildExportCsv(): Promise<ExportDataResult> {
  const [
    me,
    items,
    counterparties,
    categoriesTree,
    transactions,
    plans,
    goals,
    checkpointsWithItems,
    notifications,
  ] = await Promise.all([
    fetchUserMe(),
    fetchItems({ includeArchived: true, includeClosed: true, fresh: true }),
    fetchCounterparties({ include_deleted: true, fresh: true }),
    fetchCategories({ includeArchived: true, fresh: true }),
    fetchAllTransactions(),
    fetchPlans({ includeClosed: true }),
    fetchBudgets({ include_deleted: true }),
    fetchBalanceCheckpointsForItems(undefined, {
      includeClosed: true,
      includeArchived: true,
    }),
    fetchNotificationSettings(),
  ]);

  // Срезы плана: все активные (включая автоматические), без создания новых baseline.
  const snapshotList: PlanSnapshotListItem[] = [];
  for (;;) {
    const batch = await fetchPlanSnapshots({
      ensure_baselines: false,
      limit: 500,
      offset: snapshotList.length,
    });
    snapshotList.push(...batch);
    if (batch.length < 500) break;
  }
  const snapshots = await Promise.all(
    snapshotList.map((s) => fetchPlanSnapshot(s.id))
  );

  const counterpartyIdsReferenced = new Set<number>();
  for (const i of items) {
    if (i.counterparty_id != null) counterpartyIdsReferenced.add(i.counterparty_id);
  }
  for (const t of transactions) {
    if (t.counterparty_id != null) counterpartyIdsReferenced.add(t.counterparty_id);
  }
  const counterpartiesToExport = counterparties.filter(
    (c) =>
      c.owner_user_id != null ||
      counterpartyIdsReferenced.has(c.id) ||
      (c.owner_user_id == null && Boolean(c.has_user_synonyms_override)) ||
      ((c.user_synonyms ?? []).length > 0)
  );
  const allCategoriesFlat = flattenAllCategories(categoriesTree);
  const categoryIdsToExport = getCategoryIdsToExport(
    allCategoriesFlat,
    transactions,
    plans,
    goals
  );
  const categoryById = new Map(allCategoriesFlat.map((c) => [c.id, c]));
  const categoryExportIds = new Set<number>();
  for (const c of allCategoriesFlat) {
    const selected =
      c.owner_user_id != null ||
      categoryIdsToExport.has(c.id) ||
      c.enabled === false ||
      (c.icon_override != null && c.icon_override !== "");
    if (!selected) continue;
    let cur: CategoryNode | undefined = c;
    while (cur) {
      if (categoryExportIds.has(cur.id)) break;
      categoryExportIds.add(cur.id);
      cur = cur.parent_id != null ? categoryById.get(cur.parent_id) : undefined;
    }
  }
  const categoriesToExport = allCategoriesFlat.filter((c) =>
    categoryExportIds.has(c.id)
  );
  const sortedCategories = sortCategoriesForImport(categoriesToExport);
  const categoryFullPathById = buildCategoryFullPathMap(sortedCategories);

  const marketValuesArrays = await Promise.all(
    items.map((i) => fetchItemMarketValues(i.id))
  );
  const marketValues: { item_id: number; value_date: string; value_rub: number; value_currency_cents?: number | null }[] = [];
  marketValuesArrays.forEach((list, idx) => {
    for (const mv of list) {
      marketValues.push({
        item_id: items[idx].id,
        value_date: typeof mv.value_date === "string" ? mv.value_date.slice(0, 10) : mv.value_date,
        value_rub: mv.value_rub,
        value_currency_cents: mv.value_currency_cents ?? undefined,
      });
    }
  });

  const lines: string[] = [];
  lines.push(UTF8_BOM);

  // Настройки профиля (включая базовую валюту и уведомления)
  const profileRows: Array<[string, string]> = [];
  const addProfile = (key: string, value: unknown) => {
    if (value == null) return;
    if (typeof value === "boolean") {
      profileRows.push([key, value ? "true" : "false"]);
      return;
    }
    const text = String(value);
    if (text === "") return;
    profileRows.push([key, text]);
  };
  profileRows.push(["first_name", me.first_name ?? ""]);
  profileRows.push(["birth_date", me.birth_date ?? ""]);
  profileRows.push(["timezone", me.timezone ?? ""]);
  profileRows.push(["timezone_auto", me.timezone_auto === false ? "false" : me.timezone_auto === true ? "true" : ""]);
  profileRows.push(["timezone_detected", me.timezone_detected ?? ""]);
  profileRows.push(["base_currency", me.base_currency || "RUB"]);
  if (notifications) {
    for (const [key, value] of Object.entries(notifications)) {
      if (key === "push_subscribed" || key === "vapid_configured") continue;
      if (value == null || typeof value === "object") continue;
      addProfile(`${PROFILE_NOTIFICATION_PREFIX}${key}`, value);
    }
  }
  lines.push(SECTION_PROFILE);
  lines.push(csvRow(["key", "value"]));
  for (const [key, value] of profileRows) {
    lines.push(csvRow([key, value]));
  }
  lines.push("");

  // Дата начала учёта (восстанавливается при импорте из резервной копии)
  if (me.accounting_start_date) {
    lines.push(SECTION_ACCOUNTING_START_DATE);
    lines.push(me.accounting_start_date);
    lines.push("");
  }

  // COUNTERPARTIES (все добавленные пользователем + все, на кого ссылаются активы и транзакции + персональные синонимы)
  const cpDateOnly = (d: string | null | undefined): string =>
    d ? (typeof d === "string" ? d.slice(0, 10) : "") : "";
  lines.push(SECTION_COUNTERPARTIES);
  lines.push(
    csvRow([
      "id",
      "entity_type",
      "name",
      "first_name",
      "last_name",
      "is_bank",
      "synonyms",
      "deleted_at",
      "is_default",
      "source",
      "has_synonyms_override",
    ])
  );
  for (const r of counterpartiesToExport) {
    lines.push(
      csvRow([
        r.id,
        r.entity_type,
        r.name,
        r.first_name ?? "",
        r.last_name ?? "",
        r.is_bank ? "true" : "false",
        (r.synonyms ?? []).join(";"),
        cpDateOnly(r.deleted_at ?? undefined),
        r.owner_user_id == null ? "true" : "false",
        r.source ?? "MANUAL",
        r.owner_user_id == null && r.has_user_synonyms_override ? "true" : "false",
      ])
    );
  }
  lines.push("");

  // CATEGORIES (все уровни: корень, дочерние, внуки — с полным путём для импорта)
  const catDateOnly = (d: string | null | undefined): string =>
    d ? (typeof d === "string" ? d.slice(0, 10) : "") : "";
  lines.push(SECTION_CATEGORIES);
  lines.push(
    csvRow([
      "id",
      "name",
      "scope",
      "icon_name",
      "parent_id",
      "enabled",
      "synonyms",
      "full_path",
      "archived_at",
      "icon_override",
      "source",
    ])
  );
  for (const c of sortedCategories) {
    lines.push(
      csvRow([
        c.id,
        c.name,
        c.scope,
        c.icon_name ?? "",
        c.parent_id ?? "",
        c.enabled,
        (c.synonyms ?? []).join(";"),
        categoryFullPathById.get(c.id) ?? c.name,
        catDateOnly(c.archived_at ?? undefined),
        c.icon_override ?? "",
        c.source ?? "MANUAL",
      ])
    );
  }
  lines.push("");

  // ITEMS
  lines.push(SECTION_ITEMS);
  const itemHeaders = [
    "id",
    "kind",
    "type_code",
    "name",
    "synonyms",
    "currency_code",
    "counterparty_id",
    "open_date",
    "opening_counterparty_item_id",
    "account_last7",
    "contract_number",
    "card_last4",
    "card_account_id",
    "card_kind",
    "credit_limit",
    "deposit_term_days",
    "deposit_end_date",
    "interest_rate",
    "interest_payout_order",
    "interest_capitalization",
    "interest_payout_account_id",
    "instrument_id",
    "instrument_board_id",
    "position_lots",
    "lot_size",
    "face_value_cents",
    "quantity_units",
    "initial_balance_minor",
    "closed_at",
    "archived_at",
    "primary_value_kind",
    "acquisition_value_rub",
    "opening_deals",
    "opening_price_cents",
    "opening_accint_minor",
    "actualization_frequency",
    "source",
  ];
  lines.push(csvRow(itemHeaders));
  const dateOnly = (d: string | Date | null | undefined): string =>
    d ? (typeof d === "string" ? d : (d as Date).toISOString().slice(0, 10)) : "";
  for (const i of items) {
    const acqVal = i.initial_acquisition_rub ?? "";
    const opening = computeOpeningFieldsForExport(i, transactions);
    lines.push(
      csvRow([
        i.id,
        i.kind,
        i.type_code,
        i.name,
        (i.synonyms ?? []).join(";"),
        i.currency_code,
        i.counterparty_id ?? "",
        i.open_date,
        i.opening_counterparty_item_id ?? "",
        i.account_last7 ?? "",
        i.contract_number ?? "",
        i.card_last4 ?? "",
        i.card_account_id ?? "",
        i.card_kind ?? "",
        i.credit_limit ?? "",
        i.deposit_term_days ?? "",
        i.deposit_end_date ?? "",
        i.interest_rate ?? "",
        i.interest_payout_order ?? "",
        i.interest_capitalization ?? "",
        i.interest_payout_account_id ?? "",
        i.instrument_id ?? "",
        i.instrument_board_id ?? "",
        i.position_lots ?? "",
        i.lot_size ?? "",
        i.face_value_cents ?? "",
        i.quantity_units ?? "",
        i.initial_balance_minor,
        dateOnly(i.closed_at ?? undefined),
        dateOnly(i.archived_at ?? undefined),
        (i as { primary_value_kind?: string | null }).primary_value_kind ?? "",
        acqVal !== "" ? String(acqVal) : "",
        opening.openingDeals,
        opening.openingPriceCents,
        opening.openingAccintMinor,
        i.actualization_frequency ?? "MONTHLY",
        i.source ?? "MANUAL",
      ])
    );
  }
  lines.push("");

  // ITEM_MARKET_VALUES (данные по рыночной стоимости по датам)
  lines.push(SECTION_ITEM_MARKET_VALUES);
  lines.push(csvRow(["item_id", "value_date", "value_rub", "value_currency_cents"]));
  for (const mv of marketValues) {
    lines.push(
      csvRow([
        mv.item_id,
        mv.value_date,
        mv.value_rub,
        mv.value_currency_cents ?? "",
      ])
    );
  }
  lines.push("");

  lines.push(SECTION_PLANS);
  lines.push(
    csvRow([
      "id",
      "name",
      "comment",
      "direction",
      "source",
      "closed_at",
    ])
  );
  for (const ch of plans) {
    lines.push(
      csvRow([
        ch.id,
        ch.name,
        ch.comment ?? "",
        ch.direction ?? "EXPENSE",
        ch.source ?? "MANUAL",
        ch.closed_at ? dateOnly(ch.closed_at) : "",
      ])
    );
  }
  lines.push("");

  // TRANSACTIONS
  lines.push(SECTION_TRANSACTIONS);
  lines.push(
    csvRow([
      "id",
      "transaction_date",
      "primary_item_id",
      "counterparty_item_id",
      "counterparty_id",
      "amount",
      "amount_counterparty",
      "primary_quantity_lots",
      "counterparty_quantity_lots",
      "primary_quantity_units",
      "counterparty_quantity_units",
      "direction",
      "transaction_type",
      "status",
      "category_id",
      "comment",
      "related_item_id",
      "asset_link_type",
      "parent_transaction_id",
      "is_split_parent",
      "plan_id",
      "realizes_planned_id",
      "timezone",
      "primary_card_item_id",
      "counterparty_card_item_id",
      "deleted_at",
      "source",
      "balance_applied",
    ])
  );
  for (const t of transactions) {
    const exportCounterpartyItemId =
      t.direction === "TRANSFER"
        ? (t.counterparty_item_id ?? t.counterparty_card_item_id ?? "")
        : (t.counterparty_item_id ?? "");
    lines.push(
      csvRow([
        t.id,
        t.transaction_date,
        t.primary_item_id,
        exportCounterpartyItemId,
        t.counterparty_id ?? "",
        t.amount,
        t.amount_counterparty ?? "",
        t.primary_quantity_lots ?? "",
        t.counterparty_quantity_lots ?? "",
        t.primary_quantity_units ?? "",
        t.counterparty_quantity_units ?? "",
        t.direction,
        t.transaction_type,
        t.status,
        t.category_id ?? "",
        t.comment ?? "",
        t.related_item_id ?? "",
        t.asset_link_type ?? "",
        t.parent_transaction_id ?? "",
        t.is_split_parent ? "true" : "false",
        t.plan_id ?? "",
        t.realizes_planned_id ?? "",
        t.timezone ?? "",
        t.primary_card_item_id ?? "",
        t.counterparty_card_item_id ?? "",
        t.deleted_at ? t.deleted_at.slice(0, 10) : "",
        t.source ?? "",
        t.balance_applied === false ? "false" : "true",
      ])
    );
  }
  lines.push("");

  // BUDGETS
  const goalDateOnly = (d: string | null | undefined): string =>
    d ? (typeof d === "string" ? d.slice(0, 10) : "") : "";
  lines.push(SECTION_BUDGETS);
  lines.push(
    csvRow([
      "id",
      "name",
      "period",
      "custom_start_date",
      "custom_end_date",
      "category_id",
      "amount",
      "deleted_at",
      "status_reminders_enabled",
      "currency_code",
      "source",
    ])
  );
  for (const g of goals) {
    const storedAmount = g.amount_rub ?? g.amount;
    lines.push(
      csvRow([
        g.id,
        g.name,
        g.period,
        g.custom_start_date ?? "",
        g.custom_end_date ?? "",
        g.category_id,
        storedAmount,
        goalDateOnly(g.deleted_at ?? undefined),
        g.status_reminders_enabled === false ? "false" : "true",
        g.currency_code || "RUB",
        g.source ?? "MANUAL",
      ])
    );
  }
  lines.push("");

  // BALANCE_CHECKPOINTS (контрольные точки по активам с балансовой стоимостью)
  lines.push(SECTION_BALANCE_CHECKPOINTS);
  lines.push(csvRow(["item_id", "checkpoint_at", "stated_balance_cents", "source", "timezone"]));
  for (const cp of checkpointsWithItems) {
    lines.push(
      csvRow([cp.item_id, cp.checkpoint_at, cp.stated_balance_cents, cp.source ?? "MANUAL", cp.timezone ?? ""])
    );
  }
  lines.push("");

  // PLAN_SNAPSHOTS (срезы планов; payload — JSON, ссылки на id пересчитываются при импорте)
  lines.push(SECTION_PLAN_SNAPSHOTS);
  lines.push(
    csvRow([
      "id",
      "as_of",
      "reason",
      "period_type",
      "period_key",
      "label",
      "comment",
      "payload",
    ])
  );
  for (const snap of snapshots) {
    lines.push(
      csvRow([
        snap.id,
        snap.as_of,
        snap.reason,
        snap.period_type ?? "",
        snap.period_key ?? "",
        snap.label ?? "",
        snap.comment ?? "",
        JSON.stringify(snap.payload ?? {}),
      ])
    );
  }

  const csv = lines.join("\r\n");
  const filename = `finatik-export-${new Date().toISOString().slice(0, 10)}.csv`;
  return { csv, filename };
}

export type ParsedExport = {
  accounting_start_date?: string | null;
  profile: Record<string, string>;
  counterparties: Array<Record<string, string>>;
  categories: Array<Record<string, string>>;
  items: Array<Record<string, string>>;
  itemMarketValues: Array<Record<string, string>>;
  plans: Array<Record<string, string>>;
  transactions: Array<Record<string, string>>;
  goals: Array<Record<string, string>>;
  balanceCheckpoints: Array<Record<string, string>>;
  planSnapshots: Array<Record<string, string>>;
};

export type InvalidTransferItem = {
  type: "transaction" | "plan";
  /** Порядковый номер в файле (1-based). */
  index: number;
  name?: string;
  date?: string;
  amount?: number;
  comment?: string;
};

export type ValidateExportResult =
  | { valid: true }
  | { valid: false; invalidTransfers: InvalidTransferItem[] };

/**
 * Проверка перед импортом: в файле не должно быть переводов (TRANSFER) без связанного актива
 * (counterparty_item_id отсутствует или не входит в список активов в файле).
 */
export function validateExportForImport(data: ParsedExport): ValidateExportResult {
  const itemIds = new Set(
    data.items.map((i) => num(i.id)).filter((x): x is number => x != null)
  );
  const invalidTransfers: InvalidTransferItem[] = [];

  for (let i = 0; i < data.transactions.length; i++) {
    const row = data.transactions[i];
    const comment = (row?.comment ?? "").trim();
    if (isAutoRecreatedTransaction(row ?? {})) continue;
    const direction = (row?.direction ?? "").trim().toUpperCase();
    if (direction !== "TRANSFER") continue;
    const cpId = num(row?.counterparty_item_id ?? row?.counterparty_card_item_id ?? "");
    if (cpId == null || !itemIds.has(cpId)) {
      invalidTransfers.push({
        type: "transaction",
        index: i + 1,
        date: (row?.transaction_date ?? "").slice(0, 10),
        amount: num(row?.amount ?? "") ?? undefined,
        comment: comment.slice(0, 80) + (comment.length > 80 ? "…" : ""),
      });
    }
  }

  if (invalidTransfers.length === 0) return { valid: true };
  return { valid: false, invalidTransfers };
}

function parseCsvSection(
  lines: string[],
  startIndex: number
): { rows: Array<Record<string, string>>; nextIndex: number } {
  const rows: Array<Record<string, string>> = [];
  let i = startIndex;
  if (i >= lines.length) return { rows, nextIndex: i };
  const headerLine = lines[i];
  i += 1;
  const headers = parseCsvLine(headerLine);
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "" || line.startsWith("[")) break;
    const values = parseCsvLine(line);
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = values[idx] ?? "";
    });
    rows.push(row);
    i += 1;
  }
  return { rows, nextIndex: i };
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < line.length) {
    if (line[i] === '"') {
      let s = "";
      i += 1;
      while (i < line.length) {
        if (line[i] === '"') {
          i += 1;
          if (line[i] === '"') {
            s += '"';
            i += 1;
          } else break;
        } else {
          s += line[i];
          i += 1;
        }
      }
      out.push(s);
      if (line[i] === ",") i += 1;
    } else {
      let s = "";
      while (i < line.length && line[i] !== ",") {
        s += line[i];
        i += 1;
      }
      out.push(s.trim());
      if (line[i] === ",") i += 1;
    }
  }
  return out;
}

/** Разбить CSV на логические строки, не ломая многострочные значения в кавычках. */
function splitCsvRowsPreservingQuotes(raw: string): string[] {
  const rows: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"') {
      if (inQuotes && raw[i + 1] === '"') {
        current += '""';
        i += 1;
        continue;
      }
      inQuotes = !inQuotes;
      current += ch;
      continue;
    }
    if (ch === "\n" && !inQuotes) {
      rows.push(current.replace(/\r$/, ""));
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.length > 0 || raw.endsWith("\n")) {
    rows.push(current.replace(/\r$/, ""));
  }
  return rows;
}

export function parseExportCsv(csvText: string): ParsedExport {
  const raw = csvText
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
  const lines = splitCsvRowsPreservingQuotes(raw).map((l) => l.trimEnd());
  const result: ParsedExport = {
    profile: {},
    counterparties: [],
    categories: [],
    items: [],
    itemMarketValues: [],
    plans: [],
    transactions: [],
    goals: [],
    balanceCheckpoints: [],
    planSnapshots: [],
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line === SECTION_PROFILE) {
      i += 1;
      const { rows, nextIndex } = parseCsvSection(lines, i);
      for (const row of rows) {
        const key = str(row.key).trim();
        if (!key) continue;
        result.profile[key] = str(row.value);
      }
      i = nextIndex;
      continue;
    }
    if (line === SECTION_ACCOUNTING_START_DATE) {
      i += 1;
      const dateLine = lines[i]?.trim();
      if (dateLine && /^\d{4}-\d{2}-\d{2}$/.test(dateLine)) {
        result.accounting_start_date = dateLine;
      }
      i += 1;
      continue;
    }
    if (line === SECTION_COUNTERPARTIES) {
      i += 1;
      const { rows, nextIndex } = parseCsvSection(lines, i);
      result.counterparties = rows;
      i = nextIndex;
      continue;
    }
    if (line === SECTION_CATEGORIES) {
      i += 1;
      const { rows, nextIndex } = parseCsvSection(lines, i);
      result.categories = rows;
      i = nextIndex;
      continue;
    }
    if (line === SECTION_ITEMS) {
      i += 1;
      const { rows, nextIndex } = parseCsvSection(lines, i);
      result.items = rows;
      i = nextIndex;
      continue;
    }
    if (line === SECTION_ITEM_MARKET_VALUES) {
      i += 1;
      const { rows, nextIndex } = parseCsvSection(lines, i);
      result.itemMarketValues = rows;
      i = nextIndex;
      continue;
    }
    if (line === SECTION_PLANS || line === SECTION_TRANSACTION_CHAINS) {
      i += 1;
      const { rows, nextIndex } = parseCsvSection(lines, i);
      result.plans = rows;
      i = nextIndex;
      continue;
    }
    if (line === SECTION_TRANSACTIONS) {
      i += 1;
      const { rows, nextIndex } = parseCsvSection(lines, i);
      result.transactions = rows;
      i = nextIndex;
      continue;
    }
    if (line === SECTION_BUDGETS || line === SECTION_GOALS) {
      i += 1;
      const { rows, nextIndex } = parseCsvSection(lines, i);
      result.goals = rows;
      i = nextIndex;
      continue;
    }
    if (line === SECTION_BALANCE_CHECKPOINTS) {
      i += 1;
      const { rows, nextIndex } = parseCsvSection(lines, i);
      result.balanceCheckpoints = rows;
      i = nextIndex;
      continue;
    }
    if (line === SECTION_PLAN_SNAPSHOTS) {
      i += 1;
      const { rows, nextIndex } = parseCsvSection(lines, i);
      result.planSnapshots = rows;
      i = nextIndex;
      continue;
    }
    i += 1;
  }
  return result;
}

function num(s: string): number | null {
  if (s === "" || s == null) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function str(s: string): string {
  return s ?? "";
}

/** Нормализация строки как на бэкенде: trim, схлопнуть пробелы. */
function normText(s: string | null | undefined): string {
  if (s == null) return "";
  return s.trim().replace(/\s+/g, " ") || "";
}

/** Ключ для сравнения названий/синонимов (как на бэкенде: trim, схлопнуть пробелы, регистр). */
function counterpartyMatchKey(value: string | null | undefined): string {
  return normText(value).toLowerCase();
}

/** Ключи контрагента для сопоставления: отображаемое имя + все синонимы (включая ИНН-как-синоним). */
function counterpartyMatchKeys(
  entityType: string,
  fields: {
    name?: string | null;
    first_name?: string | null;
    last_name?: string | null;
    synonyms?: string[] | null;
  }
): { primary: string[]; synonyms: string[] } {
  const primary: string[] = [];
  if (entityType === "PERSON") {
    const fullName = [fields.last_name, fields.first_name].filter(Boolean).join(" ");
    if (fullName) primary.push(counterpartyMatchKey(fullName));
  }
  if (fields.name) primary.push(counterpartyMatchKey(fields.name));
  const synonyms = (fields.synonyms ?? [])
    .map((s) => counterpartyMatchKey(s))
    .filter(Boolean);
  return { primary: primary.filter(Boolean), synonyms };
}

/**
 * Ищет среди существующих контрагентов того, кто совпадает по названию (ФИО) или синониму
 * (в том числе по ИНН, сохранённому как синоним). Тип контрагента должен совпадать.
 */
function findExistingCounterparty(
  existing: CounterpartyOut[],
  payload: CounterpartyCreate
): CounterpartyOut | null {
  const wanted = counterpartyMatchKeys(payload.entity_type, payload);
  const wantedAll = new Set([...wanted.primary, ...wanted.synonyms]);
  if (wantedAll.size === 0) return null;

  const sameType = existing.filter((c) => c.entity_type === payload.entity_type);
  const byName = sameType.find((c) => {
    const keys = counterpartyMatchKeys(c.entity_type, c);
    return keys.primary.some((k) => wantedAll.has(k));
  });
  if (byName) return byName;

  return (
    sameType.find((c) => {
      const keys = counterpartyMatchKeys(c.entity_type, c);
      return keys.synonyms.some((k) => wantedAll.has(k));
    }) ?? null
  );
}

/** Булево значение из CSV: true/1/да/yes. */
function parseCsvBool(raw: string): boolean {
  return ["true", "1", "да", "yes", "y"].includes(normText(raw).toLowerCase());
}

/** Нормализация ИНН из CSV (только цифры; научная запись → целое) и проверка контрольной суммы. При неверном ИНН возвращает null. */
function normalizeInnForImport(raw: string, entityType: string): string | null {
  if (!raw || typeof raw !== "string") return null;
  let s = raw.trim().replace(/\s+/g, "");
  if (s.toLowerCase().includes("e")) {
    const n = Number(s);
    if (!Number.isFinite(n) || n < 0 || n > 999999999999) return null;
    s = String(Math.round(n));
  }
  if (!/^\d+$/.test(s)) return null;
  const length = s.length;
  if (entityType === "PERSON") {
    if (length !== 12) return null;
  } else {
    if (length !== 10 && length !== 12) return null;
  }
  const digits = s.split("").map(Number);
  if (length === 10) {
    const coeffs = [2, 4, 10, 3, 5, 9, 4, 6, 8];
    const checksum = coeffs.reduce((sum, c, i) => sum + c * digits[i], 0) % 11 % 10;
    if (checksum !== digits[9]) return null;
  } else {
    const coeffs_11 = [7, 2, 4, 10, 3, 5, 9, 4, 6, 8];
    const coeffs_12 = [3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8];
    const checksum_11 = coeffs_11.reduce((sum, c, i) => sum + c * digits[i], 0) % 11 % 10;
    const checksum_12 = coeffs_12.reduce((sum, c, i) => sum + c * digits[i], 0) % 11 % 10;
    if (checksum_11 !== digits[10] || checksum_12 !== digits[11]) return null;
  }
  return s;
}

export type ImportProgress = {
  stage: string;
  current: number;
  total: number;
  error?: string;
};

export type ImportResult = {
  success: boolean;
  error?: string;
  counts?: {
    counterparties: number;
    categories: number;
    items: number;
    itemMarketValues: number;
    plans: number;
    transactions: number;
    goals: number;
    balanceCheckpoints: number;
    planSnapshots: number;
  };
};

function resolveSnapshotId(
  value: unknown,
  map: Map<number, number>
): unknown {
  if (value == null) return value;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return value;
  return map.get(n) ?? value;
}

function remapSnapshotPayload(
  input: Record<string, unknown>,
  maps: {
    plan: Map<number, number>;
    transaction: Map<number, number>;
    budget: Map<number, number>;
    category: Map<number, number>;
  }
): Record<string, unknown> {
  const payload = JSON.parse(JSON.stringify(input ?? {})) as Record<string, unknown>;
  delete payload.base_currency;
  const sections = (payload.sections ?? {}) as Record<string, unknown>;
  const plansRaw = Array.isArray(sections.plans) ? (sections.plans as Record<string, unknown>[]) : [];
  const plannedRaw = Array.isArray(sections.planned_transactions)
    ? (sections.planned_transactions as Record<string, unknown>[])
    : [];
  const budgetsRaw = Array.isArray(sections.budgets)
    ? (sections.budgets as Record<string, unknown>[])
    : [];
  payload.sections = {
    ...sections,
    plans: plansRaw.map((row) => ({
      ...row,
      id: resolveSnapshotId(row.id, maps.plan),
    })),
    planned_transactions: plannedRaw.map((row) => {
      const next = { ...row };
      delete next.amount_base_minor;
      next.id = resolveSnapshotId(row.id, maps.transaction);
      if (row.plan_id != null) next.plan_id = resolveSnapshotId(row.plan_id, maps.plan);
      if (row.category_id != null) next.category_id = resolveSnapshotId(row.category_id, maps.category);
      if (row.parent_id != null) next.parent_id = resolveSnapshotId(row.parent_id, maps.transaction);
      return next;
    }),
    budgets: budgetsRaw.map((row) => {
      const next = { ...row };
      delete next.amount_base;
      next.id = resolveSnapshotId(row.id, maps.budget);
      if (row.category_id != null) next.category_id = resolveSnapshotId(row.category_id, maps.category);
      return next;
    }),
  };
  return payload;
}

function deriveOpeningFieldsForImport(
  row: Record<string, string>,
  itemRows: Array<Record<string, string>>,
  transactions: Array<Record<string, string>>,
  initialLots: number | null,
  initialUnits: number | null
): {
  deals: Array<{ quantity_lots: number; price_cents: number }>;
  openingPriceCents: number | null;
  openingAccintMinor: number | null;
} {
  const typeCode = str(row.type_code).toLowerCase();
  const parsedDeals = parseJsonArray<{ quantity_lots?: unknown; price_cents?: unknown }>(
    str(row.opening_deals)
  );
  const deals = (parsedDeals ?? [])
    .map((d) => ({
      quantity_lots: Number(d?.quantity_lots),
      price_cents: Number(d?.price_cents),
    }))
    .filter(
      (d): d is { quantity_lots: number; price_cents: number } =>
        Number.isFinite(d.quantity_lots) &&
        d.quantity_lots >= 0 &&
        Number.isFinite(d.price_cents) &&
        d.price_cents >= 0
    );
  let openingPriceCents = num(str(row.opening_price_cents));
  let openingAccintMinor = num(str(row.opening_accint_minor));
  const oldId = num(str(row.id));
  const openingTx = transactions.find((t) => {
    if (oldId == null || num(str(t.related_item_id)) !== oldId) return false;
    const source = str(t.source ?? "").trim().toUpperCase();
    const comment = str(t.comment ?? "").trim();
    return (
      source === "AUTO_ITEM_OPENING" ||
      comment.startsWith("Открытие: ") ||
      /^Покупка\s+\d+\s+облигаций/.test(comment)
    );
  });
  const lotSize = num(str(row.lot_size)) ?? 1;
  const dealsTotal = deals.reduce(
    (sum, d) => sum + d.quantity_lots * d.price_cents * lotSize,
    0
  );
  if (typeCode === "bonds" && openingAccintMinor == null) {
    openingAccintMinor = 0;
    if (openingTx) {
      const parsed = parseOpeningCommentNumbers(str(openingTx.comment ?? "").trim());
      if (parsed.accintCents != null) {
        openingAccintMinor = parsed.accintCents;
      } else if (deals.length > 0) {
        openingAccintMinor = Math.max(0, Number(openingTx.amount || 0) - dealsTotal);
      }
    }
  }
  if (openingPriceCents == null && openingTx) {
    if (typeCode === "crypto") {
      const units =
        initialUnits != null ? initialUnits : Number(str(row.quantity_units) || 0);
      if (units > 0) {
        openingPriceCents = Math.round(Number(openingTx.amount || 0) / units);
      }
    } else if (deals.length === 0) {
      const lots =
        initialLots != null ? initialLots : num(str(row.position_lots)) ?? 0;
      const units = lots * lotSize;
      if (units > 0) {
        const comments = parseOpeningCommentNumbers(str(openingTx.comment ?? "").trim());
        if (comments.priceCents != null) {
          openingPriceCents = comments.priceCents;
        } else {
          const total = Math.max(0, Number(openingTx.amount || 0) - (openingAccintMinor ?? 0));
          openingPriceCents = Math.round(total / units);
        }
      }
    }
  }
  // Для облигаций при наличии слотов бэкенд требует opening_accint_minor.
  if (typeCode === "bonds" && openingAccintMinor == null) openingAccintMinor = 0;
  void itemRows;
  return { deals, openingPriceCents, openingAccintMinor };
}

/** Импортировать данные из распарсенного экспорта. Вызывает onProgress. */
export async function runImport(
  data: ParsedExport,
  onProgress?: (p: ImportProgress) => void
): Promise<ImportResult> {
  const report = (stage: string, current: number, total: number, error?: string) => {
    onProgress?.({ stage, current, total, error });
  };

  const counterpartyIdMap = new Map<number, number>();
  const categoryIdMap = new Map<number, number>();
  const itemIdMap = new Map<number, number>();
  const planIdMap = new Map<number, number>();
  const budgetIdMap = new Map<number, number>();
  const transactionIdMap = new Map<number, number>();

  const counts = {
    counterparties: 0,
    categories: 0,
    items: 0,
    itemMarketValues: 0,
    plans: 0,
    transactions: 0,
    goals: 0,
    balanceCheckpoints: 0,
    planSnapshots: 0,
  };

  try {
    // 0. Настройки профиля (в т.ч. базовая валюта и уведомления) — до создания сущностей.
    const profile = data.profile ?? {};
    const hasProfileValue = (key: string) => {
      const v = profile[key];
      return typeof v === "string" && v.trim() !== "";
    };
    const profileFieldKeys = [
      "first_name",
      "birth_date",
      "timezone",
      "timezone_auto",
      "timezone_detected",
      "base_currency",
    ];
    const hasProfileFields = profileFieldKeys.some((k) =>
      Object.prototype.hasOwnProperty.call(profile, k)
    );
    if (hasProfileFields) {
      report("Настройки профиля", 1, 1);
      let currentFirstName: string | null = null;
      try {
        const currentMe = await fetchUserMe();
        currentFirstName = currentMe.first_name ?? null;
      } catch {
        currentFirstName = null;
      }
      const profilePayload: UserProfileUpdate = {};
      const firstName = str(profile.first_name ?? "").trim();
      if (firstName) profilePayload.first_name = firstName;
      else if (currentFirstName) profilePayload.first_name = currentFirstName;
      if (Object.prototype.hasOwnProperty.call(profile, "birth_date")) {
        const raw = str(profile.birth_date ?? "").trim();
        profilePayload.birth_date = raw || null;
      }
      if (hasProfileValue("timezone")) profilePayload.timezone = profile.timezone.trim();
      if (hasProfileValue("timezone_auto")) {
        profilePayload.timezone_auto = parseCsvBool(profile.timezone_auto);
      }
      if (Object.prototype.hasOwnProperty.call(profile, "timezone_detected")) {
        const raw = str(profile.timezone_detected ?? "").trim();
        profilePayload.timezone_detected = raw || null;
      }
      if (hasProfileValue("base_currency")) {
        profilePayload.base_currency = profile.base_currency.trim().toUpperCase();
      }
      if (Object.keys(profilePayload).length > 0) {
        await updateUserProfile(profilePayload);
      }
    }

    const notificationPayload: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(profile)) {
      if (!key.startsWith(PROFILE_NOTIFICATION_PREFIX)) continue;
      const nk = key.slice(PROFILE_NOTIFICATION_PREFIX.length);
      const raw = String(value ?? "").trim();
      if (!raw) continue;
      if (PROFILE_NOTIFICATION_BOOL_KEYS.has(nk)) {
        notificationPayload[nk] = parseCsvBool(raw);
      } else if (PROFILE_NOTIFICATION_NUMBER_KEYS.has(nk)) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) notificationPayload[nk] = parsed;
      } else {
        notificationPayload[nk] = raw;
      }
    }
    if (Object.keys(notificationPayload).length > 0) {
      report("Настройки уведомлений", 1, 1);
      await updateNotificationSettings(notificationPayload as NotificationSettingsUpdate);
    }

    // Дата начала учёта задаётся в начале импорта, чтобы бэкенд не возвращал "Accounting start date is not set" при создании активов/транзакций.
    let dateToSet = data.accounting_start_date?.trim() || null;
    if (!dateToSet && data.transactions?.length > 0) {
      const dates = data.transactions
        .map((r) => (r.transaction_date ?? "").slice(0, 10))
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
      if (dates.length > 0) dateToSet = dates.sort()[0];
    }
    if (dateToSet) {
      report("Установка даты начала учёта", 1, 1);
      try {
        await setAccountingStartDate({ accounting_start_date: dateToSet });
      } catch (dateErr) {
        const msg = dateErr instanceof Error ? dateErr.message : String(dateErr);
        report("Ошибка", 0, 0, `Не удалось установить дату начала учёта: ${msg}`);
        return { success: false, error: `Дата начала учёта: ${msg}` };
      }
    }

    // 1. Контрагенты (если с такими реквизитами уже есть — используем существующего)
    // Синонимы на бэкенде уникальны среди контрагентов: при импорте пропускаем уже «занятые» синонимы, чтобы не падать на дубликатах в файле.
    const usedSynonyms = new Set<string>();
    const existingCounterparties = await fetchCounterparties({
      include_deleted: true,
      fresh: true,
    });
    const totalCp = data.counterparties.length;
    for (let i = 0; i < totalCp; i++) {
      const row = data.counterparties[i];
      const oldId = num(row.id);
      if (oldId == null) continue;
      report("Контрагенты", i + 1, totalCp);
      const rawSynonyms = str(row.synonyms) ? str(row.synonyms).split(";").map((s) => s.trim()).filter(Boolean) : [];
      const entityType = (str(row.entity_type) || "PERSON") as "LEGAL" | "PERSON";
      // Легаси-колонки старых выгрузок: ИНН и полное наименование переносим в синонимы.
      const legacySynonyms: string[] = [];
      const legacyInn = normalizeInnForImport(str(row.inn), entityType);
      if (legacyInn) legacySynonyms.push(legacyInn);
      const legacyFullName = normText(str(row.full_name));
      if (legacyFullName && counterpartyMatchKey(legacyFullName) !== counterpartyMatchKey(str(row.name))) {
        legacySynonyms.push(legacyFullName);
      }
      const synonyms = [...rawSynonyms, ...legacySynonyms].filter((s) => {
        const key = counterpartyMatchKey(s);
        if (!key || usedSynonyms.has(key)) return false;
        usedSynonyms.add(key);
        return true;
      });
      const payload: CounterpartyCreate = {
        entity_type: entityType,
        name: str(row.name) || null,
        first_name: str(row.first_name) || null,
        last_name: str(row.last_name) || null,
        is_bank: entityType === "LEGAL" && parseCsvBool(str(row.is_bank)),
        synonyms,
        ...(parseEntitySource(str(row.source))
          ? { source: parseEntitySource(str(row.source)) }
          : {}),
      };
      const isDefaultRow = parseCsvBool(str(row.is_default));
      const searchPool = isDefaultRow
        ? existingCounterparties.filter((c) => c.owner_user_id == null)
        : existingCounterparties;
      let existing = findExistingCounterparty(searchPool, payload);
      if (!existing && isDefaultRow) {
        existing = findExistingCounterparty(existingCounterparties, payload);
      }
      let counterpartyId: number;
      if (existing) {
        counterpartyIdMap.set(oldId, existing.id);
        counterpartyId = existing.id;
        counts.counterparties += 1;
      } else {
        try {
          const created = await createCounterparty(payload);
          counterpartyIdMap.set(oldId, created.id);
          existingCounterparties.push(created);
          counterpartyId = created.id;
          counts.counterparties += 1;
          existing = created;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes("уже существует")) {
            const refreshed = await fetchCounterparties({ include_deleted: true, fresh: true });
            const found = findExistingCounterparty(
              isDefaultRow ? refreshed.filter((c) => c.owner_user_id == null) : refreshed,
              payload
            ) ?? findExistingCounterparty(refreshed, payload);
            if (found) {
              counterpartyIdMap.set(oldId, found.id);
              counterpartyId = found.id;
              counts.counterparties += 1;
              existing = found;
            } else {
              throw err;
            }
          } else if (msg.includes("синоним") && synonyms.length > 0) {
            const payloadWithoutSynonyms: CounterpartyCreate = { ...payload, synonyms: [] };
            const created = await createCounterparty(payloadWithoutSynonyms);
            counterpartyIdMap.set(oldId, created.id);
            existingCounterparties.push(created);
            counterpartyId = created.id;
            counts.counterparties += 1;
            existing = created;
          } else {
            throw err;
          }
        }
      }
      // Персональные синонимы системного контрагента хранятся в user_counterparty_state.
      if (existing && existing.owner_user_id == null) {
        const currentKeys = (existing.synonyms ?? []).map(counterpartyMatchKey);
        const wantedKeys = synonyms.map(counterpartyMatchKey);
        const hasExplicitOverride =
          str(row.has_synonyms_override).trim().toLowerCase() === "true";
        if (hasExplicitOverride || JSON.stringify(currentKeys) !== JSON.stringify(wantedKeys)) {
          try {
            const updated = await updateCounterpartySynonyms(counterpartyId, synonyms);
            const idx = existingCounterparties.findIndex((c) => c.id === counterpartyId);
            if (idx >= 0) existingCounterparties[idx] = updated;
            existing = updated;
          } catch {
            // если синонимы заняты — не прерываем восстановление
          }
        }
      }
      const deletedAtRaw = str(row.deleted_at).trim().slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(deletedAtRaw)) {
        try {
          await updateCounterpartyDeletedAt(counterpartyId, deletedAtRaw);
        } catch {
          // игнорируем ошибку
        }
      }
    }

    // 2. Категории: все уровни; поиск по полному пути (Уровень1 > Уровень2 > Уровень3); если не найдено — создаём
    const existingCategoriesTree = await fetchCategories({ includeArchived: true, fresh: true });
    let existingCategoriesFlat: CategoryFlatWithPath[] = flattenCategoriesWithFullPath(existingCategoriesTree);
    const catRows = data.categories;
    const sortedCats: Array<Record<string, string>> = [];
    const added = new Set<number>();
    function addCatsWithParent(parentOldId: number | null) {
      for (const row of catRows) {
        const id = num(row.id);
        const p = num(row.parent_id);
        if (id == null) continue;
        if (added.has(id)) continue;
        const parentMatch = (parentOldId == null && p == null) || (parentOldId != null && p === parentOldId);
        if (!parentMatch) continue;
        sortedCats.push(row);
        added.add(id);
        addCatsWithParent(id);
      }
    }
    addCatsWithParent(null);
    for (const row of catRows) {
      const id = num(row.id);
      if (id != null && !added.has(id)) sortedCats.push(row);
    }
    const totalCat = sortedCats.length;
    for (let i = 0; i < totalCat; i++) {
      const row = sortedCats[i];
      const oldId = num(row.id);
      if (oldId == null) continue;
      report("Категории", i + 1, totalCat);
      const parentId = num(row.parent_id);
      const newParentId =
        parentId != null && categoryIdMap.has(parentId) ? categoryIdMap.get(parentId)! : null;
      const name = str(row.name) || "Категория";
      const fullPath = getCategoryFullPathFromRow(catRows, row);
      const existingCat = findExistingCategoryByFullPath(existingCategoriesFlat, fullPath);
      let categoryId: number;
      if (existingCat) {
        categoryIdMap.set(oldId, existingCat.id);
        categoryId = existingCat.id;
        counts.categories += 1;
      } else {
        try {
          const payload: CategoryCreate = {
            name,
            parent_id: newParentId,
            scope: (str(row.scope) || "BOTH") as CategoryScope,
            icon_name: str(row.icon_name) || null,
            synonyms: str(row.synonyms) ? str(row.synonyms).split(";").filter(Boolean) : [],
            ...(parseEntitySource(str(row.source))
              ? { source: parseEntitySource(str(row.source)) }
              : {}),
          };
          const created = await createCategory(payload);
          categoryIdMap.set(oldId, created.id);
          categoryId = created.id;
          const parentFullPath =
            newParentId != null ? existingCategoriesFlat.find((c) => c.id === newParentId)?.full_path : null;
          const newFullPath = parentFullPath ? `${parentFullPath} > ${created.name}` : created.name;
          existingCategoriesFlat.push({
            id: created.id,
            name: created.name,
            parent_id: created.parent_id ?? null,
            full_path: newFullPath,
            owner_user_id: created.owner_user_id ?? null,
            enabled: created.enabled !== false,
            icon_override: created.icon_override ?? null,
          });
          counts.categories += 1;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes("same name already exists")) {
            const refreshed = await fetchCategories({ includeArchived: true, fresh: true });
            existingCategoriesFlat = flattenCategoriesWithFullPath(refreshed);
            const found = findExistingCategoryByFullPath(existingCategoriesFlat, fullPath);
            if (found) {
              categoryIdMap.set(oldId, found.id);
              categoryId = found.id;
              counts.categories += 1;
            } else {
              throw err;
            }
          } else {
            throw err;
          }
        }
      }
      const flatCat = existingCategoriesFlat.find((c) => c.id === categoryId);
      const enabledRaw = str(row.enabled).trim().toLowerCase();
      if (flatCat && (enabledRaw === "true" || enabledRaw === "false")) {
        const desiredEnabled = enabledRaw !== "false";
        if (flatCat.enabled !== desiredEnabled) {
          try {
            await updateCategoryVisibility(categoryId, desiredEnabled, { cascade: false });
            flatCat.enabled = desiredEnabled;
          } catch {
            // игнорируем ошибку
          }
        }
      }
      if (flatCat && flatCat.owner_user_id == null && "icon_override" in row) {
        const desiredIcon = str(row.icon_override).trim() || null;
        if ((flatCat.icon_override ?? null) !== desiredIcon) {
          try {
            await updateCategoryIcon(categoryId, desiredIcon);
            flatCat.icon_override = desiredIcon;
          } catch {
            // игнорируем ошибку
          }
        }
      }
      const archivedAtRaw = str(row.archived_at).trim().slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(archivedAtRaw)) {
        try {
          await updateCategoryArchivedAt(categoryId, archivedAtRaw);
        } catch {
          // игнорируем ошибку
        }
      }
    }

    // 3. Активы/обязательства (если с такими же реквизитами уже есть — используем существующий)
    const existingItems = await fetchItems({
      includeArchived: true,
      includeClosed: true,
      fresh: true,
    });
    const existingItemsFlat = existingItems.map((i) => ({
      id: i.id,
      kind: i.kind,
      type_code: i.type_code,
      name: i.name,
      currency_code: i.currency_code,
      counterparty_id: i.counterparty_id,
    }));
    const itemRows = data.items;
    const importableTransactionsForPosition = data.transactions.filter(
      (r) => !isAutoRecreatedTransaction(r)
    );
    const sortedItems = [...itemRows].sort((a, b) => {
      const aOpen = num(a.opening_counterparty_item_id);
      const bOpen = num(b.opening_counterparty_item_id);
      const aCardAcc = num(a.card_account_id);
      const bCardAcc = num(b.card_account_id);
      const aPayoutAcc = num(a.interest_payout_account_id);
      const bPayoutAcc = num(b.interest_payout_account_id);
      const bId = num(b.id);
      const aId = num(a.id);
      const aDependsOnB =
        (aOpen !== null && aOpen === bId) ||
        (aCardAcc !== null && aCardAcc === bId) ||
        (aPayoutAcc !== null && aPayoutAcc === bId);
      const bDependsOnA =
        (bOpen !== null && bOpen === aId) ||
        (bCardAcc !== null && bCardAcc === aId) ||
        (bPayoutAcc !== null && bPayoutAcc === aId);
      if (aDependsOnB) return 1;
      if (bDependsOnA) return -1;
      return 0;
    });
    const totalItems = sortedItems.length;
    for (let i = 0; i < totalItems; i++) {
      const row = sortedItems[i];
      const oldId = num(row.id);
      if (oldId == null) continue;
      report("Активы и обязательства", i + 1, totalItems);
      const counterpartyId = num(row.counterparty_id);
      const newCounterpartyId =
        counterpartyId != null && counterpartyIdMap.has(counterpartyId)
          ? counterpartyIdMap.get(counterpartyId)!
          : null;
      const kind = (str(row.kind) || "ASSET") as ItemKind;
      const typeCode = str(row.type_code) || "CASH";
      const name = str(row.name) || "Без имени";
      const currencyCode = str(row.currency_code) || "RUB";
      const existingItem = findExistingItem(
        existingItemsFlat,
        kind,
        typeCode,
        name,
        currencyCode,
        newCounterpartyId
      );
      if (existingItem) {
        itemIdMap.set(oldId, existingItem.id);
        counts.items += 1;
        continue;
      }
      const openingCounterpartyItemId = num(row.opening_counterparty_item_id);
      const payload: ItemCreate = {
        kind,
        type_code: typeCode,
        name,
        currency_code: currencyCode,
        counterparty_id: newCounterpartyId,
        open_date: str(row.open_date) || new Date().toISOString().slice(0, 10),
        opening_counterparty_item_id:
          openingCounterpartyItemId != null && itemIdMap.has(openingCounterpartyItemId)
            ? itemIdMap.get(openingCounterpartyItemId)!
            : null,
        account_last7: str(row.account_last7) || null,
        contract_number: str(row.contract_number) || null,
        card_last4: str(row.card_last4) || null,
        card_account_id: (() => {
          const old = num(row.card_account_id);
          return old != null && itemIdMap.has(old) ? itemIdMap.get(old)! : null;
        })(),
        card_kind: (str(row.card_kind) || null) as CardKind | null,
        credit_limit: num(row.credit_limit) ?? null,
        deposit_term_days: num(row.deposit_term_days) ?? null,
        interest_rate: num(row.interest_rate) ?? null,
        ...(typeCode === "deposit" || typeCode === "savings_account"
          ? {
              interest_payout_order: (str(row.interest_payout_order) || null) as
                | "END_OF_TERM"
                | "MONTHLY"
                | null,
              interest_capitalization: row.interest_capitalization === "true",
              interest_payout_account_id: (() => {
                const old = num(row.interest_payout_account_id);
                return old != null && itemIdMap.has(old) ? itemIdMap.get(old)! : null;
              })(),
            }
          : {}),
        instrument_id: str(row.instrument_id) || null,
        instrument_board_id: str(row.instrument_board_id) || null,
        position_lots: num(row.position_lots) ?? null,
        quantity_units: num(row.quantity_units) ?? null,
        initial_balance_minor: num(row.initial_balance_minor ?? row.initial_value_rub) ?? 0,
        synonyms: str(row.synonyms) ? str(row.synonyms).split(";").filter(Boolean) : [],
        ...(parseEntitySource(str(row.source))
          ? { source: parseEntitySource(str(row.source)) }
          : {}),
      };
      const primaryValueKindRaw = str(row.primary_value_kind).toUpperCase();
      const primaryValueKind =
        primaryValueKindRaw && ["BALANCE", "ACQUISITION", "INVESTED", "MARKET"].includes(primaryValueKindRaw)
          ? (primaryValueKindRaw as ItemCreate["primary_value_kind"])
          : undefined;
      if (primaryValueKind) payload.primary_value_kind = primaryValueKind;
      const acquisitionValueRub = num(row.acquisition_value_rub);
      if (acquisitionValueRub != null && acquisitionValueRub >= 0) payload.acquisition_value_rub = acquisitionValueRub;
      const typeCodeLower = typeCode.toLowerCase();
      const isMoexType = ["securities", "bonds", "etf", "bpif", "pif", "precious_metals"].includes(typeCodeLower);
      const isCryptoType = typeCodeLower === "crypto";
      const finalLots = num(row.position_lots);
      const finalUnits = num(row.quantity_units);
      const positionDelta =
        isMoexType || isCryptoType
          ? computePositionDeltaForItem(oldId, importableTransactionsForPosition)
          : { lots: 0, units: 0 };
      const initialLots =
        finalLots != null ? Math.max(0, Math.round(finalLots - positionDelta.lots)) : null;
      const initialUnits =
        finalUnits != null
          ? Math.max(0, Number((finalUnits - positionDelta.units).toFixed(10)))
          : null;
      if (isMoexType) payload.position_lots = initialLots;
      if (isCryptoType) payload.quantity_units = initialUnits;
      const opening = deriveOpeningFieldsForImport(
        row,
        itemRows,
        data.transactions,
        initialLots,
        initialUnits
      );
      if (isMoexType) {
        if (opening.deals.length > 0) payload.opening_deals = opening.deals;
        if (opening.openingPriceCents != null && opening.openingPriceCents >= 0) {
          payload.opening_price_cents = opening.openingPriceCents;
        }
        if (typeCodeLower === "bonds") {
          payload.opening_accint_minor = Math.max(0, opening.openingAccintMinor ?? 0);
        }
      } else if (isCryptoType) {
        if (opening.openingPriceCents != null && opening.openingPriceCents >= 0) {
          payload.opening_price_cents = opening.openingPriceCents;
        }
      }
      const actualizationRaw = str(row.actualization_frequency).trim().toUpperCase();
      if (["DAILY", "WEEKLY", "MONTHLY", "SEMIANNUAL", "YEARLY", "NEVER"].includes(actualizationRaw)) {
        payload.actualization_frequency = actualizationRaw as ItemCreate["actualization_frequency"];
      }
      const created = await createItem(payload);
      itemIdMap.set(oldId, created.id);
      const closedAtRaw = str(row.closed_at).trim().slice(0, 10);
      const archivedAtRaw = str(row.archived_at).trim().slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(closedAtRaw)) {
        try {
          await updateItemClosedAt(created.id, closedAtRaw);
        } catch {
          // игнорируем ошибку (например, ограничения бэкенда)
        }
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(archivedAtRaw)) {
        try {
          await updateItemArchivedAt(created.id, archivedAtRaw);
        } catch {
          // игнорируем ошибку (например, «Взаиморасчёты»)
        }
      }
      existingItemsFlat.push({
        id: created.id,
        kind: created.kind,
        type_code: created.type_code,
        name: created.name,
        currency_code: created.currency_code,
        counterparty_id: created.counterparty_id,
      });
      counts.items += 1;
    }

    // 4. Данные по рыночной стоимости (item_market_values)
    const totalMv = data.itemMarketValues?.length ?? 0;
    for (let i = 0; i < totalMv; i++) {
      const row = data.itemMarketValues[i];
      report("Рыночные стоимости", i + 1, totalMv);
      const oldItemId = num(row.item_id);
      const valueDate = str(row.value_date).trim().slice(0, 10);
      const valueRub = num(row.value_rub);
      const valueCurrencyCents = num(row.value_currency_cents);
      if (oldItemId == null || !itemIdMap.has(oldItemId) || !/^\d{4}-\d{2}-\d{2}$/.test(valueDate)) continue;
      if (valueRub == null && valueCurrencyCents == null) continue;
      const newItemId = itemIdMap.get(oldItemId)!;
      await createItemMarketValue(newItemId, {
        value_date: valueDate,
        value_rub: valueRub ?? undefined,
        value_currency_cents: valueCurrencyCents ?? undefined,
      });
      counts.itemMarketValues += 1;
    }

    // 5. Планы
    const closedPlanOldIds = new Map<number, string>();
    const totalPlans = data.plans.length;
    for (let i = 0; i < totalPlans; i++) {
      const row = data.plans[i];
      const oldId = num(row.id);
      if (oldId == null) continue;
      report("Планы", i + 1, totalPlans);
      const planName = str(row.name) || "План";
      const payload = {
        name: planName,
        comment: str(row.comment) || null,
        direction: (str(row.direction) === "INCOME" ? "INCOME" : "EXPENSE") as
          | "INCOME"
          | "EXPENSE",
        source: (str(row.source) === "AI" ? "AI" : "MANUAL") as "AI" | "MANUAL",
      };
      try {
        const created = await createPlan(payload);
        planIdMap.set(oldId, created.id);
        counts.plans += 1;
        const closedAtRaw = str(row.closed_at).trim().slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(closedAtRaw)) {
          closedPlanOldIds.set(oldId, closedAtRaw);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(`${msg} (план «${planName}», строка ${i + 1} из ${totalPlans})`);
      }
    }

    // 6. Транзакции. Сначала плановые (чтобы фактические могли сослаться через realizes_planned_id),
    // затем фактические в хронологическом порядке. Автогенерируемые при создании актива транзакции пропускаем.
    const importableTransactions = data.transactions.filter(
      (row) => !isAutoRecreatedTransaction(row)
    );
    const sortedTransactions = sortTransactionsForImport(importableTransactions, data.items);
    const plannedTransactions = sortedTransactions.filter(
      (row) => (str(row.transaction_type) || "ACTUAL").toUpperCase() === "PLANNED"
    );
    const actualTransactions = sortedTransactions.filter(
      (row) => (str(row.transaction_type) || "ACTUAL").toUpperCase() !== "PLANNED"
    );
    const deletedTxJobs: Array<{ newId: number }> = [];
    const totalTx = plannedTransactions.length + actualTransactions.length;
    let txProgress = 0;

    const importTransactionRow = async (row: Record<string, string>) => {
      txProgress += 1;
      report("Транзакции", txProgress, totalTx);
      const oldTxId = num(row.id);
      const primaryItemId = num(row.primary_item_id);
      const primaryCardItemId = num(row.primary_card_item_id);
      const selectedPrimaryOldId =
        primaryCardItemId != null && itemIdMap.has(primaryCardItemId)
          ? primaryCardItemId
          : primaryItemId;
      if (selectedPrimaryOldId == null || !itemIdMap.has(selectedPrimaryOldId)) return;
      const direction = (str(row.direction) || "EXPENSE") as TransactionDirection;
      const txType = ((str(row.transaction_type) || "ACTUAL").toUpperCase() === "PLANNED"
        ? "PLANNED"
        : "ACTUAL") as TransactionType;
      const counterpartyId = num(row.counterparty_id);
      const categoryId = num(row.category_id);
      const relatedItemId = num(row.related_item_id);
      const resolvedRelatedItemId =
        direction === "TRANSFER"
          ? null
          : relatedItemId != null && itemIdMap.has(relatedItemId)
            ? itemIdMap.get(relatedItemId)!
            : null;
      let resolvedCounterpartyItemId: number | null = null;
      if (direction === "TRANSFER") {
        const counterpartyItemId = num(row.counterparty_item_id);
        const counterpartyCardItemId = num(row.counterparty_card_item_id);
        const selectedCounterpartyOldId =
          counterpartyCardItemId != null && itemIdMap.has(counterpartyCardItemId)
            ? counterpartyCardItemId
            : counterpartyItemId;
        if (selectedCounterpartyOldId != null && itemIdMap.has(selectedCounterpartyOldId)) {
          resolvedCounterpartyItemId = itemIdMap.get(selectedCounterpartyOldId)!;
        }
      } else if (num(row.counterparty_item_id) != null) {
        // legacy/аномалия: для не-переводов counterparty_item_id недопустим
      }
      const assetLinkTypeRaw = str(row.asset_link_type);
      const assetLinkType = assetLinkTypeRaw
        ? (assetLinkTypeRaw as TransactionCreate["asset_link_type"])
        : undefined;
      const txDate = str(row.transaction_date) || new Date().toISOString().slice(0, 10);
      const amount = num(row.amount) ?? 0;
      const comment = str(row.comment);
      const txRowInfo = `транзакция ${txProgress} из ${totalTx}, дата ${txDate}, сумма ${amount}${comment ? `, комментарий: ${comment.slice(0, 50)}${comment.length > 50 ? "…" : ""}` : ""}`;
      if (direction === "TRANSFER" && resolvedCounterpartyItemId == null) {
        throw new Error(
          `counterparty_item_id is required for TRANSFER (${txRowInfo}). Для перевода должен быть указан контрагентский счёт в файле и он должен быть импортирован.`
        );
      }
      const parentOldId = num(row.parent_transaction_id);
      const resolvedParentId =
        parentOldId != null && transactionIdMap.has(parentOldId)
          ? transactionIdMap.get(parentOldId)!
          : null;
      const isSplitParent = str(row.is_split_parent).toLowerCase() === "true";
      const rawStatus = str(row.status).trim().toUpperCase();
      let status: TransactionStatus;
      if (txType === "PLANNED") {
        status =
          rawStatus === "SKIPPED"
            ? "SKIPPED"
            : rawStatus === "CONFIRMED"
              ? "CONFIRMED"
              : "UNCONFIRMED";
      } else {
        status = rawStatus === "UNCONFIRMED" ? "UNCONFIRMED" : "CONFIRMED";
      }
      const realizesOldId = num(row.realizes_planned_id);
      const resolvedRealizesId =
        txType === "ACTUAL" && realizesOldId != null && transactionIdMap.has(realizesOldId)
          ? transactionIdMap.get(realizesOldId)!
          : null;
      const txPlanOldId = num(row.plan_id);
      const payload: TransactionCreate = {
        transaction_date: txDate,
        timezone: str(row.timezone).trim() || null,
        primary_item_id: itemIdMap.get(selectedPrimaryOldId)!,
        counterparty_item_id: resolvedCounterpartyItemId,
        counterparty_id:
          direction === "TRANSFER"
            ? null
            : counterpartyId != null && counterpartyIdMap.has(counterpartyId)
              ? counterpartyIdMap.get(counterpartyId)!
              : null,
        amount,
        amount_counterparty: num(row.amount_counterparty) ?? null,
        primary_quantity_lots: num(row.primary_quantity_lots) ?? null,
        counterparty_quantity_lots: num(row.counterparty_quantity_lots) ?? null,
        primary_quantity_units: num(row.primary_quantity_units) ?? null,
        counterparty_quantity_units: num(row.counterparty_quantity_units) ?? null,
        direction,
        transaction_type: txType,
        status,
        category_id:
          direction === "TRANSFER"
            ? null
            : categoryId != null && categoryIdMap.has(categoryId)
              ? categoryIdMap.get(categoryId)!
              : null,
        comment: comment || null,
        related_item_id: resolvedRelatedItemId,
        asset_link_type:
          direction === "TRANSFER"
            ? undefined
            : assetLinkType && resolvedRelatedItemId != null
              ? assetLinkType
              : undefined,
        ...(resolvedParentId != null ? { parent_transaction_id: resolvedParentId } : {}),
        ...(isSplitParent ? { is_split_parent: true } : {}),
        ...(txPlanOldId != null && planIdMap.has(txPlanOldId)
          ? { plan_id: planIdMap.get(txPlanOldId)! }
          : {}),
        ...(resolvedRealizesId != null ? { realizes_planned_id: resolvedRealizesId } : {}),
        ...(parseTransactionSource(str(row.source))
          ? { source: parseTransactionSource(str(row.source)) }
          : {}),
      };
      try {
        const created = await createTransaction(payload);
        if (oldTxId != null) transactionIdMap.set(oldTxId, created.id);
        counts.transactions += 1;
        const deletedRaw = str(row.deleted_at).trim();
        if (/^\d{4}-\d{2}-\d{2}/.test(deletedRaw)) {
          deletedTxJobs.push({ newId: created.id });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(
          msg.includes("counterparty_item_id") ||
            msg.includes("TRANSFER") ||
            msg.includes("Transfer")
            ? `${msg} (${txRowInfo})`
            : msg
        );
      }
    };

    for (const row of plannedTransactions) {
      await importTransactionRow(row);
    }
    for (const row of actualTransactions) {
      await importTransactionRow(row);
    }
    // Мягко удаляем транзакции, помеченные в экспорте как удалённые.
    for (const job of deletedTxJobs) {
      try {
        await deleteTransaction(job.newId);
      } catch {
        // игнорируем ошибку удаления
      }
    }

    // Закрытые планы закрываем после импорта транзакций (иначе к закрытому плану нельзя привязать операции).
    for (const [oldPlanId, closedDate] of closedPlanOldIds) {
      const newPlanId = planIdMap.get(oldPlanId);
      if (newPlanId == null) continue;
      try {
        await updatePlanClosedAt(newPlanId, closedDate);
      } catch {
        // игнорируем ошибку
      }
    }

    // 7. Бюджеты
    const totalGoals = data.goals.length;
    for (let i = 0; i < totalGoals; i++) {
      const row = data.goals[i];
      report("Бюджеты", i + 1, totalGoals);
      const oldBudgetId = num(row.id);
      const categoryId = num(row.category_id);
      if (categoryId == null || !categoryIdMap.has(categoryId)) continue;
      const payload: BudgetCreate = {
        name: str(row.name) || "Бюджет",
        period: (str(row.period) || "MONTHLY") as BudgetPeriod,
        custom_start_date: str(row.custom_start_date) || null,
        custom_end_date: str(row.custom_end_date) || null,
        category_id: categoryIdMap.get(categoryId)!,
        amount: num(row.amount) ?? 0,
        currency_code: str(row.currency_code) || "RUB",
        ...(str(row.source).trim()
          ? { source: str(row.source).trim().toUpperCase() === "AI" ? "AI" : "MANUAL" }
          : {}),
      };
      const created = await createBudget(payload);
      if (oldBudgetId != null) budgetIdMap.set(oldBudgetId, created.id);
      if (str(row.status_reminders_enabled).toLowerCase() === "false") {
        try {
          await updateBudgetReminders(created.id, false);
        } catch {
          // игнорируем ошибку
        }
      }
      counts.goals += 1;
      const deletedAtRaw = str(row.deleted_at).trim().slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(deletedAtRaw)) {
        try {
          await updateBudgetDeletedAt(created.id, deletedAtRaw);
        } catch {
          // игнорируем ошибку
        }
      }
    }

    // 8. Контрольные точки (только для актива, который импортирован или сопоставлен)
    const totalCheckpoints = data.balanceCheckpoints?.length ?? 0;
    for (let i = 0; i < totalCheckpoints; i++) {
      const row = data.balanceCheckpoints[i];
      report("Контрольные точки", i + 1, totalCheckpoints);
      const oldItemId = num(row.item_id);
      const checkpointAt = str(row.checkpoint_at).trim();
      const statedCents = num(row.stated_balance_cents);
      if (oldItemId == null || !itemIdMap.has(oldItemId) || !checkpointAt || statedCents == null) continue;
      const srcRaw = str(row.source).toUpperCase();
      const source =
        srcRaw === "IMPORTED" ? "IMPORTED" : srcRaw === "AI" ? "AI" : "MANUAL";
      try {
        const timezone = str(row.timezone).trim();
        await createBalanceCheckpoint(itemIdMap.get(oldItemId)!, {
          checkpoint_at: checkpointAt,
          timezone: timezone || null,
          stated_balance_cents: statedCents,
          source,
        });
        counts.balanceCheckpoints += 1;
      } catch {
        // пропускаем при ошибке (например, актив не балансовый)
      }
    }

    // 9. Срезы плана (с пересчётом ссылок на новые id планов/транзакций/бюджетов/категорий)
    const snapshotRows = data.planSnapshots ?? [];
    const snapshotItems: PlanSnapshotImportItem[] = [];
    for (const row of snapshotRows) {
      const asOf = str(row.as_of).trim();
      const reasonRaw = str(row.reason).trim();
      const reason =
        reasonRaw === "period_start" || reasonRaw === "on_change" || reasonRaw === "manual"
          ? reasonRaw
          : null;
      if (!asOf || !reason) continue;
      const payloadRaw = str(row.payload).trim();
      if (!payloadRaw) continue;
      let payloadJson: Record<string, unknown>;
      try {
        const parsed = JSON.parse(payloadRaw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
        payloadJson = parsed as Record<string, unknown>;
      } catch {
        continue;
      }
      const remapped = remapSnapshotPayload(payloadJson, {
        plan: planIdMap,
        transaction: transactionIdMap,
        budget: budgetIdMap,
        category: categoryIdMap,
      });
      const periodTypeRaw = str(row.period_type).trim().toUpperCase();
      const periodType =
        periodTypeRaw === "WEEKLY" || periodTypeRaw === "MONTHLY" || periodTypeRaw === "YEARLY"
          ? (periodTypeRaw as "WEEKLY" | "MONTHLY" | "YEARLY")
          : null;
      snapshotItems.push({
        as_of: asOf,
        reason,
        period_type: reason === "period_start" ? periodType : null,
        period_key: reason === "period_start" ? str(row.period_key).trim() || null : null,
        label: str(row.label).trim() || null,
        comment: str(row.comment).trim() || null,
        payload: remapped,
      });
    }
    if (snapshotItems.length > 0) {
      report("Срезы планов", 1, 1);
      const res = await importPlanSnapshots(snapshotItems);
      counts.planSnapshots = res.imported ?? snapshotItems.length;
    }

    invalidateReferenceCache("all");
    report("Готово", 1, 1);
    return { success: true, counts };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    report("Ошибка", 0, 0, message);
    return { success: false, error: message };
  }
}
