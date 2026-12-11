"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import Link from "next/link";
import Image from "next/image";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowDown,
  ArrowLeftRight,
  Building2,
  User,
  Wallet,
  type LucideProps,
} from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { CurrencyChip } from "@/components/currency-chip";
import { CHIP_SHELL_CLASS } from "@/components/selection-chip";
import { AssetItemIcon } from "@/components/asset-item-icon";
import { CardIcon } from "@/components/card-icon";
import { TappableField } from "@/components/mobile-tappable-field";
import { MobileTransactionCreateFromScreen } from "@/components/mobile-transaction-create-from-screen";
import { MobileTransactionEditScreen } from "@/components/mobile-transaction-edit-screen";
import { MobileTransactionFieldEditor } from "@/components/mobile-transaction-field-editor";
import { type TransactionFieldId } from "@/components/mobile-transaction-fields";
import { MobileTransactionSplitScreen } from "@/components/mobile-transaction-split-screen";
import { TransactionMobileCard } from "@/components/transaction-mobile-card";
import { Skeleton } from "@/components/ui/skeleton";
import { useSidebar } from "@/components/ui/sidebar-context";
import { useCounterpartyImage } from "@/hooks/use-counterparty-image";
import { useCategoryImage } from "@/hooks/use-category-icon";
import { buildCategoryLookup, type CategoryNode } from "@/lib/categories";
import {
  API_BASE,
  deleteTransaction,
  fetchCategories,
  fetchCounterparties,
  fetchCounterpartyTransactionCounts,
  fetchItems,
  fetchItemTransactionCounts,
  fetchTransaction,
  fetchTransactionFilterFacets,
  fetchAllTransactionsPaged,
  updateTransactionStatus,
  type AssetLinkType,
  type CounterpartyOut,
  type ItemOut,
  type TransactionOut,
  type TransactionSource,
} from "@/lib/api";
import { formatAmount, getEffectiveItemKind } from "@/lib/item-utils";
import {
  ACCENT2,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  BACKGROUND_DT,
  GREEN,
  ORANGE_FILL,
  PLACEHOLDER_COLOR_DARK,
  RED,
  TX_HEADER_EXPENSE_BG,
  TX_HEADER_INCOME_BG,
  TX_HEADER_TRANSFER_BG,
} from "@/lib/colors";
import { CONTENT_WIDTH_CLASS } from "@/lib/content-width";
import {
  TX_DETAIL_HEADER_GRADIENT_EXPENSE,
  TX_DETAIL_HEADER_GRADIENT_INCOME,
  TX_DETAIL_HEADER_GRADIENT_TRANSFER,
} from "@/lib/gradients";
import { cn } from "@/lib/utils";
import {
  addIconPath,
  commentIconPath,
  copyIconPath,
  counterpartyDefaultIconPath,
  counterpartyNoneIconPath,
  deleteIconPath,
  editIconPath,
  splitIconPath,
  transactionTypeIconPath,
  transferIconPath,
} from "@/lib/image-paths";

/** Подложка карточек: как нижняя часть виджета дашборда, rounded-lg, без бордера. */
const surfaceClass = "relative rounded-lg overflow-hidden border-0 outline-none w-full";

const ASSET_LINK_LABELS: Record<AssetLinkType, string> = {
  ASSET_PURCHASE: "Приобретение актива",
  ASSET_INVESTMENT: "Вложение в актив",
  ASSET_EXPENSE: "Расход по активу",
  ASSET_SALE: "Продажа актива",
  ASSET_INCOME: "Доход от актива",
};

const SOURCE_LABELS: Record<TransactionSource, string> = {
  AUTO_ITEM_OPENING: "Авто: открытие актива",
  AUTO_ITEM_CLOSING: "Авто: закрытие актива",
  AUTO_ITEM_COMMISSION: "Авто: комиссия",
  MANUAL: "Вручную",
  TBANK_IMPORT: "Импорт Т-Банк",
  AI_MCP_IMPORT: "Импорт AI/MCP",
};

