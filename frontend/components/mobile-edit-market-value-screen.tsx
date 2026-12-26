"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { useEffect, useMemo, useState } from "react";
import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import { AssetBalanceField, AssetDateField } from "@/components/mobile-asset-fields";
import {
  createItemMarketValue,
  updateItemMarketValue,
  type ItemMarketValueOut,
  type ItemOut,
} from "@/lib/api";
import { formatCentsForInput, parseRubToCents } from "@/lib/format-rub";
import { getTodayDateKey } from "@/lib/asset-item-form-constants";
import { PLACEHOLDER_COLOR_DARK } from "@/lib/colors";

export function MobileEditMarketValueScreen({
  open,
  item,
  marketValues,
  getRateForDate,
  onClose,
  onSuccess,
}: {
  open: boolean;
  item: ItemOut | null;
  marketValues: ItemMarketValueOut[];
  getRateForDate?: (dateKey: string) => number | null;
  onClose: () => void;
  onSuccess?: () => void | Promise<void>;
}) {
  const todayKey = getTodayDateKey();
  const openDate = item?.open_date ?? todayKey;
  const currencyCode = (item?.currency_code ?? "RUB").toUpperCase();
  const isRub = currencyCode === "RUB";

  const [valueDate, setValueDate] = useState(todayKey);
  const [amountStr, setAmountStr] = useState("");
  const [error, setError] = useToastErrorState();
  const [saving, setSaving] = useState(false);

  const existingForDate = useMemo(
    () => marketValues.find((mv) => mv.value_date === valueDate),
    [marketValues, valueDate]
  );

  const amountFromExisting = (existing: ItemMarketValueOut | undefined) => {
    if (existing == null) return "";
    if (existing.value_currency_cents != null) {
      return formatCentsForInput(existing.value_currency_cents);
    }
    if (!isRub && getRateForDate) {
      const rate = getRateForDate(existing.value_date);
      if (rate != null && rate > 0) {
        return formatCentsForInput(Math.round(existing.value_rub / rate));
      }
    }
    return formatCentsForInput(existing.value_rub);
  };

  useEffect(() => {
    if (!open || !item) return;
    setValueDate(todayKey);
    setError(null);
    setSaving(false);
    setAmountStr(
      amountFromExisting(marketValues.find((mv) => mv.value_date === todayKey))
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only on open
  }, [open, item?.id, todayKey]);

  useEffect(() => {
    if (!open) return;
    setAmountStr(amountFromExisting(existingForDate));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valueDate, existingForDate, open]);

  if (!item) return null;

  const save = async () => {
    setError(null);
    const cents = parseRubToCents(amountStr);
    if (!Number.isFinite(cents) || cents < 0) {
      setError("Укажите корректную рыночную стоимость.");
      return;
    }
    if (valueDate < openDate || valueDate > todayKey) {
      setError("Дата должна быть от появления актива до сегодня.");
      return;
    }
    setSaving(true);
    try {
      const payload = { value_date: valueDate, value_currency_cents: cents };
      if (existingForDate != null) {
        await updateItemMarketValue(item.id, existingForDate.id, payload);
      } else {
        await createItemMarketValue(item.id, payload);
      }
      await onSuccess?.();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить");
    } finally {
      setSaving(false);
    }
  };

  return (
    <MobileFieldFlowShell
      open={open}
      mode="edit-field"
      ariaLabel="Обновить рыночную стоимость"
      title="Рыночная стоимость"
      description="Укажите дату оценки и сумму в валюте актива."
      error={error}
      onClose={onClose}
      onBack={onClose}
      primaryLabel="Сохранить"
      onPrimary={() => void save()}
      primaryBusy={saving}
    >
      <div className="flex flex-col gap-5">
        <div className="grid gap-2">
          <p className="text-sm font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>
            Дата
          </p>
          <AssetDateField value={valueDate} onChange={setValueDate} />
        </div>
        <div className="grid gap-2">
          <p className="text-sm font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>
            Сумма
          </p>
          <AssetBalanceField
            value={amountStr}
            onChange={setAmountStr}
            onSubmit={() => void save()}
            currencyCode={currencyCode}
            autoFocus={false}
          />
        </div>
      </div>
    </MobileFieldFlowShell>
  );
}
