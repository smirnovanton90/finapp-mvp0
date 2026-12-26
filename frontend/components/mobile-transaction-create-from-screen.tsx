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
  buildTxDateTime,
  txDateKey,
  txTimeHHmm,
} from "@/components/mobile-transaction-fields";
import {
  API_BASE,
  createTransaction,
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

export type CreateFromScreenMode = "copy" | "realize";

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
    <div className="grid gap-2">
      <p className="text-sm font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>
        {label}
      </p>
      {children}
    </div>
  );
}

export function MobileTransactionCreateFromScreen({
  open,
  sourceTx,
  mode = "copy",
  items,
  categoryNodes,
  counterparties,
  getCounterparty,
  itemTxCounts,
  counterpartyTxCounts,
  categoryTxCounts,
  onClose,
  onCreated,
}: {
  open: boolean;
  sourceTx: TransactionOut | null;
  /** copy — копия; realize — проведение плановой с сохранением связи. */
  mode?: CreateFromScreenMode;
  items: ItemOut[];
  categoryNodes: CategoryNode[];
  counterparties: CounterpartyOut[];
  getCounterparty?: (item: ItemOut) => CounterpartyOut | null;
  itemTxCounts?: Map<number, number>;
  counterpartyTxCounts?: Map<number, number>;
  categoryTxCounts?: Map<number, number>;
  onClose: () => void;
  onCreated: (tx: TransactionOut) => void | Promise<void>;
}) {
  const isRealize = mode === "realize";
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
    if (!open || !sourceTx) return;
    setAmountStr(formatCentsForInput(Math.abs(sourceTx.amount)));
    setAmountCounterpartyStr(
      sourceTx.amount_counterparty != null
        ? formatCentsForInput(Math.abs(sourceTx.amount_counterparty))
        : ""
    );
    setDateKey(txDateKey(sourceTx));
    setTimeHHmm(txTimeHHmm(sourceTx));
    setComment(sourceTx.comment ?? "");
    setSelectedPath(pathFromCategoryId(sourceTx.category_id, categoryLookup));
    setPrimaryItemId(sourceTx.primary_item_id);
    setCounterpartyItemId(sourceTx.counterparty_item_id);
    setCounterpartyId(sourceTx.counterparty_id);
    setError(null);
    setSaving(false);
  }, [open, sourceTx, categoryLookup]);

  if (!sourceTx) return null;

  const isTransfer = sourceTx.direction === "TRANSFER";
  const primaryItem =
    editableItems.find((item) => item.id === primaryItemId) ??
    items.find((item) => item.id === (primaryItemId ?? sourceTx.primary_item_id)) ??
    null;
  const destinationItem =
    editableItems.find((item) => item.id === counterpartyItemId) ??
    items.find((item) => item.id === (counterpartyItemId ?? sourceTx.counterparty_item_id)) ??
    null;
  const currencyCode = primaryItem?.currency_code ?? "RUB";
  const destinationCurrency = destinationItem?.currency_code ?? currencyCode;
  const isCrossCurrencyTransfer =
    isTransfer &&
    Boolean(primaryItem?.currency_code) &&
    Boolean(destinationItem?.currency_code) &&
    primaryItem?.currency_code !== destinationItem?.currency_code;
  const categoryDirection =
    sourceTx.direction === "INCOME" || sourceTx.direction === "EXPENSE"
      ? sourceTx.direction
      : undefined;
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

    let amountCounterparty: number | null = null;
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

    let categoryId: number | null = null;
    if (!isTransfer) {
      categoryId = resolveCategoryId();
      if (!categoryId) {
        setError("Выберите категорию.");
        return;
      }
    }

    const payload: TransactionCreate = {
      transaction_date: buildTxDateTime(dateKey, timeHHmm),
      timezone: sourceTx.timezone ?? null,
      primary_item_id: primaryItemId,
      counterparty_item_id: isTransfer ? counterpartyItemId : null,
      counterparty_id: isTransfer ? null : counterpartyId,
      amount: cents,
      amount_counterparty: isTransfer ? amountCounterparty : null,
      primary_quantity_lots: sourceTx.primary_quantity_lots,
      counterparty_quantity_lots: isTransfer ? sourceTx.counterparty_quantity_lots : null,
      primary_quantity_units: sourceTx.primary_quantity_units,
      counterparty_quantity_units: isTransfer ? sourceTx.counterparty_quantity_units : null,
      direction: sourceTx.direction,
      transaction_type: isRealize ? "ACTUAL" : sourceTx.transaction_type,
      status: isRealize
        ? "CONFIRMED"
        : sourceTx.transaction_type === "PLANNED"
          ? "UNCONFIRMED"
          : "CONFIRMED",
      category_id: isTransfer ? null : categoryId,
      comment: comment.trim() || null,
      related_item_id: sourceTx.related_item_id ?? null,
      asset_link_type: sourceTx.asset_link_type ?? null,
      // Копия не наследует связь план↔факт; связь только при «Провести».
      realizes_planned_id: isRealize ? sourceTx.id : null,
      ...(isRealize ? { plan_id: sourceTx.plan_id ?? null } : {}),
    };

    setSaving(true);
    setError(null);
    try {
      const created = await createTransaction(payload);
      // При create со связью backend сам ставит PLANNED → REALIZED (1:1).
      await onCreated(created);
      onClose();
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : isRealize
            ? "Не удалось провести плановую операцию."
            : "Не удалось создать транзакцию."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <MobileFieldFlowShell
      open={open}
      mode="edit-field"
      ariaLabel={isRealize ? "Провести плановую транзакцию" : "Копировать транзакцию"}
      title={isRealize ? "Провести" : "Копировать"}
      description={
        isRealize
          ? "Перед созданием фактической транзакции из плановой убедитесь, что все данные корректны"
          : "Поля заполнены из исходной операции — измените нужное и создайте."
      }
      error={error}
      onClose={onClose}
      onBack={onClose}
      primaryLabel={isRealize ? "Провести" : "Создать"}
      onPrimary={() => void save()}
      primaryBusy={saving}
      contentClassName="!justify-start"
    >
      <div className="grid gap-5">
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
                    <span className="truncate" style={{ color: ACTIVE_TEXT_DARK }}>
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
          </>
        )}

        <FieldBlock label="Комментарий">
          <TxCommentField value={comment} onChange={setComment} autoFocus={false} />
        </FieldBlock>
      </div>
    </MobileFieldFlowShell>
  );
}
