"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { useEffect, useMemo, useState } from "react";
import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import {
  TX_FIELD_META,
  TxAmountField,
  TxCategoryField,
  TxCommentField,
  TxCounterpartyField,
  TxDateTimeFields,
  TxItemField,
  TxPlanField,
  TxRelatedAssetField,
  buildTxDateTime,
  defaultAssetLinkTypeForDirection,
  txDateKey,
  txTimeHHmm,
  type TransactionFieldId,
} from "@/components/mobile-transaction-fields";
import {
  updateTransaction,
  type AssetLinkType,
  type CounterpartyOut,
  type ItemOut,
  type PlanOut,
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
  // Как в buildCategoryPaths: пустые уровни — "", не "-".
  return {
    l1: path[0] ?? "",
    l2: path[1] ?? "",
    l3: path[2] ?? "",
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
    plan_id: tx.plan_id ?? null,
    realizes_planned_id: tx.realizes_planned_id ?? null,
    ...patch,
  };
}

export function MobileTransactionFieldEditor({
  open,
  field,
  tx,
  items,
  categoryNodes,
  counterparties = [],
  plans = [],
  getCounterparty,
  itemTxCounts,
  counterpartyTxCounts,
  categoryTxCounts,
  onClose,
  onSaved,
}: {
  open: boolean;
  field: TransactionFieldId | null;
  tx: TransactionOut | null;
  items: ItemOut[];
  categoryNodes: CategoryNode[];
  counterparties?: CounterpartyOut[];
  plans?: PlanOut[];
  getCounterparty?: (item: ItemOut) => CounterpartyOut | null;
  itemTxCounts?: Map<number, number>;
  counterpartyTxCounts?: Map<number, number>;
  categoryTxCounts?: Map<number, number>;
  onClose: () => void;
  onSaved: (tx: TransactionOut) => void | Promise<void>;
}) {
  const [amountStr, setAmountStr] = useState("");
  const [dateKey, setDateKey] = useState("");
  const [timeHHmm, setTimeHHmm] = useState("00:00");
  const [comment, setComment] = useState("");
  const [selectedPath, setSelectedPath] = useState<{ l1: string; l2: string; l3: string } | null>(null);
  const [primaryItemId, setPrimaryItemId] = useState<number | null>(null);
  const [counterpartyId, setCounterpartyId] = useState<number | null>(null);
  const [relatedItemId, setRelatedItemId] = useState<number | null>(null);
  const [assetLinkType, setAssetLinkType] = useState<AssetLinkType | null>(null);
  const [planId, setPlanId] = useState<number | null>(null);
  const [error, setError] = useToastErrorState();
  const [saving, setSaving] = useState(false);
  // Держим последнее поле, чтобы шторка успела отыграть exit после field=null.
  const [cachedField, setCachedField] = useState<TransactionFieldId | null>(field);

  const categoryLookup = useMemo(() => buildCategoryLookup(categoryNodes), [categoryNodes]);
  const counterpartiesById = useMemo(
    () => new Map(counterparties.map((c) => [c.id, c])),
    [counterparties]
  );

  const editableItems = useMemo(
    () => items.filter((item) => !item.archived_at && !item.closed_at),
    [items]
  );

  useEffect(() => {
    if (field) setCachedField(field);
  }, [field]);

  useEffect(() => {
    if (!open || !tx || !field) return;
    setAmountStr(formatCentsForInput(Math.abs(tx.amount)));
    setDateKey(txDateKey(tx));
    setTimeHHmm(txTimeHHmm(tx));
    setComment(tx.comment ?? "");
    setSelectedPath(pathFromCategoryId(tx.category_id, categoryLookup));
    setPrimaryItemId(tx.primary_item_id);
    setCounterpartyId(tx.counterparty_id);
    setRelatedItemId(tx.related_item_id ?? null);
    setAssetLinkType(tx.asset_link_type ?? null);
    setPlanId(tx.plan_id ?? null);
    setError(null);
    setSaving(false);
  }, [open, tx, field, categoryLookup]);

  const activeField = field ?? cachedField;
  if (!activeField || !tx) return null;

  const meta =
    activeField === "date" && tx.transaction_type === "PLANNED"
      ? {
          title: "Когда запланировано?",
          description: "Дата и время плановой операции.",
          editLabel: "Дата",
        }
      : TX_FIELD_META[activeField];
  const primaryItem =
    editableItems.find((item) => item.id === primaryItemId) ??
    items.find((item) => item.id === (primaryItemId ?? tx.primary_item_id)) ??
    null;
  const selectedPlan = plans.find((plan) => plan.id === planId) ?? null;
  const selectedCounterparty =
    counterpartyId != null ? counterpartiesById.get(counterpartyId) ?? null : null;
  const relatedItem =
    relatedItemId != null
      ? editableItems.find((item) => item.id === relatedItemId) ??
        items.find((item) => item.id === relatedItemId) ??
        null
      : null;
  const itemsForRelatedSelector = editableItems.filter(
    (item) => item.id !== primaryItemId && item.id !== tx.counterparty_item_id
  );
  const currencyCode = primaryItem?.currency_code ?? "RUB";
  const categoryDirection =
    tx.direction === "INCOME" || tx.direction === "EXPENSE" ? tx.direction : undefined;
  const defaultRelatedLinkType = defaultAssetLinkTypeForDirection(tx.direction);
  const effectiveRelatedLinkType = assetLinkType ?? defaultRelatedLinkType;

  const resolveCategoryIdFromPath = (path: { l1: string; l2: string; l3: string } | null) => {
    if (!path) return null;
    const key = makeCategoryPathKey(
      normalizeCategoryValue(path.l1),
      normalizeCategoryValue(path.l2),
      normalizeCategoryValue(path.l3)
    );
    return categoryLookup.pathToId.get(key) ?? null;
  };

  const applyPatch = async (patch: Partial<TransactionCreate>) => {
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

  const save = async () => {
    let patch: Partial<TransactionCreate> = {};

    if (activeField === "amount") {
      const cents = parseRubToCents(amountStr);
      if (!Number.isFinite(cents) || cents <= 0) {
        setError("Укажите сумму.");
        return;
      }
      patch = { amount: cents };
    } else if (activeField === "date") {
      if (!dateKey) {
        setError("Укажите дату.");
        return;
      }
      patch = { transaction_date: buildTxDateTime(dateKey, timeHHmm) };
    } else if (activeField === "category") {
      if (tx.direction === "TRANSFER") {
        setError("У перевода нет категории.");
        return;
      }
      const categoryId = resolveCategoryIdFromPath(selectedPath);
      if (!categoryId) {
        setError("Выберите категорию.");
        return;
      }
      patch = { category_id: categoryId };
    } else if (activeField === "primaryItem") {
      if (!primaryItemId) {
        setError("Выберите актив.");
        return;
      }
      patch = { primary_item_id: primaryItemId };
    } else if (activeField === "counterparty") {
      if (tx.direction === "TRANSFER") {
        setError("У перевода нет контрагента.");
        return;
      }
      patch = { counterparty_id: counterpartyId };
    } else if (activeField === "relatedItem") {
      if (tx.direction === "TRANSFER") {
        setError("У перевода нет связи с активом.");
        return;
      }
      patch = {
        related_item_id: relatedItemId,
        asset_link_type: relatedItemId == null ? null : effectiveRelatedLinkType,
      };
    } else if (activeField === "comment") {
      patch = { comment: comment.trim() || null };
    } else if (activeField === "plan") {
      patch = { plan_id: planId };
    }

    await applyPatch(patch);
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
      {activeField === "amount" && (
        <TxAmountField
          value={amountStr}
          onChange={setAmountStr}
          currencyCode={currencyCode}
          onSubmit={() => {
            setAmountStr((prev) => normalizeRubOnBlur(prev));
          }}
        />
      )}
      {activeField === "date" && (
        <TxDateTimeFields
          date={dateKey}
          time={timeHHmm}
          onDateChange={setDateKey}
          onTimeChange={setTimeHHmm}
        />
      )}
      {activeField === "category" && (
        <TxCategoryField
          categoryNodes={categoryNodes}
          selectedPath={selectedPath}
          onChange={setSelectedPath}
          direction={categoryDirection}
          disabled={saving}
          categoryCounts={categoryTxCounts}
        />
      )}
      {activeField === "primaryItem" && (
        <TxItemField
          items={editableItems}
          value={primaryItem}
          onChange={(item) => setPrimaryItemId(item.id)}
          getCounterparty={getCounterparty}
          itemTxCounts={itemTxCounts}
        />
      )}
      {activeField === "counterparty" && (
        <TxCounterpartyField
          counterparties={counterparties}
          value={selectedCounterparty}
          onChange={(c) => setCounterpartyId(c.id)}
          onClear={() => setCounterpartyId(null)}
          counterpartyTxCounts={counterpartyTxCounts}
        />
      )}
      {activeField === "relatedItem" && (
        <TxRelatedAssetField
          items={itemsForRelatedSelector}
          value={relatedItem}
          linkType={assetLinkType}
          direction={tx.direction}
          getCounterparty={getCounterparty}
          itemTxCounts={itemTxCounts}
          onChangeItem={(item) => {
            setRelatedItemId(item.id);
            if (assetLinkType == null) setAssetLinkType(defaultRelatedLinkType);
          }}
          onChangeLinkType={setAssetLinkType}
          onClear={() => {
            setRelatedItemId(null);
            setAssetLinkType(null);
          }}
        />
      )}
      {activeField === "comment" && <TxCommentField value={comment} onChange={setComment} />}
      {activeField === "plan" && (
        <TxPlanField
          plans={plans}
          value={selectedPlan}
          direction={tx.direction}
          onChange={(plan) => setPlanId(plan.id)}
          onClear={() => setPlanId(null)}
        />
      )}
    </MobileFieldFlowShell>
  );
}
