"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import { MobileSearchSelectOverlay } from "@/components/mobile-search-select-overlay";
import { MobileTapScale } from "@/components/mobile-tap-scale";
import { CategoryIconImage } from "@/components/category-icon-image";
import { CategoryPathStack } from "@/components/category-path-stack";
import { CurrencyChip } from "@/components/currency-chip";
import { GoalProgressBar } from "@/components/goal-progress-bar";
import { TxAmountField, TxCommentField } from "@/components/mobile-transaction-fields";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import {
  API_BASE,
  splitTransaction,
  type ItemOut,
  type TransactionOut,
  type TransactionSplitPartCreate,
} from "@/lib/api";
import { buildCategoryLookup, type CategoryNode } from "@/lib/categories";
import {
  ACCENT_FILL_LIGHT,
  ACTIVE_TEXT_DARK,
  GREEN,
  PLACEHOLDER_COLOR_DARK,
  RED,
  TX_HEADER_EXPENSE_BG,
  TX_HEADER_INCOME_BG,
  TX_HEADER_TRANSFER_BG,
} from "@/lib/colors";
import { formatCentsForInput, normalizeRubOnBlur, parseRubToCents } from "@/lib/format-rub";
import { addIconPath, copyIconPath, deleteIconPath } from "@/lib/image-paths";
import {
  MOBILE_SHEET_BUTTON_CLASS,
  MOBILE_SHEET_PRIMARY_BUTTON_STYLE,
} from "@/lib/mobile-sheet-button-styles";
import { cn } from "@/lib/utils";

type SplitPartDraft = {
  amountStr: string;
  categoryId: number | null;
  commentStr: string;
};

