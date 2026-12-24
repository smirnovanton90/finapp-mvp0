"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  CircleHelp,
  PiggyBank,
  TrendingDown,
  X,
} from "lucide-react";
import { CategoryIconImage } from "@/components/category-icon-image";
import { CurrencyChip } from "@/components/currency-chip";
import { CHIP_SHELL_CLASS } from "@/components/selection-chip";
import {
  collectCashflowOperations,
  formatSankeyShare,
  getCashflowNodeKindLabel,
  type CashflowSankeyModel,
  type CashflowSankeyNode,
} from "@/lib/cashflow-sankey";
import type { CounterpartyOut, ItemOut } from "@/lib/api";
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
import { buildCounterpartyDisplayName } from "@/lib/counterparty-utils";
import {
  ASSET_SECTION_GRADIENT,
  INCOME_SECTION_GRADIENT,
  LIABILITY_SECTION_GRADIENT,
} from "@/lib/gradients";
import { formatAmount } from "@/lib/item-utils";
import {
  formatTransactionDateLabel,
  formatTransactionTimeLabel,
  transactionDateKey,
} from "@/lib/timezone";
import { cn } from "@/lib/utils";

function pluralOperations(count: number) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return "операция";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return "операции";
  }
  return "операций";
}

function OperationRow({
  operation,
  categoryLookup,
  itemsById,
  counterpartiesById,
  apiBase,
}: {
  operation: CashflowSankeyNode["operations"][number];
  categoryLookup: CategoryLookup;
  itemsById: Map<number, ItemOut>;
  counterpartiesById: Map<number, CounterpartyOut>;
  apiBase: string;
}) {
  const { tx } = operation;
  const isIncome = tx.direction === "INCOME";
  const displayItemId = tx.primary_card_item_id ?? tx.primary_item_id;
  const item = itemsById.get(displayItemId);
  const counterparty =
    tx.counterparty_id != null
      ? counterpartiesById.get(tx.counterparty_id) ?? null
      : null;
  const counterpartyName = counterparty
    ? buildCounterpartyDisplayName(counterparty)
    : null;
  const comment = tx.comment?.trim() || "";
  const dateLabel = formatTransactionDateLabel(
    tx.transaction_date,
    tx.timezone
  );
  const timeLabel = formatTransactionTimeLabel(tx.transaction_date, tx.timezone);
  const categoryLabel =
    operation.categoryPath.length > 0
      ? operation.categoryPath.join(" › ")
      : "Без категории";
  const currencyCode = (item?.currency_code ?? "RUB").toUpperCase();
  const foreignAmount =
    currencyCode !== "RUB"
      ? `${formatAmount(tx.amount)} ${currencyCode}`
      : null;
  const itemName = item?.name || "Счёт не указан";
  const dateKey = transactionDateKey(tx.transaction_date, tx.timezone);

  return (
    <Link
      href={`/transactions/${tx.id}`}
      className="flex min-w-0 items-center gap-2.5 rounded-[10px] px-3 py-3 transition-[filter,transform] hover:brightness-110 active:scale-[0.995] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 sm:gap-3 sm:px-4"
      style={{
        backgroundColor: isIncome
          ? TX_HEADER_INCOME_BG
          : TX_HEADER_EXPENSE_BG,
      }}
    >
      {operation.categoryId != null ? (
        <CategoryIconImage
          categoryId={operation.categoryId}
          categoryLookup={categoryLookup}
          apiBase={apiBase}
          size={32}
          className="size-8 shrink-0 rounded-[7px] object-contain sm:size-9 sm:rounded-[8px]"
          fallbackIconColor={ACCENT}
        />
      ) : (
        <CircleHelp
          className="size-5 shrink-0 sm:size-6"
          style={{ color: "rgba(255,255,255,0.6)" }}
          strokeWidth={1.6}
          aria-hidden
        />
      )}
      <span className="min-w-0 flex-1">
        <span
          className="block truncate text-sm font-semibold leading-tight sm:text-base"
          style={{ color: "rgba(255,255,255,0.95)" }}
          title={categoryLabel}
        >
          {categoryLabel}
        </span>
        <span
          className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] leading-4"
          style={{ color: "rgba(255,255,255,0.55)" }}
        >
          <span className="whitespace-nowrap" title={dateKey}>
            {dateLabel}
            {timeLabel ? `, ${timeLabel}` : ""}
          </span>
          <span aria-hidden>·</span>
          <span className="max-w-full truncate" title={itemName}>
            {itemName}
          </span>
          {counterpartyName ? (
            <>
              <span aria-hidden>·</span>
              <span className="max-w-full truncate" title={counterpartyName}>
                {counterpartyName}
              </span>
            </>
          ) : null}
          {comment ? (
            <>
              <span aria-hidden>·</span>
              <span className="min-w-0 max-w-full truncate" title={comment}>
                {comment}
              </span>
            </>
          ) : null}
          {foreignAmount ? (
            <>
              <span aria-hidden>·</span>
              <span className="whitespace-nowrap">{foreignAmount}</span>
            </>
          ) : null}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        <span
          className="whitespace-nowrap text-sm font-semibold leading-tight tabular-nums sm:text-base"
          style={{ color: "rgba(255,255,255,0.95)" }}
        >
          {isIncome ? "+" : "−"} {formatAmount(operation.rubCents)}
        </span>
        <CurrencyChip code="RUB" className="shrink-0" />
        <ArrowUpRight
          className="hidden size-4 shrink-0 sm:block"
          style={{ color: "rgba(255,255,255,0.5)" }}
          aria-hidden
        />
      </span>
    </Link>
  );
}

