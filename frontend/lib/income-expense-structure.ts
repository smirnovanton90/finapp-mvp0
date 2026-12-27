import {
  convertMinorBetweenCurrencies,
  getCurrencyRateForDate,
} from "@/lib/currency";
import type { CategoryNode } from "@/lib/categories";
import type { FxRateOut, ItemOut, TransactionOut } from "@/lib/api";
import { transactionDateKey } from "@/lib/timezone";

export type IncomeExpenseDirection = "INCOME" | "EXPENSE";

export type StructureOperation = {
  tx: TransactionOut;
  /** Сумма в рублях по курсу на дату операции (положительная, копейки). */
  rubCents: number;
  categoryId: number | null;
  categoryPath: string[];
  leafCategoryName: string | null;
};

export type StructureSubcategory = {
  id: number;
  name: string;
  totalRubCents: number;
  operationsCount: number;
  children: StructureSubcategory[];
};

export type StructureSector = {
  key: string;
  categoryId: number | null;
  name: string;
  totalRubCents: number;
  operations: StructureOperation[];
  subcategories: StructureSubcategory[];
};

export type IncomeExpenseSideStructure = {
  totalRubCents: number;
  sectors: StructureSector[];
};

export type IncomeExpenseStructure = {
  income: IncomeExpenseSideStructure;
  expense: IncomeExpenseSideStructure;
  missingRateCount: number;
};

export type StructureBudgetEntry = {
  budgetId: number;
  categoryId: number;
  direction: IncomeExpenseDirection;
  amountRubCents: number;
};

export type CalendarMonthRange = {
  startKey: string;
  endKey: string;
};

function pad2(value: number) {
  return String(value).padStart(2, "0");
}

function monthRange(year: number, monthIndex: number): CalendarMonthRange {
  const startKey = `${year}-${pad2(monthIndex + 1)}-01`;
  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  const endKey = `${year}-${pad2(monthIndex + 1)}-${pad2(lastDay)}`;
  return { startKey, endKey };
}

/** Последний полный календарный месяц перед датой `todayKey`. */
export function getLastFullCalendarMonthRange(
  todayKey: string
): CalendarMonthRange {
  const [yearRaw, monthRaw] = todayKey.split("-").map(Number);
  const year = Number.isFinite(yearRaw) ? yearRaw : new Date().getFullYear();
  const month = Number.isFinite(monthRaw) ? monthRaw : new Date().getMonth() + 1;
  const prevMonthIndex = month - 2;
  const date = new Date(year, prevMonthIndex, 1);
  return monthRange(date.getFullYear(), date.getMonth());
}

export function getCurrentCalendarMonthRange(
  todayKey: string
): CalendarMonthRange {
  const [yearRaw, monthRaw] = todayKey.split("-").map(Number);
  const year = Number.isFinite(yearRaw) ? yearRaw : new Date().getFullYear();
  const month = Number.isFinite(monthRaw) ? monthRaw : new Date().getMonth() + 1;
  return monthRange(year, month - 1);
}

export function buildCategoryNodeIndex(nodes: CategoryNode[]) {
  const map = new Map<number, CategoryNode>();
  const walk = (items: CategoryNode[]) => {
    items.forEach((item) => {
      map.set(item.id, item);
      if (item.children?.length) walk(item.children);
    });
  };
  walk(nodes);
  return map;
}

export function buildCategoryTrailResolver(
  categoryById: Map<number, CategoryNode>
) {
  const cache = new Map<number, CategoryNode[]>();
  return (categoryId: number): CategoryNode[] => {
    const cached = cache.get(categoryId);
    if (cached) return cached;
    const trail: CategoryNode[] = [];
    const seen = new Set<number>();
    let current = categoryById.get(categoryId);
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      trail.push(current);
      const parentId = current.parent_id ?? null;
      if (parentId == null) break;
      current = categoryById.get(parentId);
    }
    const result = trail.reverse();
    cache.set(categoryId, result);
    return result;
  };
}

