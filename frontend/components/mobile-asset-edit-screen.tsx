"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { useEffect, useMemo, useState } from "react";
import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import {
  AssetAccountLast7Field,
  AssetBalanceField,
  AssetContractNumberField,
  AssetCounterpartyField,
  AssetCreditLimitField,
  AssetCurrencyField,
  AssetDateField,
  AssetDepositTermField,
  AssetInterestRateField,
  AssetNameField,
  AssetPayoutOrderField,
  AssetQuantityField,
  AssetActualizationFrequencyField,
  AssetSynonymsField,
  AssetYesNoField,
} from "@/components/mobile-asset-fields";
import { normalizeActualizationFrequency } from "@/lib/actualization";
import { TxItemField } from "@/components/mobile-transaction-fields";
import {
  AUTO_PLAN_LOAN_TYPES,
  BANK_CARD_TYPE_CODES,
  COUNTERPARTY_TYPE_CODES,
  getDefaultPrimaryValueKind,
  getTodayDateKey,
  MANDATORY_COUNTERPARTY_TYPE_CODES,
  MOEX_TYPE_CODES,
} from "@/lib/asset-item-form-constants";
import { ACCENT, PLACEHOLDER_COLOR_DARK, RED } from "@/lib/colors";
import { formatCentsForInput, parseRubToCents } from "@/lib/format-rub";
import {
  createItemMarketValue,
  updateItem,
  updateItemMarketValue,
  type CounterpartyOut,
  type CurrencyOut,
  type ActualizationFrequency,
  type ItemCreate,
  type ItemMarketValueOut,
  type ItemOut,
} from "@/lib/api";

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

function resolveTypeCode(item: ItemOut): string {
  if (item.type_code === "bank_card") {
    return item.card_kind === "CREDIT" ? "bank_card_credit" : "bank_card_debit";
  }
  return item.type_code;
}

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

function isMarketManualAsset(item: ItemOut, typeCode: string) {
  if (item.instrument_id) return false;
  if (MOEX_TYPE_CODES.includes(typeCode) || typeCode === "crypto") return false;
  const kind = item.primary_value_kind ?? getDefaultPrimaryValueKind(typeCode, item.kind);
  return kind === "MARKET";
}

function needsAccountLast7(typeCode: string) {
  return typeCode === "bank_account" || typeCode === "savings_account";
}

function needsContractNumber(typeCode: string) {
  return (
    typeCode === "bank_account" ||
    typeCode === "savings_account" ||
    typeCode === "deposit" ||
    BANK_CARD_TYPE_CODES.includes(typeCode)
  );
}

function isDepositLike(typeCode: string) {
  return typeCode === "deposit" || typeCode === "savings_account";
}

function isCreditCard(typeCode: string) {
  return typeCode === "bank_card_credit";
}

function isDebitCard(typeCode: string) {
  return typeCode === "bank_card_debit";
}

function isLoanPlanType(typeCode: string) {
  return AUTO_PLAN_LOAN_TYPES.includes(typeCode);
}

function counterpartyLabel(typeCode: string, kind: ItemOut["kind"]) {
  if (typeCode === "loan_to_third_party") return "Кому предоставлен займ";
  if (typeCode === "e_wallet") return "Где открыт";
  if (kind === "LIABILITY") return "Кредитор";
  return "Банк";
}