function OperationsList({
  operations,
  categoryLookup,
  itemsById,
  counterpartiesById,
  apiBase,
  emptyMessage,
}: {
  operations: CashflowSankeyNode["operations"];
  categoryLookup: CategoryLookup;
  itemsById: Map<number, ItemOut>;
  counterpartiesById: Map<number, CounterpartyOut>;
  apiBase: string;
  emptyMessage: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const initialCount = 6;
  const visible = expanded ? operations : operations.slice(0, initialCount);

  if (operations.length === 0) {
    return (
      <p
        className="px-1 py-2 text-xs leading-4"
        style={{ color: PLACEHOLDER_COLOR_DARK }}
      >
        {emptyMessage}
      </p>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 flex-col gap-2.5">
        {visible.map((operation) => (
          <OperationRow
            key={operation.tx.id}
            operation={operation}
            categoryLookup={categoryLookup}
            itemsById={itemsById}
            counterpartiesById={counterpartiesById}
            apiBase={apiBase}
          />
        ))}
      </div>
      {operations.length > initialCount ? (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="self-start rounded-[8px] px-2 py-1.5 text-xs font-medium transition-colors hover:bg-white/10 active:scale-[0.98]"
          style={{ color: "#B7A8FF" }}
        >
          {expanded
            ? "Свернуть"
            : `Показать ещё ${operations.length - initialCount} ${pluralOperations(operations.length - initialCount)}`}
        </button>
      ) : null}
    </div>
  );
}

export function CashflowSankeyDetails({
  node,
  model,
  categoryLookup,
  itemsById,
  counterpartiesById,
  apiBase,
  rangeStartKey,
  rangeEndKey,
  onClear,
}: {
  node: CashflowSankeyNode;
  model: CashflowSankeyModel;
  categoryLookup: CategoryLookup;
  itemsById: Map<number, ItemOut>;
  counterpartiesById: Map<number, CounterpartyOut>;
  apiBase: string;
  rangeStartKey: string;
  rangeEndKey: string;
  onClear: () => void;
}) {
  const isDerived = node.kind === "remainder" || node.kind === "deficit";
  const [derivedTab, setDerivedTab] = useState<"income" | "expense">(
    node.kind === "deficit" ? "expense" : "income"
  );
  const share = formatSankeyShare(node.totalRubCents, model.totalFlowRubCents);
  const headerGradient =
    node.kind === "income"
      ? INCOME_SECTION_GRADIENT
      : node.kind === "remainder"
        ? ASSET_SECTION_GRADIENT
        : LIABILITY_SECTION_GRADIENT;

  const derivedOperations = useMemo(() => {
    if (!isDerived) return null;
    return {
      income: collectCashflowOperations(
        model.leftNodes.filter((item) => item.kind === "income")
      ),
      expense: collectCashflowOperations(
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

  const derivedOperationsList = derivedOperations
    ? derivedOperations[derivedTab]
    : [];
  const derivedHref = derivedOperations
    ? buildCashflowTransactionsHref({
        direction: derivedTab === "income" ? "INCOME" : "EXPENSE",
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
        {isDerived && derivedOperations && derivedHref ? (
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
              aria-label="Операции периода"
            >
              {(["income", "expense"] as const).map((side) => {
                const active = derivedTab === side;
                const count = derivedOperations[side].length;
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
                      {side === "income" ? "Доходы" : "Расходы"} ({count})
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
                  Операции{" "}
                  <span style={{ color: PLACEHOLDER_COLOR_DARK }}>
                    ({derivedOperationsList.length})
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
            <OperationsList
              key={`${node.id}-${derivedTab}`}
              operations={derivedOperationsList}
              categoryLookup={categoryLookup}
              itemsById={itemsById}
              counterpartiesById={counterpartiesById}
              apiBase={apiBase}
              emptyMessage={
                derivedTab === "income"
                  ? "За период нет фактических доходов."
                  : "За период нет фактических расходов."
              }
            />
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
                  Операции{" "}
                  <span style={{ color: PLACEHOLDER_COLOR_DARK }}>
                    ({node.operations.length})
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
            <OperationsList
              key={node.id}
              operations={node.operations}
              categoryLookup={categoryLookup}
              itemsById={itemsById}
              counterpartiesById={counterpartiesById}
              apiBase={apiBase}
              emptyMessage="У этой категории нет операций за период."
            />
          </>
        )}
      </div>
    </div>
  );
}