export function getOperationRubCents(
  tx: TransactionOut,
  itemsById: Map<number, ItemOut>,
  ratesByDate: Record<string, FxRateOut[]>,
  baseCurrency = "RUB"
): number | null {
  const dateKey = transactionDateKey(tx.transaction_date, tx.timezone);
  if (!dateKey) return null;
  const currencyCode = (
    itemsById.get(tx.primary_item_id)?.currency_code ?? "RUB"
  ).toUpperCase();
  return convertMinorBetweenCurrencies(
    tx.amount,
    currencyCode,
    baseCurrency,
    (code) => getCurrencyRateForDate(ratesByDate, dateKey, code)
  );
}

type MutableSubcategory = StructureSubcategory & {
  childById: Map<number, MutableSubcategory>;
};

function newSubcategory(id: number, name: string): MutableSubcategory {
  return {
    id,
    name,
    totalRubCents: 0,
    operationsCount: 0,
    children: [],
    childById: new Map(),
  };
}

function finalizeSubcategories(nodes: MutableSubcategory[]): StructureSubcategory[] {
  return nodes
    .map((node) => ({
      id: node.id,
      name: node.name,
      totalRubCents: node.totalRubCents,
      operationsCount: node.operationsCount,
      children: finalizeSubcategories(Array.from(node.childById.values())),
    }))
    .sort(
      (a, b) =>
        b.totalRubCents - a.totalRubCents ||
        a.name.localeCompare(b.name, "ru", { sensitivity: "base" })
    );
}

const UNCATEGORIZED_KEY = "uncategorized";
const UNCATEGORIZED_NAME = "Без категории";

function buildSide(
  direction: IncomeExpenseDirection,
  transactions: TransactionOut[],
  rangeStartKey: string,
  rangeEndKey: string,
  itemsById: Map<number, ItemOut>,
  ratesByDate: Record<string, FxRateOut[]>,
  resolveTrail: (categoryId: number) => CategoryNode[],
  onMissingRate: () => void,
  baseCurrency: string,
  resolveTransactionDateKey: ((tx: TransactionOut) => string | null) | undefined,
  budgetEntries: StructureBudgetEntry[]
): IncomeExpenseSideStructure {
  type MutableSector = {
    key: string;
    categoryId: number | null;
    name: string;
    totalRubCents: number;
    operations: StructureOperation[];
    subRootById: Map<number, MutableSubcategory>;
  };

  const sectorsByKey = new Map<string, MutableSector>();

  const getSector = (categoryId: number | null, name: string): MutableSector => {
    const key = categoryId == null ? UNCATEGORIZED_KEY : `cat:${categoryId}`;
    let sector = sectorsByKey.get(key);
    if (!sector) {
      sector = {
        key,
        categoryId,
        name,
        totalRubCents: 0,
        operations: [],
        subRootById: new Map(),
      };
      sectorsByKey.set(key, sector);
    }
    return sector;
  };

  const addSubcategoryValue = (
    sector: MutableSector,
    trail: CategoryNode[],
    rubCents: number,
    operationsDelta = 1
  ) => {
    let levelMap = sector.subRootById;
    for (const node of trail) {
      let sub = levelMap.get(node.id);
      if (!sub) {
        sub = newSubcategory(node.id, node.name);
        levelMap.set(node.id, sub);
      }
      sub.totalRubCents += rubCents;
      sub.operationsCount += operationsDelta;
      levelMap = sub.childById;
    }
  };

  transactions.forEach((tx) => {
    if (tx.is_split_parent) return;
    if (tx.direction !== direction) return;
    if (!resolveTransactionDateKey && tx.transaction_type !== "ACTUAL") {
      return;
    }
    const dateKey = resolveTransactionDateKey
      ? resolveTransactionDateKey(tx)
      : transactionDateKey(tx.transaction_date, tx.timezone);
    if (!dateKey || dateKey < rangeStartKey || dateKey > rangeEndKey) return;
    const rubCents = getOperationRubCents(
      tx,
      itemsById,
      ratesByDate,
      baseCurrency
    );
    if (rubCents === null) {
      onMissingRate();
      return;
    }
    const amount = Math.abs(rubCents);
    if (amount <= 0) return;

    const trail =
      tx.category_id != null ? resolveTrail(tx.category_id) : [];
    const top = trail[0] ?? null;
    const sector =
      top != null
        ? getSector(top.id, top.name)
        : getSector(null, UNCATEGORIZED_NAME);

    const operation: StructureOperation = {
      tx,
      rubCents: amount,
      categoryId: tx.category_id ?? null,
      categoryPath:
        trail.length > 0
          ? trail.map((node) => node.name)
          : [UNCATEGORIZED_NAME],
      leafCategoryName:
        trail.length > 0 ? trail[trail.length - 1]!.name : null,
    };
    sector.operations.push(operation);
    sector.totalRubCents += amount;

    if (trail.length > 1) {
      addSubcategoryValue(sector, trail.slice(1), amount);
    }
  });

  budgetEntries.forEach((entry) => {
    if (entry.direction !== direction) return;
    const amount = Math.abs(entry.amountRubCents);
    if (amount <= 0) return;
    const trail = resolveTrail(entry.categoryId);
    if (trail.length === 0) return;
    const top = trail[0]!;
    const sector = getSector(top.id, top.name);
    sector.totalRubCents += amount;
    if (trail.length > 1) {
      addSubcategoryValue(sector, trail.slice(1), amount, 0);
    }
  });

  const sectors: StructureSector[] = Array.from(sectorsByKey.values())
    .map((sector) => ({
      key: sector.key,
      categoryId: sector.categoryId,
      name: sector.name,
      totalRubCents: sector.totalRubCents,
      operations: [...sector.operations].sort((a, b) => {
        const da = transactionDateKey(a.tx.transaction_date, a.tx.timezone);
        const db = transactionDateKey(b.tx.transaction_date, b.tx.timezone);
        if (da !== db) return db.localeCompare(da);
        return b.tx.id - a.tx.id;
      }),
      subcategories: finalizeSubcategories(
        Array.from(sector.subRootById.values())
      ),
    }))
    .sort((a, b) => {
      const aUnc = a.categoryId == null ? 1 : 0;
      const bUnc = b.categoryId == null ? 1 : 0;
      if (aUnc !== bUnc) return aUnc - bUnc;
      return (
        b.totalRubCents - a.totalRubCents ||
        a.name.localeCompare(b.name, "ru", { sensitivity: "base" })
      );
    });

  return {
    totalRubCents: sectors.reduce((sum, sector) => sum + sector.totalRubCents, 0),
    sectors,
  };
}

