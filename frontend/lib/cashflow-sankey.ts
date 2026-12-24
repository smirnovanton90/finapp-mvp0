import type {
  IncomeExpenseStructure,
  StructureOperation,
} from "@/lib/income-expense-structure";
import { transactionDateKey } from "@/lib/timezone";

export type CashflowSankeyNodeKind =
  | "income"
  | "expense"
  | "remainder"
  | "deficit";

export type CashflowSankeyNode = {
  id: string;
  kind: CashflowSankeyNodeKind;
  name: string;
  totalRubCents: number;
  /** Доля в общем потоке (0..1). */
  share: number;
  categoryId: number | null;
  sectorKey: string | null;
  operations: StructureOperation[];
  color: string;
};

export type CashflowSankeyModel = {
  totalFlowRubCents: number;
  incomeRubCents: number;
  expenseRubCents: number;
  balanceRubCents: number;
  remainderRubCents: number;
  deficitRubCents: number;
  incomeOperationsCount: number;
  expenseOperationsCount: number;
  missingRateCount: number;
  leftNodes: CashflowSankeyNode[];
  rightNodes: CashflowSankeyNode[];
};

const INCOME_PALETTE = [
  "#34D399",
  "#2FC7A3",
  "#4FA8DC",
  "#55C2A3",
  "#5B8DEF",
  "#67B7DC",
  "#8BC34A",
  "#45B8B0",
  "#7F5CFF",
  "#A3C76D",
  "#3BAF8F",
  "#6C8FD9",
];

const EXPENSE_PALETTE = [
  "#FB4C4F",
  "#F08A5D",
  "#C95B7E",
  "#E25D5D",
  "#D9A441",
  "#B06AB3",
  "#E77A6A",
  "#D9798C",
  "#8B6FD8",
  "#C9A227",
  "#B85C9E",
  "#9B7EDE",
];

const UNCATEGORIZED_COLOR = "#94A3B8";

export const CASHFLOW_CENTER_COLOR = "#7F5CFF";
export const CASHFLOW_REMAINDER_COLOR = "#55C2A3";
export const CASHFLOW_DEFICIT_COLOR = "#FF8D28";

function hashString(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}

function assignSectorColors(
  sectors: IncomeExpenseStructure["income"]["sectors"],
  direction: "INCOME" | "EXPENSE"
): Map<string, string> {
  const palette = direction === "INCOME" ? INCOME_PALETTE : EXPENSE_PALETTE;
  const used = new Set<number>();
  const colors = new Map<string, string>();
  sectors.forEach((sector, index) => {
    if (sector.categoryId == null) {
      colors.set(sector.key, UNCATEGORIZED_COLOR);
      return;
    }
    let slot = hashString(sector.key) % palette.length;
    let tries = 0;
    while (used.has(slot) && tries < palette.length) {
      slot = (slot + 1) % palette.length;
      tries += 1;
    }
    let color: string;
    if (tries >= palette.length) {
      const hue =
        (index * 137.508 + (direction === "INCOME" ? 140 : 350)) % 360;
      color = `hsl(${hue} 62% 62%)`;
    } else {
      used.add(slot);
      color = palette[slot]!;
    }
    colors.set(sector.key, color);
  });
  return colors;
}

/**
 * Строит модель диаграммы Санкей по фактическим доходам и расходам периода.
 *
 * Все ленты проходят через общий центральный поток: конкретный доход не
 * связывается с конкретной покупкой. Если расходы больше доходов, разница
 * добавляется отдельным входящим потоком «Дефицит периода». Если доходы
 * больше расходов, остаток добавляется исходящим потоком справа.
 */
