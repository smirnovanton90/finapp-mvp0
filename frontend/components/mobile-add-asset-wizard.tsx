"use client";

import { useEffect, useMemo, useState } from "react";
import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import {
  AssetAccountLast7Field,
  AssetBalanceField,
  AssetBoardField,
  AssetConfirmPreview,
  AssetContractNumberField,
  AssetCounterpartyField,
  AssetCreditLimitField,
  AssetCurrencyField,
  AssetDateField,
  AssetDayNumberField,
  AssetDepositTermField,
  AssetFrequencyField,
  AssetInstrumentField,
  AssetInterestRateField,
  AssetKindField,
  AssetLotsPriceField,
  AssetNameField,
  AssetPaymentAmountKindField,
  AssetPayoutOrderField,
  AssetPhotoField,
  AssetQuantityField,
  AssetRepaymentTypeField,
  AssetSectionField,
  AssetSynonymsField,
  AssetTypeField,
  AssetYesNoField,
  MOBILE_ASSET_TYPES,
  buildAssetPreviewItem,
  buildOpeningIncomeExpensePreviewTx,
  useInstrumentBoards,
} from "@/components/mobile-asset-fields";
import { TxItemField } from "@/components/mobile-transaction-fields";
import { useAccountingStart } from "@/components/accounting-start-context";
import { ACCENT, PLACEHOLDER_COLOR_DARK, RED } from "@/lib/colors";
import {
  AUTO_PLAN_LOAN_TYPES,
  BANK_CARD_TYPE_CODES,
  BANK_COUNTERPARTY_TYPE_CODES,
  COUNTERPARTY_TYPE_CODES,
  ITEM_SECTIONS,
  LIABILITY_TYPES,
  MANDATORY_COUNTERPARTY_TYPE_CODES,
  MOEX_TYPE_CODES,
  REPAYMENT_ACCOUNT_TYPE_CODES,
  addMonths,
  getDefaultPrimaryValueKind,
  getTodayDateKey,
  parseDateKey,
  toDateKey,
} from "@/lib/asset-item-form-constants";
import {
  createItem,
  createItemMarketValue,
  uploadItemPhoto,
  type CardKind,
  type CounterpartyIndustryOut,
  type CounterpartyOut,
  type CurrencyOut,
  type FxRateOut,
  type ItemCreate,
  type ItemKind,
  type ItemOut,
  type ItemPlanSettings,
  type MarketInstrumentOut,
  type PaymentAmountKind,
  type RepaymentType,
} from "@/lib/api";
import { minorToRubCents } from "@/lib/amount-rub";
import { parseRubToCents } from "@/lib/format-rub";
import { useWizardSelectionPause } from "@/hooks/use-wizard-selection-pause";

type WizardStep =
  | "kind"
  | "section"
  | "type"
  | "name"
  | "counterparty"
  | "currency"
  | "date"
  | "cardAccount"
  | "creditLimit"
  | "accountLast7"
  | "contractNumber"
  | "instrument"
  | "board"
  | "lotsPrice"
  | "accint"
  | "quantity"
  | "unitPrice"
  | "interestRate"
  | "payoutOrder"
  | "depositTerm"
  | "capitalization"
  | "payoutAccount"
  | "planEnabled"
  | "loanRate"
  | "loanEndDate"
  | "loanFrequency"
  | "loanDay"
  | "repaymentType"
  | "repaymentAccount"
  | "paymentKind"
  | "paymentAmount"
  | "marketValue"
  | "acquisition"
  | "balance"
  | "funding"
  | "extras"
  | "confirm";

type StepDef = { key: WizardStep; title: string; description: string };