/** Дата: без «в», год только если не текущий. */
function heroDateLabel(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  const dayMonth = date.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    ...(sameYear ? {} : { year: "numeric" }),
  });
  const time = date.toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${dayMonth}, ${time}`;
}

function AccountRow({
  label,
  item,
  counterpartiesById,
}: {
  label?: string;
  item: ItemOut | null;
  counterpartiesById: Map<number, CounterpartyOut>;
}) {
  return (
    <div className="flex items-center gap-3">
      <div className="grid size-9 shrink-0 place-items-center overflow-hidden">
        {item ? (
          <AssetItemIcon
            item={item}
            counterparty={
              item.counterparty_id != null
                ? counterpartiesById.get(item.counterparty_id) ?? null
                : null
            }
            apiBase={API_BASE}
            size={36}
            alt=""
          />
        ) : (
          <Wallet className="h-6 w-6" strokeWidth={1.5} style={{ color: PLACEHOLDER_COLOR_DARK }} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        {label ? (
          <div className="text-xs" style={{ color: PLACEHOLDER_COLOR_DARK }}>
            {label}
          </div>
        ) : null}
        <div
          className={cn("truncate font-medium", label ? "text-sm" : "text-base")}
          style={{ color: ACTIVE_TEXT_DARK }}
        >
          {item?.name ?? "—"}
        </div>
      </div>
    </div>
  );
}

type SquareAction = {
  key: string;
  label: string;
  ariaLabel: string;
  onClick: () => void;
  disabled?: boolean;
  iconSrc?: string;
  Icon?: ComponentType<LucideProps>;
};

export default function TransactionDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isDesktop } = useSidebar();
  const id = Number(params.id);
  const [tx, setTx] = useState<TransactionOut | null>(null);
  const [items, setItems] = useState<ItemOut[]>([]);
  const [counterparties, setCounterparties] = useState<CounterpartyOut[]>([]);
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [itemTxCounts, setItemTxCounts] = useState<Map<number, number>>(new Map());
  const [counterpartyTxCounts, setCounterpartyTxCounts] = useState<Map<number, number>>(new Map());
  const [categoryTxCounts, setCategoryTxCounts] = useState<Map<number, number>>(new Map());
  const [splitParts, setSplitParts] = useState<TransactionOut[]>([]);
  const [parentTx, setParentTx] = useState<TransactionOut | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [editScreenOpen, setEditScreenOpen] = useState(false);
  const [createFromScreenOpen, setCreateFromScreenOpen] = useState(false);
  const [splitScreenOpen, setSplitScreenOpen] = useState(false);
  const [editingField, setEditingField] = useState<TransactionFieldId | null>(null);
  const loadedRef = useRef(false);

  const load = useCallback(async () => {
    if (!Number.isFinite(id) || id < 1) {
      setError("Транзакция не найдена");
      return;
    }
    try {
      const [
        transaction,
        loadedItems,
        loadedCounterparties,
        loadedCategories,
        itemCounts,
        counterpartyCounts,
        categoryFacets,
      ] = await Promise.all([
        fetchTransaction(id),
        fetchItems({ includeArchived: true, includeClosed: true }),
        fetchCounterparties({ include_deleted: true }),
        fetchCategories(),
        fetchItemTransactionCounts().catch(() => ({}) as Record<string, number>),
        fetchCounterpartyTransactionCounts().catch(() => ({}) as Record<string, number>),
        fetchTransactionFilterFacets({}).catch(() => ({ categories: [] as { id: number; count: number }[] })),
      ]);
      setTx(transaction);
      setItems(loadedItems);
      setCounterparties(loadedCounterparties);
      setCategories(loadedCategories);

      const itemMap = new Map<number, number>();
      Object.entries(itemCounts).forEach(([key, count]) => itemMap.set(Number(key), count));
      setItemTxCounts(itemMap);
      const counterpartyMap = new Map<number, number>();
      Object.entries(counterpartyCounts).forEach(([key, count]) =>
        counterpartyMap.set(Number(key), count)
      );
      setCounterpartyTxCounts(counterpartyMap);
      const categoryMap = new Map<number, number>();
      categoryFacets.categories?.forEach((row) => {
        if (row.count > 0) categoryMap.set(row.id, row.count);
      });
      setCategoryTxCounts(categoryMap);

      if (transaction.is_split_parent) {
        const parts = await fetchAllTransactionsPaged({
          parent_transaction_ids: [transaction.id],
        });
        setSplitParts(parts.sort((a, b) => a.id - b.id));
        setParentTx(null);
      } else if (transaction.parent_transaction_id != null) {
        try {
          const parent = await fetchTransaction(transaction.parent_transaction_id);
          setParentTx(parent);
        } catch {
          setParentTx(null);
        }
        setSplitParts([]);
      } else {
        setSplitParts([]);
        setParentTx(null);
      }

      loadedRef.current = true;
      setError(null);
    } catch (cause) {
      if (!loadedRef.current) {
        setError(cause instanceof Error ? cause.message : "Не удалось загрузить транзакцию");
      }
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (searchParams.get("split") !== "1" || !tx) return;
    const canOpenSplit =
      !tx.deleted_at &&
      !tx.is_split_parent &&
      tx.parent_transaction_id == null &&
      tx.direction !== "TRANSFER";
    if (canOpenSplit) setSplitScreenOpen(true);
    router.replace(`/transactions/${id}`);
  }, [searchParams, router, id, tx]);

  useEffect(() => {
    if (searchParams.get("createFrom") !== "1" || !tx) return;
    if (!tx.deleted_at) setCreateFromScreenOpen(true);
    router.replace(`/transactions/${id}`);
  }, [searchParams, router, id, tx]);

  usePullToRefresh(load);

  const itemsById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const counterpartiesById = useMemo(
    () => new Map(counterparties.map((counterparty) => [counterparty.id, counterparty])),
    [counterparties]
  );
  const categoryLookup = useMemo(() => buildCategoryLookup(categories), [categories]);
  const itemName = useCallback((itemId: number | null | undefined) => {
    if (!itemId) return "-";
    return itemsById.get(itemId)?.name ?? `#${itemId}`;
  }, [itemsById]);
  const getCategoryLines = useCallback((categoryId: number | null): [string, string, string] => {
    const path = categoryId != null ? categoryLookup.idToPath.get(categoryId) ?? [] : [];
    return [path[0] || "-", path[1] || "-", path[2] || "-"];
  }, [categoryLookup]);
  const getItemCounterparty = useCallback(
    (itemId: number | null | undefined) => {
      if (!itemId) return null;
      const cpId = itemsById.get(itemId)?.counterparty_id;
      if (!cpId) return null;
      return counterpartiesById.get(cpId) ?? null;
    },
    [itemsById, counterpartiesById]
  );
  const primaryItem = tx
    ? itemsById.get(tx.primary_card_item_id ?? tx.primary_item_id) ?? null
    : null;
  const destinationItem =
    tx?.counterparty_card_item_id != null
      ? itemsById.get(tx.counterparty_card_item_id) ?? null
      : tx?.counterparty_item_id != null
        ? itemsById.get(tx.counterparty_item_id) ?? null
        : null;
  const counterparty =
    tx?.counterparty_id != null ? counterpartiesById.get(tx.counterparty_id) ?? null : null;
  const { currentSrc, onError, showFallbackIcon } = useCounterpartyImage(counterparty, API_BASE);
  const {
    imageSrc: categoryImageSrc,
    onError: categoryImageOnError,
    showFallbackIcon: categoryShowFallbackIcon,
    CategoryIcon,
    setCategoryIconFormat,
  } = useCategoryImage(tx?.category_id ?? null, categoryLookup, API_BASE);

  if (error) {
    return (
      <main className={`${CONTENT_WIDTH_CLASS} py-12 text-center`} style={{ color: RED }}>
        {error}
      </main>
    );
  }

  if (!tx) {
    const actionPlaceholders = [0, 1, 2, 3];
    const actionsSkeleton = (
      <div className="flex w-full flex-col items-center gap-3 px-1">
        <div className="flex flex-wrap items-start justify-center gap-3">
          {actionPlaceholders.map((key) => (
            <div key={key} className="flex w-14 flex-col items-center gap-1.5">
              <Skeleton className="size-12 rounded-[9px]" />
              <Skeleton className="h-3 w-10 rounded-[4px]" />
            </div>
          ))}
        </div>
      </div>
    );

    if (!isDesktop) {
      return (
        <main className="w-full max-w-none min-h-screen px-0 pb-28 pt-0" aria-busy>
          <div className="relative mx-auto flex w-full flex-col">
            <div
              data-screen-header
              className="pointer-events-none relative flex flex-col gap-5 px-4 pb-10 w-screen max-w-none ml-[calc(-50vw+50%)]"
              style={{
                paddingTop: "calc(env(safe-area-inset-top, 0px) + 28px)",
              }}
            >
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 top-0 z-0 overflow-hidden"
                style={{
                  bottom: "-72px",
                  background:
                    "linear-gradient(180deg, #000000 0%, #0a0a12 28%, #12121e 52%, #050508 78%, #000000 100%)",
                }}
              />
              <div className="relative z-10 flex items-center justify-center">
                <div className="absolute left-0 top-1/2 -translate-y-1/2">
                  <Skeleton className="size-9 rounded-lg" />
                </div>
                <Skeleton className="h-4 w-36 rounded-[4px]" />
              </div>
              <div className="relative z-10 flex flex-col items-center px-2 text-center">
                <Skeleton circle className="size-20" />
                <Skeleton className="mt-3 h-[26px] w-44 rounded-[4px]" />
                <div className="mt-3 flex items-center justify-center gap-2">
                  <Skeleton className="h-7 w-28 rounded-[4px]" />
                  <Skeleton className="h-6 w-11 rounded-[6px]" />
                </div>
                <div className="mt-2.5 flex items-center justify-center gap-2">
                  <Skeleton className="h-6 w-28 rounded-full" />
                  <Skeleton className="h-6 w-32 rounded-full" />
                </div>
              </div>
            </div>

            <div className="relative z-10 -mt-4 flex w-full flex-col gap-4">
              {actionsSkeleton}

              <section
                className={cn(surfaceClass, "flex min-h-[60px] items-center gap-3 px-4 py-3")}
                style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
              >
                <Skeleton className="size-9 shrink-0 rounded-[8px]" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-3 w-2/5 rounded-[4px]" />
                  <Skeleton className="h-4 w-3/5 rounded-[4px]" />
                </div>
              </section>

              <section
                className={cn(surfaceClass, "flex flex-col gap-3 px-4 py-4")}
                style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
              >
                <Skeleton className="h-5 w-16 rounded-[4px]" />
                <div className="flex items-center gap-3">
                  <Skeleton className="size-9 shrink-0 rounded-[8px]" />
                  <Skeleton className="h-4 w-2/5 rounded-[4px]" />
                </div>
              </section>

              <section
                className={cn(surfaceClass, "flex items-center gap-3 px-4 py-4")}
                style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
              >
                <Skeleton className="size-9 shrink-0 rounded-[8px]" />
                <Skeleton className="h-4 w-1/2 rounded-[4px]" />
              </section>

              <div className="flex justify-center px-1">
                <Skeleton className="h-4 w-40 rounded-[4px]" />
              </div>
            </div>
          </div>
        </main>
      );
    }

    return (
      <main className={cn("min-h-screen py-8", CONTENT_WIDTH_CLASS)} aria-busy>
        <div className="mx-auto max-w-3xl space-y-6">
          <div className="flex items-center justify-between">
            <Skeleton className="size-9 rounded-lg" />
          </div>
          <div className="flex flex-col items-center text-center">
            <Skeleton circle className="size-24" />
            <Skeleton className="mt-4 h-7 w-48 rounded-[4px]" />
            <Skeleton className="mt-2 h-4 w-36 rounded-[4px]" />
            <div className="mt-5 flex items-center gap-2">
              <Skeleton className="h-9 w-32 rounded-[4px]" />
              <Skeleton className="h-6 w-11 rounded-[6px]" />
            </div>
            <div className="mt-3 flex items-center gap-2">
              <Skeleton className="h-6 w-28 rounded-full" />
              <Skeleton className="h-6 w-32 rounded-full" />
            </div>
          </div>
          {actionsSkeleton}
          <Skeleton className="h-[60px] w-full rounded-lg" />
          <Skeleton className="h-28 w-full rounded-lg" />
          <Skeleton className="h-16 w-full rounded-lg" />
          <div className="flex justify-center">
            <Skeleton className="h-4 w-40 rounded-[4px]" />
          </div>
        </div>
      </main>
    );
  }

  const isIncome = tx.direction === "INCOME";
  const isTransfer = tx.direction === "TRANSFER";
  const isDeleted = Boolean(tx.deleted_at);
  const isSplitParent = tx.is_split_parent === true;
  const canEditFields = !isDeleted;
  const canEditAmount = canEditFields && !isSplitParent;
  const openFieldEdit = (field: TransactionFieldId) => {
    if (!canEditFields) return;
    if (field === "amount" && !canEditAmount) return;
    if (field === "category" && isTransfer) return;
    if (field === "counterparty" && isTransfer) return;
    if (field === "relatedItem" && isTransfer) return;
    setEditScreenOpen(false);
    setCreateFromScreenOpen(false);
    setSplitScreenOpen(false);
    setEditingField(field);
  };
  const isConfirmed = tx.status === "CONFIRMED" || tx.status === "REALIZED";
  const isPlanned = tx.transaction_type === "PLANNED" && tx.status !== "REALIZED";
  const amountColor = isIncome ? GREEN : isTransfer ? ACTIVE_TEXT_DARK : RED;
  const amountPrefix = isIncome ? "+" : isTransfer ? "−" : "−";
  const signedAmount = `${amountPrefix}${formatAmount(Math.abs(tx.amount))}`;
  const destinationAmount =
    tx.amount_counterparty != null
      ? `+${formatAmount(Math.abs(tx.amount_counterparty))}`
      : `+${formatAmount(Math.abs(tx.amount))}`;
  const merchantName = isTransfer
    ? `${primaryItem?.name ?? "Счёт"} → ${destinationItem?.name ?? "Счёт"}`
    : counterparty?.name ?? "Без контрагента";
  const categoryPath = tx.category_id != null ? categoryLookup.idToPath.get(tx.category_id) ?? [] : [];
  const [categoryL1 = "", categoryL2 = "", categoryL3 = ""] = categoryPath;
  const categoryLevels = [categoryL1, categoryL2, categoryL3]
    .map((part) => part.trim())
    .filter((part) => part && part !== "-");
  const categoryName = [...categoryLevels].reverse().find(Boolean) ?? "Без категории";
  const categoryParents = categoryLevels.slice(0, -1);
  const title = isTransfer ? "Перевод" : categoryName;
  const FallbackIcon = isTransfer
    ? ArrowLeftRight
    : counterparty?.entity_type === "PERSON"
      ? User
      : Building2;
  const headerBg = isTransfer
    ? TX_HEADER_TRANSFER_BG
    : isIncome
      ? TX_HEADER_INCOME_BG
      : TX_HEADER_EXPENSE_BG;
  const heroGradient = isTransfer
    ? TX_DETAIL_HEADER_GRADIENT_TRANSFER
    : isIncome
      ? TX_DETAIL_HEADER_GRADIENT_INCOME
      : TX_DETAIL_HEADER_GRADIENT_EXPENSE;
  const statusLabel =
    tx.status === "REALIZED"
      ? "Реализованная"
      : tx.status === "CONFIRMED"
        ? "Подтверждена"
        : "Требует подтверждения";
  const isActualType = tx.transaction_type === "ACTUAL";
  const typeLabel = isActualType ? "Фактическая" : "Плановая";
  const currencyCode = (primaryItem?.currency_code ?? "RUB").toUpperCase();
  const destinationCurrency = (destinationItem?.currency_code ?? currencyCode).toUpperCase();
  const relatedItem =
    tx.related_item_id != null ? itemsById.get(tx.related_item_id) ?? null : null;
  const assetLinkLabel = tx.asset_link_type
    ? ASSET_LINK_LABELS[tx.asset_link_type] ?? tx.asset_link_type
    : null;
  const sourceLabel = tx.source ? SOURCE_LABELS[tx.source] ?? tx.source : null;

  const heroIconSize = isDesktop ? 88 : 72;
  const heroIcon = isTransfer ? (
    <CardIcon
      src={transferIconPath("png")}
      alt=""
      size={heroIconSize}
      shadow
      fallbackIcon={ArrowDown}
      fallbackIconColor={ACCENT2}
    />
  ) : !counterparty ? (
    <CardIcon
      src={counterpartyNoneIconPath()}
      alt=""
      size={isDesktop ? 76 : 64}
      shadow={false}
      objectFit="contain"
      fallbackIcon={User}
      fallbackIconColor={ACCENT2}
    />
  ) : currentSrc && !showFallbackIcon ? (
    <CardIcon
      src={currentSrc}
      alt=""
      size={isDesktop ? 76 : 64}
      shadow={false}
      objectFit="contain"
      fallbackIcon={FallbackIcon}
      fallbackIconColor={ACCENT2}
      onError={onError}
    />
  ) : (
    <CardIcon
      src={counterpartyDefaultIconPath(counterparty.entity_type === "PERSON" ? "PERSON" : "LEGAL")}
      alt=""
      size={isDesktop ? 76 : 64}
      shadow={false}
      objectFit="contain"
      fallbackIcon={FallbackIcon}
      fallbackIconColor={ACCENT2}
    />
  );

  const backButton = (
    <IconButton variant="ghost" size="icon" asChild aria-label="К транзакциям">
      <Link href="/transactions" className="text-white/90 hover:text-white active:scale-90">
        <Image
          src="/images/navigation/expand.png"
          width={20}
          height={20}
          alt=""
          unoptimized
          className="size-5 rotate-90"
        />
      </Link>
    </IconButton>
  );

  const statusBadge = (
    <div className="inline-flex items-center gap-1.5 text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
      <Image
        src={
          isConfirmed
            ? "/images/transaction-status/confirmed.png"
            : "/images/transaction-status/unconfirmed.png"
        }
        width={16}
        height={16}
        alt=""
        unoptimized
        className="shrink-0"
      />
      <span>{statusLabel}</span>
    </div>
  );

  const assetLinkCard =
    assetLinkLabel || relatedItem ? (
      <TappableField
        ariaLabel="Изменить связь с активом"
        disabled={!canEditFields || isTransfer}
        onClick={canEditFields && !isTransfer ? () => openFieldEdit("relatedItem") : undefined}
        className="w-full"
      >
        <section
          className={`${surfaceClass} flex flex-col gap-3 px-4 py-4`}
          style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="min-w-0 truncate text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
              Связь с активом
            </h2>
            {assetLinkLabel ? (
              <span
                className={cn(CHIP_SHELL_CLASS, "max-w-[55%] truncate")}
                style={{
                  backgroundColor: isIncome ? GREEN : RED,
                  color: BACKGROUND_DT,
                }}
              >
                {assetLinkLabel}
              </span>
            ) : null}
          </div>
          {relatedItem ? (
            <div className="flex items-center gap-3">
              <div className="grid size-9 shrink-0 place-items-center overflow-hidden">
                <AssetItemIcon
                  item={relatedItem}
                  counterparty={
                    relatedItem.counterparty_id != null
                      ? counterpartiesById.get(relatedItem.counterparty_id) ?? null
                      : null
                  }
                  apiBase={API_BASE}
                  size={36}
                  alt=""
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                  Актив
                </div>
                <div className="truncate text-base font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
                  {relatedItem.name}
                </div>
              </div>
            </div>
          ) : null}
        </section>
      </TappableField>
    ) : null;

  const relatedTxCardProps = {
    itemName,
    categoryLookup,
    getCategoryLines,
    itemsById,
    getItemCounterparty,
    apiBase: API_BASE,
    actionsDisabled: true as const,
  };

  const splitPartsCard =
    isSplitParent && splitParts.length > 0 ? (
      <section className="flex flex-col gap-3">
        <h2 className="px-1 text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
          Части транзакции
        </h2>
        <div className="flex flex-col gap-3">
          {splitParts.map((part) => (
            <TransactionMobileCard
              key={part.id}
              tx={part}
              counterparty={
                part.counterparty_id != null
                  ? counterpartiesById.get(part.counterparty_id) ?? null
                  : null
              }
              {...relatedTxCardProps}
            />
          ))}
        </div>
      </section>
    ) : null;

  const parentTxCard =
    !isSplitParent && parentTx ? (
      <section className="flex flex-col gap-3">
        <h2 className="px-1 text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
          Материнская транзакция
        </h2>
        <TransactionMobileCard
          tx={parentTx}
          counterparty={
            parentTx.counterparty_id != null
              ? counterpartiesById.get(parentTx.counterparty_id) ?? null
              : null
          }
          {...relatedTxCardProps}
        />
      </section>
    ) : null;

  const typeChip = !isPlanned ? (
    <div className="inline-flex items-center gap-1.5 text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
      <Image
        src={transactionTypeIconPath(isActualType ? "ACTUAL" : "PLANNED")}
        alt=""
        width={16}
        height={16}
        unoptimized
        className="size-4 shrink-0 object-contain"
      />
      <span>{typeLabel}</span>
    </div>
  ) : null;

  const heroMeta = (
    <div className="inline-flex flex-wrap items-center justify-center gap-2">
      {typeChip}
      {statusBadge}
    </div>
  );

  const plannedScheduleCard = isPlanned ? (
    <section
      className={`${surfaceClass} flex flex-col gap-3 px-4 py-4`}
      style={{ backgroundColor: ORANGE_FILL }}
    >
      <h2 className="text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
        Запланировано
      </h2>
      <div className="flex items-center gap-3">
        <div className="grid size-9 shrink-0 place-items-center overflow-hidden">
          <Image
            src={transactionTypeIconPath("PLANNED")}
            alt=""
            width={36}
            height={36}
            unoptimized
            className="size-9 object-contain"
          />
        </div>
        <span className="min-w-0 break-words text-base font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
          {heroDateLabel(tx.transaction_date)}
        </span>
      </div>
    </section>
  ) : null;

  // Родитель и части разделённой транзакции редактируются по клику, как обычные.
  // Сумму родителя лучше менять через части — одиночный тап по сумме родителя отключён.
  const canSplit =
    !isDeleted &&
    !isSplitParent &&
    tx.parent_transaction_id == null &&
    !isTransfer;

  const getItemCounterpartyForFlow = (item: ItemOut) =>
    item.counterparty_id != null
      ? counterpartiesById.get(item.counterparty_id) ?? null
      : null;

  const transactionFlowOverlays = (
    <>
      <MobileTransactionEditScreen
        open={editScreenOpen}
        tx={tx}
        items={items}
        categoryNodes={categories}
        counterparties={counterparties}
        getCounterparty={getItemCounterpartyForFlow}
        itemTxCounts={itemTxCounts}
        counterpartyTxCounts={counterpartyTxCounts}
        categoryTxCounts={categoryTxCounts}
        onClose={() => setEditScreenOpen(false)}
        onSaved={async (updated) => {
          setTx(updated);
          await load();
        }}
      />
      <MobileTransactionCreateFromScreen
        open={createFromScreenOpen}
        sourceTx={tx}
        items={items}
        categoryNodes={categories}
        counterparties={counterparties}
        getCounterparty={getItemCounterpartyForFlow}
        itemTxCounts={itemTxCounts}
        counterpartyTxCounts={counterpartyTxCounts}
        categoryTxCounts={categoryTxCounts}
        onClose={() => setCreateFromScreenOpen(false)}
        onCreated={(created) => {
          router.push(`/transactions/${created.id}`);
        }}
      />
      <MobileTransactionSplitScreen
        open={splitScreenOpen && canSplit}
        tx={tx}
        items={items}
        categoryNodes={categories}
        categoryTxCounts={categoryTxCounts}
        onClose={() => setSplitScreenOpen(false)}
        onSaved={async () => {
          await load();
        }}
      />
      <MobileTransactionFieldEditor
        open={editingField != null}
        field={editingField}
        tx={tx}
        items={items}
        categoryNodes={categories}
        counterparties={counterparties}
        getCounterparty={getItemCounterpartyForFlow}
        itemTxCounts={itemTxCounts}
        counterpartyTxCounts={counterpartyTxCounts}
        categoryTxCounts={categoryTxCounts}
        onClose={() => setEditingField(null)}
        onSaved={async (updated) => {
          setTx(updated);
          await load();
        }}
      />
    </>
  );

  const confirmTransaction = async () => {
    if (actionBusy || isConfirmed || isDeleted) return;
    setActionBusy(true);
    setError(null);
    try {
      const updated = await updateTransactionStatus(tx.id, "CONFIRMED");
      setTx((prev) => (prev ? { ...prev, status: updated.status } : prev));
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Не удалось подтвердить транзакцию"
      );
    } finally {
      setActionBusy(false);
    }
  };

  const squareActions: SquareAction[] = [];
  if (!isDeleted) {
    if (!isConfirmed) {
      squareActions.push({
        key: "confirm",
        label: "Подтвердить",
        ariaLabel: "Подтвердить транзакцию",
        iconSrc: "/images/transaction-status/confirmed.png",
        disabled: actionBusy,
        onClick: () => void confirmTransaction(),
      });
    }
    squareActions.push({
      key: "create-from",
      label: "Копировать",
      ariaLabel: "Копировать транзакцию",
      iconSrc: copyIconPath(),
      disabled: actionBusy,
      onClick: () => {
        setEditScreenOpen(false);
        setSplitScreenOpen(false);
        setEditingField(null);
        setCreateFromScreenOpen(true);
      },
    });
    squareActions.push({
      key: "edit",
      label: "Изменить",
      ariaLabel: "Редактировать",
      iconSrc: editIconPath(),
      disabled: actionBusy || !canEditFields,
      onClick: () => {
        if (!canEditFields) return;
        setCreateFromScreenOpen(false);
        setSplitScreenOpen(false);
        setEditingField(null);
        setEditScreenOpen(true);
      },
    });
    if (canSplit) {
      squareActions.push({
        key: "split",
        label: "Разделить",
        ariaLabel: "Разделить транзакцию",
        iconSrc: splitIconPath(),
        disabled: actionBusy,
        onClick: () => {
          setEditScreenOpen(false);
          setCreateFromScreenOpen(false);
          setEditingField(null);
          setSplitScreenOpen(true);
        },
      });
    }
    if (isSplitParent) {
      squareActions.push({
        key: "add-child",
        label: "Часть",
        ariaLabel: "Добавить дочернюю",
        iconSrc: addIconPath(),
        disabled: actionBusy,
        onClick: () => router.push(`/transactions?addChild=${tx.id}`),
      });
    }
    squareActions.push({
      key: "delete",
      label: "Удалить",
      ariaLabel: deleteConfirmOpen ? "Скрыть подтверждение удаления" : "Удалить",
      iconSrc: deleteIconPath(),
      disabled: actionBusy,
      onClick: () => setDeleteConfirmOpen((open) => !open),
    });
  }

  const confirmDelete = async () => {
    if (actionBusy) return;
    setActionBusy(true);
    setError(null);
    try {
      await deleteTransaction(tx.id);
      setDeleteConfirmOpen(false);
      router.push("/transactions");
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "Не удалось удалить транзакцию");
      setDeleteConfirmOpen(false);
    } finally {
      setActionBusy(false);
    }
  };

  const actionsBar =
    squareActions.length > 0 ? (
      <div className="flex w-full flex-col items-center gap-3 px-1">
        <div className="flex flex-wrap items-start justify-center gap-3">
          {squareActions.map((action) => {
            const LucideIcon = action.Icon;
            const isDelete = action.key === "delete";
            // Copy/split visually lighter than confirm/delete — render slightly larger.
            // Confirm fills its canvas more tightly — render slightly smaller.
            const iconPx =
              action.key === "confirm"
                ? 22
                : action.key === "create-from" || action.key === "split"
                  ? 34
                  : action.key === "edit"
                    ? 30
                    : 28;
            return (
              <button
                key={action.key}
                type="button"
                aria-label={action.ariaLabel}
                aria-expanded={isDelete ? deleteConfirmOpen : undefined}
                disabled={action.disabled}
                onClick={() => {
                  if (!isDelete && deleteConfirmOpen) setDeleteConfirmOpen(false);
                  action.onClick();
                }}
                className={cn(
                  "flex w-14 flex-col items-center gap-1.5 disabled:opacity-40",
                  !action.disabled && "active:scale-95"
                )}
              >
                <span
                  className="grid size-12 place-items-center rounded-[9px]"
                  style={{
                    backgroundColor: isDelete && deleteConfirmOpen ? "rgba(239, 68, 68, 0.18)" : ACCENT_FILL_LIGHT_SOLID,
                  }}
                >
                  {action.iconSrc ? (
                    <Image
                      src={action.iconSrc}
                      width={iconPx}
                      height={iconPx}
                      alt=""
                      unoptimized
                      className="object-contain"
                      style={{ width: iconPx, height: iconPx }}
                    />
                  ) : LucideIcon ? (
                    <LucideIcon
                      className="size-7"
                      strokeWidth={1.75}
                      style={{ color: ACTIVE_TEXT_DARK }}
                    />
                  ) : null}
                </span>
                <span
                  className="text-center text-[11px] font-medium leading-tight"
                  style={{ color: isDelete && deleteConfirmOpen ? RED : PLACEHOLDER_COLOR_DARK }}
                >
                  {action.label}
                </span>
              </button>
            );
          })}
        </div>

        <div
          className={cn(
            "grid w-full overflow-hidden transition-[grid-template-rows] duration-200 ease-out",
            deleteConfirmOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
          )}
        >
          <div className="min-h-0">
            <div className="flex flex-col items-center gap-3 px-2 pb-1 pt-1">
              <p
                className="text-center text-sm font-medium"
                style={{ color: ACTIVE_TEXT_DARK }}
              >
                Вы уверены, что хотите удалить?
              </p>
              <div className="flex w-full max-w-xs items-center justify-center gap-2">
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => setDeleteConfirmOpen(false)}
                  className="h-10 min-h-10 flex-1 rounded-[9px] text-sm font-medium disabled:opacity-40"
                  style={{
                    color: ACTIVE_TEXT_DARK,
                    backgroundColor: ACCENT_FILL_LIGHT_SOLID,
                  }}
                >
                  Отмена
                </button>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void confirmDelete()}
                  className="h-10 min-h-10 flex-1 rounded-[9px] text-sm font-medium text-white disabled:opacity-40"
                  style={{ backgroundColor: RED }}
                >
                  {actionBusy ? "Удаление…" : "Удалить"}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    ) : null;

  const titleCard = isTransfer ? (
    <section
      className={cn(surfaceClass, "flex min-h-[60px] items-center gap-3 px-4 py-3")}
      style={{ backgroundColor: headerBg }}
    >
      <TappableField
        ariaLabel="Изменить актив списания"
        disabled={!canEditFields}
        onClick={canEditFields ? () => openFieldEdit("primaryItem") : undefined}
        className="min-w-0 flex-1"
      >
        <AccountRow item={primaryItem} counterpartiesById={counterpartiesById} />
      </TappableField>
      <TappableField
        ariaLabel="Изменить сумму"
        disabled={!canEditAmount}
        onClick={canEditAmount ? () => openFieldEdit("amount") : undefined}
        className="flex shrink-0 items-center gap-2"
      >
        <span
          className="text-[24px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
          style={{ color: RED }}
        >
          {signedAmount}
        </span>
        <CurrencyChip code={currencyCode} tone="expense" />
      </TappableField>
    </section>
  ) : (
    <TappableField
      ariaLabel="Изменить категорию"
      disabled={!canEditFields}
      onClick={canEditFields ? () => openFieldEdit("category") : undefined}
      className="w-full"
    >
      <section
        className={cn(surfaceClass, "flex flex-col gap-2 px-4 py-3")}
        style={{ backgroundColor: headerBg }}
      >
        <h2 className="text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
          Категория
        </h2>
        <div className="flex w-full items-center gap-3">
          <div className="grid size-9 shrink-0 place-items-center overflow-hidden">
            {categoryImageSrc && !categoryShowFallbackIcon ? (
              <CardIcon
                src={categoryImageSrc}
                alt=""
                size={36}
                shadow={false}
                objectFit="contain"
                fallbackIcon={CategoryIcon}
                fallbackIconColor={ACTIVE_TEXT_DARK}
                onError={() => {
                  categoryImageOnError();
                  setCategoryIconFormat(null);
                }}
              />
            ) : (
              <CategoryIcon className="h-6 w-6" strokeWidth={1.5} style={{ color: ACTIVE_TEXT_DARK }} />
            )}
          </div>
          <div className="min-w-0 flex-1">
            {categoryParents.length > 0 && (
              <p className="truncate text-xs font-medium leading-4" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                {categoryParents.join(" / ")}
              </p>
            )}
            <p
              className={cn(
                "truncate text-base font-semibold",
                categoryParents.length > 0 ? "mt-0.5 leading-5" : "leading-[18px]"
              )}
              style={{ color: ACTIVE_TEXT_DARK }}
            >
              {title}
            </p>
          </div>
        </div>
      </section>
    </TappableField>
  );

  const accountsCard = isTransfer ? (
    <section
      className={cn(surfaceClass, "flex min-h-[60px] items-center gap-3 px-4 py-3")}
      style={{ backgroundColor: headerBg }}
    >
      <div className="min-w-0 flex-1">
        <AccountRow item={destinationItem} counterpartiesById={counterpartiesById} />
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span
          className="text-[24px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
          style={{ color: GREEN }}
        >
          {destinationAmount}
        </span>
        <CurrencyChip code={destinationCurrency} tone="income" />
      </div>
    </section>
  ) : (
    <TappableField
      ariaLabel="Изменить актив"
      disabled={!canEditFields}
      onClick={canEditFields ? () => openFieldEdit("primaryItem") : undefined}
      className="w-full"
    >
      <section
        className={cn(surfaceClass, "flex flex-col gap-3 px-4 py-4")}
        style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
      >
        <h2 className="text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
          {primaryItem &&
          getEffectiveItemKind(primaryItem, primaryItem.current_value_rub ?? 0) === "LIABILITY"
            ? "Пассив"
            : "Актив"}
        </h2>
        <AccountRow item={primaryItem} counterpartiesById={counterpartiesById} />
      </section>
    </TappableField>
  );

  const transferDirectionArrow = isTransfer ? (
    <div className="-my-2 flex justify-center" aria-hidden>
      <Image
        src="/images/navigation/expand.png"
        width={28}
        height={28}
        alt=""
        unoptimized
        className="size-7 object-contain"
      />
    </div>
  ) : null;

  const commentCard = (
    <TappableField
      ariaLabel="Изменить комментарий"
      disabled={!canEditFields}
      onClick={canEditFields ? () => openFieldEdit("comment") : undefined}
      className="w-full"
    >
      <section
        className={`${surfaceClass} flex items-center gap-3 px-4 py-4`}
        style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID, color: ACTIVE_TEXT_DARK }}
      >
        <div className="grid size-9 shrink-0 place-items-center overflow-hidden">
          <Image
            src={commentIconPath()}
            alt=""
            width={36}
            height={36}
            unoptimized
            className="size-9 object-contain"
          />
        </div>
        <span className="min-w-0 break-words text-base font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
          {tx.comment?.trim() || (canEditFields ? "Добавить комментарий" : "Без комментария")}
        </span>
      </section>
    </TappableField>
  );

  const metaFooter = (
    <div className="flex flex-col gap-1.5 px-1 text-center text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
      <div>Создана {heroDateLabel(tx.created_at)}</div>
      {sourceLabel ? <div>Источник: {sourceLabel}</div> : null}
      {tx.deleted_at ? <div>Удалена {heroDateLabel(tx.deleted_at)}</div> : null}
    </div>
  );

  if (!isDesktop) {
    return (
      <main className="w-full max-w-none min-h-screen px-0 pb-28 pt-0">
        <div className="relative mx-auto flex w-full flex-col">
          {/* Шапка: градиент сверху и снизу уходит в чёрный, цвет зависит от направления */}
          <div
            data-screen-header
            className="pointer-events-none relative flex flex-col gap-5 px-4 pb-10 w-screen max-w-none ml-[calc(-50vw+50%)]"
            style={{
              paddingTop: "calc(env(safe-area-inset-top, 0px) + 28px)",
            }}
          >
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 top-0 z-0 overflow-hidden"
              style={{
                bottom: "-72px",
                background: heroGradient,
              }}
            />
            <div className="pointer-events-auto relative z-10 flex items-center justify-center">
              <div className="absolute left-0 top-1/2 -translate-y-1/2">{backButton}</div>
              {!isPlanned ? (
                <div className="px-12 text-center text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                  {heroDateLabel(tx.transaction_date)}
                </div>
              ) : (
                <div className="h-4 px-12" aria-hidden />
              )}
            </div>
            <div className="pointer-events-auto relative z-10 flex flex-col items-center text-center px-2">
              {!isTransfer ? (
                <TappableField
                  ariaLabel="Изменить контрагента"
                  disabled={!canEditFields}
                  onClick={canEditFields ? () => openFieldEdit("counterparty") : undefined}
                  className="flex flex-col items-center text-center"
                >
                  <div className="grid h-20 w-20 place-items-center overflow-hidden">{heroIcon}</div>
                  <h1
                    className="mt-3 max-w-full break-words text-[22px] font-semibold leading-[26px] tracking-[-0.4px]"
                    style={{ color: ACTIVE_TEXT_DARK }}
                  >
                    {merchantName}
                  </h1>
                </TappableField>
              ) : (
                <>
                  <div className="grid h-20 w-20 place-items-center overflow-hidden">{heroIcon}</div>
                  <h1
                    className="mt-3 max-w-full break-words text-[22px] font-semibold leading-[26px] tracking-[-0.4px]"
                    style={{ color: ACTIVE_TEXT_DARK }}
                  >
                    Перевод
                  </h1>
                </>
              )}
              {!isTransfer && (
                <TappableField
                  ariaLabel="Изменить сумму"
                  disabled={!canEditAmount}
                  onClick={canEditAmount ? () => openFieldEdit("amount") : undefined}
                  className="mt-3 inline-flex items-center justify-center gap-2"
                >
                  <span
                    className="text-[28px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
                    style={{ color: amountColor }}
                  >
                    {signedAmount}
                  </span>
                  <CurrencyChip code={currencyCode} tone={isIncome ? "income" : "expense"} />
                </TappableField>
              )}
              <TappableField
                ariaLabel="Изменить дату"
                disabled={!canEditFields || isPlanned}
                onClick={canEditFields && !isPlanned ? () => openFieldEdit("date") : undefined}
                className="mt-2.5"
              >
                {heroMeta}
              </TappableField>
            </div>
          </div>

          <div className="relative z-10 -mt-4 flex w-full flex-col gap-4">
            {actionsBar}
            {titleCard}
            {plannedScheduleCard}
            {transferDirectionArrow}
            {accountsCard}
            {assetLinkCard}
            {commentCard}
            {splitPartsCard}
            {parentTxCard}
            {metaFooter}
          </div>
        </div>
        {transactionFlowOverlays}
      </main>
    );
  }

  return (
    <main className={cn("min-h-screen py-8", CONTENT_WIDTH_CLASS)}>
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center justify-between">
          {backButton}
        </div>

        <div className="flex flex-col items-center text-center">
          <div className="grid h-24 w-24 place-items-center overflow-hidden">{heroIcon}</div>
          <h1 className="mt-4 text-2xl font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
            {isTransfer ? "Перевод" : merchantName}
          </h1>
          {!isPlanned ? (
            <div className="mt-2 text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
              {heroDateLabel(tx.transaction_date)}
            </div>
          ) : null}
          <div className="mt-5 flex items-center gap-2">
            <span className="text-3xl font-semibold tabular-nums" style={{ color: amountColor }}>
              {signedAmount}
            </span>
            <CurrencyChip code={currencyCode} tone={isIncome ? "income" : "expense"} />
          </div>
          <div className="mt-3">{heroMeta}</div>
        </div>

        {actionsBar}
        {titleCard}
        {plannedScheduleCard}
        {transferDirectionArrow}
        {accountsCard}
        {assetLinkCard}
        {commentCard}
        {splitPartsCard}
        {parentTxCard}
        {metaFooter}
      </div>
      {transactionFlowOverlays}
    </main>
  );
}