export function buildIncomeExpenseStructure(params: {
  transactions: TransactionOut[];
  rangeStartKey: string;
  rangeEndKey: string;
  itemsById: Map<number, ItemOut>;
  categoryById: Map<number, CategoryNode>;
  ratesByDate: Record<string, FxRateOut[]>;
  baseCurrency?: string;
  resolveTransactionDateKey?: (tx: TransactionOut) => string | null;
  budgetEntries?: StructureBudgetEntry[];
}): IncomeExpenseStructure {
  const {
    transactions,
    rangeStartKey,
    rangeEndKey,
    itemsById,
    categoryById,
    ratesByDate,
    baseCurrency = "RUB",
    resolveTransactionDateKey,
    budgetEntries = [],
  } = params;
  const resolveTrail = buildCategoryTrailResolver(categoryById);
  let missingRateCount = 0;
  const onMissingRate = () => {
    missingRateCount += 1;
  };
  const income = buildSide(
    "INCOME",
    transactions,
    rangeStartKey,
    rangeEndKey,
    itemsById,
    ratesByDate,
    resolveTrail,
    onMissingRate,
    baseCurrency,
    resolveTransactionDateKey,
    budgetEntries
  );
  const expense = buildSide(
    "EXPENSE",
    transactions,
    rangeStartKey,
    rangeEndKey,
    itemsById,
    ratesByDate,
    resolveTrail,
    onMissingRate,
    baseCurrency,
    resolveTransactionDateKey,
    budgetEntries
  );
  return { income, expense, missingRateCount };
}
