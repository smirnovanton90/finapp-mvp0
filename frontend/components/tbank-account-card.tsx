"use client";

import * as React from "react";
import {
  ACTIVE_TEXT_DARK,
  BACKGROUND_DT,
  GREEN,
  GREEN_TRANSACTION,
  PLACEHOLDER_COLOR_DARK,
  RED,
} from "@/lib/colors";
import { Pencil, PencilOff, Link, Unlink, CheckCircle2, AlertCircle } from "lucide-react";
import { SegmentedSelector } from "@/components/ui/segmented-selector";
import { TextField, SelectField } from "@/components/ui/form-field";
import { IconButton } from "@/components/ui/icon-button";
import { ItemSelector } from "@/components/item-selector";
import { CounterpartySelector } from "@/components/counterparty-selector";
import { CurrencyChip } from "@/components/currency-chip";
import { getItemTypeLabel } from "@/lib/item-types";
import { getTypeOptionsForKind, normalizeDisplayTypeCode } from "@/lib/item-type-options";
import { MANDATORY_COUNTERPARTY_TYPE_CODES as MANDATORY_CP_CODES } from "@/lib/asset-item-form-constants";
import { formatRubInput, normalizeRubOnBlur, parseRubToCents } from "@/lib/format-rub";
import type { ItemOut, CounterpartyOut, ItemKind, TbankAccountOut } from "@/lib/api";

const MANDATORY_COUNTERPARTY_TYPE_CODES = new Set(MANDATORY_CP_CODES);
const BANK_TYPE_CODES = [
  "bank_account",
  "bank_card_debit",
  "bank_card_credit",
  "deposit",
  "savings_account",
];
const COMMON_CURRENCY_CODES = [
  "RUB",
  "USD",
  "EUR",
  "GBP",
  "CHF",
  "JPY",
  "CNY",
  "KZT",
  "UAH",
  "BYN",
  "GEL",
];

export type TbankAccountCardState = {
  linkEnabled: boolean;
  kind: ItemKind;
  typeCode: string;
  name: string;
  balanceStr: string;
  linkedItemId: number | null;
  counterpartyId: number | null;
  /** Переопределённая валюта; при отсутствии используется валюта счёта */
  currency?: string;
};

export type TbankAccountCardAccount = {
  external_account_id: string;
  name: string | null;
  currency: string;
  opened_date?: string | null;
};

export function tbankAccountDisplayName(account: Pick<TbankAccountOut, "name" | "external_account_id">): string {
  return `${account.name ?? "Счёт"} · ${account.external_account_id}`;
}

export function getInitialTbankAccountCardState(
  account: TbankAccountCardAccount
): TbankAccountCardState {
  return {
    linkEnabled: false,
    kind: "ASSET",
    typeCode: "",
    name: account.name ?? "",
    balanceStr: "",
    linkedItemId: null,
    counterpartyId: null,
    currency: account.currency,
  };
}

export function getTbankAccountValidationError(
  account: TbankAccountCardAccount,
  state: TbankAccountCardState
): string | null {
  if (state.linkEnabled) {
    if (state.linkedItemId == null) {
      return `Для счёта «${account.name}» выберите актив/обязательство для связи.`;
    }
    return null;
  }

  const typeOptions = getTypeOptionsForKind(state.kind);
  const displayType = normalizeDisplayTypeCode(state.typeCode || "", state.kind);
  const effectiveType =
    displayType && typeOptions.some((o) => o.code === displayType)
      ? displayType
      : state.typeCode && typeOptions.some((o) => o.code === state.typeCode)
        ? state.typeCode
        : (typeOptions[0]?.code ?? "");

  if (!effectiveType) {
    return `Для счёта «${account.name}» укажите вид актива/обязательства.`;
  }

  if (
    MANDATORY_COUNTERPARTY_TYPE_CODES.has(effectiveType) &&
    !state.counterpartyId
  ) {
    return "Заполните поле «Банк, в котором открыт счет»";
  }

  const displayName = (state.name || account.name || "").trim();
  if (!displayName) {
    return `Для счёта «${account.name}» укажите название.`;
  }

  const balanceStrTrimmed = (state.balanceStr ?? "").trim();
  if (!balanceStrTrimmed) {
    return "Заполните поле «Текущий остаток»";
  }
  const balanceCents = parseRubToCents(state.balanceStr);
  if (!Number.isFinite(balanceCents)) {
    return "Заполните поле «Текущий остаток»";
  }

  return null;
}

export type TbankAccountCardProps = {
  account: TbankAccountCardAccount;
  items: ItemOut[];
  state: TbankAccountCardState;
  onChange: (state: TbankAccountCardState) => void;
  apiBase: string;
  counterparties?: CounterpartyOut[];
  getCounterpartyForItemId?: (id: number) => CounterpartyOut | null;
  onAddCounterparty?: (draftSearchText: string) => void;
  validationError?: string | null;
};