export function MobileTransactionSplitScreen({
  open,
  tx,
  items,
  categoryNodes,
  onClose,
  onSaved,
}: {
  open: boolean;
  tx: TransactionOut | null;
  items: ItemOut[];
  categoryNodes: CategoryNode[];
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [parts, setParts] = useState<SplitPartDraft[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const categoryLookup = useMemo(() => buildCategoryLookup(categoryNodes), [categoryNodes]);
  const itemsById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);

  const categoryOptions = useMemo(() => {
    if (!tx || tx.direction === "TRANSFER") return [];
    const list: { id: number; path: [string, string, string]; label: string }[] = [];
    const direction = tx.direction;
    categoryLookup.idToPath.forEach((path, id) => {
      const scope = categoryLookup.idToScope.get(id);
      if (direction === "EXPENSE" && scope === "INCOME") return;
      if (direction === "INCOME" && scope === "EXPENSE") return;
      const l1 = path[0] ?? "";
      const l2 = path[1] ?? "";
      const l3 = path[2] ?? "";
      const label = [l1, l2, l3].filter(Boolean).join(" / ") || l1 || "—";
      list.push({ id, path: [l1, l2, l3], label });
    });
    return list;
  }, [categoryLookup, tx]);

  useEffect(() => {
    if (!open || !tx) return;
    const totalCents = Math.abs(tx.amount);
    setParts([
      {
        amountStr: formatCentsForInput(totalCents),
        categoryId: tx.category_id ?? null,
        commentStr: tx.comment ?? "",
      },
    ]);
    setError(null);
    setSaving(false);
  }, [open, tx]);

  if (!tx) return null;

  const primaryItem =
    itemsById.get(tx.primary_card_item_id ?? tx.primary_item_id) ?? null;
  const currencyCode = primaryItem?.currency_code ?? "RUB";
  const totalCents = Math.abs(tx.amount);
  const partCents = (part: SplitPartDraft) =>
    Math.max(0, parseRubToCents(normalizeRubOnBlur(part.amountStr)) ?? 0);
  const sumPartsCents = parts.reduce((sum, part) => sum + partCents(part), 0);
  const ratio = totalCents > 0 ? Math.min(sumPartsCents / totalCents, 1) : 0;
  const isExactMatch = totalCents > 0 && sumPartsCents === totalCents;
  const barColor = isExactMatch ? GREEN : RED;

  const save = async () => {
    if (tx.direction === "TRANSFER") {
      setError("Перевод нельзя разделить.");
      return;
    }
    if (parts.length < 2) {
      setError("Добавьте хотя бы две части.");
      return;
    }
    if (!isExactMatch) {
      setError("Сумма частей должна совпадать с суммой транзакции.");
      return;
    }
    const partsForApi: TransactionSplitPartCreate[] = parts
      .map((part) => ({
        amount_rub: partCents(part),
        category_id: part.categoryId ?? undefined,
        comment: part.commentStr.trim(),
      }))
      .filter((part) => part.amount_rub > 0);
    if (partsForApi.length < 2) {
      setError("Добавьте хотя бы две части с суммой.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await splitTransaction(tx.id, { parts: partsForApi });
      await onSaved();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Не удалось разделить транзакцию.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <MobileFieldFlowShell
      open={open}
      mode="edit-field"
      ariaLabel="Разделить транзакцию"
      headerExtra={
        <span className="text-sm font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>
          Разделить
        </span>
      }
      title="Как разделить?"
      description="Несколько категорий и сумм в одной операции."
      error={error}
      onClose={onClose}
      onBack={onClose}
      primaryLabel="Разделить"
      onPrimary={() => void save()}
      primaryBusy={saving}
      primaryDisabled={!isExactMatch || parts.length < 2}
      contentClassName="!justify-start"
    >
      <div className="grid gap-4">
        <div className="flex flex-col gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span
              className="text-[28px] font-bold leading-8 tracking-[-0.4px] tabular-nums"
              style={{ color: barColor }}
            >
              {formatCentsForInput(sumPartsCents)}
            </span>
            <CurrencyChip code={currencyCode} />
            <span className="text-base font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>
              /
            </span>
            <span
              className="text-[28px] font-bold leading-8 tracking-[-0.4px] tabular-nums"
              style={{ color: ACTIVE_TEXT_DARK }}
            >
              {formatCentsForInput(totalCents)}
            </span>
            <CurrencyChip code={currencyCode} />
          </div>
          <GoalProgressBar
            progress={ratio}
            color={barColor}
            percentPlacement="end"
            mutedColor={PLACEHOLDER_COLOR_DARK}
          />
        </div>

        <div className="space-y-3">
          {parts.map((part, idx) => {
            const selectedCategory =
              part.categoryId != null
                ? categoryOptions.find((opt) => opt.id === part.categoryId) ?? null
                : null;
            const headerBg =
              tx.direction === "TRANSFER"
                ? TX_HEADER_TRANSFER_BG
                : tx.direction === "INCOME"
                  ? TX_HEADER_INCOME_BG
                  : TX_HEADER_EXPENSE_BG;
            return (
              <div key={idx} className="overflow-hidden rounded-[10px]">
                <div className="flex items-center gap-3 px-6 py-3" style={{ backgroundColor: headerBg }}>
                  <Image
                    src={copyIconPath()}
                    width={36}
                    height={36}
                    alt=""
                    unoptimized
                    className="size-9 shrink-0 object-contain"
                  />
                  <p
                    className="min-w-0 flex-1 truncate text-base font-semibold leading-[14px]"
                    style={{ color: ACTIVE_TEXT_DARK }}
                  >
                    Часть {idx + 1}
                  </p>
                  {parts.length > 1 ? (
                    <IconButton
                      type="button"
                      aria-label="Удалить часть"
                      onClick={() => setParts(parts.filter((_, i) => i !== idx))}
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
                  ) : null}
                </div>
                <div className="grid gap-3 px-6 py-3" style={{ backgroundColor: ACCENT_FILL_LIGHT }}>
                  <TxAmountField
                    autoFocus={false}
                    value={part.amountStr}
                    currencyCode={currencyCode}
                    aria-label={`Сумма части ${idx + 1}`}
                    onChange={(nextAmount) => {
                      const next = [...parts];
                      next[idx] = { ...next[idx], amountStr: nextAmount };
                      if (next.length > 1 && idx < next.length - 1) {
                        const sumOthers = next
                          .slice(0, -1)
                          .reduce((sum, draft) => sum + partCents(draft), 0);
                        const remainder = Math.max(0, totalCents - sumOthers);
                        next[next.length - 1] = {
                          ...next[next.length - 1],
                          amountStr: formatCentsForInput(remainder),
                        };
                      }
                      setParts(next);
                    }}
                  />
                  <MobileTapScale className="block w-full">
                    <MobileSearchSelectOverlay
                      value={selectedCategory}
                      options={categoryOptions}
                      getOptionLabel={(opt) => opt.label}
                      getOptionKey={(opt) => opt.id}
                      onSelect={(opt) => {
                        const next = [...parts];
                        next[idx] = { ...next[idx], categoryId: opt.id };
                        setParts(next);
                      }}
                      onClear={() => {
                        const next = [...parts];
                        next[idx] = { ...next[idx], categoryId: null };
                        setParts(next);
                      }}
                      placeholder="Категория части"
                      searchPlaceholder="Категория части"
                      emptyMessage="Нет категорий"
                      noResultsMessage="Ничего не найдено"
                      renderOption={(opt) => (
                        <>
                          <CategoryIconImage
                            categoryId={opt.id}
                            categoryLookup={categoryLookup}
                            apiBase={API_BASE}
                            size={32}
                            fallbackIconColor={ACTIVE_TEXT_DARK}
                          />
                          <CategoryPathStack levels={opt.path} />
                        </>
                      )}
                      renderTriggerContent={(opt) => (
                        <>
                          <CategoryIconImage
                            categoryId={opt.id}
                            categoryLookup={categoryLookup}
                            apiBase={API_BASE}
                            size={20}
                            fallbackIconColor={ACTIVE_TEXT_DARK}
                          />
                          <CategoryPathStack levels={opt.path} compact />
                        </>
                      )}
                    />
                  </MobileTapScale>
                  <TxCommentField
                    value={part.commentStr}
                    autoFocus={false}
                    onChange={(nextComment) => {
                      const next = [...parts];
                      next[idx] = { ...next[idx], commentStr: nextComment };
                      setParts(next);
                    }}
                  />
                </div>
              </div>
            );
          })}

          <MobileTapScale className="block w-full">
            <Button
              type="button"
              variant="authPrimary"
              className={cn(
                MOBILE_SHEET_BUTTON_CLASS,
                "flex w-full items-center justify-center gap-2"
              )}
              style={MOBILE_SHEET_PRIMARY_BUTTON_STYLE}
              onClick={() => {
                const filledSum = parts.reduce((sum, part) => sum + partCents(part), 0);
                const remainder = Math.max(0, totalCents - filledSum);
                setParts([
                  ...parts,
                  {
                    amountStr: formatCentsForInput(remainder),
                    categoryId: tx.category_id ?? null,
                    commentStr: "",
                  },
                ]);
              }}
            >
              <Image
                src={addIconPath()}
                width={22}
                height={22}
                alt=""
                unoptimized
                className="size-[22px] object-contain"
              />
              Добавить часть
            </Button>
          </MobileTapScale>
        </div>
      </div>
    </MobileFieldFlowShell>
  );
}
