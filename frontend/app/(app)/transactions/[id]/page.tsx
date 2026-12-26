"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import Link from "next/link";
import Image from "next/image";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowDown,
  ArrowLeftRight,
  Building2,
  RotateCcw,
  User,
  Wallet,
} from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { useToast } from "@/components/ui/toast";
import { BaseCurrencyChipPicker } from "@/components/base-currency-chip-picker";
import { CurrencyChip } from "@/components/currency-chip";
import { useBaseCurrency } from "@/components/base-currency-context";
import { CHIP_SHELL_CLASS } from "@/components/selection-chip";
import { AssetItemIcon } from "@/components/asset-item-icon";
import { CardIcon } from "@/components/card-icon";
import { TappableField } from "@/components/mobile-tappable-field";
import { MobileTransactionCreateFromScreen } from "@/components/mobile-transaction-create-from-screen";
import { MobileTransactionEditScreen } from "@/components/mobile-transaction-edit-screen";
import { MobileTransactionFieldEditor } from "@/components/mobile-transaction-field-editor";
import { type TransactionFieldId } from "@/components/mobile-transaction-fields";
import { MobileTransactionPickerScreen } from "@/components/mobile-transaction-picker-screen";
import { MobileTransactionSplitScreen } from "@/components/mobile-transaction-split-screen";
import { AppLoadingScreen } from "@/components/app-loading-screen";
import { DetailActionsBar, type DetailAction } from "@/components/detail-actions-bar";
import { PlanVisualIcon } from "@/components/plan-card";
import { TransactionMobileCard } from "@/components/transaction-mobile-card";
import { useSidebar } from "@/components/ui/sidebar-context";
import { useCounterpartyImage } from "@/hooks/use-counterparty-image";
import { useCategoryImage } from "@/hooks/use-category-icon";
import { buildCategoryLookup, type CategoryNode } from "@/lib/categories";
import {
  API_BASE,
  deleteTransaction,
  restoreTransaction,
  fetchCategories,
  fetchCounterparties,
  fetchCounterpartyTransactionCounts,
  fetchItems,
  fetchItemTransactionCounts,
  fetchFxRatesBatch,
  fetchPlans,
  fetchTransaction,
  fetchTransactionFilterFacets,
  fetchAllTransactionsPaged,
  linkActualToPlanned,
  skipPlannedTransaction,
  unlinkActualFromPlanned,
  unskipPlannedTransaction,
  updateTransactionStatus,
  type AssetLinkType,
  type CounterpartyOut,
  type FxRateOut,
  type ItemOut,
  type PlanOut,
  type TransactionOut,
  type TransactionSource,
} from "@/lib/api";
import { convertMinorBetweenCurrencies, getCurrencyRateForDate } from "@/lib/currency";
import { formatAmount, getEffectiveItemKind } from "@/lib/item-utils";
import {
  ACCENT2,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  BACKGROUND_DT,
  GREEN,
  GREEN_FILL,
  ORANGE_FILL,
  PLACEHOLDER_COLOR_DARK,
  RED,
  RED_FILL,
  TX_HEADER_EXPENSE_BG,
  TX_HEADER_INCOME_BG,
  TX_HEADER_TRANSFER_BG,
} from "@/lib/colors";
import { transactionDateKey } from "@/lib/timezone";
import { CONTENT_WIDTH_CLASS } from "@/lib/content-width";
import {
  detailBodyClass,
  detailHeaderContentClass,
  detailHeaderGradientClass,
  detailHeaderGradientStyle,
  detailHeaderPaddingTop,
  detailHeaderShellClass,
  detailPageMainClass,
} from "@/lib/detail-header-layout";
import {
  TX_DETAIL_HEADER_GRADIENT_EXPENSE,
  TX_DETAIL_HEADER_GRADIENT_INCOME,
  TX_DETAIL_HEADER_GRADIENT_TRANSFER,
  headerGradientWithoutBlackBase,
} from "@/lib/gradients";
import { cn } from "@/lib/utils";
import {
  addIconPath,
  calendarIconPath,
  commentIconPath,
  copyIconPath,
  counterpartyDefaultIconPath,
  counterpartyNoneIconPath,
  deleteIconPath,
  editIconPath,
  refreshIconPath,
  skippedPlannedIconPath,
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
  AI_MCP_IMPORT: "Финатик",
};

