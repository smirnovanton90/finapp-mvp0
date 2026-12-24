"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  CircleHelp,
  PiggyBank,
  TrendingDown,
  X,
} from "lucide-react";
import { CategoryIconImage } from "@/components/category-icon-image";
import { CurrencyChip } from "@/components/currency-chip";
import { CHIP_SHELL_CLASS } from "@/components/selection-chip";
import {
  formatSankeyShare,
  getCashflowNodeKindLabel,
  type CashflowSankeyModel,
  type CashflowSankeyNode,
} from "@/lib/cashflow-sankey";
import type { StructureSubcategory } from "@/lib/income-expense-structure";
import type { CategoryLookup } from "@/lib/categories";
import { buildCashflowTransactionsHref } from "@/lib/cashflow-buckets";
import {
  ACCENT,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  PLACEHOLDER_COLOR_DARK,
  TX_HEADER_EXPENSE_BG,
  TX_HEADER_INCOME_BG,
} from "@/lib/colors";
import {
  ASSET_SECTION_GRADIENT,
  INCOME_SECTION_GRADIENT,
  LIABILITY_SECTION_GRADIENT,
} from "@/lib/gradients";
import { formatAmount } from "@/lib/item-utils";
import { cn } from "@/lib/utils";

type BreakdownNode = {
  key: string;
  categoryId: number | null;
  name: string;
  totalRubCents: number;
  children: BreakdownNode[];
};

function mapSubcategories(nodes: StructureSubcategory[]): BreakdownNode[] {
  return nodes.map((node) => ({
    key: `sub:${node.id}`,
    categoryId: node.id,
    name: node.name,
    totalRubCents: node.totalRubCents,
    children: mapSubcategories(node.children),
  }));
}

function mapTopLevelCategories(nodes: CashflowSankeyNode[]): BreakdownNode[] {
  return nodes
    .filter((node) => node.kind === "income" || node.kind === "expense")
    .map((node) => ({
      key: `top:${node.id}`,
      categoryId: node.categoryId,
      name: node.name,
      totalRubCents: node.totalRubCents,
      children: mapSubcategories(node.subcategories),
    }));
}

