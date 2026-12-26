"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { buildCounterpartyDisplayName } from "@/lib/counterparty-utils";
import { useEffect, useMemo, useState } from "react";
import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import { MobileSearchSelectOverlay } from "@/components/mobile-search-select-overlay";
import { CounterpartyIconImage } from "@/components/counterparty-icon-image";
import {
  TxAmountField,
  TxCategoryField,
  TxCommentField,
  TxDateTimeFields,
  TxItemField,
  TxRelatedAssetField,
  buildTxDateTime,
  defaultAssetLinkTypeForDirection,
  txDateKey,
  txTimeHHmm,
} from "@/components/mobile-transaction-fields";
import {
  API_BASE,
  updateTransaction,
  type AssetLinkType,
  type CounterpartyOut,
  type ItemOut,
  type TransactionCreate,
  type TransactionOut,
} from "@/lib/api";
import {
  buildCategoryLookup,
  makeCategoryPathKey,
  type CategoryNode,
} from "@/lib/categories";
import { ACTIVE_TEXT_DARK, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { formatCentsForInput, normalizeRubOnBlur, parseRubToCents } from "@/lib/format-rub";
import { contactsIconPath } from "@/lib/image-paths";

const CATEGORY_PLACEHOLDER = "-";

function normalizeCategoryValue(value: string) {
  const trimmed = value.trim();
  if (!trimmed || trimmed === CATEGORY_PLACEHOLDER) return "";
  return trimmed;
}

function pathFromCategoryId(
  categoryId: number | null,
  lookup: ReturnType<typeof buildCategoryLookup>
) {
  if (categoryId == null) return null;
  const path = lookup.idToPath.get(categoryId) ?? [];
  // Как в buildCategoryPaths: пустые уровни — "", не "-".
  return {
    l1: path[0] ?? "",
    l2: path[1] ?? "",
    l3: path[2] ?? "",
  };
}

function buildCounterpartyName(cp: CounterpartyOut) {
  return buildCounterpartyDisplayName(cp);
}

function FieldBlock({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid min-w-0 gap-2">
      <p className="text-sm font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>
        {label}
      </p>
      <div className="min-w-0 max-w-full">{children}</div>
    </div>
  );
}

function buildPayload(tx: TransactionOut, patch: Partial<TransactionCreate>): TransactionCreate {
  return {
    transaction_date: tx.transaction_date,
    timezone: tx.timezone ?? null,
    primary_item_id: tx.primary_item_id,
    counterparty_item_id: tx.counterparty_item_id,
    counterparty_id: tx.counterparty_id,
    amount: tx.amount,
    amount_counterparty: tx.amount_counterparty,
    primary_quantity_lots: tx.primary_quantity_lots,
    counterparty_quantity_lots: tx.counterparty_quantity_lots,
    primary_quantity_units: tx.primary_quantity_units,
    counterparty_quantity_units: tx.counterparty_quantity_units,
    direction: tx.direction,
    transaction_type: tx.transaction_type,
    status: tx.status,
    category_id: tx.category_id,
    comment: tx.comment,
    related_item_id: tx.related_item_id ?? null,
    asset_link_type: tx.asset_link_type ?? null,
    parent_transaction_id: tx.parent_transaction_id,
    is_split_parent: tx.is_split_parent,
    plan_id: tx.plan_id ?? null,
    realizes_planned_id: tx.realizes_planned_id ?? null,
    ...patch,
  };
}

export function MobileTransactionEditScreen({
  open,
  tx,
  items,
  categoryNodes,
  counterparties,
  getCounterparty,
  itemTxCounts,
  counterpartyTxCounts,
  categoryTxCounts,
  onClose,
  onSaved,
}: {
  open: boolean;
  tx: TransactionOut | null;
  items: ItemOut[];
  categoryNodes: CategoryNode[];
  counterparties: CounterpartyOut[];
  getCounterparty?: (item: ItemOut) => CounterpartyOut | null;
  itemTxCounts?: Map<number, number>;
  counterpartyTxCounts?: Map<number, number>;
  categoryTxCounts?: Map<number, number>;
  onClose: () => void;
  onSaved: (tx: TransactionOut) => void | Promise<void>;
}) {
  const [amountStr, setAmountStr] = useState("");
  const [amountCounterpartyStr, setAmountCounterpartyStr] = useState("");
  const [dateKey, setDateKey] = useState("");
  const [timeHHmm, setTimeHHmm] = useState("00:00");
  const [comment, setComment] = useState("");
  const [selectedPath, setSelectedPath] = useState<{ l1: string; l2: string; l3: string } | null>(
    null
  );
  const [primaryItemId, setPrimaryItemId] = useState<number | null>(null);
  const [counterpartyItemId, setCounterpartyItemId] = useState<number | null>(null);
  const [counterpartyId, setCounterpartyId] = useState<number | null>(null);
  const [relatedItemId, setRelatedItemId] = useState<number | null>(null);
  const [assetLinkType, setAssetLinkType] = useState<AssetLinkType | null>(null);
  const [error, setError] = useToastErrorState();
  const [saving, setSaving] = useState(false);

  const categoryLookup = useMemo(() => buildCategoryLookup(categoryNodes), [categoryNodes]);
  const editableItems = useMemo(
    () => items.filter((item) => !item.archived_at && !item.closed_at),
    [items]
  );
  const counterpartiesById = useMemo(
    () => new Map(counterparties.map((c) => [c.id, c])),
    [counterparties]
  );
  const selectableCounterparties = useMemo(
    () => counterparties.filter((c) => !c.deleted_at),
    [counterparties]
  );

  useEffect(() => {
    if (!open || !tx) return;
    setAmountStr(formatCentsForInput(Math.abs(tx.amount)));
    setAmountCounterpartyStr(
      tx.amount_counterparty != null ? formatCentsForInput(Math.abs(tx.amount_counterparty)) : ""
    );
    setDateKey(txDateKey(tx));
    setTimeHHmm(txTimeHHmm(tx));
    setComment(tx.comment ?? "");
    setSelectedPath(pathFromCategoryId(tx.category_id, categoryLookup));
    setPrimaryItemId(tx.primary_item_id);
    setCounterpartyItemId(tx.counterparty_item_id);
    setCounterpartyId(tx.counterparty_id);
    setRelatedItemId(tx.related_item_id ?? null);
    setAssetLinkType(tx.asset_link_type ?? null);
    setError(null);
    setSaving(false);
  }, [open, tx, categoryLookup]);

  if (!tx) return null;

  const isTransfer = tx.direction === "TRANSFER";
  const defaultAssetLinkType = defaultAssetLinkTypeForDirection(tx.direction);
  const effectiveAssetLinkType = assetLinkType ?? defaultAssetLinkType;
  const primaryItem =
    editableItems.find((item) => item.id === primaryItemId) ??
    items.find((item) => item.id === (primaryItemId ?? tx.primary_item_id)) ??
    null;
  const destinationItem =
    editableItems.find((item) => item.id === counterpartyItemId) ??
    items.find((item) => item.id === (counterpartyItemId ?? tx.counterparty_item_id)) ??
    null;
  const relatedItem =
    relatedItemId != null
      ? editableItems.find((item) => item.id === relatedItemId) ??
        items.find((item) => item.id === relatedItemId) ??
        null
      : null;
  const itemsForRelatedSelector = editableItems.filter(
    (item) => item.id !== primaryItemId && item.id !== counterpartyItemId
  );
  const currencyCode = primaryItem?.currency_code ?? "RUB";
  const destinationCurrency = destinationItem?.currency_code ?? currencyCode;
  const isCrossCurrencyTransfer =
    isTransfer &&
    Boolean(primaryItem?.currency_code) &&
    Boolean(destinationItem?.currency_code) &&
    primaryItem?.currency_code !== destinationItem?.currency_code;
  const categoryDirection =
    tx.direction === "INCOME" || tx.direction === "EXPENSE" ? tx.direction : undefined;
  const selectedCounterparty =
    counterpartyId != null ? counterpartiesById.get(counterpartyId) ?? null : null;

  const resolveCategoryId = () => {
    if (!selectedPath) return null;
    const key = makeCategoryPathKey(
      normalizeCategoryValue(selectedPath.l1),
      normalizeCategoryValue(selectedPath.l2),
      normalizeCategoryValue(selectedPath.l3)
    );
    return categoryLookup.pathToId.get(key) ?? null;
  };

  const save = async () => {
    const cents = parseRubToCents(normalizeRubOnBlur(amountStr));
    if (!Number.isFinite(cents) || cents <= 0) {
      setError("Укажите сумму.");
      return;
    }
    if (!dateKey) {
      setError("Укажите дату.");
      return;
    }
    if (!primaryItemId) {
      setError(isTransfer ? "Выберите, откуда списать." : "Выберите актив.");
      return;
    }
    if (isTransfer && !counterpartyItemId) {
      setError("Выберите, куда зачислить.");
      return;
    }
    if (isTransfer && primaryItemId === counterpartyItemId) {
      setError("Счета списания и зачисления должны отличаться.");
      return;
    }

    let amountCounterparty: number | null = tx.amount_counterparty;
    if (isCrossCurrencyTransfer) {
      const destCents = parseRubToCents(normalizeRubOnBlur(amountCounterpartyStr));
      if (!Number.isFinite(destCents) || (destCents ?? 0) <= 0) {
        setError("Укажите сумму поступления.");
        return;
      }
      amountCounterparty = destCents;
    } else if (isTransfer) {
      amountCounterparty = cents;
    }

    let categoryId: number | null = tx.category_id;
    if (!isTransfer) {
      categoryId = resolveCategoryId();
      if (!categoryId) {
        setError("Выберите категорию.");
        return;
      }
    }

    const patch: Partial<TransactionCreate> = {
      amount: cents,
      amount_counterparty: isTransfer ? amountCounterparty : null,
      transaction_date: buildTxDateTime(dateKey, timeHHmm),
      primary_item_id: primaryItemId,
      counterparty_item_id: isTransfer ? counterpartyItemId : null,
      counterparty_id: isTransfer ? null : counterpartyId,
      category_id: isTransfer ? null : categoryId,
      comment: comment.trim() || null,
      related_item_id: isTransfer ? null : relatedItemId,
      asset_link_type: isTransfer || relatedItemId == null ? null : effectiveAssetLinkType,
    };

    setSaving(true);
    setError(null);
    try {
      const updated = await updateTransaction(tx.id, buildPayload(tx, patch));
      await onSaved(updated);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <MobileFieldFlowShell
      open={open}
      mode="edit-field"
      ariaLabel="Редактировать транзакцию"
      title="Редактировать"
      description="Измените нужные поля — механика как при создании."
      error={error}
      onClose={onClose}
      onBack={onClose}
      primaryLabel="Сохранить"
      onPrimary={() => void save()}
      primaryBusy={saving}
      contentClassName="!justify-start"
    >
      <div className="grid min-w-0 w-full max-w-full gap-5">
        <FieldBlock label="Сумма">
          <TxAmountField
            value={amountStr}
            onChange={setAmountStr}
            currencyCode={currencyCode}
            autoFocus={false}
          />
        </FieldBlock>

        {isCrossCurrencyTransfer ? (
          <FieldBlock label="Сумма поступления">
            <TxAmountField
              value={amountCounterpartyStr}
              onChange={setAmountCounterpartyStr}
              currencyCode={destinationCurrency}
              autoFocus={false}
              aria-label="Сумма поступления"
            />
          </FieldBlock>
        ) : null}

        <FieldBlock label="Дата и время">
          <TxDateTimeFields
            date={dateKey}
            time={timeHHmm}
            onDateChange={setDateKey}
            onTimeChange={setTimeHHmm}
          />
        </FieldBlock>

        <FieldBlock label={isTransfer ? "Откуда" : "Актив"}>
          <TxItemField
            items={editableItems}
            value={primaryItem}
            onChange={(item) => setPrimaryItemId(item.id)}
            getCounterparty={getCounterparty}
            itemTxCounts={itemTxCounts}
            placeholder={isTransfer ? "Откуда списать" : "Актив"}
            searchPlaceholder={isTransfer ? "Откуда списать" : "Актив"}
            ariaLabel={isTransfer ? "Откуда списать" : "Актив"}
          />
        </FieldBlock>

        {isTransfer ? (
          <FieldBlock label="Куда">
            <TxItemField
              items={editableItems.filter((item) => item.id !== primaryItemId)}
              value={destinationItem}
              onChange={(item) => setCounterpartyItemId(item.id)}
              getCounterparty={getCounterparty}
              itemTxCounts={itemTxCounts}
              placeholder="Куда зачислить"
              searchPlaceholder="Куда зачислить"
              ariaLabel="Куда зачислить"
            />
          </FieldBlock>
        ) : (
          <>
            <FieldBlock label="Категория">
              <TxCategoryField
                categoryNodes={categoryNodes}
                selectedPath={selectedPath}
                onChange={setSelectedPath}
                direction={categoryDirection}
                disabled={saving}
                autoOpen={false}
                categoryCounts={categoryTxCounts}
              />
            </FieldBlock>

            <FieldBlock label="Контрагент">
              <MobileSearchSelectOverlay
                value={selectedCounterparty}
                options={selectableCounterparties}
                getOptionLabel={buildCounterpartyName}
                getOptionKey={(c) => c.id}
                getOptionCount={(c) => counterpartyTxCounts?.get(c.id) ?? 0}
                onSelect={(c) => setCounterpartyId(c.id)}
                onClear={() => setCounterpartyId(null)}
                placeholder="Контрагент"
                searchPlaceholder="Контрагент"
                ariaLabel="Контрагент"
                emptyMessage="Нет контрагентов"
                noResultsMessage="Ничего не найдено"
                renderEmptyTriggerContent={() => (
                  <>
                    <img
                      src={contactsIconPath()}
                      alt=""
                      width={20}
                      height={20}
                      className="size-5 shrink-0 object-contain"
                    />
                    <span className="min-w-0 flex-1 truncate font-normal">Контрагент</span>
                  </>
                )}
                renderTriggerContent={(c) => (
                  <>
                    <CounterpartyIconImage
                      counterparty={c}
                      apiBase={API_BASE}
                      size={20}
                      fallbackIconColor={ACTIVE_TEXT_DARK}
                    />
                    <span
                      className="min-w-0 flex-1 truncate"
                      style={{ color: ACTIVE_TEXT_DARK }}
                    >
                      {buildCounterpartyName(c)}
                    </span>
                  </>
                )}
                renderOption={(c) => (
                  <>
                    <CounterpartyIconImage
                      counterparty={c}
                      apiBase={API_BASE}
                      size={32}
                      fallbackIconColor={ACTIVE_TEXT_DARK}
                    />
                    <span className="min-w-0 flex-1 truncate text-base">
                      {buildCounterpartyName(c)}
                    </span>
                  </>
                )}
              />
            </FieldBlock>

            <FieldBlock label="Связь с активом">
              <TxRelatedAssetField
                items={itemsForRelatedSelector}
                value={relatedItem}
                linkType={assetLinkType}
                direction={tx.direction}
                getCounterparty={getCounterparty}
                itemTxCounts={itemTxCounts}
                onChangeItem={(item) => {
                  setRelatedItemId(item.id);
                  if (assetLinkType == null) setAssetLinkType(defaultAssetLinkType);
                }}
                onChangeLinkType={setAssetLinkType}
                onClear={() => {
                  setRelatedItemId(null);
                  setAssetLinkType(null);
                }}
              />
            </FieldBlock>
          </>
        )}

        <FieldBlock label="Комментарий">
          <TxCommentField value={comment} onChange={setComment} autoFocus={false} />
        </FieldBlock>
      </div>
    </MobileFieldFlowShell>
  );
}