/** Дата: без «в», год только если не текущий. Время 00:00 не показываем. */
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
  const hasClock =
    date.getHours() !== 0 || date.getMinutes() !== 0 || date.getSeconds() !== 0;
  if (!hasClock) return dayMonth;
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

export default function TransactionDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const searchParams = useSearchParams();
  const { isDesktop: viewportIsDesktop } = useSidebar();
  /** Карточка транзакции: на desktop тот же UI, что на mobile. */
  const isDesktop = false;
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
  const [linkedRealizeTx, setLinkedRealizeTx] = useState<TransactionOut | null>(null);
  const [plans, setPlans] = useState<PlanOut[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [unlinkConfirmOpen, setUnlinkConfirmOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [editScreenOpen, setEditScreenOpen] = useState(false);
  const [createFromScreenOpen, setCreateFromScreenOpen] = useState(false);
  const [realizeScreenOpen, setRealizeScreenOpen] = useState(false);
  const [splitScreenOpen, setSplitScreenOpen] = useState(false);
  const [linkPickerOpen, setLinkPickerOpen] = useState(false);
  const [editingField, setEditingField] = useState<TransactionFieldId | null>(null);
  const { baseCurrency } = useBaseCurrency();
  const [fxRatesByDate, setFxRatesByDate] = useState<Record<string, FxRateOut[]>>({});
  const loadedRef = useRef(false);
  /** Защита от гонки: устаревший load() не должен подставлять чужую связь план↔факт. */
  const loadGenRef = useRef(0);

  const load = useCallback(async () => {
    if (!Number.isFinite(id) || id < 1) {
      setLoadFailed(true);
      toast.error({
        title: "Транзакция не найдена",
        text: "Проверьте ссылку или выберите транзакцию из списка.",
      });
      return;
    }
    const gen = ++loadGenRef.current;
    const isStale = () => gen !== loadGenRef.current;
    try {
      // Сразу очищаем связь — иначе при навигации между tx видна чужая карточка.
      setLinkedRealizeTx(null);
      const [
        transaction,
        loadedItems,
        loadedCounterparties,
        loadedCategories,
        loadedPlans,
        itemCounts,
        counterpartyCounts,
        categoryFacets,
      ] = await Promise.all([
        fetchTransaction(id),
        fetchItems({ includeArchived: true, includeClosed: true }),
        fetchCounterparties({ include_deleted: true }),
        fetchCategories(),
        fetchPlans().catch(() => [] as PlanOut[]),
        fetchItemTransactionCounts().catch(() => ({}) as Record<string, number>),
        fetchCounterpartyTransactionCounts().catch(() => ({}) as Record<string, number>),
        fetchTransactionFilterFacets({}).catch(() => ({ categories: [] as { id: number; count: number }[] })),
      ]);
      if (isStale()) return;
      // Страховка: ответ должен соответствовать текущему id из URL.
      if (transaction.id !== id) return;

      setTx(transaction);
      setItems(loadedItems);
      setCounterparties(loadedCounterparties);
      setCategories(loadedCategories);
      setPlans(loadedPlans);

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
        if (isStale()) return;
        setSplitParts(parts.sort((a, b) => a.id - b.id));
        setParentTx(null);
      } else if (transaction.parent_transaction_id != null) {
        try {
          const parent = await fetchTransaction(transaction.parent_transaction_id);
          if (isStale()) return;
          setParentTx(parent);
        } catch {
          if (isStale()) return;
          setParentTx(null);
        }
        setSplitParts([]);
      } else {
        setSplitParts([]);
        setParentTx(null);
      }

      // Связь план ↔ факт строго 1:1 по FK realizes_planned_id.
      const loadLinkedRealize = async (): Promise<TransactionOut | null> => {
        if (transaction.transaction_type === "ACTUAL") {
          const plannedId = transaction.realizes_planned_id ?? null;
          if (plannedId == null) return null;
          try {
            return await fetchTransaction(plannedId);
          } catch {
            return null;
          }
        }
        if (transaction.transaction_type === "PLANNED") {
          const actualId = transaction.realizing_actual_id ?? null;
          if (actualId != null) {
            try {
              const actual = await fetchTransaction(actualId);
              // FK должен указывать обратно на эту плановую.
              if (actual.realizes_planned_id === transaction.id) return actual;
            } catch {
              /* fall through */
            }
          }
          try {
            const actuals = await fetchAllTransactionsPaged({
              realizes_planned_ids: [transaction.id],
              transaction_type: ["ACTUAL"],
            });
            const actual = actuals.find((row) => row.realizes_planned_id === transaction.id);
            return actual ?? null;
          } catch {
            return null;
          }
        }
        return null;
      };
      const linked = await loadLinkedRealize();
      if (isStale()) return;
      setLinkedRealizeTx(linked);

      loadedRef.current = true;
      setLoadFailed(false);
    } catch (cause) {
      if (isStale()) return;
      if (!loadedRef.current) {
        setLoadFailed(true);
        toast.error({
          title: "Не удалось загрузить транзакцию",
          text: cause instanceof Error ? cause.message : "Попробуйте ещё раз.",
        });
      }
    }
  }, [id, toast]);

  useEffect(() => {
    setLinkedRealizeTx(null);
    setTx(null);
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
  useEffect(() => {
    const dates = new Set<string>();
    for (const item of [tx, ...splitParts, parentTx, linkedRealizeTx]) {
      if (!item || item.direction === "TRANSFER") continue;
      const primaryId = item.primary_card_item_id ?? item.primary_item_id;
      const code = (itemsById.get(primaryId)?.currency_code ?? "RUB").toUpperCase();
      if (code === baseCurrency) continue;
      const dateKey = transactionDateKey(item.transaction_date, item.timezone);
      if (dateKey) dates.add(dateKey);
    }
    if (dates.size === 0) {
      setFxRatesByDate({});
      return;
    }
    let cancelled = false;
    fetchFxRatesBatch(Array.from(dates).sort())
      .then((rates) => {
        if (!cancelled) setFxRatesByDate(rates ?? {});
      })
      .catch(() => {
        if (!cancelled) setFxRatesByDate({});
      });
    return () => {
      cancelled = true;
    };
  }, [tx, splitParts, parentTx, linkedRealizeTx, itemsById, baseCurrency]);
  const { currentSrc, onError, showFallbackIcon } = useCounterpartyImage(counterparty, API_BASE);
  const {
    imageSrc: categoryImageSrc,
    onError: categoryImageOnError,
    showFallbackIcon: categoryShowFallbackIcon,
    CategoryIcon,
    setCategoryIconFormat,
  } = useCategoryImage(tx?.category_id ?? null, categoryLookup, API_BASE);

  if (loadFailed && !tx) {
    return (
      <main className={`${CONTENT_WIDTH_CLASS} py-12 text-center`} style={{ color: ACTIVE_TEXT_DARK }}>
        <p className="text-lg font-medium">Не удалось открыть транзакцию</p>
        <p className="mt-2 text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
          Вернитесь к списку транзакций и попробуйте снова.
        </p>
        <Link
          href="/transactions"
          className="mt-4 inline-flex text-sm font-medium underline underline-offset-4"
          style={{ color: ACTIVE_TEXT_DARK }}
        >
          К списку транзакций
        </Link>
      </main>
    );
  }

  if (!tx) {
    return <AppLoadingScreen />;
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
    setRealizeScreenOpen(false);
    setSplitScreenOpen(false);
    setEditingField(field);
  };
  // Карточка связи только если FK совпадает с текущей tx (защита от stale state).
  const linkedMatchesCurrent =
    linkedRealizeTx != null &&
    ((tx.transaction_type === "ACTUAL" &&
      linkedRealizeTx.transaction_type === "PLANNED" &&
      tx.realizes_planned_id != null &&
      tx.realizes_planned_id === linkedRealizeTx.id) ||
      (tx.transaction_type === "PLANNED" &&
        linkedRealizeTx.transaction_type === "ACTUAL" &&
        (tx.realizing_actual_id === linkedRealizeTx.id ||
          linkedRealizeTx.realizes_planned_id === tx.id)));
  const isPlannedRealized =
    tx.transaction_type === "PLANNED" &&
    (tx.status === "REALIZED" ||
      tx.realizing_actual_id != null ||
      linkedMatchesCurrent);
  const isPlannedSkipped =
    tx.transaction_type === "PLANNED" && tx.status === "SKIPPED";
  const isConfirmed =
    isPlannedRealized ||
    isPlannedSkipped ||
    tx.status === "CONFIRMED" ||
    tx.status === "REALIZED";
  const isPlannedType = tx.transaction_type === "PLANNED";
  const isPlanned = isPlannedType && !isPlannedRealized && !isPlannedSkipped;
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
  const heroGradientRaw = isTransfer
    ? TX_DETAIL_HEADER_GRADIENT_TRANSFER
    : isIncome
      ? TX_DETAIL_HEADER_GRADIENT_INCOME
      : TX_DETAIL_HEADER_GRADIENT_EXPENSE;
  const heroGradient = viewportIsDesktop
    ? headerGradientWithoutBlackBase(heroGradientRaw)
    : heroGradientRaw;
  const statusLabel = isPlannedSkipped
    ? "Не состоялся"
    : isPlannedRealized
      ? "Реализована"
      : isConfirmed
        ? "Подтверждена"
        : "Требует подтверждения";
  const isActualType = tx.transaction_type === "ACTUAL";
  const currencyCode = (primaryItem?.currency_code ?? "RUB").toUpperCase();
  const destinationCurrency = (destinationItem?.currency_code ?? currencyCode).toUpperCase();
  const getBaseEquivalentCents = (
    txLike: TransactionOut,
    code: string
  ): number | null => {
    const normalized = code.toUpperCase();
    if (txLike.direction === "TRANSFER" || normalized === baseCurrency) return null;
    const dateKey = transactionDateKey(txLike.transaction_date, txLike.timezone);
    if (!dateKey) return null;
    return convertMinorBetweenCurrencies(
      txLike.amount,
      normalized,
      baseCurrency,
      (entryCode) => getCurrencyRateForDate(fxRatesByDate, dateKey, entryCode)
    );
  };
  const baseAmountCents = getBaseEquivalentCents(tx, currencyCode);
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
          isPlannedSkipped
            ? skippedPlannedIconPath(tx.direction)
            : isConfirmed
              ? "/images/transaction-status/confirmed.png"
              : "/images/transaction-status/unconfirmed.png"
        }
        width={isPlannedSkipped ? 20 : 16}
        height={isPlannedSkipped ? 20 : 16}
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
    getRubEquivalentCents: (txLike: TransactionOut, code: string) =>
      getBaseEquivalentCents(txLike, code),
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

  const linkedRealizeLabel =
    !linkedMatchesCurrent || linkedRealizeTx == null
      ? null
      : linkedRealizeTx.transaction_type === "PLANNED"
        ? "Связанная плановая транзакция"
        : "Связанная фактическая транзакция";

  const unlinkRealizeLink = async () => {
    if (!tx || !linkedMatchesCurrent || !linkedRealizeTx || actionBusy || isDeleted) return;
    const actual =
      tx.transaction_type === "ACTUAL"
        ? tx
        : linkedRealizeTx.transaction_type === "ACTUAL"
          ? linkedRealizeTx
          : null;
    if (!actual) return;
    setActionBusy(true);
    try {
      await unlinkActualFromPlanned(actual);
      setUnlinkConfirmOpen(false);
      toast.success({ title: "Связь удалена", text: "Транзакции больше не связаны." });
      setLinkedRealizeTx(null);
      setTx((prev) =>
        prev
          ? {
              ...prev,
              realizes_planned_id:
                prev.transaction_type === "ACTUAL" ? null : prev.realizes_planned_id,
              realizing_actual_id:
                prev.transaction_type === "PLANNED" ? null : prev.realizing_actual_id,
              status:
                prev.transaction_type === "PLANNED" && prev.status === "REALIZED"
                  ? "UNCONFIRMED"
                  : prev.status,
            }
          : prev
      );
      await load();
    } catch (cause) {
      toast.error({
        title: "Не удалось удалить связь",
        text: cause instanceof Error ? cause.message : "Попробуйте ещё раз.",
      });
      setUnlinkConfirmOpen(false);
    } finally {
      setActionBusy(false);
    }
  };

  const linkedRealizeCard =
    linkedRealizeTx && linkedRealizeLabel ? (
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 px-1">
          <h2 className="text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
            {linkedRealizeLabel}
          </h2>
          {!isDeleted ? (
            <IconButton
              type="button"
              variant="ghost"
              size="icon"
              aria-label={
                unlinkConfirmOpen
                  ? "Скрыть подтверждение удаления связи"
                  : "Удалить связь"
              }
              aria-expanded={unlinkConfirmOpen}
              disabled={actionBusy}
              onClick={() => {
                setDeleteConfirmOpen(false);
                setUnlinkConfirmOpen((open) => !open);
              }}
            >
              <Image
                src={deleteIconPath()}
                alt=""
                width={16}
                height={16}
                unoptimized
                className="size-4 object-contain"
              />
            </IconButton>
          ) : null}
        </div>
        <div
          className={cn(
            "grid w-full overflow-hidden transition-[grid-template-rows] duration-200 ease-out",
            unlinkConfirmOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
          )}
        >
          <div className="min-h-0">
            <div className="flex flex-col items-center gap-3 px-2 pb-1 pt-0">
              <p
                className="text-center text-sm font-medium"
                style={{ color: ACTIVE_TEXT_DARK }}
              >
                Удалить связь между транзакциями?
              </p>
              <div className="flex w-full max-w-xs items-center justify-center gap-2">
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => setUnlinkConfirmOpen(false)}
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
                  onClick={() => void unlinkRealizeLink()}
                  className="h-10 min-h-10 flex-1 rounded-[9px] text-sm font-medium text-white disabled:opacity-40"
                  style={{ backgroundColor: RED }}
                >
                  {actionBusy ? "Удаление…" : "Удалить"}
                </button>
              </div>
            </div>
          </div>
        </div>
        <TransactionMobileCard
          tx={linkedRealizeTx}
          counterparty={
            linkedRealizeTx.counterparty_id != null
              ? counterpartiesById.get(linkedRealizeTx.counterparty_id) ?? null
              : null
          }
          {...relatedTxCardProps}
          onActivate={() => router.push(`/transactions/${linkedRealizeTx.id}`)}
        />
      </section>
    ) : null;

  const heroMeta = (
    <div className="inline-flex flex-wrap items-center justify-center gap-2">
      {statusBadge}
    </div>
  );

  const linkedPlan =
    tx.plan_id != null ? plans.find((plan) => plan.id === tx.plan_id) ?? null : null;
  const planName =
    linkedPlan?.name?.trim() ||
    tx.plan_name?.trim() ||
    (tx.plan_id != null ? `План #${tx.plan_id}` : null);
  const realizedDateLabel =
    isPlannedRealized && linkedMatchesCurrent && linkedRealizeTx
      ? heroDateLabel(linkedRealizeTx.transaction_date)
      : null;

  const plannedScheduleCard = isPlannedType ? (
    <section className={cn(surfaceClass, "flex flex-col")}>
      <div className="asset-plan-nav-shimmer flex items-center gap-3 px-4 py-3">
        <Image
          src={transactionTypeIconPath("PLANNED")}
          alt=""
          width={28}
          height={28}
          unoptimized
          className="size-7 shrink-0 object-contain"
          aria-hidden
        />
        <h2 className="min-w-0 flex-1 truncate text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
          Плановая транзакция
        </h2>
      </div>
      <div
        className="flex flex-col gap-3 px-4 py-4"
        style={{ backgroundColor: ORANGE_FILL }}
      >
        <TappableField
          ariaLabel="Изменить дату планирования"
          disabled={!canEditFields}
          onClick={canEditFields ? () => openFieldEdit("date") : undefined}
          className="flex w-full items-center gap-3 text-left"
        >
          <div className="grid size-9 shrink-0 place-items-center overflow-hidden">
            <Image
              src={calendarIconPath()}
              alt=""
              width={36}
              height={36}
              unoptimized
              className="size-9 object-contain"
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium leading-4" style={{ color: PLACEHOLDER_COLOR_DARK }}>
              Запланировано
            </p>
            <p className="mt-0.5 break-words text-base font-medium leading-5" style={{ color: ACTIVE_TEXT_DARK }}>
              {heroDateLabel(tx.transaction_date)}
            </p>
          </div>
        </TappableField>
        {realizedDateLabel ? (
          <div className="flex w-full items-center gap-3 text-left">
            <div className="grid size-9 shrink-0 place-items-center overflow-hidden">
              <Image
                src={transactionTypeIconPath("ACTUAL")}
                alt=""
                width={36}
                height={36}
                unoptimized
                className="size-9 object-contain"
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium leading-4" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                Реализовано
              </p>
              <p className="mt-0.5 break-words text-base font-medium leading-5" style={{ color: ACTIVE_TEXT_DARK }}>
                {realizedDateLabel}
              </p>
            </div>
          </div>
        ) : null}
        <TappableField
          ariaLabel="Изменить план"
          disabled={!canEditFields}
          onClick={canEditFields ? () => openFieldEdit("plan") : undefined}
          className="flex w-full items-center gap-3 text-left"
        >
          <div className="grid size-9 shrink-0 place-items-center overflow-hidden">
            <PlanVisualIcon plan={linkedPlan} size={36} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium leading-4" style={{ color: PLACEHOLDER_COLOR_DARK }}>
              План
            </p>
            <p
              className="mt-0.5 break-words text-base font-medium leading-5"
              style={{ color: planName ? ACTIVE_TEXT_DARK : PLACEHOLDER_COLOR_DARK }}
            >
              {planName ?? "Выбрать план"}
            </p>
          </div>
        </TappableField>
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
        mode="copy"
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
      <MobileTransactionCreateFromScreen
        open={realizeScreenOpen && isPlanned}
        sourceTx={tx}
        mode="realize"
        items={items}
        categoryNodes={categories}
        counterparties={counterparties}
        getCounterparty={getItemCounterpartyForFlow}
        itemTxCounts={itemTxCounts}
        counterpartyTxCounts={counterpartyTxCounts}
        categoryTxCounts={categoryTxCounts}
        onClose={() => setRealizeScreenOpen(false)}
        onCreated={async (created) => {
          await load();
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
        plans={plans}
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
      <MobileTransactionPickerScreen
        open={linkPickerOpen}
        mode="single"
        title={
          isActualType
            ? "Связать с плановой"
            : "Связать с фактической"
        }
        description={
          isActualType
            ? "Выберите плановую операцию, которую закрывает эта фактическая."
            : "Выберите фактическую операцию, которая реализует эту плановую."
        }
        primaryLabel="Связать"
        preset={
          isActualType
            ? {
                transactionTypes: ["PLANNED"],
                directions: [tx.direction],
                status: ["UNCONFIRMED", "CONFIRMED"],
                realizeLinkFilter: "missing",
                excludeIds: [tx.id],
              }
            : {
                transactionTypes: ["ACTUAL"],
                directions: [tx.direction],
                realizeLinkFilter: "missing",
                excludeIds: [tx.id],
              }
        }
        onClose={() => setLinkPickerOpen(false)}
        onConfirm={async (selected) => {
          const picked = selected[0];
          if (!picked) return;
          if (isActualType) {
            const updated = await linkActualToPlanned(tx, picked.id);
            if (updated.realizes_planned_id !== picked.id) {
              throw new Error("Связь не сохранилась");
            }
            setTx(updated);
            setLinkedRealizeTx({
              ...picked,
              status: "REALIZED",
              realizing_actual_id: updated.id,
            });
          } else {
            const updatedActual = await linkActualToPlanned(picked, tx.id);
            if (updatedActual.realizes_planned_id !== tx.id) {
              throw new Error("Связь не сохранилась");
            }
            setLinkedRealizeTx(updatedActual);
            setTx((prev) =>
              prev
                ? {
                    ...prev,
                    status: "REALIZED",
                    realizing_actual_id: updatedActual.id,
                  }
                : prev
            );
          }
          await load();
        }}
      />
    </>
  );

  const confirmTransaction = async () => {
    if (actionBusy || isConfirmed || isDeleted) return;
    setActionBusy(true);
    try {
      const updated = await updateTransactionStatus(tx.id, "CONFIRMED");
      setTx((prev) => (prev ? { ...prev, status: updated.status } : prev));
      toast.success({ title: "Транзакция подтверждена", text: "Статус изменён на «Подтверждена»." });
    } catch (cause) {
      toast.error({
        title: "Не удалось подтвердить транзакцию",
        text: cause instanceof Error ? cause.message : "Попробуйте ещё раз.",
      });
    } finally {
      setActionBusy(false);
    }
  };

  const skipPlanned = async () => {
    if (actionBusy || !isPlanned || isDeleted) return;
    setActionBusy(true);
    try {
      const updated = await skipPlannedTransaction(tx.id);
      setTx(updated);
      toast.info({ title: "Плановая транзакция пропущена", text: "Транзакция закрыта без платежа." });
    } catch (cause) {
      toast.error({
        title: "Не удалось пропустить транзакцию",
        text: cause instanceof Error ? cause.message : "Попробуйте ещё раз.",
      });
    } finally {
      setActionBusy(false);
    }
  };

  const unskipPlanned = async () => {
    if (actionBusy || !isPlannedSkipped || isDeleted) return;
    setActionBusy(true);
    try {
      const updated = await unskipPlannedTransaction(tx.id);
      setTx(updated);
      toast.success({ title: "Транзакция возвращена в план", text: "Плановая транзакция снова активна." });
    } catch (cause) {
      toast.error({
        title: "Не удалось вернуть транзакцию в план",
        text: cause instanceof Error ? cause.message : "Попробуйте ещё раз.",
      });
    } finally {
      setActionBusy(false);
    }
  };

  const canLinkPlannedToActual =
    isPlanned && tx.status !== "REALIZED" && !isDeleted && !linkedMatchesCurrent;
  const canLinkActualToPlanned =
    isActualType &&
    tx.realizes_planned_id == null &&
    !isDeleted &&
    !linkedMatchesCurrent;

  const squareActions: DetailAction[] = [];
  if (isDeleted) {
    squareActions.push({
      key: "restore",
      label: "Восстановить",
      ariaLabel: "Восстановить транзакцию",
      iconSrc: refreshIconPath(),
      iconPx: 30,
      disabled: actionBusy,
      onClick: () => {
        void (async () => {
          if (actionBusy) return;
          setActionBusy(true);
          try {
            const restored = await restoreTransaction(tx.id);
            setTx(restored);
            toast.success({ title: "Транзакция восстановлена", text: "Транзакция снова активна." });
          } catch (cause: unknown) {
            toast.error({
              title: "Не удалось восстановить транзакцию",
              text: cause instanceof Error ? cause.message : "Попробуйте ещё раз.",
            });
          } finally {
            setActionBusy(false);
          }
        })();
      },
    });
  }
  if (!isDeleted) {
    if (isPlanned) {
      squareActions.push({
        key: "realize",
        label: "Провести",
        ariaLabel: "Провести плановую транзакцию",
        iconSrc: transactionTypeIconPath("ACTUAL"),
        iconPx: 34,
        disabled: actionBusy,
        onClick: () => {
          setEditScreenOpen(false);
          setCreateFromScreenOpen(false);
          setSplitScreenOpen(false);
          setLinkPickerOpen(false);
          setEditingField(null);
          setRealizeScreenOpen(true);
        },
      });
      squareActions.push({
        key: "skip",
        label: "Пропустить",
        ariaLabel: "Закрыть плановую транзакцию без платежа",
        iconSrc: skippedPlannedIconPath(tx.direction),
        iconPx: 34,
        disabled: actionBusy,
        onClick: () => void skipPlanned(),
      });
    }
    if (isPlannedSkipped) {
      squareActions.push({
        key: "unskip",
        label: "Вернуть в план",
        ariaLabel: "Вернуть плановую транзакцию в открытый план",
        Icon: RotateCcw,
        disabled: actionBusy,
        onClick: () => void unskipPlanned(),
      });
    }
    if (canLinkPlannedToActual) {
      squareActions.push({
        key: "link-actual",
        label: "Связать",
        ariaLabel: "Связать с фактической транзакцией",
        iconSrc: transactionTypeIconPath("ACTUAL"),
        iconPx: 34,
        disabled: actionBusy,
        onClick: () => {
          setEditScreenOpen(false);
          setCreateFromScreenOpen(false);
          setRealizeScreenOpen(false);
          setSplitScreenOpen(false);
          setEditingField(null);
          setLinkPickerOpen(true);
        },
      });
    }
    if (canLinkActualToPlanned) {
      squareActions.push({
        key: "link-planned",
        label: "Связать",
        ariaLabel: "Связать с плановой транзакцией",
        iconSrc: transactionTypeIconPath("PLANNED"),
        iconPx: 34,
        disabled: actionBusy,
        onClick: () => {
          setEditScreenOpen(false);
          setCreateFromScreenOpen(false);
          setRealizeScreenOpen(false);
          setSplitScreenOpen(false);
          setEditingField(null);
          setLinkPickerOpen(true);
        },
      });
    }
    if (!isConfirmed) {
      squareActions.push({
        key: "confirm",
        label: "Подтвердить",
        ariaLabel: "Подтвердить транзакцию",
        iconSrc: "/images/transaction-status/confirmed.png",
        iconPx: 22,
        disabled: actionBusy,
        onClick: () => void confirmTransaction(),
      });
    }
    squareActions.push({
      key: "create-from",
      label: "Копировать",
      ariaLabel: "Копировать транзакцию",
      iconSrc: copyIconPath(),
      iconPx: 34,
      disabled: actionBusy,
      onClick: () => {
        setEditScreenOpen(false);
        setRealizeScreenOpen(false);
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
      iconPx: 30,
      disabled: actionBusy || !canEditFields,
      onClick: () => {
        if (!canEditFields) return;
        setCreateFromScreenOpen(false);
        setRealizeScreenOpen(false);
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
      iconPx: 34,
      disabled: actionBusy,
        onClick: () => {
          setEditScreenOpen(false);
          setCreateFromScreenOpen(false);
          setRealizeScreenOpen(false);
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
      onClick: () => {
        setUnlinkConfirmOpen(false);
        setDeleteConfirmOpen((open) => !open);
      },
    });
  }

  const confirmDelete = async () => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      await deleteTransaction(tx.id);
      setDeleteConfirmOpen(false);
      toast.success({ title: "Транзакция удалена", text: "Транзакция перемещена в удалённые." });
      router.push("/transactions");
    } catch (cause: unknown) {
      toast.error({
        title: "Не удалось удалить транзакцию",
        text: cause instanceof Error ? cause.message : "Попробуйте ещё раз.",
      });
      setDeleteConfirmOpen(false);
    } finally {
      setActionBusy(false);
    }
  };

  const actionsBar =
    squareActions.length > 0 ? (
      <DetailActionsBar
        actions={squareActions}
        confirmOpen={deleteConfirmOpen}
        onConfirmOpenChange={setDeleteConfirmOpen}
        confirmMessage="Вы уверены, что хотите удалить?"
        onConfirm={() => void confirmDelete()}
        confirmBusy={actionBusy}
      />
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

  return (
      <main className={detailPageMainClass(viewportIsDesktop)}>
        <div className="relative mx-auto flex w-full flex-col">
          {/* Шапка: full-bleed градиент */}
          <div
            data-screen-header
            className={detailHeaderShellClass(viewportIsDesktop)}
            style={{ paddingTop: detailHeaderPaddingTop(viewportIsDesktop) }}
          >
            <div
              aria-hidden
              className={detailHeaderGradientClass(false)}
              style={{
                ...detailHeaderGradientStyle(viewportIsDesktop, false),
                background: heroGradient,
              }}
            />
            <div className={detailHeaderContentClass(viewportIsDesktop)}>
            <div className="pointer-events-auto relative z-10 flex items-center justify-center">
              <div className="absolute left-0 top-1/2 -translate-y-1/2">{backButton}</div>
              <div className="absolute right-0 top-1/2 -translate-y-1/2">
                <BaseCurrencyChipPicker />
              </div>
              {!isPlannedType ? (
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
                  className="mt-3 inline-flex flex-col items-center justify-center gap-1.5"
                >
                  <span className="inline-flex items-center justify-center gap-2">
                    <span
                      className="text-[28px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
                      style={{ color: amountColor }}
                    >
                      {signedAmount}
                    </span>
                    <CurrencyChip code={currencyCode} tone={isIncome ? "income" : "expense"} />
                  </span>
                  {baseAmountCents != null ? (
                    <span
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-[8px] px-2.5 py-1 text-[20px] font-medium leading-6 tabular-nums"
                      style={{
                        backgroundColor: tx.deleted_at
                          ? "rgba(255,255,255,0.06)"
                          : isIncome
                            ? GREEN_FILL
                            : RED_FILL,
                        color: tx.deleted_at ? PLACEHOLDER_COLOR_DARK : amountColor,
                      }}
                    >
                      <span style={{ opacity: 0.65 }}>
                        {amountPrefix}
                        {formatAmount(Math.abs(baseAmountCents))}
                      </span>
                      <CurrencyChip code={baseCurrency} className="shrink-0" />
                    </span>
                  ) : null}
                </TappableField>
              )}
              <TappableField
                ariaLabel="Изменить дату"
                disabled={!canEditFields || isPlannedType}
                onClick={canEditFields && !isPlannedType ? () => openFieldEdit("date") : undefined}
                className="mt-2.5"
              >
                {heroMeta}
              </TappableField>
            </div>
            </div>
          </div>

          <div className={detailBodyClass(viewportIsDesktop, "gap-4")}>
            {actionsBar}
            {plannedScheduleCard}
            {titleCard}
            {transferDirectionArrow}
            {accountsCard}
            {assetLinkCard}
            {commentCard}
            {linkedRealizeCard}
            {splitPartsCard}
            {parentTxCard}
            {metaFooter}
          </div>
        </div>
        {transactionFlowOverlays}
      </main>
  );
}