function parseRate(raw: string): number | null {
  const n = Number(raw.trim().replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function MobileAssetEditScreen({
  open,
  item,
  currencies,
  counterparties = [],
  items = [],
  marketValues = [],
  itemTxCounts,
  counterpartyTxCounts,
  onClose,
  onSaved,
}: {
  open: boolean;
  item: ItemOut | null;
  currencies: CurrencyOut[];
  counterparties?: CounterpartyOut[];
  items?: ItemOut[];
  marketValues?: ItemMarketValueOut[];
  itemTxCounts?: Map<number, number>;
  counterpartyTxCounts?: Map<number, number>;
  onClose: () => void;
  onSaved: (item: ItemOut) => void | Promise<void>;
}) {
  const [name, setName] = useState("");
  const [openDate, setOpenDate] = useState("");
  const [actualizationFrequency, setActualizationFrequency] =
    useState<ActualizationFrequency>("MONTHLY");
  const [currencyCode, setCurrencyCode] = useState("RUB");
  const [counterpartyId, setCounterpartyId] = useState<number | null>(null);
  const [cardAccountId, setCardAccountId] = useState<number | null>(null);
  const [balanceStr, setBalanceStr] = useState("");
  const [synonyms, setSynonyms] = useState<string[]>([]);
  const [marketValueStr, setMarketValueStr] = useState("");
  const [acquisitionStr, setAcquisitionStr] = useState("");
  const [accountLast7, setAccountLast7] = useState("");
  const [contractNumber, setContractNumber] = useState("");
  const [creditLimit, setCreditLimit] = useState("");
  const [lotsStr, setLotsStr] = useState("");
  const [quantityStr, setQuantityStr] = useState("");
  const [interestRate, setInterestRate] = useState("");
  const [payoutOrder, setPayoutOrder] = useState<"END_OF_TERM" | "MONTHLY" | "">("");
  const [depositTermDays, setDepositTermDays] = useState("");
  const [capitalization, setCapitalization] = useState<boolean | null>(true);
  const [payoutAccountId, setPayoutAccountId] = useState<number | null>(null);
  const [loanRate, setLoanRate] = useState("");
  const [error, setError] = useToastErrorState();
  const [saving, setSaving] = useState(false);

  const todayKey = getTodayDateKey();
  const typeCode = item ? resolveTypeCode(item) : "";
  const isMoex = MOEX_TYPE_CODES.includes(typeCode);
  const isCrypto = typeCode === "crypto";
  const showMarket = item ? isMarketManualAsset(item, typeCode) : false;
  const showAcquisition = showMarket;
  const showBalance = item
    ? !item.instrument_id && !isMoex && !isCrypto && !showMarket
    : false;
  const showMandatoryCounterparty = MANDATORY_COUNTERPARTY_TYPE_CODES.includes(typeCode);
  const showOptionalCounterparty =
    COUNTERPARTY_TYPE_CODES.includes(typeCode) &&
    !MANDATORY_COUNTERPARTY_TYPE_CODES.includes(typeCode);
  const showCreditLimit = isCreditCard(typeCode);
  const showCardAccount = isDebitCard(typeCode);
  const showAccountLast7 = needsAccountLast7(typeCode);
  const showContractNumber = needsContractNumber(typeCode);
  const showDepositExtras = isDepositLike(typeCode);
  const showLoanPlan = isLoanPlanType(typeCode);
  const showMoexLots = isMoex && Boolean(item?.instrument_id);
  const showCryptoQty = isCrypto;
  const showCurrency = !isMoex && !isCrypto;

  const latestMarket = useMemo(() => {
    if (!marketValues.length) return null;
    return [...marketValues].sort((a, b) => b.value_date.localeCompare(a.value_date))[0] ?? null;
  }, [marketValues]);

  const counterpartiesById = useMemo(() => {
    const map = new Map<number, CounterpartyOut>();
    counterparties.forEach((c) => map.set(c.id, c));
    return map;
  }, [counterparties]);

  const getItemCounterparty = (it: ItemOut) =>
    it.counterparty_id != null
      ? counterpartiesById.get(it.counterparty_id) ?? null
      : null;

  const cardAccountItems = useMemo(
    () =>
      items.filter(
        (it) =>
          it.id !== item?.id &&
          (it.type_code === "bank_account" || it.type_code === "savings_account") &&
          !it.archived_at &&
          !it.closed_at
      ),
    [items, item?.id]
  );

  const payoutAccountItems = useMemo(
    () =>
      items.filter(
        (it) =>
          it.id !== item?.id &&
          (it.type_code === "bank_account" ||
            it.type_code === "savings_account" ||
            it.type_code === "bank_card" ||
            BANK_CARD_TYPE_CODES.includes(resolveTypeCode(it))) &&
          !it.archived_at &&
          !it.closed_at
      ),
    [items, item?.id]
  );

  useEffect(() => {
    if (!open || !item) return;
    setName(item.name);
    setOpenDate(item.open_date);
    setActualizationFrequency(normalizeActualizationFrequency(item.actualization_frequency));
    setCurrencyCode(item.currency_code ?? "RUB");
    setCounterpartyId(item.counterparty_id);
    setCardAccountId(item.card_account_id);
    setBalanceStr(
      item.initial_balance_minor != null
        ? formatCentsForInput(item.initial_balance_minor)
        : ""
    );
    setSynonyms(item.synonyms ?? []);
    setAccountLast7(item.account_last7 ?? "");
    setContractNumber(item.contract_number ?? "");
    setCreditLimit(
      item.credit_limit != null ? formatCentsForInput(item.credit_limit) : ""
    );
    setLotsStr(item.position_lots != null ? String(item.position_lots) : "");
    setQuantityStr(item.quantity_units != null ? String(item.quantity_units) : "");
    setInterestRate(
      item.interest_rate != null && Number.isFinite(item.interest_rate)
        ? String(item.interest_rate).replace(".", ",")
        : ""
    );
    setPayoutOrder(item.interest_payout_order ?? "");
    setDepositTermDays(
      item.deposit_term_days != null ? String(item.deposit_term_days) : ""
    );
    setCapitalization(
      item.interest_capitalization == null ? true : item.interest_capitalization
    );
    setPayoutAccountId(item.interest_payout_account_id);
    setLoanRate(
      item.interest_rate != null && Number.isFinite(item.interest_rate)
        ? String(item.interest_rate).replace(".", ",")
        : ""
    );
    const itemCurrency = (item.currency_code ?? "RUB").toUpperCase();
    const itemBaseCurrency = ((item as { base_currency?: string }).base_currency ?? "RUB").toUpperCase();
    const marketCents =
      item.latest_market_value_currency_cents ??
      latestMarket?.value_currency_cents ??
      (itemCurrency === itemBaseCurrency ? item.latest_market_value_rub ?? null : null) ??
      (itemCurrency === "RUB" ? latestMarket?.value_rub ?? null : null);
    setMarketValueStr(marketCents != null ? formatCentsForInput(marketCents) : "");
    setAcquisitionStr(
      item.acquisitionCents != null && item.acquisitionCents !== 0
        ? formatCentsForInput(item.acquisitionCents)
        : ""
    );
    setError(null);
    setSaving(false);
  }, [open, item, latestMarket]);

  if (!item) return null;

  const isLiability = item.kind === "LIABILITY";
  const accent = isLiability ? RED : ACCENT;
  const currencyLocked = Boolean(item.instrument_id) || isMoex || isCrypto;
  const kindLabel = isLiability ? "обязательство" : "актив";
  const cpLabel = counterpartyLabel(typeCode, item.kind);
  const primaryKind =
    item.primary_value_kind ?? getDefaultPrimaryValueKind(typeCode, item.kind);
  const balanceLabel =
    primaryKind === "ACQUISITION" || primaryKind === "INVESTED"
      ? "Стоимость приобретения на дату появления"
      : isLiability
        ? "Остаток на дату появления"
        : "Сумма на дату появления";

  const save = async () => {
    if (!name.trim()) {
      setError("Введите название.");
      return;
    }
    if (!openDate) {
      setError("Укажите дату появления.");
      return;
    }
    if (showMandatoryCounterparty && counterpartyId == null) {
      setError(`Укажите: ${cpLabel}.`);
      return;
    }
    if (currencyLocked && currencyCode !== (item.currency_code ?? "RUB")) {
      setError("Валюту инструмента изменить нельзя.");
      return;
    }

    let balanceCents: number | null = null;
    if (showBalance) {
      balanceCents = parseRubToCents(balanceStr.trim() || "0");
      if (!Number.isFinite(balanceCents)) {
        setError("Укажите корректную сумму.");
        return;
      }
    }

    let creditLimitCents: number | null = null;
    if (showCreditLimit) {
      creditLimitCents = parseRubToCents(creditLimit.trim() || "0");
      if (!Number.isFinite(creditLimitCents) || (creditLimitCents ?? 0) < 0) {
        setError("Укажите корректный кредитный лимит.");
        return;
      }
    }

    let acquisitionCents: number | null = null;
    if (showAcquisition && acquisitionStr.trim()) {
      acquisitionCents = parseRubToCents(acquisitionStr);
      if (!Number.isFinite(acquisitionCents) || (acquisitionCents ?? 0) < 0) {
        setError("Укажите корректную стоимость приобретения.");
        return;
      }
    }

    let marketCents: number | null = null;
    if (showMarket && marketValueStr.trim()) {
      marketCents = parseRubToCents(marketValueStr);
      if (!Number.isFinite(marketCents) || (marketCents ?? 0) < 0) {
        setError("Укажите корректную рыночную стоимость.");
        return;
      }
    }

    setSaving(true);
    setError(null);
    try {
      const patch: Partial<ItemCreate> = {
        name: name.trim(),
        open_date: openDate,
        currency_code: currencyLocked ? item.currency_code ?? "RUB" : currencyCode,
        actualization_frequency: actualizationFrequency,
        synonyms,
        counterparty_id:
          showMandatoryCounterparty || showOptionalCounterparty
            ? counterpartyId
            : item.counterparty_id,
        account_last7: showAccountLast7
          ? accountLast7.trim() || null
          : item.account_last7,
        contract_number: showContractNumber
          ? contractNumber.trim() || null
          : item.contract_number,
      };

      if (showCardAccount) {
        patch.card_account_id = cardAccountId;
      }
      if (showBalance && balanceCents != null) {
        patch.initial_balance_minor = balanceCents;
      }
      if (showCreditLimit && creditLimitCents != null) {
        patch.credit_limit = creditLimitCents;
      }
      if (showMoexLots) {
        const lots = lotsStr.trim() ? Number(lotsStr) : null;
        patch.position_lots =
          lots != null && Number.isFinite(lots) && lots >= 0 ? lots : null;
      }
      if (showCryptoQty) {
        const qty = quantityStr.trim() ? Number(quantityStr.replace(",", ".")) : null;
        patch.quantity_units =
          qty != null && Number.isFinite(qty) && qty >= 0 ? qty : null;
      }
      if (showDepositExtras) {
        const rate = parseRate(interestRate);
        patch.interest_rate = rate;
        patch.interest_payout_order = payoutOrder || null;
        patch.interest_capitalization = capitalization;
        patch.interest_payout_account_id =
          capitalization === false ? payoutAccountId : null;
        if (typeCode === "deposit") {
          const days = depositTermDays.trim() ? Number(depositTermDays) : null;
          patch.deposit_term_days =
            days != null && Number.isFinite(days) && days > 0 ? days : null;
        }
      }
      if (showLoanPlan) {
        const rate = parseRate(loanRate);
        if (rate != null) patch.interest_rate = rate;
      }
      if (showAcquisition && acquisitionCents != null) {
        patch.acquisition_value_rub = acquisitionCents;
      }

      const updated = await updateItem(item.id, buildPayload(item, patch));

      if (showMarket && marketCents != null) {
        const existingToday = marketValues.find((mv) => mv.value_date === todayKey);
        const payload = { value_date: todayKey, value_currency_cents: marketCents };
        if (existingToday) {
          await updateItemMarketValue(item.id, existingToday.id, payload);
        } else if (latestMarket && latestMarket.value_date === todayKey) {
          await updateItemMarketValue(item.id, latestMarket.id, payload);
        } else {
          await createItemMarketValue(item.id, payload);
        }
      }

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
      ariaLabel={isLiability ? "Редактировать обязательство" : "Редактировать актив"}
      title="Редактировать"
      description="Измените нужные поля — механика как при создании."
      accent={accent}
      error={error}
      onClose={onClose}
      onBack={onClose}
      primaryLabel="Сохранить"
      onPrimary={() => void save()}
      primaryBusy={saving}
      contentClassName="!justify-start"
    >
      <div className="grid min-w-0 w-full max-w-full gap-5">
        <FieldBlock label="Название">
          <AssetNameField
            value={name}
            onChange={setName}
            typeCode={typeCode}
            autoFocus={false}
          />
        </FieldBlock>

        {showCardAccount && cardAccountItems.length > 0 ? (
          <FieldBlock label="Привязка к счёту">
            <TxItemField
              items={cardAccountItems}
              value={
                cardAccountId != null
                  ? cardAccountItems.find((it) => it.id === cardAccountId) ?? null
                  : null
              }
              onChange={(it) => {
                setCardAccountId(it.id);
                if (it.counterparty_id != null) setCounterpartyId(it.counterparty_id);
                if (it.currency_code) setCurrencyCode(it.currency_code);
              }}
              onClear={() => setCardAccountId(null)}
              getCounterparty={getItemCounterparty}
              itemTxCounts={itemTxCounts}
              placeholder="Привязать к счёту"
              searchPlaceholder="Поиск счёта"
              ariaLabel="Счёт карты"
            />
          </FieldBlock>
        ) : null}

        {showMandatoryCounterparty ? (
          <FieldBlock label={cpLabel}>
            <AssetCounterpartyField
              counterparties={counterparties}
              valueId={counterpartyId}
              onChange={setCounterpartyId}
              label={cpLabel}
              counterpartyTxCounts={counterpartyTxCounts}
            />
          </FieldBlock>
        ) : null}

        <FieldBlock label="Дата появления">
          <AssetDateField value={openDate} onChange={setOpenDate} />
        </FieldBlock>

        <FieldBlock label="Частота актуализации">
          <AssetActualizationFrequencyField
            value={actualizationFrequency}
            onChange={setActualizationFrequency}
          />
        </FieldBlock>

        {showCurrency ? (
          <FieldBlock label="Валюта">
            <AssetCurrencyField
              currencies={currencies}
              value={currencyCode}
              onChange={setCurrencyCode}
              autoOpen={false}
              disabled={currencyLocked}
            />
          </FieldBlock>
        ) : null}

        {showCreditLimit ? (
          <FieldBlock label="Кредитный лимит">
            <AssetCreditLimitField
              value={creditLimit}
              onChange={setCreditLimit}
              currencyCode={currencyCode}
            />
          </FieldBlock>
        ) : null}

        {item.instrument_id ? (
          <FieldBlock label="Инструмент">
            <div
              className="rounded-[10px] px-4 py-3 text-base"
              style={{ backgroundColor: "rgba(93, 95, 215, 0.22)", color: ACCENT }}
            >
              {item.instrument_id}
              {item.instrument_board_id ? ` · ${item.instrument_board_id}` : ""}
            </div>
          </FieldBlock>
        ) : null}

        {showMoexLots ? (
          <FieldBlock label="Количество лотов">
            <AssetQuantityField value={lotsStr} onChange={setLotsStr} />
          </FieldBlock>
        ) : null}

        {showCryptoQty ? (
          <FieldBlock label="Количество">
            <AssetQuantityField value={quantityStr} onChange={setQuantityStr} />
          </FieldBlock>
        ) : null}

        {showBalance ? (
          <FieldBlock label={balanceLabel}>
            <AssetBalanceField
              value={balanceStr}
              onChange={setBalanceStr}
              currencyCode={currencyCode}
              autoFocus={false}
            />
          </FieldBlock>
        ) : null}

        {showMarket ? (
          <FieldBlock label="Рыночная стоимость">
            <AssetBalanceField
              value={marketValueStr}
              onChange={setMarketValueStr}
              currencyCode={currencyCode}
              autoFocus={false}
            />
          </FieldBlock>
        ) : null}

        {showAcquisition ? (
          <FieldBlock label="Стоимость приобретения">
            <AssetBalanceField
              value={acquisitionStr}
              onChange={setAcquisitionStr}
              currencyCode={currencyCode}
              autoFocus={false}
            />
          </FieldBlock>
        ) : null}

        <div className="grid gap-5">
          {showOptionalCounterparty ? (
            <FieldBlock label={cpLabel}>
              <AssetCounterpartyField
                counterparties={counterparties}
                valueId={counterpartyId}
                onChange={setCounterpartyId}
                onClear={() => setCounterpartyId(null)}
                label={cpLabel}
                counterpartyTxCounts={counterpartyTxCounts}
              />
            </FieldBlock>
          ) : null}

          {showAccountLast7 ? (
            <FieldBlock label="Последние 7 цифр счёта">
              <AssetAccountLast7Field value={accountLast7} onChange={setAccountLast7} />
            </FieldBlock>
          ) : null}

          {showContractNumber ? (
            <FieldBlock label="Номер договора">
              <AssetContractNumberField
                value={contractNumber}
                onChange={setContractNumber}
              />
            </FieldBlock>
          ) : null}

          {showDepositExtras ? (
            <div className="grid gap-3">
              <p className="text-sm font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                Условия вклада
              </p>
              <AssetInterestRateField value={interestRate} onChange={setInterestRate} />
              <AssetPayoutOrderField value={payoutOrder} onChange={setPayoutOrder} />
              {typeCode === "deposit" ? (
                <AssetDepositTermField
                  value={depositTermDays}
                  onChange={setDepositTermDays}
                />
              ) : null}
              <AssetYesNoField
                value={capitalization}
                onChange={(next) => {
                  setCapitalization(next);
                  if (next) setPayoutAccountId(null);
                }}
                yesLabel="Проценты на этот счёт"
                noLabel="Проценты на другой счёт"
              />
              {capitalization === false ? (
                <TxItemField
                  items={payoutAccountItems}
                  value={
                    payoutAccountId != null
                      ? payoutAccountItems.find((it) => it.id === payoutAccountId) ?? null
                      : null
                  }
                  onChange={(it) => setPayoutAccountId(it.id)}
                  getCounterparty={getItemCounterparty}
                  itemTxCounts={itemTxCounts}
                  placeholder="Счёт зачисления процентов"
                  searchPlaceholder="Поиск счёта"
                  ariaLabel="Счёт зачисления процентов"
                />
              ) : null}
            </div>
          ) : null}

          {showLoanPlan ? (
            <div className="grid gap-3">
              <p className="text-sm font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                Ставка
              </p>
              <AssetInterestRateField value={loanRate} onChange={setLoanRate} />
            </div>
          ) : null}

          <FieldBlock label="Синонимы">
            <AssetSynonymsField
              value={synonyms}
              onChange={setSynonyms}
              kindLabel={kindLabel}
            />
          </FieldBlock>
        </div>
      </div>
    </MobileFieldFlowShell>
  );
}
