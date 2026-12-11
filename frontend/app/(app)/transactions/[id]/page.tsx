"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import Link from "next/link";
import Image from "next/image";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowLeftRight,
  Building2,
  Plus,
  Undo2,
  User,
  Wallet,
  type LucideProps,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { CurrencyChip } from "@/components/currency-chip";
import { AssetItemIcon } from "@/components/asset-item-icon";
import { CardIcon } from "@/components/card-icon";
import { ConfirmModal } from "@/components/confirm-modal";
import { MobileFieldEditChooser } from "@/components/mobile-field-edit-chooser";
import { TappableField } from "@/components/mobile-tappable-field";
import { MobileTransactionFieldEditor } from "@/components/mobile-transaction-field-editor";
import {
  TX_FIELD_META,
  txDateKey,
  type TransactionFieldId,
} from "@/components/mobile-transaction-fields";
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
  fetchItems,
  fetchTransaction,
  fetchTransactions,
  unsplitTransaction,
  updateTransactionStatus,
  type AssetLinkType,
  type CounterpartyOut,
  type ItemOut,
  type TransactionOut,
  type TransactionSource,
} from "@/lib/api";
import { formatAmount, getEffectiveItemKind } from "@/lib/item-utils";
import {
  ACCENT,
  ACCENT2,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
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
  counterpartyDefaultIconPath,
  counterpartyNoneIconPath,
  deleteIconPath,
  editIconPath,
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

type DetailAction = {
  key: string;
  label: string;
  icon: ComponentType<LucideProps>;
  destructive?: boolean;
  onClick: () => void;
};

export default function TransactionDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { isDesktop } = useSidebar();
  const id = Number(params.id);
  const [tx, setTx] = useState<TransactionOut | null>(null);
  const [items, setItems] = useState<ItemOut[]>([]);
  const [counterparties, setCounterparties] = useState<CounterpartyOut[]>([]);
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [splitParts, setSplitParts] = useState<TransactionOut[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [editChooserOpen, setEditChooserOpen] = useState(false);
  const [editingField, setEditingField] = useState<TransactionFieldId | null>(null);
  const loadedRef = useRef(false);

  const load = useCallback(async () => {
    if (!Number.isFinite(id) || id < 1) {
      setError("Транзакция не найдена");
      return;
    }
    try {
      const [transaction, loadedItems, loadedCounterparties, loadedCategories] = await Promise.all([
        fetchTransaction(id),
        fetchItems({ includeArchived: true, includeClosed: true }),
        fetchCounterparties({ include_deleted: true }),
        fetchCategories(),
      ]);
      setTx(transaction);
      setItems(loadedItems);
      setCounterparties(loadedCounterparties);
      setCategories(loadedCategories);

      if (transaction.is_split_parent || transaction.parent_transaction_id != null) {
        const all = await fetchTransactions();
        const parentId = transaction.is_split_parent
          ? transaction.id
          : transaction.parent_transaction_id!;
        setSplitParts(
          all
            .filter((part) => part.parent_transaction_id === parentId && !part.deleted_at)
            .sort((a, b) => a.id - b.id)
        );
      } else {
        setSplitParts([]);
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

  usePullToRefresh(load);

  const itemsById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const counterpartiesById = useMemo(
    () => new Map(counterparties.map((counterparty) => [counterparty.id, counterparty])),
    [counterparties]
  );
  const categoryLookup = useMemo(() => buildCategoryLookup(categories), [categories]);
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
    if (!isDesktop) {
      return (
        <main className="w-full max-w-none min-h-screen px-0 pb-28 pt-0">
          <div className="relative mx-auto flex w-full flex-col">
            <div
              data-screen-header
              className="relative flex flex-col gap-5 px-4 pb-10 w-screen max-w-none ml-[calc(-50vw+50%)]"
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
              <div className="relative z-10 flex flex-col items-center px-2">
                <Skeleton circle className="size-20" />
                <Skeleton className="mt-3 h-6 w-44 rounded-[4px]" />
                <Skeleton className="mt-3 h-7 w-28 rounded-[4px]" />
                <div className="mt-2.5 flex items-center gap-2">
                  <Skeleton className="h-6 w-28 rounded-full" />
                  <Skeleton className="h-6 w-32 rounded-full" />
                </div>
              </div>
            </div>

            <div className="relative z-10 -mt-4 flex w-full flex-col gap-6 px-4">
              <section
                className={`${surfaceClass} flex flex-col gap-3 px-4 py-3`}
                style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
              >
                <Skeleton className="h-5 w-24 rounded-[4px]" />
                <div className="flex items-center gap-3">
                  <Skeleton className="size-9 shrink-0 rounded-[8px]" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <Skeleton className="h-3 w-2/5 rounded-[4px]" />
                    <Skeleton className="h-4 w-3/5 rounded-[4px]" />
                  </div>
                </div>
              </section>

              <section
                className={`${surfaceClass} flex flex-col gap-3 px-4 py-4`}
                style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
              >
                <Skeleton className="h-5 w-16 rounded-[4px]" />
                <div className="flex items-center gap-3">
                  <Skeleton className="size-9 shrink-0 rounded-[8px]" />
                  <Skeleton className="h-4 w-2/5 rounded-[4px]" />
                </div>
              </section>

              <section
                className={`${surfaceClass} flex items-center gap-3 px-4 py-4`}
                style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
              >
                <Skeleton className="size-9 shrink-0 rounded-[8px]" />
                <Skeleton className="h-4 w-1/2 rounded-[4px]" />
              </section>

              <div className="flex justify-center">
                <Skeleton className="h-4 w-40 rounded-[4px]" />
              </div>
            </div>
          </div>
        </main>
      );
    }

    return (
      <main className={cn("min-h-screen py-8", CONTENT_WIDTH_CLASS)}>
        <div className="mx-auto max-w-3xl space-y-6">
          <Skeleton className="size-9 rounded-lg" />
          <div className="flex flex-col items-center">
            <Skeleton circle className="size-24" />
            <Skeleton className="mt-4 h-7 w-48 rounded-[4px]" />
            <Skeleton className="mt-2 h-4 w-36 rounded-[4px]" />
            <Skeleton className="mt-5 h-9 w-32 rounded-[4px]" />
            <div className="mt-3 flex items-center gap-2">
              <Skeleton className="h-6 w-28 rounded-full" />
              <Skeleton className="h-6 w-32 rounded-full" />
            </div>
          </div>
          <Skeleton className="h-24 w-full rounded-lg" />
          <Skeleton className="h-28 w-full rounded-lg" />
          <Skeleton className="h-16 w-full rounded-lg" />
        </div>
      </main>
    );
  }

  const isIncome = tx.direction === "INCOME";
  const isTransfer = tx.direction === "TRANSFER";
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
      <section
        className={`${surfaceClass} flex flex-col gap-3 px-4 py-4`}
        style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
      >
        <h2 className="text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
          Связь с активом
        </h2>
        {assetLinkLabel ? (
          <div className="text-base font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
            {assetLinkLabel}
          </div>
        ) : null}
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
    ) : null;

  const splitPartsCard =
    splitParts.length > 0 ? (
      <section
        className={`${surfaceClass} flex flex-col gap-1 px-4 py-4`}
        style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
      >
        <h2 className="mb-2 text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
          Части транзакции
        </h2>
        <div>
          {splitParts.map((part, index) => {
            const partCategoryPath =
              part.category_id != null ? categoryLookup.idToPath.get(part.category_id) ?? [] : [];
            const partCategory =
              [...partCategoryPath].reverse().find(Boolean) ?? "Без категории";
            const partIsIncome = part.direction === "INCOME";
            const partColor = partIsIncome ? GREEN : part.direction === "TRANSFER" ? ACTIVE_TEXT_DARK : RED;
            const partPrefix = partIsIncome ? "+" : "−";
            const isCurrent = part.id === tx.id;
            return (
              <Link
                key={part.id}
                href={`/transactions/${part.id}`}
                className={cn(
                  "flex items-center justify-between gap-3 py-3 active:opacity-80",
                  index < splitParts.length - 1 && "border-b border-white/10",
                  isCurrent && "pointer-events-none"
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
                    {partCategory}
                    {isCurrent ? " · текущая" : ""}
                  </div>
                  {part.comment?.trim() ? (
                    <div className="mt-0.5 truncate text-xs" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                      {part.comment.trim()}
                    </div>
                  ) : null}
                </div>
                <span
                  className="shrink-0 text-sm font-medium tabular-nums"
                  style={{ color: partColor }}
                >
                  {partPrefix}
                  {formatAmount(Math.abs(part.amount))}
                </span>
              </Link>
            );
          })}
        </div>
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

  const isDeleted = Boolean(tx.deleted_at);
  const isSplitParent = tx.is_split_parent === true;
  const headerActionsDisabled = isDeleted || actionBusy;
  const canEditFields = !isDesktop && !isDeleted && !tx.is_split_parent;
  const openFieldEdit = (field: TransactionFieldId) => {
    if (!canEditFields) return;
    if (field === "category" && isTransfer) return;
    setEditChooserOpen(false);
    setEditingField(field);
  };

  const headerEditDelete = (
    <div className="flex items-center gap-1">
      {!isConfirmed ? (
        <IconButton
          type="button"
          aria-label="Подтвердить"
          disabled={headerActionsDisabled}
          onClick={() => {
            if (headerActionsDisabled || isConfirmed) return;
            void (async () => {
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
            })();
          }}
        >
          <Image
            src="/images/transaction-status/confirmed.png"
            width={20}
            height={20}
            alt=""
            unoptimized
            className="size-5 object-contain"
          />
        </IconButton>
      ) : null}
      <IconButton
        type="button"
        aria-label="Редактировать"
        disabled={headerActionsDisabled}
        onClick={() => {
          if (headerActionsDisabled) return;
          if (isDesktop) {
            router.push(`/transactions?edit=${tx.id}`);
            return;
          }
          setEditChooserOpen(true);
        }}
      >
        <Image
          src={editIconPath()}
          width={20}
          height={20}
          alt=""
          unoptimized
          className="size-5 object-contain"
        />
      </IconButton>
      <IconButton
        type="button"
        aria-label="Удалить"
        disabled={headerActionsDisabled}
        onClick={() => {
          if (headerActionsDisabled) return;
          setDeleteOpen(true);
        }}
      >
        <Image
          src={deleteIconPath()}
          width={20}
          height={20}
          alt=""
          unoptimized
          className="size-5 object-contain"
        />
      </IconButton>
    </div>
  );

  const detailActions: DetailAction[] = [];
  if (isSplitParent) {
    detailActions.push({
      key: "unsplit",
      label: "Отменить разделение",
      icon: Undo2,
      onClick: () => {
        void (async () => {
          if (actionBusy) return;
          setActionBusy(true);
          try {
            await unsplitTransaction(tx.id);
            await load();
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Не удалось отменить разделение");
          } finally {
            setActionBusy(false);
          }
        })();
      },
    });
    detailActions.push({
      key: "add-child",
      label: "Добавить дочернюю",
      icon: Plus,
      onClick: () => router.push(`/transactions?addChild=${tx.id}`),
    });
  }
  const actionsBar =
    detailActions.length > 0 ? (
      <div className="flex flex-wrap items-center justify-center gap-2">
        {detailActions.map((action) => {
          const Icon = action.icon;
          return (
            <button
              key={action.key}
              type="button"
              disabled={actionBusy}
              onClick={action.onClick}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-[9px] px-3 py-2 text-sm font-medium transition-opacity",
                actionBusy ? "opacity-40" : "active:scale-95"
              )}
              style={{
                backgroundColor: ACCENT_FILL_LIGHT_SOLID,
                color: ACTIVE_TEXT_DARK,
              }}
            >
              <Icon className="size-4 shrink-0" strokeWidth={1.75} />
              <span>{action.label}</span>
            </button>
          );
        })}
      </div>
    ) : null;

  const createFromButton = (
    <Button
      type="button"
      disabled={actionBusy}
      onClick={() => router.push(`/transactions?createFrom=${tx.id}`)}
      className="h-12 w-full gap-2 rounded-[9px] border-0 text-base font-medium text-white hover:opacity-90"
      style={{ backgroundColor: ACCENT }}
    >
      <Image
        src={addIconPath()}
        width={22}
        height={22}
        alt=""
        unoptimized
        className="size-[22px] object-contain"
      />
      Создать на основе
    </Button>
  );

  const deleteModal = (
    <ConfirmModal
      open={deleteOpen}
      onOpenChange={setDeleteOpen}
      title="Удалить транзакцию?"
      description="Транзакция будет удалена. Это действие нельзя отменить из этого экрана."
      confirmLabel="Удалить"
      variant="destructive"
      onConfirm={async () => {
        await deleteTransaction(tx.id);
        router.push("/transactions");
      }}
    />
  );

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
        disabled={!canEditFields}
        onClick={canEditFields ? () => openFieldEdit("amount") : undefined}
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
    <section
      className={cn(surfaceClass, "flex flex-col gap-2 px-4 py-3")}
      style={{ backgroundColor: headerBg }}
    >
      <h2 className="text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
        Категория
      </h2>
      <TappableField
        ariaLabel="Изменить категорию"
        disabled={!canEditFields}
        onClick={canEditFields ? () => openFieldEdit("category") : undefined}
        className="flex w-full items-center gap-3"
      >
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
      </TappableField>
    </section>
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
      <TappableField
        ariaLabel="Изменить актив"
        disabled={!canEditFields}
        onClick={canEditFields ? () => openFieldEdit("primaryItem") : undefined}
        className="w-full"
      >
        <AccountRow item={primaryItem} counterpartiesById={counterpartiesById} />
      </TappableField>
    </section>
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
            className="relative flex flex-col gap-5 px-4 pb-10 w-screen max-w-none ml-[calc(-50vw+50%)]"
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
            <div className="relative z-10 flex items-center justify-center">
              <div className="absolute left-0 top-1/2 -translate-y-1/2">{backButton}</div>
              {!isPlanned ? (
                <div className="px-12 text-center text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                  {heroDateLabel(tx.transaction_date)}
                </div>
              ) : (
                <div className="h-4 px-12" aria-hidden />
              )}
              <div className="absolute right-0 top-1/2 -translate-y-1/2">{headerEditDelete}</div>
            </div>
            <div className="relative z-10 flex flex-col items-center text-center px-2">
              <div className="grid h-20 w-20 place-items-center overflow-hidden">{heroIcon}</div>
              <h1
                className="mt-3 max-w-full break-words text-[22px] font-semibold leading-[26px] tracking-[-0.4px]"
                style={{ color: ACTIVE_TEXT_DARK }}
              >
                {isTransfer ? "Перевод" : merchantName}
              </h1>
              {!isTransfer && (
                <TappableField
                  ariaLabel="Изменить сумму"
                  disabled={!canEditFields}
                  onClick={canEditFields ? () => openFieldEdit("amount") : undefined}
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

          <div className="relative z-10 -mt-4 flex w-full flex-col gap-6">
            {actionsBar}
            {titleCard}
            {plannedScheduleCard}
            {transferDirectionArrow}
            {accountsCard}
            {assetLinkCard}
            {commentCard}
            {splitPartsCard}
            {createFromButton}
            {metaFooter}
          </div>
        </div>
        {deleteModal}
        <MobileFieldEditChooser
          open={editChooserOpen}
          options={[
            {
              id: "amount",
              label: TX_FIELD_META.amount.editLabel,
              valueLabel: signedAmount,
            },
            {
              id: "date",
              label: TX_FIELD_META.date.editLabel,
              valueLabel: txDateKey(tx),
            },
            {
              id: "category",
              label: TX_FIELD_META.category.editLabel,
              valueLabel: isTransfer ? "Нет у перевода" : title,
              disabled: isTransfer,
            },
            {
              id: "primaryItem",
              label: TX_FIELD_META.primaryItem.editLabel,
              valueLabel: primaryItem?.name ?? "—",
            },
            {
              id: "comment",
              label: TX_FIELD_META.comment.editLabel,
              valueLabel: tx.comment?.trim() || "Не задан",
            },
          ]}
          onClose={() => setEditChooserOpen(false)}
          onSelect={(id) => openFieldEdit(id as TransactionFieldId)}
        />
        <MobileTransactionFieldEditor
          open={editingField != null}
          field={editingField}
          tx={tx}
          items={items}
          categoryNodes={categories}
          getCounterparty={(item) =>
            item.counterparty_id != null
              ? counterpartiesById.get(item.counterparty_id) ?? null
              : null
          }
          onClose={() => setEditingField(null)}
          onSaved={async (updated) => {
            setTx(updated);
            await load();
          }}
        />
      </main>
    );
  }

  return (
    <main className={cn("min-h-screen py-8", CONTENT_WIDTH_CLASS)}>
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center justify-between">
          {backButton}
          {headerEditDelete}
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
        {createFromButton}
        {metaFooter}
      </div>
      {deleteModal}
    </main>
  );
}