function BreakdownTree({
  nodes,
  totalRubCents,
  direction,
  categoryLookup,
  apiBase,
  expandedKeys,
  onToggleKey,
  rangeStartKey,
  rangeEndKey,
}: {
  nodes: BreakdownNode[];
  totalRubCents: number;
  direction: "INCOME" | "EXPENSE";
  categoryLookup: CategoryLookup;
  apiBase: string;
  expandedKeys: Set<string>;
  onToggleKey: (key: string) => void;
  rangeStartKey: string;
  rangeEndKey: string;
}) {
  if (nodes.length === 0) return null;
  const headerBg =
    direction === "INCOME" ? TX_HEADER_INCOME_BG : TX_HEADER_EXPENSE_BG;
  const formatCategoryValue = (value: number) =>
    direction === "EXPENSE"
      ? `−${formatAmount(value)}`
      : formatAmount(value);
  const genitiveLabel = direction === "INCOME" ? "доходов" : "расходов";

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {nodes.map((node) => {
        const hasChildren = node.children.length > 0;
        const isExpanded = expandedKeys.has(node.key);
        const href = buildCashflowTransactionsHref({
          direction,
          bucket: "actual",
          periodStartKey: rangeStartKey,
          periodEndKey: rangeEndKey,
          ...(node.categoryId == null
            ? { uncategorized: true }
            : { categoryId: node.categoryId }),
        });
        const share = formatSankeyShare(node.totalRubCents, totalRubCents);
        return (
          <article
            key={node.key}
            className="flex w-full min-w-0 flex-col overflow-hidden rounded-[10px] text-left"
          >
            <div
              className="flex min-w-0 items-center gap-2 px-4 py-3 sm:gap-3"
              style={{ backgroundColor: headerBg }}
            >
              <Link
                href={href}
                className="flex min-w-0 flex-1 items-center gap-2 rounded-[6px] text-left transition-transform active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7F5CFF] sm:gap-3"
                aria-label={`${node.name}: ${formatCategoryValue(node.totalRubCents)} рублей, ${share} от ${genitiveLabel}`}
              >
                {node.categoryId != null ? (
                  <CategoryIconImage
                    categoryId={node.categoryId}
                    categoryLookup={categoryLookup}
                    apiBase={apiBase}
                    size={36}
                    className="size-9 shrink-0 rounded-[8px] object-contain"
                    fallbackIconColor={ACCENT}
                  />
                ) : (
                  <CircleHelp
                    className="size-5 shrink-0"
                    style={{ color: "rgba(255,255,255,0.6)" }}
                    strokeWidth={1.5}
                    aria-hidden
                  />
                )}
                <span
                  className="min-w-0 flex-1 overflow-hidden"
                  style={{
                    WebkitMaskImage:
                      "linear-gradient(to right, #000 calc(100% - 20px), transparent 100%)",
                    maskImage:
                      "linear-gradient(to right, #000 calc(100% - 20px), transparent 100%)",
                  }}
                >
                  <span
                    className="block overflow-hidden whitespace-nowrap text-base font-semibold leading-[18px]"
                    style={{ color: ACTIVE_TEXT_DARK }}
                    title={node.name}
                  >
                    {node.name}
                  </span>
                </span>
                <span className="flex shrink-0 flex-nowrap items-center justify-end gap-x-1 sm:gap-x-1.5">
                  <span
                    className="whitespace-nowrap text-sm font-semibold leading-tight tabular-nums sm:text-base"
                    style={{ color: "rgba(255,255,255,0.95)" }}
                  >
                    {formatCategoryValue(node.totalRubCents)}
                  </span>
                  <CurrencyChip code="RUB" className="shrink-0" />
                  <span
                    className={cn(CHIP_SHELL_CLASS, "tabular-nums")}
                    style={{
                      backgroundColor: "rgba(148, 163, 184, 0.22)",
                      color: "rgba(255, 255, 255, 0.75)",
                    }}
                  >
                    {share}
                  </span>
                </span>
              </Link>
              {hasChildren ? (
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  aria-label={
                    isExpanded
                      ? "Свернуть подкатегории"
                      : "Развернуть подкатегории"
                  }
                  className="grid size-9 shrink-0 place-items-center rounded-[9px] active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                  onClick={(event) => {
                    event.stopPropagation();
                    onToggleKey(node.key);
                  }}
                >
                  {isExpanded ? (
                    <ChevronUp
                      className="size-5"
                      style={{ color: ACTIVE_TEXT_DARK }}
                      aria-hidden
                    />
                  ) : (
                    <ChevronDown
                      className="size-5"
                      style={{ color: ACTIVE_TEXT_DARK }}
                      aria-hidden
                    />
                  )}
                </button>
              ) : null}
            </div>
            {hasChildren && isExpanded ? (
              <div
                className="flex min-w-0 flex-col gap-3 px-4 py-3"
                style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
              >
                <BreakdownTree
                  nodes={node.children}
                  totalRubCents={totalRubCents}
                  direction={direction}
                  categoryLookup={categoryLookup}
                  apiBase={apiBase}
                  expandedKeys={expandedKeys}
                  onToggleKey={onToggleKey}
                  rangeStartKey={rangeStartKey}
                  rangeEndKey={rangeEndKey}
                />
              </div>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}

export function CashflowSankeyDetails({
  node,
  model,
  categoryLookup,
  apiBase,
  rangeStartKey,
  rangeEndKey,
  onClear,
}: {
  node: CashflowSankeyNode;
  model: CashflowSankeyModel;
  categoryLookup: CategoryLookup;
  apiBase: string;
  rangeStartKey: string;
  rangeEndKey: string;
  onClear: () => void;
}) {
  const isDerived = node.kind === "remainder" || node.kind === "deficit";
  const [derivedTab, setDerivedTab] = useState<"income" | "expense">(
    node.kind === "deficit" ? "expense" : "income"
  );
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(
    () => new Set()
  );
  const share = formatSankeyShare(node.totalRubCents, model.totalFlowRubCents);
  const headerGradient =
    node.kind === "income"
      ? INCOME_SECTION_GRADIENT
      : node.kind === "remainder"
        ? ASSET_SECTION_GRADIENT
        : LIABILITY_SECTION_GRADIENT;

  const toggleKey = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const categorySubcategories = useMemo(
    () => (isDerived ? [] : mapSubcategories(node.subcategories)),
    [isDerived, node.subcategories]
  );

  const derivedCategories = useMemo(() => {
    if (!isDerived) return null;
    return {
      income: mapTopLevelCategories(
        model.leftNodes.filter((item) => item.kind === "income")
      ),
      expense: mapTopLevelCategories(
        model.rightNodes.filter((item) => item.kind === "expense")
      ),
    };
  }, [isDerived, model]);

  const categoryHref = !isDerived
    ? buildCashflowTransactionsHref({
        direction: node.kind === "income" ? "INCOME" : "EXPENSE",
        bucket: "actual",
        periodStartKey: rangeStartKey,
        periodEndKey: rangeEndKey,
        ...(node.categoryId == null
          ? { uncategorized: true }
          : { categoryId: node.categoryId }),
      })
    : null;

  const derivedNodes = derivedCategories
    ? derivedCategories[derivedTab]
    : [];
  const derivedDirection: "INCOME" | "EXPENSE" =
    derivedTab === "income" ? "INCOME" : "EXPENSE";
  const derivedTotalRubCents =
    derivedTab === "income"
      ? model.incomeRubCents
      : model.expenseRubCents;
  const derivedHref = derivedCategories
    ? buildCashflowTransactionsHref({
        direction: derivedDirection,
        bucket: "actual",
        periodStartKey: rangeStartKey,
        periodEndKey: rangeEndKey,
      })
    : null;

  return (
    <div className="min-w-0 overflow-hidden rounded-[10px]">
      <div
        className="flex min-w-0 items-center gap-1 px-4 py-3 sm:gap-2"
        style={{ background: headerGradient }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
          <span
            className="size-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: node.color }}
            aria-hidden
          />
          {node.kind === "income" || node.kind === "expense" ? (
            node.categoryId != null ? (
              <CategoryIconImage
                categoryId={node.categoryId}
                categoryLookup={categoryLookup}
                apiBase={apiBase}
                size={28}
                className="size-6 shrink-0 rounded-[6px] object-contain sm:size-7 sm:rounded-[8px]"
                fallbackIconColor={ACCENT}
              />
            ) : (
              <CircleHelp
                className="size-5 shrink-0 sm:size-6"
                style={{ color: "rgba(255,255,255,0.7)" }}
                strokeWidth={1.5}
                aria-hidden
              />
            )
          ) : node.kind === "remainder" ? (
            <PiggyBank
              className="size-5 shrink-0 sm:size-6"
              style={{ color: "rgba(255,255,255,0.92)" }}
              strokeWidth={1.8}
              aria-hidden
            />
          ) : (
            <TrendingDown
              className="size-5 shrink-0 sm:size-6"
              style={{ color: "rgba(255,255,255,0.92)" }}
              strokeWidth={1.8}
              aria-hidden
            />
          )}
          <span className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
            <span
              className="min-w-0 flex-1 overflow-hidden"
              style={{
                WebkitMaskImage:
                  "linear-gradient(to right, #000 calc(100% - 20px), transparent 100%)",
                maskImage:
                  "linear-gradient(to right, #000 calc(100% - 20px), transparent 100%)",
              }}
            >
              <span
                className="block overflow-hidden whitespace-nowrap text-base font-medium leading-tight sm:text-lg"
                style={{ color: "rgba(255,255,255,0.95)" }}
                title={node.name}
              >
                {node.name}
              </span>
            </span>
            <span className="flex shrink-0 flex-nowrap items-center gap-x-1 sm:justify-end sm:gap-x-1.5">
              <span
                className="whitespace-nowrap text-sm font-semibold leading-tight tabular-nums sm:text-xl md:text-2xl"
                style={{ color: "rgba(255,255,255,0.95)" }}
              >
                {formatAmount(node.totalRubCents)}
              </span>
              <CurrencyChip code="RUB" className="shrink-0" />
              <span
                className={cn(CHIP_SHELL_CLASS, "tabular-nums")}
                style={{
                  backgroundColor: "rgba(148, 163, 184, 0.22)",
                  color: "rgba(255, 255, 255, 0.78)",
                }}
                title={`${share} от общего потока`}
              >
                {share}
              </span>
            </span>
          </span>
        </div>
        <button
          type="button"
          onClick={onClear}
          aria-label="Скрыть детали"
          className="grid size-9 shrink-0 place-items-center rounded-[9px] active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
        >
          <X
            className="size-5"
            style={{ color: "rgba(255,255,255,0.85)" }}
            aria-hidden
          />
        </button>
      </div>

      <div
        className="flex min-w-0 flex-col gap-3 px-4 py-3"
        style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
      >
        {isDerived && derivedCategories && derivedHref ? (
          <>
            <p
              className="text-sm leading-5"
              style={{ color: PLACEHOLDER_COLOR_DARK }}
            >
              {node.kind === "remainder"
                ? "Остаток — расчётная разница между доходами и расходами периода. Отдельной операции у него нет, поэтому остаток не привязан к конкретным доходам или покупкам."
                : "Дефицит периода — расчётная разница: расходы превышают доходы. Это не отдельный доход и не операция, а сумма, которой не хватило для покрытия расходов."}
            </p>
            <div
              className="flex min-w-0 gap-1 rounded-[10px] p-1"
              style={{ backgroundColor: "rgba(255,255,255,0.05)" }}
              role="tablist"
              aria-label="Категории периода"
            >
              {(["income", "expense"] as const).map((side) => {
                const active = derivedTab === side;
                return (
                  <button
                    key={side}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setDerivedTab(side)}
                    className="flex min-h-9 min-w-0 flex-1 items-center justify-center gap-2 rounded-lg px-2.5 text-xs font-medium transition-[transform,filter] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 sm:text-sm"
                    style={{
                      background: active
                        ? side === "income"
                          ? INCOME_SECTION_GRADIENT
                          : LIABILITY_SECTION_GRADIENT
                        : "transparent",
                      color: active
                        ? "rgba(255,255,255,0.95)"
                        : PLACEHOLDER_COLOR_DARK,
                    }}
                  >
                    <span className="truncate">
                      {side === "income" ? "Доходы" : "Расходы"}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex min-w-0 flex-wrap items-end justify-between gap-2">
              <div className="min-w-0">
                <span
                  className="block text-[11px] font-medium leading-4"
                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                >
                  {getCashflowNodeKindLabel(node.kind)}
                </span>
                <h4
                  className="text-sm font-semibold leading-5"
                  style={{ color: ACTIVE_TEXT_DARK }}
                >
                  Категории{" "}
                  <span style={{ color: PLACEHOLDER_COLOR_DARK }}>
                    ({derivedNodes.length})
                  </span>
                </h4>
              </div>
              <Link
                href={derivedHref}
                className="inline-flex items-center gap-1 rounded-[8px] px-1.5 py-1 text-xs font-medium transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7F5CFF]/70"
                style={{ color: "#B7A8FF" }}
              >
                Открыть в операциях
                <ArrowUpRight className="size-3.5" aria-hidden />
              </Link>
            </div>
            {derivedNodes.length > 0 ? (
              <BreakdownTree
                key={derivedTab}
                nodes={derivedNodes}
                totalRubCents={derivedTotalRubCents}
                direction={derivedDirection}
                categoryLookup={categoryLookup}
                apiBase={apiBase}
                expandedKeys={expandedKeys}
                onToggleKey={toggleKey}
                rangeStartKey={rangeStartKey}
                rangeEndKey={rangeEndKey}
              />
            ) : (
              <p
                className="px-1 py-1 text-xs leading-4"
                style={{ color: PLACEHOLDER_COLOR_DARK }}
              >
                {derivedTab === "income"
                  ? "За период нет фактических доходов."
                  : "За период нет фактических расходов."}
              </p>
            )}
          </>
        ) : (
          <>
            <div className="flex min-w-0 flex-wrap items-end justify-between gap-2">
              <div className="min-w-0">
                <span
                  className="block text-[11px] font-medium leading-4"
                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                >
                  {getCashflowNodeKindLabel(node.kind)}
                </span>
                <h4
                  className="text-sm font-semibold leading-5"
                  style={{ color: ACTIVE_TEXT_DARK }}
                >
                  Подкатегории{" "}
                  <span style={{ color: PLACEHOLDER_COLOR_DARK }}>
                    ({node.subcategories.length})
                  </span>
                </h4>
              </div>
              {categoryHref ? (
                <Link
                  href={categoryHref}
                  className="inline-flex items-center gap-1 rounded-[8px] px-1.5 py-1 text-xs font-medium transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7F5CFF]/70"
                  style={{ color: "#B7A8FF" }}
                >
                  Открыть в операциях
                  <ArrowUpRight className="size-3.5" aria-hidden />
                </Link>
              ) : null}
            </div>
            {categorySubcategories.length > 0 ? (
              <BreakdownTree
                nodes={categorySubcategories}
                totalRubCents={
                  node.kind === "income"
                    ? model.incomeRubCents
                    : model.expenseRubCents
                }
                direction={node.kind === "income" ? "INCOME" : "EXPENSE"}
                categoryLookup={categoryLookup}
                apiBase={apiBase}
                expandedKeys={expandedKeys}
                onToggleKey={toggleKey}
                rangeStartKey={rangeStartKey}
                rangeEndKey={rangeEndKey}
              />
            ) : (
              <p
                className="px-1 py-1 text-xs leading-4"
                style={{ color: PLACEHOLDER_COLOR_DARK }}
              >
                У категории нет подкатегорий — все операции относятся к ней
                целиком.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
