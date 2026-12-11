"use client";

import { useEffect, useMemo, useState } from "react";
import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import {
  AssetBalanceField,
  AssetConfirmPreview,
  AssetCurrencyField,
  AssetDateField,
  AssetKindField,
  AssetNameField,
  AssetSectionField,
  AssetTypeField,
  MOBILE_ASSET_TYPES,
  buildAssetPreviewItem,
  buildOpeningIncomeExpensePreviewTx,
} from "@/components/mobile-asset-fields";
import { TxItemField } from "@/components/mobile-transaction-fields";
import { useAccountingStart } from "@/components/accounting-start-context";
import { ACCENT, RED } from "@/lib/colors";
import {
  ITEM_SECTIONS,
  LIABILITY_TYPES,
  getDefaultPrimaryValueKind,
  getTodayDateKey,
} from "@/lib/asset-item-form-constants";
import {
  createItem,
  type CounterpartyOut,
  type CurrencyOut,
  type FxRateOut,
  type ItemKind,
  type ItemOut,
} from "@/lib/api";
import { minorToRubCents } from "@/lib/amount-rub";
import { parseRubToCents } from "@/lib/format-rub";
import { useWizardSelectionPause } from "@/hooks/use-wizard-selection-pause";

type WizardStep = "kind" | "section" | "type" | "name" | "currency" | "balance" | "date" | "funding" | "confirm";

const BASE_STEPS: { key: WizardStep; title: string; description: string }[] = [
  { key: "kind", title: "Что добавляем?", description: "Выберите актив или обязательство." },
  { key: "section", title: "К какому разделу относится?", description: "Так будет проще ориентироваться в структуре финансов." },
  { key: "type", title: "Какой это вид?", description: "Выберите подходящий вариант из списка." },
  { key: "name", title: "Как его назвать?", description: "Так вы легко найдёте актив в списке и отчётах." },
  { key: "currency", title: "В какой валюте?", description: "Все суммы по активу будут отображаться в этой валюте." },
  { key: "date", title: "Когда появился актив?", description: "С этой даты начнётся его история в приложении." },
  { key: "balance", title: "Сколько на нём сейчас?", description: "Укажите текущую сумму. Если её пока нет, оставьте ноль." },
];

const FUNDING_STEP: { key: WizardStep; title: string; description: string } = {
  key: "funding",
  title: "Откуда поступили средства?",
  description: "Если не выбрать источник, будет создана транзакция на эту сумму с категорией «Прочие доходы».",
};

const CONFIRM_STEP: { key: WizardStep; title: string; description: string } = {
  key: "confirm",
  title: "Проверьте карточку",
  description: "Так запись появится в списке.",
};