export function TbankAccountCard({
  account,
  items,
  state,
  onChange,
  apiBase,
  counterparties = [],
  getCounterpartyForItemId,
  onAddCounterparty,
  validationError,
}: TbankAccountCardProps) {
  const typeOptions = getTypeOptionsForKind(state.kind);
  const effectiveKind =
    state.linkEnabled && state.linkedItemId
      ? items.find((i) => i.id === state.linkedItemId)?.kind ?? state.kind
      : state.kind;
  const stripeColor = effectiveKind === "ASSET" ? GREEN_TRANSACTION : RED;

  const update = (patch: Partial<TbankAccountCardState>) => {
    onChange({ ...state, ...patch });
  };

  const [isEditingName, setIsEditingName] = React.useState(false);
  const [isEditingCurrency, setIsEditingCurrency] = React.useState(false);

  const effectiveCurrency = state.currency ?? account.currency;
  const currencyOptions = React.useMemo(() => {
    const codes = [...COMMON_CURRENCY_CODES];
    if (effectiveCurrency && !codes.includes(effectiveCurrency)) {
      codes.unshift(effectiveCurrency);
    }
    return codes.map((code) => ({ value: code, label: code }));
  }, [effectiveCurrency]);

  return (
    <div
      className="flex flex-row items-stretch rounded-[10px] overflow-hidden"
      style={{ backgroundColor: BACKGROUND_DT }}
    >
      <div className="w-[10px] shrink-0 self-stretch" style={{ backgroundColor: stripeColor }} />

      <div className="flex flex-col flex-1 min-w-0 py-6 pr-6 pl-4 gap-4">
        <div className="flex flex-row items-center flex-wrap justify-center gap-2 min-w-0">
          <CurrencyChip code={account.currency} />
          {!isEditingCurrency ? (
            <IconButton
              onClick={() => setIsEditingCurrency(true)}
              aria-label="Изменить валюту"
            >
              <Pencil className="h-4 w-4" />
            </IconButton>
          ) : (
            <>
              <div className="min-w-[100px] shrink-0">
                <SelectField
                  label=""
                  value={effectiveCurrency}
                  onValueChange={(v) => update({ currency: v })}
                  options={currencyOptions}
                  placeholder="Валюта"
                />
              </div>
              <IconButton
                onClick={() => setIsEditingCurrency(false)}
                aria-label="Закончить редактирование валюты"
              >
                <PencilOff className="h-4 w-4" />
              </IconButton>
            </>
          )}
          {!isEditingName ? (
            <>
              <span
                className="shrink-0"
                style={{ color: ACTIVE_TEXT_DARK, fontSize: 18, fontWeight: 400 }}
              >
                {state.name || account.name}
              </span>
              <IconButton
                onClick={() => setIsEditingName(true)}
                aria-label="Изменить название"
              >
                <Pencil className="h-4 w-4" />
              </IconButton>
            </>
          ) : (
            <>
              <div className="min-w-[200px] flex-1 max-w-md">
                <TextField
                  value={state.name}
                  onChange={(e) => update({ name: e.target.value })}
                  placeholder="Начните вводить название"
                  onBlur={() => setIsEditingName(false)}
                  autoFocus
                />
              </div>
              <IconButton
                onClick={() => setIsEditingName(false)}
                aria-label="Закончить редактирование названия"
              >
                <PencilOff className="h-4 w-4" />
              </IconButton>
            </>
          )}
          <IconButton
            onClick={() => update({ linkEnabled: !state.linkEnabled })}
            aria-label={state.linkEnabled ? "Выключить связь с активом" : "Связать с активом"}
          >
            {state.linkEnabled ? (
              <Unlink className="h-4 w-4" />
            ) : (
              <Link className="h-4 w-4" />
            )}
          </IconButton>
        </div>

        <div className="flex flex-col min-w-0">
          {state.linkEnabled ? (
            <div className="flex flex-row items-center gap-2 w-full min-w-0">
              <span
                className="font-normal min-w-0 flex-1 break-words"
                style={{ color: ACTIVE_TEXT_DARK, fontSize: 14, fontWeight: 400 }}
              >
                Выберите имеющийся актив/обязательство, к которому будут привязаны операции по этому счёту
              </span>
              <div className="w-[400px] shrink-0">
                <ItemSelector
                  items={items}
                  selectedIds={state.linkedItemId ? [state.linkedItemId] : []}
                  onChange={(ids) => update({ linkedItemId: ids[0] ?? null })}
                  selectionMode="single"
                  placeholder="Начните вводить название"
                  getItemTypeLabel={getItemTypeLabel}
                  getCounterpartyForItemId={getCounterpartyForItemId}
                  apiBase={apiBase}
                />
              </div>
            </div>
          ) : (
            (() => {
              const candidate =
                state.typeCode && typeOptions.some((o) => o.code === state.typeCode)
                  ? state.typeCode
                  : normalizeDisplayTypeCode(state.typeCode || "", state.kind);
              const effectiveType = typeOptions.some((o) => o.code === candidate)
                ? candidate
                : (typeOptions[0]?.code ?? "");
              const showCounterpartyField =
                MANDATORY_COUNTERPARTY_TYPE_CODES.has(effectiveType);
              const isBankType = BANK_TYPE_CODES.includes(effectiveType);

              return (
                <div className="grid grid-cols-2 gap-x-4 gap-y-3 w-full">
                  <div className="min-w-0 flex flex-row items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <span
                        className="font-normal break-words"
                        style={{ color: ACTIVE_TEXT_DARK, fontSize: 14, fontWeight: 400 }}
                      >
                        Тип счета
                      </span>
                    </div>
                    <div className="w-[300px] shrink-0">
                      <SegmentedSelector
                        options={[
                          { value: "ASSET", label: "Актив", colorScheme: "green" },
                          { value: "LIABILITY", label: "Обязательство", colorScheme: "red" },
                        ]}
                        value={state.kind}
                        onChange={(v) => {
                          update({
                            kind: v as ItemKind,
                            typeCode: "",
                          });
                        }}
                      />
                    </div>
                  </div>
                  <div className="min-w-0 flex flex-row items-center gap-2">
                    {showCounterpartyField ? (
                      <>
                        <div className="flex-1 min-w-0">
                          <span
                            className="font-normal break-words"
                            style={{ color: ACTIVE_TEXT_DARK, fontSize: 14, fontWeight: 400 }}
                          >
                            Банк, в котором открыт счет
                          </span>
                        </div>
                        <div className="w-[300px] shrink-0">
                          <CounterpartySelector
                            counterparties={counterparties}
                            selectedIds={state.counterpartyId ? [state.counterpartyId] : []}
                            onChange={(ids) => update({ counterpartyId: ids[0] ?? null })}
                            selectionMode="single"
                            placeholder="Начните вводить название банка"
                            apiBase={apiBase}
                            onlyBanks={isBankType}
                            showChips={false}
                            onAddCounterparty={onAddCounterparty}
                          />
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flex-1 min-w-0">
                          <span
                            className="font-normal break-words"
                            style={{ color: ACTIVE_TEXT_DARK, fontSize: 14, fontWeight: 400 }}
                          >
                            Текущий остаток
                          </span>
                        </div>
                        <div className="w-[300px] shrink-0">
                          <TextField
                            value={state.balanceStr}
                            onChange={(e) =>
                              update({ balanceStr: formatRubInput(e.target.value) })
                            }
                            onBlur={() =>
                              update({ balanceStr: normalizeRubOnBlur(state.balanceStr) })
                            }
                            placeholder="Текущий остаток"
                            inputMode="decimal"
                          />
                        </div>
                      </>
                    )}
                  </div>
                  <div className="min-w-0 flex flex-row items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <span
                        className="font-normal break-words"
                        style={{ color: ACTIVE_TEXT_DARK, fontSize: 14, fontWeight: 400 }}
                      >
                        Вид счета
                      </span>
                    </div>
                    <div className="w-[300px] shrink-0">
                      <SelectField
                        value={effectiveType}
                        onValueChange={(v) => update({ typeCode: v })}
                        options={typeOptions.map((t) => ({
                          value: t.code,
                          label: t.label,
                        }))}
                        placeholder="Вид"
                      />
                    </div>
                  </div>
                  <div className="min-w-0 flex flex-row items-center gap-2">
                    {showCounterpartyField ? (
                      <>
                        <div className="flex-1 min-w-0">
                          <span
                            className="font-normal break-words"
                            style={{ color: ACTIVE_TEXT_DARK, fontSize: 14, fontWeight: 400 }}
                          >
                            Текущий остаток
                          </span>
                        </div>
                        <div className="w-[300px] shrink-0">
                          <TextField
                            value={state.balanceStr}
                            onChange={(e) =>
                              update({ balanceStr: formatRubInput(e.target.value) })
                            }
                            onBlur={() =>
                              update({ balanceStr: normalizeRubOnBlur(state.balanceStr) })
                            }
                            placeholder="Текущий остаток"
                            inputMode="decimal"
                          />
                        </div>
                      </>
                    ) : null}
                  </div>
                </div>
              );
            })()
          )}
        </div>

        <div className="flex flex-col gap-1 min-w-0 pt-3">
          {validationError ? (
            <div
              className="flex flex-row items-center gap-2"
              style={{ color: "#FB4C4F", fontSize: 13 }}
            >
              <AlertCircle className="h-4 w-4 shrink-0 flex-shrink-0" aria-hidden />
              <pre className="whitespace-pre-wrap break-words font-sans m-0 flex-1 min-w-0 leading-snug">
                {validationError}
              </pre>
            </div>
          ) : (
            <div
              className="flex flex-row items-center gap-2"
              style={{ color: GREEN, fontSize: 13 }}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Готов к импорту</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