function parseRate(raw: string): number | null {
  const n = Number(raw.trim().replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function isBankCard(typeCode: string) {
  return BANK_CARD_TYPE_CODES.includes(typeCode);
}

function isDebitCard(typeCode: string) {
  return typeCode === "bank_card_debit";
}

function isCreditCard(typeCode: string) {
  return typeCode === "bank_card_credit";
}

function isMoexType(typeCode: string) {
  return MOEX_TYPE_CODES.includes(typeCode);
}

function isCryptoType(typeCode: string) {
  return typeCode === "crypto";
}

function isDepositLike(typeCode: string) {
  return typeCode === "deposit" || typeCode === "savings_account";
}

function isLoanPlanType(typeCode: string) {
  return AUTO_PLAN_LOAN_TYPES.includes(typeCode);
}

function needsAccountLast7(typeCode: string) {
  return typeCode === "bank_account" || typeCode === "savings_account";
}

function needsContractNumber(typeCode: string) {
  return (
    typeCode === "bank_account" ||
    typeCode === "savings_account" ||
    typeCode === "deposit" ||
    isBankCard(typeCode)
  );
}

function isMarketNonMoex(typeCode: string, kind: ItemKind) {
  if (isMoexType(typeCode) || isCryptoType(typeCode)) return false;
  return getDefaultPrimaryValueKind(typeCode, kind) === "MARKET";
}

function counterpartyLabel(typeCode: string, kind: ItemKind, sectionId: string) {
  if (typeCode === "loan_to_third_party") return "Кому предоставлен займ";
  if (typeCode === "e_wallet") return "Где открыт";
  if (kind === "LIABILITY") return "Кредитор";
  return "Банк";
}

export function MobileAddAssetWizard({
  open,
  onClose,
  onSuccess,
  currencies,
  fxRates = [],
  items,
  counterparties = [],
  industries = [],
  itemTxCounts,
  counterpartyTxCounts,
}: {
  open: boolean;
  onClose: () => void;
  onSuccess: (item: ItemOut) => void | Promise<void>;
  currencies: CurrencyOut[];
  fxRates?: FxRateOut[];
  items: ItemOut[];
  counterparties?: CounterpartyOut[];
  industries?: CounterpartyIndustryOut[];
  itemTxCounts?: Map<number, number>;
  counterpartyTxCounts?: Map<number, number>;
}) {
  const { accountingStartDate } = useAccountingStart();
  const todayKey = getTodayDateKey();
  const [stepIndex, setStepIndex] = useState(0);
  const [stepMotion, setStepMotion] = useState<"forward" | "back">("forward");
  const [kind, setKind] = useState<ItemKind | null>(null);
  const [sectionId, setSectionId] = useState("");
  const [typeCode, setTypeCode] = useState("");
  const [name, setName] = useState("");
  const [counterpartyId, setCounterpartyId] = useState<number | null>(null);
  const [currencyCode, setCurrencyCode] = useState("RUB");
  const [openDate, setOpenDate] = useState(todayKey);
  const [balance, setBalance] = useState("");
  const [marketValue, setMarketValue] = useState("");
  const [acquisition, setAcquisition] = useState("");
  const [fundingSourceItemId, setFundingSourceItemId] = useState<number | null>(null);
  const [cardAccountId, setCardAccountId] = useState<number | null>(null);
  const [creditLimit, setCreditLimit] = useState("");
  const [accountLast7, setAccountLast7] = useState("");
  const [contractNumber, setContractNumber] = useState("");
  const [interestRate, setInterestRate] = useState("");
  const [payoutOrder, setPayoutOrder] = useState<"END_OF_TERM" | "MONTHLY" | "">("");
  const [depositTermDays, setDepositTermDays] = useState("");
  const [capitalization, setCapitalization] = useState<boolean | null>(true);
  const [payoutAccountId, setPayoutAccountId] = useState<number | null>(null);
  const [planEnabled, setPlanEnabled] = useState<boolean | null>(null);
  const [loanRate, setLoanRate] = useState("");
  const [loanEndDate, setLoanEndDate] = useState("");
  const [loanMonths, setLoanMonths] = useState("");
  const [loanFrequency, setLoanFrequency] = useState<"WEEKLY" | "MONTHLY" | "REGULAR" | "">("MONTHLY");
  const [loanDay, setLoanDay] = useState("15");
  const [repaymentType, setRepaymentType] = useState<RepaymentType | "">("");
  const [repaymentAccountId, setRepaymentAccountId] = useState<number | null>(null);
  const [paymentKind, setPaymentKind] = useState<PaymentAmountKind | "">("");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [instrument, setInstrument] = useState<MarketInstrumentOut | null>(null);
  const [boardId, setBoardId] = useState("");
  const [lots, setLots] = useState("");
  const [lotPrice, setLotPrice] = useState("");
  const [accint, setAccint] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unitPrice, setUnitPrice] = useState("");
  const [synonyms, setSynonyms] = useState<string[]>([]);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pauseThen = useWizardSelectionPause();

  const { boards, defaultBoardId, currencyCode: instrumentCurrency } = useInstrumentBoards(
    instrument?.secid ?? null
  );

  useEffect(() => {
    if (!open) return;
    setStepIndex(0);
    setStepMotion("forward");
    setError(null);
    setKind(null);
    setSectionId("");
    setTypeCode("");
    setName("");
    setCounterpartyId(null);
    setCurrencyCode("RUB");
    setOpenDate(getTodayDateKey());
    setBalance("");
    setMarketValue("");
    setAcquisition("");
    setFundingSourceItemId(null);
    setCardAccountId(null);
    setCreditLimit("");
    setAccountLast7("");
    setContractNumber("");
    setInterestRate("");
    setPayoutOrder("");
    setDepositTermDays("");
    setCapitalization(true);
    setPayoutAccountId(null);
    setPlanEnabled(null);
    setLoanRate("");
    setLoanEndDate("");
    setLoanMonths("");
    setLoanFrequency("MONTHLY");
    setLoanDay("15");
    setRepaymentType("");
    setRepaymentAccountId(null);
    setPaymentKind("");
    setPaymentAmount("");
    setInstrument(null);
    setBoardId("");
    setLots("");
    setLotPrice("");
    setAccint("");
    setQuantity("");
    setUnitPrice("");
    setSynonyms([]);
    setPhotoFile(null);
    setPhotoError(null);
  }, [open]);

  useEffect(() => {
    if (defaultBoardId && !boardId) setBoardId(defaultBoardId);
  }, [defaultBoardId, boardId]);

  useEffect(() => {
    if (instrumentCurrency && (isMoexType(typeCode) || isCryptoType(typeCode))) {
      setCurrencyCode(isCryptoType(typeCode) ? "USD" : instrumentCurrency);
    }
  }, [instrumentCurrency, typeCode]);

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
  const cardKind: CardKind | null = isDebitCard(typeCode)
    ? "DEBIT"
    : isCreditCard(typeCode)
      ? "CREDIT"
      : null;
  const creditLimitCents = creditLimit.trim() ? parseRubToCents(creditLimit) : NaN;
  const hideBalanceForLinkedCard = isDebitCard(typeCode) && cardAccountId != null;
  const isHistorical =
    Boolean(accountingStartDate) && Boolean(openDate) && openDate <= (accountingStartDate as string);
  const isNew = !isHistorical;

  const openingAmountCents = useMemo(() => {
    if (isMoexType(typeCode) || isCryptoType(typeCode)) return 0;
    if (hideBalanceForLinkedCard) return 0;
    if (kind && isMarketNonMoex(typeCode, kind)) {
      const market = marketValue.trim() ? parseRubToCents(marketValue) : 0;
      const acq = acquisition.trim() ? parseRubToCents(acquisition) : 0;
      if (isHistorical) return Number.isFinite(market) ? market : 0;
      return Number.isFinite(acq) ? acq : 0;
    }
    return balance.trim() ? parseRubToCents(balance) : 0;
  }, [
    typeCode,
    kind,
    hideBalanceForLinkedCard,
    marketValue,
    acquisition,
    balance,
    isHistorical,
  ]);

  const moexLots = Number(lots.replace(/\D/g, "")) || 0;
  const moexPriceCents = lotPrice.trim() ? parseRubToCents(lotPrice) : 0;
  const cryptoQty = quantity.trim() ? Number(quantity.replace(",", ".").replace(/\s/g, "")) : 0;
  const cryptoPriceCents = unitPrice.trim() ? parseRubToCents(unitPrice) : 0;
  const openingLotsOrQty =
    isMoexType(typeCode) ? moexLots : isCryptoType(typeCode) ? cryptoQty : 0;

  const fxRateByCode = useMemo(() => {
    const map: Record<string, number> = { RUB: 1 };
    fxRates.forEach((rate) => {
      map[rate.char_code] = rate.rate;
    });
    return map;
  }, [fxRates]);
  const openingFxRate = currencyCode === "RUB" ? 1 : fxRateByCode[currencyCode] ?? null;
  const openingRubCents = minorToRubCents(
    Number.isFinite(openingAmountCents) ? openingAmountCents : 0,
    currencyCode,
    openingFxRate
  );

  const bankIndustryId = useMemo(
    () => industries.find((i) => i.name.trim().toLowerCase() === "банки")?.id ?? null,
    [industries]
  );

  const filteredCounterparties = useMemo(() => {
    if (!COUNTERPARTY_TYPE_CODES.includes(typeCode) || bankIndustryId == null) {
      return counterparties;
    }
    const applyBank =
      (kind === "ASSET" &&
        BANK_COUNTERPARTY_TYPE_CODES.includes(typeCode) &&
        typeCode !== "e_wallet" &&
        typeCode !== "loan_to_third_party") ||
      (kind === "LIABILITY" &&
        sectionId === "credit_liabilities" &&
        typeCode !== "microloan" &&
        typeCode !== "installment");
    if (!applyBank) return counterparties;
    return counterparties.filter((c) => c.industry_id === bankIndustryId);
  }, [counterparties, typeCode, kind, sectionId, bankIndustryId]);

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

  const cardAccountItems = useMemo(
    () =>
      items.filter(
        (item) =>
          (item.type_code === "bank_account" || item.type_code === "savings_account") &&
          !item.archived_at &&
          !item.closed_at
      ),
    [items]
  );

  const linkedCardAccount = useMemo(
    () =>
      cardAccountId != null
        ? cardAccountItems.find((item) => item.id === cardAccountId) ??
          items.find((item) => item.id === cardAccountId) ??
          null
        : null,
    [cardAccountId, cardAccountItems, items]
  );

  const bankFromLinkedAccount =
    isDebitCard(typeCode) && linkedCardAccount?.counterparty_id != null
      ? linkedCardAccount.counterparty_id
      : null;

  const effectiveCounterpartyId = bankFromLinkedAccount ?? counterpartyId;

  const payoutAccountItems = useMemo(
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

  const repaymentAccountItems = useMemo(
    () =>
      items.filter(
        (item) =>
          REPAYMENT_ACCOUNT_TYPE_CODES.includes(
            item.type_code === "bank_card"
              ? item.card_kind === "CREDIT"
                ? "bank_card_credit"
                : "bank_card_debit"
              : item.type_code
          ) &&
          !item.archived_at &&
          !item.closed_at &&
          item.currency_code === currencyCode
      ),
    [items, currencyCode]
  );

  const amountForFunding =
    isMoexType(typeCode) || isCryptoType(typeCode)
      ? openingLotsOrQty
      : Number.isFinite(openingAmountCents)
        ? Math.abs(openingAmountCents)
        : 0;

  const needsFundingSource =
    isNew &&
    amountForFunding > 0 &&
    fundingSourceItems.length > 0 &&
    !hideBalanceForLinkedCard;

  const steps: StepDef[] = useMemo(() => {
    if (!kind) {
      return [
        { key: "kind", title: "Что добавляем?", description: "Выберите актив или обязательство." },
      ];
    }
    const list: StepDef[] = [
      { key: "kind", title: "Что добавляем?", description: "Выберите актив или обязательство." },
      {
        key: "section",
        title: "К какому разделу относится?",
        description: "Так будет проще ориентироваться в структуре финансов.",
      },
      { key: "type", title: "Какой это вид?", description: "Выберите подходящий вариант из списка." },
      {
        key: "name",
        title: "Как его назвать?",
        description: "Так вы легко найдёте актив в списке и отчётах.",
      },
    ];

    if (isDebitCard(typeCode) && cardAccountItems.length > 0) {
      list.push({
        key: "cardAccount",
        title: "Привязать к счёту?",
        description:
          "Если привяжете — банк и валюта подставятся со счёта, сумму указывать не нужно.",
      });
    }

    if (
      !isMoexType(typeCode) &&
      !isCryptoType(typeCode) &&
      !hideBalanceForLinkedCard
    ) {
      list.push({
        key: "currency",
        title: "В какой валюте?",
        description: "Все суммы по активу будут отображаться в этой валюте.",
      });
    }

    const skipBankBecauseLinked =
      isDebitCard(typeCode) && bankFromLinkedAccount != null;
    if (MANDATORY_COUNTERPARTY_TYPE_CODES.includes(typeCode) && !skipBankBecauseLinked) {
      list.push({
        key: "counterparty",
        title: counterpartyLabel(typeCode, kind, sectionId),
        description: "Обязательное поле для этого вида.",
      });
    }

    list.push({
      key: "date",
      title: isLiability ? "Когда появилось обязательство?" : "Когда появился актив?",
      description: "С этой даты начнётся история в приложении. Не позже сегодняшнего дня.",
    });

    if (isCreditCard(typeCode)) {
      list.push({
        key: "creditLimit",
        title: "Кредитный лимит",
        description: "Обязателен для кредитной карты.",
      });
    }

    if (isMoexType(typeCode) || isCryptoType(typeCode)) {
      list.push({
        key: "instrument",
        title: "Какой инструмент?",
        description: "Выберите из списка торгуемых инструментов.",
      });
    }
    if (isMoexType(typeCode) && boards.length > 1) {
      list.push({
        key: "board",
        title: "Режим торгов",
        description: "Выберите торговый борд.",
      });
    }
    if (isMoexType(typeCode)) {
      list.push({
        key: "lotsPrice",
        title: "Лоты и цена",
        description: "Количество лотов и цена за лот при открытии.",
      });
      if (typeCode === "bonds") {
        list.push({
          key: "accint",
          title: "НКД",
          description: "Накопленный купонный доход при покупке (в валюте).",
        });
      }
    }
    if (isCryptoType(typeCode)) {
      list.push({
        key: "quantity",
        title: "Количество",
        description: "Сколько единиц криптовалюты.",
      });
      list.push({
        key: "unitPrice",
        title: "Цена за 1 ед. (USD)",
        description: "Цена открытия в долларах.",
      });
    }

    if (kind && isMarketNonMoex(typeCode, kind)) {
      list.push({
        key: "marketValue",
        title: "Рыночная стоимость",
        description: "Текущая оценка актива.",
      });
      list.push({
        key: "acquisition",
        title: "Стоимость приобретения",
        description: "Сколько вы за него отдали.",
      });
    } else if (
      !isMoexType(typeCode) &&
      !isCryptoType(typeCode) &&
      !hideBalanceForLinkedCard
    ) {
      list.push({
        key: "balance",
        title: isLiability ? "Какой остаток?" : "Сколько на нём сейчас?",
        description: isCreditCard(typeCode)
          ? "Можно указать отрицательный баланс в пределах лимита."
          : "Укажите текущую сумму. Если её пока нет, оставьте ноль.",
      });
    }

    if (needsFundingSource) {
      list.push({
        key: "funding",
        title: isLiability ? "Куда зачислить / списать?" : "Откуда поступили средства?",
        description: isLiability
          ? "Если не выбрать, будет создана транзакция расхода «Прочие расходы»."
          : "Если не выбрать, будет создана транзакция дохода «Прочие доходы».",
      });
    }

    list.push({
      key: "extras",
      title: "Что ещё добавить?",
      description: "Необязательно — можно перейти дальше.",
    });
    list.push({
      key: "confirm",
      title: "Проверьте карточку",
      description: "Так запись появится в списке.",
    });

    return list;
  }, [
    kind,
    typeCode,
    sectionId,
    isLiability,
    boards.length,
    needsFundingSource,
    cardAccountItems.length,
    bankFromLinkedAccount,
    hideBalanceForLinkedCard,
  ]);

  const step = steps[stepIndex] ?? steps[0];
  const stepTitle =
    step.key === "confirm"
      ? isLiability
        ? "Проверьте обязательство"
        : "Проверьте актив"
      : step.title;
  const stepDescription =
    step.key === "confirm"
      ? isLiability
        ? "Так обязательство появится в списке."
        : "Так актив появится в списке."
      : step.description;
  const accent = isLiability ? RED : ACCENT;

  useEffect(() => {
    if (stepIndex >= steps.length) setStepIndex(Math.max(0, steps.length - 1));
  }, [stepIndex, steps.length]);

  const resolvedLoanEndDate = useMemo(() => {
    if (loanEndDate) return loanEndDate;
    const months = Number(loanMonths);
    if (!openDate || !Number.isFinite(months) || months <= 0) return "";
    return toDateKey(addMonths(parseDateKey(openDate), months));
  }, [loanEndDate, loanMonths, openDate]);

  const previewItem =
    kind && typeCode && name.trim() && openDate
      ? buildAssetPreviewItem({
          kind,
          typeCode,
          name,
          currencyCode,
          openDate,
          balanceCents: Number.isFinite(openingAmountCents) ? openingAmountCents : 0,
          fundingSourceItemId,
          balanceRubCents: openingRubCents,
          counterpartyId: effectiveCounterpartyId,
          cardKind,
          cardAccountId,
          creditLimit: Number.isFinite(creditLimitCents) ? creditLimitCents : null,
          accountLast7: accountLast7 || null,
          contractNumber: contractNumber.trim() || null,
          depositTermDays: depositTermDays ? Number(depositTermDays) : null,
          interestRate: parseRate(interestRate) ?? parseRate(loanRate),
          interestPayoutOrder: payoutOrder || null,
          interestCapitalization: capitalization,
          interestPayoutAccountId: payoutAccountId,
          instrumentId: instrument?.secid ?? null,
          instrumentBoardId: isCryptoType(typeCode) ? "default" : boardId || null,
          positionLots: isMoexType(typeCode) ? moexLots || null : null,
          quantityUnits: isCryptoType(typeCode) ? cryptoQty || null : null,
          synonyms,
          historyStatus: isNew ? "NEW" : "HISTORICAL",
        })
      : null;

  const willCreateOpeningIncomeExpense =
    Boolean(previewItem) &&
    needsFundingSource &&
    fundingSourceItemId == null &&
    amountForFunding > 0;

  const openingTx =
    willCreateOpeningIncomeExpense && previewItem && !isMoexType(typeCode) && !isCryptoType(typeCode)
      ? buildOpeningIncomeExpensePreviewTx({
          item: previewItem,
          amountCents: Math.abs(openingAmountCents),
        })
      : null;

  const openingTxNote = openingTx
    ? isLiability
      ? "Источник не выбран — будет создана транзакция расхода с категорией «Прочие расходы»."
      : "Источник не выбран — будет создана транзакция дохода с категорией «Прочие доходы»."
    : null;

  const isValid = () => {
    switch (step.key) {
      case "kind":
        return kind !== null;
      case "section":
        return Boolean(sectionId);
      case "type":
        return Boolean(typeCode);
      case "name":
        return Boolean(name.trim());
      case "counterparty":
        return (
          !MANDATORY_COUNTERPARTY_TYPE_CODES.includes(typeCode) ||
          effectiveCounterpartyId != null
        );
      case "cardAccount":
        return true;
      case "currency":
        return Boolean(currencyCode);
      case "date":
        return Boolean(openDate) && openDate <= todayKey;
      case "creditLimit":
        return Number.isFinite(creditLimitCents) && creditLimitCents > 0;
      case "instrument":
        return instrument != null;
      case "board":
        return Boolean(boardId);
      case "lotsPrice":
        return moexLots > 0 && Number.isFinite(moexPriceCents) && moexPriceCents > 0;
      case "accint": {
        const n = accint.trim() ? parseRubToCents(accint) : NaN;
        return Number.isFinite(n) && n >= 0;
      }
      case "quantity":
        return Number.isFinite(cryptoQty) && cryptoQty > 0;
      case "unitPrice":
        return Number.isFinite(cryptoPriceCents) && cryptoPriceCents > 0;
      case "marketValue": {
        const n = marketValue.trim() ? parseRubToCents(marketValue) : NaN;
        return Number.isFinite(n) && n >= 0;
      }
      case "acquisition": {
        const n = acquisition.trim() ? parseRubToCents(acquisition) : NaN;
        return Number.isFinite(n) && n >= 0;
      }
      case "balance": {
        const amount = balance.trim() ? parseRubToCents(balance) : 0;
        if (!Number.isFinite(amount)) return false;
        if (isCreditCard(typeCode)) {
          if (!Number.isFinite(creditLimitCents) || creditLimitCents <= 0) return false;
          return amount >= -creditLimitCents;
        }
        return amount >= 0;
      }
      case "funding":
        return true;
      case "extras": {
        if (accountLast7 !== "" && accountLast7.length !== 7) return false;
        if (photoError) return false;
        if (isDepositLike(typeCode)) {
          if (interestRate.trim() && parseRate(interestRate) == null) return false;
          if (typeCode === "deposit" && depositTermDays && !(Number(depositTermDays) > 0)) {
            return false;
          }
          if (capitalization === false && payoutAccountId == null) return false;
        }
        if (planEnabled) {
          if (parseRate(loanRate) == null) return false;
          if (!resolvedLoanEndDate || resolvedLoanEndDate < openDate) return false;
          if (!loanFrequency) return false;
          const day = Number(loanDay);
          if (loanFrequency === "WEEKLY" && !(day >= 1 && day <= 7)) return false;
          if (loanFrequency === "MONTHLY" && !(day >= 1 && day <= 31)) return false;
          if (loanFrequency === "REGULAR" && !(day >= 1)) return false;
          if (typeCode === "loan_to_third_party") {
            if (paymentKind !== "TOTAL" && paymentKind !== "PRINCIPAL") return false;
            const pay = paymentAmount.trim() ? parseRubToCents(paymentAmount) : NaN;
            if (!Number.isFinite(pay) || pay <= 0) return false;
          } else {
            if (repaymentType !== "ANNUITY" && repaymentType !== "DIFFERENTIATED") return false;
            if (repaymentAccountId == null) return false;
          }
        }
        return true;
      }
      case "confirm":
        return previewItem != null;
      default:
        return true;
    }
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
      // Don't clamp to steps.length here: after kind/section select the list
      // grows on the next render, and a stale length-1 would keep index at 0.
      setStepIndex((current) => current + 1);
    });
  };

  const buildPlanSettings = (): ItemPlanSettings | null => {
    if (!planEnabled || !isLoanPlanType(typeCode)) return null;
    const rate = parseRate(loanRate);
    const settings: ItemPlanSettings = {
      enabled: true,
      loan_end_date: resolvedLoanEndDate || null,
      repayment_frequency: loanFrequency || "MONTHLY",
      repayment_weekly_day: loanFrequency === "WEEKLY" ? Number(loanDay) : null,
      repayment_monthly_day: loanFrequency === "MONTHLY" ? Number(loanDay) : null,
      repayment_interval_days: loanFrequency === "REGULAR" ? Number(loanDay) : null,
      repayment_type: (repaymentType || null) as RepaymentType | null,
      repayment_account_id: repaymentAccountId,
      payment_amount_kind: typeCode === "loan_to_third_party" ? paymentKind || null : null,
      payment_amount_rub:
        typeCode === "loan_to_third_party" && paymentAmount.trim()
          ? parseRubToCents(paymentAmount)
          : null,
    };
    void rate;
    return settings;
  };

  const goNext = async () => {
    if (!isValid()) {
      setError(
        step.key === "date" && openDate > todayKey
          ? "Дата не может быть в будущем."
          : step.key === "balance" && isCreditCard(typeCode)
            ? "Сумма должна быть в пределах кредитного лимита."
            : step.key === "counterparty"
              ? "Выберите контрагента."
              : step.key === "creditLimit"
                ? "Укажите кредитный лимит больше нуля."
                : "Заполните поле, чтобы продолжить."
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
      const apiTypeCode =
        typeCode === "bank_card_debit" || typeCode === "bank_card_credit"
          ? "bank_card"
          : typeCode;
      const primaryValueKind = getDefaultPrimaryValueKind(typeCode, kind);
      const acqCents = acquisition.trim() ? parseRubToCents(acquisition) : null;
      const marketCents = marketValue.trim() ? parseRubToCents(marketValue) : null;

      let initialBalance = Number.isFinite(openingAmountCents) ? openingAmountCents : 0;
      if (isMoexType(typeCode) || isCryptoType(typeCode)) initialBalance = 0;

      const payload: ItemCreate = {
        kind,
        type_code: apiTypeCode,
        name: name.trim(),
        currency_code: currencyCode,
        open_date: openDate,
        initial_balance_minor: initialBalance,
        primary_value_kind: primaryValueKind,
        counterparty_id: COUNTERPARTY_TYPE_CODES.includes(typeCode)
          ? effectiveCounterpartyId
          : null,
        opening_counterparty_item_id: fundingSourceItemId,
      };

      if (isBankCard(typeCode)) {
        payload.card_kind = cardKind;
        if (isDebitCard(typeCode)) payload.card_account_id = cardAccountId;
        if (isCreditCard(typeCode) && Number.isFinite(creditLimitCents)) {
          payload.credit_limit = creditLimitCents;
        }
      }
      if (needsAccountLast7(typeCode) && accountLast7.length === 7) {
        payload.account_last7 = accountLast7;
      }
      if (needsContractNumber(typeCode) && contractNumber.trim()) {
        payload.contract_number = contractNumber.trim();
      }
      if (isDepositLike(typeCode)) {
        const rate = parseRate(interestRate);
        if (rate != null) payload.interest_rate = rate;
        if (payoutOrder) payload.interest_payout_order = payoutOrder;
        if (typeCode === "deposit" && depositTermDays) {
          payload.deposit_term_days = Number(depositTermDays);
        }
        if (capitalization != null) {
          payload.interest_capitalization = capitalization === true;
          if (capitalization === false) {
            payload.interest_payout_account_id = payoutAccountId;
          }
        }
      }
      if (isLoanPlanType(typeCode) && planEnabled) {
        const rate = parseRate(loanRate);
        if (rate != null) payload.interest_rate = rate;
        payload.plan_settings = buildPlanSettings();
      }
      if (isMoexType(typeCode) && instrument) {
        payload.instrument_id = instrument.secid;
        payload.instrument_board_id = boardId || defaultBoardId || instrument.default_board_id;
        payload.opening_deals = [{ quantity_lots: moexLots, price_cents: moexPriceCents }];
        if (typeCode === "bonds") {
          payload.opening_accint_minor = accint.trim() ? parseRubToCents(accint) : 0;
        }
      }
      if (isCryptoType(typeCode) && instrument) {
        payload.instrument_id = instrument.secid;
        payload.instrument_board_id = "default";
        payload.quantity_units = cryptoQty;
        payload.opening_price_cents = cryptoPriceCents;
      }
      if (kind && isMarketNonMoex(typeCode, kind) && isHistorical && acqCents != null) {
        payload.acquisition_value_rub = acqCents;
      }
      if (synonyms.length) payload.synonyms = synonyms;

      const created = await createItem(payload);

      if (
        kind &&
        isMarketNonMoex(typeCode, kind) &&
        marketCents != null &&
        Number.isFinite(marketCents)
      ) {
        try {
          await createItemMarketValue(created.id, {
            value_date: openDate,
            value_currency_cents: marketCents,
          });
        } catch {
          // non-blocking
        }
      }

      let result = created;
      if (photoFile) {
        try {
          result = await uploadItemPhoto(created.id, photoFile);
        } catch {
          // non-blocking
        }
      }

      await onSuccess(result);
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
            setCounterpartyId(null);
            setCardAccountId(null);
            setInstrument(null);
            setBoardId("");
            if (next === "crypto") setCurrencyCode("USD");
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
      {step.key === "cardAccount" && (
        <TxItemField
          items={cardAccountItems}
          value={linkedCardAccount}
          onChange={(item) => {
            setCardAccountId(item.id);
            if (item.counterparty_id != null) {
              setCounterpartyId(item.counterparty_id);
            }
            if (item.currency_code) {
              setCurrencyCode(item.currency_code);
            }
            advanceAfterSelect();
          }}
          onClear={() => {
            setCardAccountId(null);
          }}
          getCounterparty={getItemCounterparty}
          itemTxCounts={itemTxCounts}
          placeholder="Привязать к счёту"
          searchPlaceholder="Поиск счёта"
          ariaLabel="Счёт карты"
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
      {step.key === "counterparty" && (
        <AssetCounterpartyField
          counterparties={filteredCounterparties}
          valueId={counterpartyId}
          onChange={(id) => {
            setCounterpartyId(id);
            advanceAfterSelect();
          }}
          onClear={
            MANDATORY_COUNTERPARTY_TYPE_CODES.includes(typeCode)
              ? undefined
              : () => setCounterpartyId(null)
          }
          label={counterpartyLabel(typeCode, kind ?? "ASSET", sectionId)}
          counterpartyTxCounts={counterpartyTxCounts}
        />
      )}
      {step.key === "date" && (
        <AssetDateField
          value={openDate}
          onChange={(next) => {
            if (next > todayKey) {
              setError("Дата не может быть в будущем.");
              return;
            }
            setOpenDate(next);
            setError(null);
          }}
          onComplete={(next) => {
            if (next > todayKey) {
              setError("Дата не может быть в будущем.");
              return;
            }
            setOpenDate(next);
            advanceAfterSelect();
          }}
        />
      )}
      {step.key === "creditLimit" && (
        <AssetCreditLimitField
          value={creditLimit}
          onChange={setCreditLimit}
          onSubmit={() => void goNext()}
          currencyCode={currencyCode}
        />
      )}
      {step.key === "instrument" && (
        <AssetInstrumentField
          typeCode={typeCode}
          value={instrument}
          onChange={(inst) => {
            setInstrument(inst);
            setBoardId("");
            advanceAfterSelect();
          }}
        />
      )}
      {step.key === "board" && (
        <AssetBoardField
          boards={boards}
          value={boardId}
          onChange={(id) => {
            setBoardId(id);
            advanceAfterSelect();
          }}
        />
      )}
      {step.key === "lotsPrice" && (
        <AssetLotsPriceField
          lots={lots}
          price={lotPrice}
          onLotsChange={setLots}
          onPriceChange={setLotPrice}
          onSubmit={() => void goNext()}
          currencyCode={currencyCode}
        />
      )}
      {step.key === "accint" && (
        <AssetBalanceField
          value={accint}
          onChange={setAccint}
          onSubmit={() => void goNext()}
          currencyCode={currencyCode}
        />
      )}
      {step.key === "quantity" && (
        <AssetQuantityField
          value={quantity}
          onChange={setQuantity}
          onSubmit={() => void goNext()}
        />
      )}
      {step.key === "unitPrice" && (
        <AssetBalanceField
          value={unitPrice}
          onChange={setUnitPrice}
          onSubmit={() => void goNext()}
          currencyCode="USD"
        />
      )}
      {step.key === "marketValue" && (
        <AssetBalanceField
          value={marketValue}
          onChange={setMarketValue}
          onSubmit={() => void goNext()}
          currencyCode={currencyCode}
        />
      )}
      {step.key === "acquisition" && (
        <AssetBalanceField
          value={acquisition}
          onChange={setAcquisition}
          onSubmit={() => void goNext()}
          currencyCode={currencyCode}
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
      {step.key === "extras" && (
        <div className="grid gap-5">
          <AssetPhotoField
            file={photoFile}
            error={photoError}
            onChange={(file, err) => {
              setPhotoFile(file);
              setPhotoError(err ?? null);
            }}
          />
          {COUNTERPARTY_TYPE_CODES.includes(typeCode) &&
            !MANDATORY_COUNTERPARTY_TYPE_CODES.includes(typeCode) && (
              <AssetCounterpartyField
                counterparties={filteredCounterparties}
                valueId={counterpartyId}
                onChange={setCounterpartyId}
                onClear={() => setCounterpartyId(null)}
                label={counterpartyLabel(typeCode, kind ?? "ASSET", sectionId)}
                counterpartyTxCounts={counterpartyTxCounts}
              />
            )}
          {needsAccountLast7(typeCode) && (
            <div className="grid gap-2">
              <p className="text-sm font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                Последние 7 цифр счёта
              </p>
              <AssetAccountLast7Field value={accountLast7} onChange={setAccountLast7} />
            </div>
          )}
          {needsContractNumber(typeCode) && (
            <div className="grid gap-2">
              <p className="text-sm font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                Номер договора
              </p>
              <AssetContractNumberField value={contractNumber} onChange={setContractNumber} />
            </div>
          )}
          {isDepositLike(typeCode) && (
            <div className="grid gap-3">
              <p className="text-sm font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                Условия вклада
              </p>
              <AssetInterestRateField value={interestRate} onChange={setInterestRate} />
              <AssetPayoutOrderField value={payoutOrder} onChange={setPayoutOrder} />
              {typeCode === "deposit" && (
                <AssetDepositTermField value={depositTermDays} onChange={setDepositTermDays} />
              )}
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
                      ? payoutAccountItems.find((i) => i.id === payoutAccountId) ?? null
                      : null
                  }
                  onChange={(item) => setPayoutAccountId(item.id)}
                  getCounterparty={getItemCounterparty}
                  itemTxCounts={itemTxCounts}
                  placeholder="Счёт зачисления процентов"
                  searchPlaceholder="Поиск счёта"
                  ariaLabel="Счёт зачисления процентов"
                />
              ) : null}
            </div>
          )}
          {isLoanPlanType(typeCode) && (
            <div className="grid gap-3">
              <p className="text-sm font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                Плановые платежи
              </p>
              <AssetYesNoField
                value={planEnabled}
                onChange={setPlanEnabled}
                yesLabel="Настроить план"
                noLabel="Без плана"
              />
              {planEnabled ? (
                <div className="grid gap-4 pt-1">
                  <AssetInterestRateField value={loanRate} onChange={setLoanRate} />
                  <AssetDateField value={loanEndDate} onChange={setLoanEndDate} />
                  <AssetDayNumberField
                    value={loanMonths}
                    onChange={setLoanMonths}
                    ariaLabel="Срок в месяцах"
                    placeholder="Месяцев (если без даты)"
                  />
                  <AssetFrequencyField value={loanFrequency} onChange={setLoanFrequency} />
                  <AssetDayNumberField
                    value={loanDay}
                    onChange={setLoanDay}
                    ariaLabel="День платежа"
                    placeholder={
                      loanFrequency === "WEEKLY"
                        ? "1–7"
                        : loanFrequency === "REGULAR"
                          ? "Дни"
                          : "1–31"
                    }
                    max={
                      loanFrequency === "WEEKLY" ? 7 : loanFrequency === "MONTHLY" ? 31 : undefined
                    }
                  />
                  {typeCode === "loan_to_third_party" ? (
                    <>
                      <AssetPaymentAmountKindField value={paymentKind} onChange={setPaymentKind} />
                      <AssetBalanceField
                        value={paymentAmount}
                        onChange={setPaymentAmount}
                        currencyCode={currencyCode}
                        autoFocus={false}
                      />
                    </>
                  ) : (
                    <>
                      <AssetRepaymentTypeField value={repaymentType} onChange={setRepaymentType} />
                      <TxItemField
                        items={repaymentAccountItems}
                        value={
                          repaymentAccountId != null
                            ? repaymentAccountItems.find((i) => i.id === repaymentAccountId) ??
                              null
                            : null
                        }
                        onChange={(item) => setRepaymentAccountId(item.id)}
                        getCounterparty={getItemCounterparty}
                        itemTxCounts={itemTxCounts}
                        placeholder="Счёт погашения"
                        searchPlaceholder="Поиск счёта"
                        ariaLabel="Счёт погашения"
                      />
                    </>
                  )}
                </div>
              ) : null}
            </div>
          )}
          <AssetSynonymsField
            value={synonyms}
            onChange={setSynonyms}
            placeholder="Синонимы"
            kindLabel={isLiability ? "обязательство" : "актив"}
          />
        </div>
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
