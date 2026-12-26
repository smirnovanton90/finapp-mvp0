"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { useEffect, useState } from "react";
import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import {
  ASSET_FIELD_META,
  AssetActualizationFrequencyField,
  AssetCurrencyField,
  AssetDateField,
  AssetNameField,
  type AssetFieldId,
} from "@/components/mobile-asset-fields";
import { ACCENT, RED } from "@/lib/colors";
import { normalizeActualizationFrequency } from "@/lib/actualization";
import {
  updateItem,
  updateItemActualization,
  type ActualizationFrequency,
  type CurrencyOut,
  type ItemCreate,
  type ItemOut,
} from "@/lib/api";

function buildPayload(item: ItemOut, patch: Partial<ItemCreate>): ItemCreate {
  return {
    kind: item.kind,
    type_code: item.type_code,
    name: item.name,
    currency_code: item.currency_code ?? "RUB",
    open_date: item.open_date,
    initial_balance_minor: item.initial_balance_minor,
    counterparty_id: item.counterparty_id ?? null,
    opening_counterparty_item_id: item.opening_counterparty_item_id ?? null,
    account_last7: item.account_last7 ?? null,
    contract_number: item.contract_number ?? null,
    card_last4: item.card_last4 ?? null,
    card_account_id: item.card_account_id ?? null,
    card_kind: item.card_kind ?? null,
    credit_limit: item.credit_limit ?? null,
    deposit_term_days: item.deposit_term_days ?? null,
    interest_rate: item.interest_rate ?? null,
    interest_payout_order: item.interest_payout_order ?? null,
    interest_capitalization: item.interest_capitalization ?? null,
    interest_payout_account_id: item.interest_payout_account_id ?? null,
    instrument_id: item.instrument_id ?? null,
    instrument_board_id: item.instrument_board_id ?? null,
    position_lots: item.position_lots ?? null,
    quantity_units: item.quantity_units ?? null,
    synonyms: item.synonyms ?? [],
    primary_value_kind: item.primary_value_kind ?? null,
    ...patch,
  };
}

export function MobileAssetFieldEditor({
  open,
  field,
  item,
  currencies,
  onClose,
  onSaved,
}: {
  open: boolean;
  field: AssetFieldId | null;
  item: ItemOut | null;
  currencies: CurrencyOut[];
  onClose: () => void;
  onSaved: (item: ItemOut) => void | Promise<void>;
}) {
  const [name, setName] = useState("");
  const [openDate, setOpenDate] = useState("");
  const [currencyCode, setCurrencyCode] = useState("RUB");
  const [actualizationFrequency, setActualizationFrequency] =
    useState<ActualizationFrequency>("MONTHLY");
  const [error, setError] = useToastErrorState();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !item || !field) return;
    setName(item.name);
    setOpenDate(item.open_date);
    setCurrencyCode(item.currency_code ?? "RUB");
    setActualizationFrequency(normalizeActualizationFrequency(item.actualization_frequency));
    setError(null);
    setSaving(false);
  }, [open, item, field]);

  if (!field || !item) return null;

  const meta = ASSET_FIELD_META[field];
  const accent = item.kind === "LIABILITY" ? RED : ACCENT;
  const currencyLocked = Boolean(item.instrument_id);

  const save = async () => {
    if (field === "name" && !name.trim()) {
      setError("Введите название.");
      return;
    }
    if (field === "openDate" && !openDate) {
      setError("Укажите дату.");
      return;
    }
    if (field === "currency" && currencyLocked) {
      setError("Валюту инструмента изменить нельзя.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const updated =
        field === "actualization"
          ? await updateItemActualization(item.id, actualizationFrequency)
          : await updateItem(
              item.id,
              buildPayload(
                item,
                field === "name"
                  ? { name: name.trim() }
                  : field === "openDate"
                    ? { open_date: openDate }
                    : { currency_code: currencyCode }
              )
            );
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
      accent={accent}
      error={error}
      onClose={onClose}
      onBack={onClose}
      primaryLabel="Сохранить"
      onPrimary={() => void save()}
      primaryBusy={saving}
      primaryDisabled={field === "currency" && currencyLocked}
    >
      {field === "name" && (
        <AssetNameField
          value={name}
          onChange={setName}
          onSubmit={() => void save()}
          typeCode={item.type_code}
        />
      )}
      {field === "openDate" && <AssetDateField value={openDate} onChange={setOpenDate} />}
      {field === "actualization" && (
        <AssetActualizationFrequencyField
          value={actualizationFrequency}
          onChange={setActualizationFrequency}
        />
      )}
      {field === "currency" && (
        <AssetCurrencyField
          currencies={currencies}
          value={currencyCode}
          onChange={setCurrencyCode}
        />
      )}
    </MobileFieldFlowShell>
  );
}