export function MobileAddAssetWizard({
  open,
  onClose,
  onSuccess,
  currencies,
  fxRates = [],
  items,
  counterparties = [],
  itemTxCounts,
}: {
  open: boolean;
  onClose: () => void;
  onSuccess: (item: ItemOut) => void | Promise<void>;
  currencies: CurrencyOut[];
  /** Курсы для рублёвого эквивалента на шаге подтверждения. */
  fxRates?: FxRateOut[];
  items: ItemOut[];
  counterparties?: CounterpartyOut[];
  /** Число транзакций по активу — для сортировки поиска по убыванию. */
  itemTxCounts?: Map<number, number>;
}) {
  const { accountingStartDate } = useAccountingStart();
  const [stepIndex, setStepIndex] = useState(0);
  const [stepMotion, setStepMotion] = useState<"forward" | "back">("forward");
  const [kind, setKind] = useState<ItemKind | null>(null);
  const [sectionId, setSectionId] = useState("");
  const [typeCode, setTypeCode] = useState("");
  const [name, setName] = useState("");
  const [currencyCode, setCurrencyCode] = useState("RUB");
  const [balance, setBalance] = useState("");
  const [fundingSourceItemId, setFundingSourceItemId] = useState<number | null>(null);
  const [openDate, setOpenDate] = useState(getTodayDateKey());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pauseThen = useWizardSelectionPause();

  useEffect(() => {
    if (!open) return;
    setStepIndex(0);
    setStepMotion("forward");
    setError(null);
    setKind(null);
    setSectionId("");
    setTypeCode("");
    setName("");
    setCurrencyCode("RUB");
    setBalance("");
    setFundingSourceItemId(null);
    setOpenDate(getTodayDateKey());
  }, [open]);

  const selectedSection = useMemo(
    () => ITEM_SECTIONS.find((section) => section.id === sectionId),
    [sectionId]
  );
  const typeOptions = useMemo(() => {
    const source = kind === "LIABILITY" ? LIABILITY_TYPES : MOBILE_ASSET_TYPES;
    return source.filter((type) => selectedSection?.typeCodes.includes(type.code));
  }, [kind, selectedSection]);
  const selectedType = useMemo(
    () => typeOptions.find((type) => type.code === typeCode),
    [typeCode, typeOptions]
  );
  const isLiability = kind === "LIABILITY";
  const openingAmountCents = balance.trim() ? parseRubToCents(balance) : 0;
  const fxRateByCode = useMemo(() => {
    const map: Record<string, number> = { RUB: 1 };
    fxRates.forEach((rate) => {
      map[rate.char_code] = rate.rate;
    });
    return map;
  }, [fxRates]);
  const openingFxRate =
    currencyCode === "RUB" ? 1 : fxRateByCode[currencyCode] ?? null;
  const openingRubCents = minorToRubCents(
    Number.isFinite(openingAmountCents) ? Math.max(0, openingAmountCents) : 0,
    currencyCode,
    openingFxRate
  );
  const counterpartiesById = useMemo(
    () => new Map(counterparties.map((cp) => [cp.id, cp])),
    [counterparties]
  );
  const getItemCounterparty = (item: ItemOut) =>
    item.counterparty_id != null
      ? counterpartiesById.get(item.counterparty_id) ?? null
      : null;
  const fundingSourceItems = useMemo(
    () =>
      items.filter(
        (item) =>
          item.kind === "ASSET" &&
          !item.archived_at &&
          !item.closed_at &&
          item.currency_code === currencyCode
      ),
    [items, currencyCode]
  );
  const needsFundingSource =
    Number.isFinite(openingAmountCents) && openingAmountCents > 0 && fundingSourceItems.length > 0;
  const steps = useMemo(() => {
    const middle = needsFundingSource ? [...BASE_STEPS, FUNDING_STEP] : BASE_STEPS;
    return [...middle, CONFIRM_STEP];
  }, [needsFundingSource]);
  const step = steps[stepIndex] ?? BASE_STEPS[0];
  const stepTitle =
    step.key === "confirm"
      ? isLiability
        ? "Проверьте обязательство"
        : "Проверьте актив"
      : step.title;
  const stepDescription =
    step.key === "funding" && isLiability
      ? "Если не выбрать источник, будет создана транзакция на эту сумму с категорией «Прочие расходы»."
      : step.key === "confirm"
        ? isLiability
          ? "Так обязательство появится в списке."
          : "Так актив появится в списке."
        : step.description;
  const accent = isLiability ? RED : ACCENT;

  useEffect(() => {
    if (stepIndex >= steps.length) setStepIndex(Math.max(0, steps.length - 1));
  }, [stepIndex, steps.length]);

  const previewItem =
    kind && typeCode && name.trim() && openDate
      ? buildAssetPreviewItem({
          kind,
          typeCode,
          name,
          currencyCode,
          openDate,
          balanceCents: Number.isFinite(openingAmountCents) ? Math.max(0, openingAmountCents) : 0,
          fundingSourceItemId,
          balanceRubCents: openingRubCents,
        })
      : null;

  /** Без источника и при дате открытия позже начала учёта создаётся доход/расход «Прочие …». */
  const willCreateOpeningIncomeExpense =
    Boolean(previewItem) &&
    Number.isFinite(openingAmountCents) &&
    openingAmountCents > 0 &&
    fundingSourceItemId == null &&
    Boolean(accountingStartDate) &&
    Boolean(openDate) &&
    openDate > (accountingStartDate as string);

  const openingTx =
    willCreateOpeningIncomeExpense && previewItem
      ? buildOpeningIncomeExpensePreviewTx({
          item: previewItem,
          amountCents: openingAmountCents,
        })
      : null;

  const openingTxNote = openingTx
    ? isLiability
      ? "Источник не выбран — на сумму начального баланса будет создана транзакция расхода с категорией «Прочие расходы»."
      : "Источник не выбран — на сумму начального баланса будет создана транзакция дохода с категорией «Прочие доходы»."
    : null;

  const isValid = () => {
    if (step.key === "kind") return kind !== null;
    if (step.key === "section") return Boolean(sectionId);
    if (step.key === "type") return Boolean(typeCode);
    if (step.key === "name") return Boolean(name.trim());
    if (step.key === "date") return Boolean(openDate);
    if (step.key === "balance") {
      const amount = balance.trim() ? parseRubToCents(balance) : 0;
      return Number.isFinite(amount) && amount >= 0;
    }
    if (step.key === "confirm") return previewItem != null;
    return true;
  };

  const goBack = () => {
    setError(null);
    if (stepIndex === 0) {
      onClose();
      return;
    }
    setStepMotion("back");
    setStepIndex((current) => current - 1);
  };

  const advanceAfterSelect = () => {
    setError(null);
    pauseThen(() => {
      setStepMotion("forward");
      setStepIndex((current) => Math.min(current + 1, steps.length - 1));
    });
  };

  const goNext = async () => {
    if (!isValid()) {
      setError(
        step.key === "kind"
          ? "Выберите, что хотите добавить."
          : step.key === "section"
            ? "Выберите раздел."
            : step.key === "type"
              ? "Выберите вид."
              : step.key === "name"
                ? "Введите название."
                : step.key === "balance"
                  ? "Введите сумму от нуля и больше."
                  : step.key === "confirm"
                    ? "Проверьте данные."
                    : "Укажите дату."
      );
      return;
    }
    setError(null);
    if (stepIndex < steps.length - 1) {
      setStepMotion("forward");
      setStepIndex((current) => current + 1);
      return;
    }
    if (!previewItem || !kind) {
      setError("Проверьте данные.");
      return;
    }
    setSaving(true);
    try {
      const created = await createItem({
        kind,
        type_code: typeCode,
        name: name.trim(),
        currency_code: currencyCode,
        open_date: openDate,
        opening_counterparty_item_id: fundingSourceItemId,
        initial_balance_minor: previewItem.initial_balance_minor,
        primary_value_kind: getDefaultPrimaryValueKind(typeCode, kind),
      });
      await onSuccess(created);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Не удалось добавить актив.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <MobileFieldFlowShell
      open={open}
      mode="create"
      ariaLabel="Добавление актива"
      title={stepTitle}
      description={stepDescription}
      progress={{ current: stepIndex, total: steps.length, label: stepTitle }}
      stepKey={step.key}
      stepMotion={stepMotion}
      accent={accent}
      error={error}
      onClose={onClose}
      onBack={goBack}
      primaryLabel={
        saving
          ? "Добавляем..."
          : step.key === "confirm"
            ? isLiability
              ? "Добавить обязательство"
              : "Добавить актив"
            : "Далее"
      }
      onPrimary={() => void goNext()}
      primaryBusy={saving}
    >
      {step.key === "kind" && (
        <AssetKindField
          value={kind}
          onChange={(next) => {
            setKind(next);
            setSectionId("");
            setTypeCode("");
            advanceAfterSelect();
          }}
        />
      )}
      {step.key === "section" && kind && (
        <AssetSectionField
          kind={kind}
          value={sectionId}
          onChange={(next) => {
            setSectionId(next);
            setTypeCode("");
            advanceAfterSelect();
          }}
        />
      )}
      {step.key === "type" && kind && (
        <AssetTypeField
          kind={kind}
          sectionId={sectionId}
          value={typeCode}
          onChange={(next) => {
            setTypeCode(next);
            advanceAfterSelect();
          }}
        />
      )}
      {step.key === "name" && (
        <AssetNameField
          value={name}
          onChange={setName}
          onSubmit={() => void goNext()}
          typeCode={typeCode || null}
          placeholder={
            selectedType
              ? `Например, ${selectedType.label}`
              : isLiability
                ? "Название обязательства"
                : "Название актива"
          }
        />
      )}
      {step.key === "currency" && (
        <AssetCurrencyField
          currencies={currencies}
          value={currencyCode}
          onChange={(next) => {
            setCurrencyCode(next);
            advanceAfterSelect();
          }}
        />
      )}
      {step.key === "balance" && (
        <AssetBalanceField
          value={balance}
          onChange={setBalance}
          onSubmit={() => void goNext()}
          currencyCode={currencyCode}
        />
      )}
      {step.key === "date" && (
        <AssetDateField
          value={openDate}
          onChange={setOpenDate}
          onComplete={(next) => {
            setOpenDate(next);
            advanceAfterSelect();
          }}
        />
      )}
      {step.key === "funding" && (
        <TxItemField
          items={fundingSourceItems}
          value={
            fundingSourceItemId != null
              ? fundingSourceItems.find((item) => item.id === fundingSourceItemId) ?? null
              : null
          }
          onChange={(item) => setFundingSourceItemId(item.id)}
          onClear={() => setFundingSourceItemId(null)}
          itemTxCounts={itemTxCounts}
          getCounterparty={getItemCounterparty}
          placeholder="Актив"
          searchPlaceholder="Поиск актива"
          ariaLabel="Источник средств"
        />
      )}
      {step.key === "confirm" && previewItem && (
        <AssetConfirmPreview
          item={previewItem}
          openingTx={openingTx}
          openingTxNote={openingTxNote}
          itemsById={new Map(items.map((it) => [it.id, it]))}
          rate={openingFxRate}
          rubEquivalent={openingRubCents}
        />
      )}
    </MobileFieldFlowShell>
  );
}