export function buildCashflowSankey(
  structure: IncomeExpenseStructure
): CashflowSankeyModel {
  const incomeRubCents = structure.income.totalRubCents;
  const expenseRubCents = structure.expense.totalRubCents;
  const balanceRubCents = incomeRubCents - expenseRubCents;
  const totalFlowRubCents = Math.max(incomeRubCents, expenseRubCents);
  const incomeOperationsCount = structure.income.sectors.reduce(
    (sum, sector) => sum + sector.operations.length,
    0
  );
  const expenseOperationsCount = structure.expense.sectors.reduce(
    (sum, sector) => sum + sector.operations.length,
    0
  );

  if (totalFlowRubCents <= 0) {
    return {
      totalFlowRubCents: 0,
      incomeRubCents,
      expenseRubCents,
      balanceRubCents,
      remainderRubCents: 0,
      deficitRubCents: 0,
      incomeOperationsCount,
      expenseOperationsCount,
      missingRateCount: structure.missingRateCount,
      leftNodes: [],
      rightNodes: [],
    };
  }

  const shareOf = (value: number) => value / totalFlowRubCents;
  const incomeColors = assignSectorColors(structure.income.sectors, "INCOME");
  const expenseColors = assignSectorColors(
    structure.expense.sectors,
    "EXPENSE"
  );

  const leftNodes: CashflowSankeyNode[] = structure.income.sectors.map(
    (sector) => ({
      id: `income:${sector.key}`,
      kind: "income",
      name: sector.name,
      totalRubCents: sector.totalRubCents,
      share: shareOf(sector.totalRubCents),
      categoryId: sector.categoryId,
      sectorKey: sector.key,
      operations: sector.operations,
      color: incomeColors.get(sector.key) ?? UNCATEGORIZED_COLOR,
    })
  );

  if (balanceRubCents < 0) {
    const deficitRubCents = -balanceRubCents;
    leftNodes.push({
      id: "deficit",
      kind: "deficit",
      name: "Дефицит периода",
      totalRubCents: deficitRubCents,
      share: shareOf(deficitRubCents),
      categoryId: null,
      sectorKey: null,
      operations: [],
      color: CASHFLOW_DEFICIT_COLOR,
    });
  }

  const rightNodes: CashflowSankeyNode[] = structure.expense.sectors.map(
    (sector) => ({
      id: `expense:${sector.key}`,
      kind: "expense",
      name: sector.name,
      totalRubCents: sector.totalRubCents,
      share: shareOf(sector.totalRubCents),
      categoryId: sector.categoryId,
      sectorKey: sector.key,
      operations: sector.operations,
      color: expenseColors.get(sector.key) ?? UNCATEGORIZED_COLOR,
    })
  );

  if (balanceRubCents > 0) {
    rightNodes.push({
      id: "remainder",
      kind: "remainder",
      name: "Остаток",
      totalRubCents: balanceRubCents,
      share: shareOf(balanceRubCents),
      categoryId: null,
      sectorKey: null,
      operations: [],
      color: CASHFLOW_REMAINDER_COLOR,
    });
  }

  return {
    totalFlowRubCents,
    incomeRubCents,
    expenseRubCents,
    balanceRubCents,
    remainderRubCents: Math.max(0, balanceRubCents),
    deficitRubCents: Math.max(0, -balanceRubCents),
    incomeOperationsCount,
    expenseOperationsCount,
    missingRateCount: structure.missingRateCount,
    leftNodes,
    rightNodes,
  };
}

export function collectCashflowOperations(
  nodes: CashflowSankeyNode[]
): StructureOperation[] {
  return nodes
    .flatMap((node) => node.operations)
    .sort((a, b) => {
      const da = transactionDateKey(a.tx.transaction_date, a.tx.timezone);
      const db = transactionDateKey(b.tx.transaction_date, b.tx.timezone);
      if (da !== db) return db.localeCompare(da);
      return b.tx.id - a.tx.id;
    });
}

export function formatSankeyShare(value: number, total: number) {
  if (total <= 0 || value <= 0) return "0%";
  const percent = (value / total) * 100;
  if (percent > 0 && percent < 0.1) return "<0,1%";
  const formatted = new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(percent);
  return `${formatted}%`;
}

export function getCashflowNodeKindLabel(kind: CashflowSankeyNodeKind) {
  if (kind === "income") return "Источник дохода";
  if (kind === "expense") return "Категория расходов";
  if (kind === "remainder") return "Исходящий поток";
  return "Входящий поток";
}
