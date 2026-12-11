"use client";

import { useEffect, useMemo, useState } from "react";
import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import {
  TX_FIELD_META,
  TxAmountField,
  TxCategoryField,
  TxCommentField,
  TxDateField,
  TxItemField,
  txDateKey,
  type TransactionFieldId,
} from "@/components/mobile-transaction-fields";
import {
  updateTransaction,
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
import { formatCentsForInput, normalizeRubOnBlur, parseRubToCents } from "@/lib/format-rub";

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
    l2: path[1] ?? CATEGORY_PLACEHOLDER,
    l3: path[2] ?? CATEGORY_PLACEHOLDER,
  };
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
    ...patch,
  };
}

export function MobileTransactionFieldEditor({
  open,
  field,
  tx,
  items,
  categoryNodes,
  getCounterparty,
  onClose,
  onSaved,
}: {
  open: boolean;
  field: TransactionFieldId | null;
  tx: TransactionOut | null;
  items: ItemOut[];
  categoryNodes: CategoryNode[];
  getCounterparty?: (item: ItemOut) => CounterpartyOut | null;
  onClose: () => void;
  onSaved: (tx: TransactionOut) => void | Promise<void>;
}) {
  const [amountStr, setAmountStr] = useState("");
  const [dateKey, setDateKey] = useState("");
  const [comment, setComment] = useState("");
  const [selectedPath, setSelectedPath] = useState<{ l1: string; l2: string; l3: string } | null>(null);
  const [primaryItemId, setPrimaryItemId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const categoryLookup = useMemo(() => buildCategoryLookup(categoryNodes), [categoryNodes]);

  const editableItems = useMemo(
    () => items.filter((item) => !item.archived_at && !item.closed_at),
    [items]
  );

  useEffect(() => {
    if (!open || !tx || !field) return;
    setAmountStr(formatCentsForInput(Math.abs(tx.amount)));
    setDateKey(txDateKey(tx));
    setComment(tx.comment ?? "");
    setSelectedPath(pathFromCategoryId(tx.category_id, categoryLookup));
    setPrimaryItemId(tx.primary_item_id);
    setError(null);
    setSaving(false);
  }, [open, tx, field, categoryLookup]);

  if (!field || !tx) return null;

  const meta = TX_FIELD_META[field];
  const primaryItem =
    editableItems.find((item) => item.id === primaryItemId) ??
    items.find((item) => item.id === (primaryItemId ?? tx.primary_item_id)) ??
    null;
  const currencyCode = primaryItem?.currency_code ?? "RUB";
  const categoryDirection =
    tx.direction === "INCOME" || tx.direction === "EXPENSE" ? tx.direction : undefined;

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
    let patch: Partial<TransactionCreate> = {};

    if (field === "amount") {
      const cents = parseRubToCents(amountStr);
      if (!Number.isFinite(cents) || cents <= 0) {
        setError("Укажите сумму.");
        return;
      }
      patch = { amount: cents };
    } else if (field === "date") {
      if (!dateKey) {
        setError("Укажите дату.");
        return;
      }
      const timePart =
        tx.transaction_date.includes("T") ? tx.transaction_date.slice(11) : "00:00:00";
      patch = { transaction_date: `${dateKey}T${timePart}` };
    } else if (field === "category") {
      if (tx.direction === "TRANSFER") {
        setError("У перевода нет категории.");
        return;
      }
      const categoryId = resolveCategoryId();
      if (!categoryId) {
        setError("Выберите категорию.");
        return;
      }
      patch = { category_id: categoryId };
    } else if (field === "primaryItem") {
      if (!primaryItemId) {
        setError("Выберите актив.");
        return;
      }
      patch = { primary_item_id: primaryItemId };
    } else if (field === "comment") {
      patch = { comment: comment.trim() || null };
    }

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
      ariaLabel={`Изменить: ${meta.editLabel}`}
      title={meta.title}
      description={meta.description}
      error={error}
      onClose={onClose}
      onBack={onClose}
      primaryLabel="Сохранить"
      onPrimary={() => void save()}
      primaryBusy={saving}
    >
      {field === "amount" && (
        <TxAmountField
          value={amountStr}
          onChange={setAmountStr}
          currencyCode={currencyCode}
          onSubmit={() => {
            setAmountStr((prev) => normalizeRubOnBlur(prev));
            void save();
          }}
        />
      )}
      {field === "date" && <TxDateField value={dateKey} onChange={setDateKey} />}
      {field === "category" && (
        <TxCategoryField
          categoryNodes={categoryNodes}
          selectedPath={selectedPath}
          onChange={setSelectedPath}
          direction={categoryDirection}
          disabled={saving}
        />
      )}
      {field === "primaryItem" && (
        <TxItemField
          items={editableItems}
          value={primaryItem}
          onChange={(item) => setPrimaryItemId(item.id)}
          getCounterparty={getCounterparty}
        />
      )}
      {field === "comment" && <TxCommentField value={comment} onChange={setComment} />}
    </MobileFieldFlowShell>
  );
}
