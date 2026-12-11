"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { createPortal } from "react-dom";
import { ArrowUpDown, X } from "lucide-react";
import { cn } from "@/lib/utils";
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
import {
  MOBILE_SHEET_BUTTON_CLASS,
  MOBILE_SHEET_GLASS_BUTTON_STYLE,
  MOBILE_SHEET_PRIMARY_BUTTON_STYLE,
} from "@/lib/mobile-sheet-button-styles";
import { useMobileSheetSlide } from "@/hooks/use-mobile-sheet-slide";
import { useWizardSelectionPause } from "@/hooks/use-wizard-selection-pause";
import { useMobileWizardOpen } from "@/components/mobile-wizard-open-context";
import { MobileTapScale } from "@/components/mobile-tap-scale";
import {
  MobileFieldChoiceButton,
  MobileWizardStepHeader,
} from "@/components/mobile-field-flow-shell";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { FormField, TextField, DateField, SelectField } from "@/components/ui/form-field";
import { AuthInput } from "@/components/ui/auth-input";
import { TimeInput } from "@/components/ui/time-input";
import { DateInput } from "@/components/ui/date-input";
import { TimezoneSelector } from "@/components/timezone-selector";
import { useDisplayTimezone } from "@/components/timezone-context";
import { nowInTimezone } from "@/lib/timezone";
import { SegmentedSelector } from "@/components/ui/segmented-selector";
import { CurrencyChip } from "@/components/currency-chip";
import { GoalProgressBar } from "@/components/goal-progress-bar";
import { MobileSearchSelectOverlay } from "@/components/mobile-search-select-overlay";
import { MobileAssetSearchOption } from "@/components/mobile-search-option-card";
import {
  TxAmountField,
  TxCommentField,
} from "@/components/mobile-transaction-fields";
import { AssetItemIcon } from "@/components/asset-item-icon";
import { CategoryIconImage } from "@/components/category-icon-image";
import { CategoryPathStack } from "@/components/category-path-stack";
import { CounterpartyIconImage } from "@/components/counterparty-icon-image";
import {
  TransactionMobileCard,
  TransactionMobileSplitGroup,
} from "@/components/transaction-mobile-card";
import { buildCategoryLookup, makeCategoryPathKey } from "@/lib/categories";
import {
  addIconPath,
  assetsNavIconPath,
  categoriesNavIconPath,
  contactsIconPath,
  copyIconPath,
  deleteIconPath,
  transactionKindIconPath,
  transactionTypeIconPath,
} from "@/lib/image-paths";
import type { CategoryNode } from "@/lib/categories";
import { getItemTypeLabel } from "@/lib/item-types";
import { getEffectiveItemKind, getItemPrimaryValueCents } from "@/lib/item-utils";
import { buildOrderedItemsLikeAssetsPage } from "@/lib/order-items-like-assets";
import { formatCentsForInput, formatRubInput, normalizeRubOnBlur, parseRubToCents } from "@/lib/format-rub";
import { MobileSpecialTransactionStep } from "@/components/mobile-special-transaction-step";
import {
  SPECIAL_STEP_TITLES,
  specialStepError,
  specialWizardSteps,
  submitSpecialWizard,
  type SpecialWizardInput,
} from "@/lib/special-transaction-wizard";
import {
  createTransaction,
  splitTransaction,
  API_BASE,
  type ItemOut,
  type CounterpartyOut,
  type CounterpartyIndustryOut,
  type TransactionCreate,
  type TransactionOut,
  type AssetLinkType,
  type TransactionSplitPartCreate,
  type DebtDirection,
  type TransactionType,
} from "@/lib/api";

/** Последний шаг простой транзакции — превью перед сохранением. */
const STEP_PREVIEW = 11;
/** Для перевода: куда зачислить. Идёт сразу после шага «откуда». */
const STEP_ASSET_TO = 12;
/** Необязательные поля: кнопки, которые добавляют отдельные этапы. */
const STEP_EXTRAS = 13;

/** Отдельный опциональный этап разделения — открывается кнопкой с экрана «Дополнительно». */
const STEP_SPLIT = 10;
const OPTIONAL_SIMPLE_STEPS = new Set<number>([STEP_SPLIT]);

/**
 * Экраны простой транзакции.
 * Контрагент / комментарий / связь с активом — инлайн на «Дополнительно».
 * Разделение — отдельный этап с возвратом на «Дополнительно».
 * Перевод не предлагает контрагента, связанный актив и разделение.
 */
function visibleWizardSteps(isTransfer: boolean): number[] {
  // 2 — вид операции (доход/расход/перевод/кредит/долги), затем тип, дата…
  if (isTransfer) return [2, 1, 3, 4, STEP_ASSET_TO, 5, STEP_EXTRAS, STEP_PREVIEW];
  return [2, 1, 3, 4, 5, 6, STEP_EXTRAS, STEP_PREVIEW];
}

function WizardAutoFocus({ children, active = true }: { children: React.ReactNode; active?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => {
      const el = ref.current?.querySelector("input, textarea");
      if (el instanceof HTMLElement) {
        el.focus();
        el.scrollIntoView({ block: "center" });
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [active]);
  return <div ref={ref}>{children}</div>;
}

function buildTransactionDate(dateKey: string, timeHHmm: string): string {
  const t = /^\d{1,2}:\d{2}$/.test(timeHHmm) ? timeHHmm : "00:00";
  return `${dateKey}T${t}:00`;
}

function EmptyAssetTrigger({ label }: { label: string }) {
  return (
    <>
      <img
        src={assetsNavIconPath()}
        alt=""
        width={20}
        height={20}
        className="size-5 shrink-0 object-contain"
      />
      <span className="min-w-0 flex-1 truncate font-normal">{label}</span>
    </>
  );
}

const MOEX_TYPE_CODES = new Set(["securities", "bonds", "etf", "bpif", "pif", "precious_metals"]);
function isMoexItem(item?: ItemOut | null) {
  if (!item) return false;
  if (item.type_code === "crypto") return false;
  if (item.instrument_id) return true;
  return MOEX_TYPE_CODES.has(item.type_code);
}
function isCryptoItem(item?: ItemOut | null) {
  if (!item) return false;
  return item.type_code === "crypto";
}

function buildCounterpartyName(cp: CounterpartyOut) {
  if (cp.entity_type !== "PERSON") return cp.name;
  const parts = [cp.last_name, cp.first_name, cp.middle_name].filter(Boolean);
  return parts.join(" ") || cp.name;
}

export type WizardFlowType = "SIMPLE" | "LOAN_REPAYMENT" | "DEBTS";

export interface MobileAddTransactionWizardProps {
  open: boolean;
  onClose: () => void;
  /** Если задан, визард сразу открывает этот сценарий, минуя выбор вида операции. */
  entryFlow?: "LOAN_REPAYMENT" | "DEBTS" | null;
  /** @deprecated Сканирование чека убрано из визарда; проп сохранён для совместимости. */
  onSelectReceipt?: () => void;
  items: ItemOut[];
  categoryNodes: CategoryNode[];
  counterparties: CounterpartyOut[];
  industries: CounterpartyIndustryOut[];
  itemTxCounts: Map<number, number>;
  counterpartyTxCounts: Map<number, number>;
  accountingStartDate: string | null;
  onCreateSuccess: () => void;
}

export function MobileAddTransactionWizard({
  open,
  onClose,
  entryFlow = null,
  items,
  categoryNodes,
  counterparties,
  industries,
  itemTxCounts,
  counterpartyTxCounts,
  accountingStartDate,
  onCreateSuccess,
}: MobileAddTransactionWizardProps) {
  const [flowType, setFlowType] = useState<WizardFlowType>("SIMPLE");
  const [step, setStep] = useState(2);
  const [flowStepId, setFlowStepId] = useState("type");
  const [stepMotion, setStepMotion] = useState<"forward" | "back">("forward");
  const [formError, setFormError] = useState<string | null>(null);
  const [formErrorStep, setFormErrorStep] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const { timezone: displayTimezone } = useDisplayTimezone();
  const [amountStr, setAmountStr] = useState("");
  const [amountCounterpartyStr, setAmountCounterpartyStr] = useState("");
  const [date, setDate] = useState(() => nowInTimezone().dateKey);
  const [time, setTime] = useState(() => nowInTimezone().time);
  const [txTimezone, setTxTimezone] = useState(displayTimezone);
  const [direction, setDirection] = useState<"INCOME" | "EXPENSE" | "TRANSFER">("EXPENSE");
  const [formTransactionType, setFormTransactionType] = useState<
    TransactionOut["transaction_type"] | null
  >(null);
  const [primaryItemId, setPrimaryItemId] = useState<number | null>(null);
  const [counterpartyItemId, setCounterpartyItemId] = useState<number | null>(null);
  const [counterpartyId, setCounterpartyId] = useState<number | null>(null);
  const [selectedCategoryPath, setSelectedCategoryPath] = useState<{ l1: string; l2: string; l3: string } | null>(null);
  const [comment, setComment] = useState("");
  const [relatedItemId, setRelatedItemId] = useState<number | null>(null);
  const [assetLinkType, setAssetLinkType] = useState<AssetLinkType | null>(null);
  // По умолчанию для расхода — «Расход по активу», для дохода — «Доход от актива»
  const defaultAssetLinkType = direction === "EXPENSE" ? "ASSET_EXPENSE" : "ASSET_INCOME";
  const effectiveAssetLinkType = assetLinkType ?? defaultAssetLinkType;
  const [splitEnabled, setSplitEnabled] = useState(false);
  const [splitParts, setSplitParts] = useState<
    { amountStr: string; categoryId: number | null; commentStr: string }[]
  >([]);
  const [splitOpened, setSplitOpened] = useState(false);
  const [specialCommentOpen, setSpecialCommentOpen] = useState(false);
  const [primaryQuantityLots, setPrimaryQuantityLots] = useState("");
  const [counterpartyQuantityLots, setCounterpartyQuantityLots] = useState("");
  const [primaryQuantityUnitsStr, setPrimaryQuantityUnitsStr] = useState("");
  const [counterpartyQuantityUnitsStr, setCounterpartyQuantityUnitsStr] = useState("");
  const [debtDirection, setDebtDirection] = useState<DebtDirection>("I_PAID");
  const [loanTotalStr, setLoanTotalStr] = useState("");
  const [loanInterestStr, setLoanInterestStr] = useState("");
  const [debtSettlementMode, setDebtSettlementMode] = useState<"existing" | "new">("existing");
  const [debtSettlementItemId, setDebtSettlementItemId] = useState<number | null>(null);
  const [debtSettlementNewName, setDebtSettlementNewName] = useState("");
  const [debtPayForCounterpartyId, setDebtPayForCounterpartyId] = useState<number | null>(null);
  const [wherePaidCounterpartyId, setWherePaidCounterpartyId] = useState<number | null>(null);
  const [debtAmountStr, setDebtAmountStr] = useState("");
  const [debtSplitAmountStr, setDebtSplitAmountStr] = useState("");
  const [kindChoice, setKindChoice] = useState<
    "INCOME" | "EXPENSE" | "TRANSFER" | "LOAN" | "DEBTS" | null
  >(null);
  const pauseThen = useWizardSelectionPause();

  const entryFlowRef = React.useRef(entryFlow);
  entryFlowRef.current = entryFlow;

  const prevOpenRef = React.useRef(false);
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setFlowType("SIMPLE");
      setStep(2);
      setStepMotion("forward");
      setFormError(null);
      setFormErrorStep(null);
      setAmountStr("");
      setAmountCounterpartyStr("");
      const now = nowInTimezone(displayTimezone);
      setDate(now.dateKey);
      setTime(now.time);
      setTxTimezone(displayTimezone);
      setDirection("EXPENSE");
      setFormTransactionType(null);
      setPrimaryItemId(null);
      setCounterpartyItemId(null);
      setCounterpartyId(null);
      setSelectedCategoryPath(null);
      setComment("");
      setRelatedItemId(null);
      setAssetLinkType(null);
      setSplitEnabled(false);
      setSplitParts([]);
      setSplitOpened(false);
      setSpecialCommentOpen(false);
      setPrimaryQuantityLots("");
      setCounterpartyQuantityLots("");
      setPrimaryQuantityUnitsStr("");
      setCounterpartyQuantityUnitsStr("");
      setDebtDirection("I_PAID");
      setLoanTotalStr("");
      setLoanInterestStr("");
      setDebtSettlementMode("existing");
      setDebtSettlementItemId(null);
      setDebtSettlementNewName("");
      setDebtPayForCounterpartyId(null);
      setWherePaidCounterpartyId(null);
      setDebtAmountStr("");
      setDebtSplitAmountStr("");
      setKindChoice(null);
      setFlowStepId("type");
      const entry = entryFlowRef.current;
      if (entry === "LOAN_REPAYMENT" || entry === "DEBTS") {
        setFlowType(entry);
        setDirection("EXPENSE");
      }
    }
    prevOpenRef.current = open;
  }, [open, displayTimezone]);

  const itemsById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const categoryLookup = useMemo(() => buildCategoryLookup(categoryNodes), [categoryNodes]);
  const selectableCounterparties = useMemo(() => {
    return counterparties
      .filter((c) => !c.deleted_at)
      .sort((a, b) => {
        const diff =
          (counterpartyTxCounts.get(b.id) ?? 0) - (counterpartyTxCounts.get(a.id) ?? 0);
        if (diff !== 0) return diff;
        return (a.name ?? "").localeCompare(b.name ?? "", "ru", { sensitivity: "base" });
      });
  }, [counterparties, counterpartyTxCounts]);

  const getEffectiveItemMeta = useCallback(
    (itemId: number | null | undefined) => {
      if (!itemId) return null;
      const selected = itemsById.get(itemId);
      if (!selected) return null;
      let effective = selected;
      let minDate = accountingStartDate ?? selected.open_date ?? "";
      if (selected.open_date && selected.open_date > minDate) minDate = selected.open_date;
      if (selected.type_code === "bank_card" && selected.card_account_id) {
        const account = itemsById.get(selected.card_account_id);
        if (account) {
          effective = account;
          if (account.open_date && account.open_date > minDate) minDate = account.open_date;
        }
      }
      const currencyCode = effective.currency_code || selected.currency_code || "";
      return { selected, effective, minDate, currencyCode, typeCode: selected.type_code };
    },
    [itemsById, accountingStartDate]
  );

  const resolveItemEffectiveKind = useCallback((item: ItemOut) => getEffectiveItemKind(item, item.current_value_rub), []);
  const itemsForSelector = useMemo(
    () => buildOrderedItemsLikeAssetsPage(items, itemTxCounts, resolveItemEffectiveKind),
    [items, itemTxCounts, resolveItemEffectiveKind]
  );
  const primarySelectItems = itemsForSelector;
  const counterpartySelectItems = itemsForSelector;
  const primaryItem = primaryItemId ? itemsById.get(primaryItemId) ?? null : null;
  const counterpartyItem = counterpartyItemId ? itemsById.get(counterpartyItemId) ?? null : null;
  const isTransfer = direction === "TRANSFER";
  const primaryIsMoex = isMoexItem(primaryItem);
  const counterpartyIsMoex = isTransfer && isMoexItem(counterpartyItem);
  const primaryIsCrypto = isCryptoItem(primaryItem);
  const counterpartyIsCrypto = isTransfer && isCryptoItem(counterpartyItem);
  const primaryCurrencyCode = primaryItemId ? getEffectiveItemMeta(primaryItemId)?.currencyCode ?? null : null;
  const counterpartyCurrencyCode = counterpartyItemId ? getEffectiveItemMeta(counterpartyItemId)?.currencyCode ?? null : null;
  const isCrossCurrencyTransfer =
    isTransfer &&
    !!primaryCurrencyCode &&
    !!counterpartyCurrencyCode &&
    primaryCurrencyCode !== counterpartyCurrencyCode;
  const assetOnlyItems = useMemo(
    () => itemsForSelector.filter((it) => getEffectiveItemKind(it, it.current_value_rub) === "ASSET"),
    [itemsForSelector]
  );
  const liabilityOnlyItems = useMemo(
    () => itemsForSelector.filter((it) => getEffectiveItemKind(it, it.current_value_rub) === "LIABILITY"),
    [itemsForSelector]
  );
  const settlementAssetItems = useMemo(
    () => itemsForSelector.filter((it) => it.type_code === "counterparty_settlements" && (it.current_value_rub ?? 0) > 0 && it.archived_at == null),
    [itemsForSelector]
  );
  const settlementLiabilityItems = useMemo(
    () => itemsForSelector.filter((it) => it.type_code === "counterparty_settlements" && (it.current_value_rub ?? 0) < 0 && it.archived_at == null),
    [itemsForSelector]
  );
  const debtSettlementCounterpartyId = debtDirection === "I_PAID_FOR_SOMEONE" ? debtPayForCounterpartyId : counterpartyId;
  const settlementItemsForCounterparty = useMemo(() => {
    if (debtSettlementCounterpartyId == null) return [];
    return itemsForSelector.filter(
      (it) => it.type_code === "counterparty_settlements" && it.counterparty_id === debtSettlementCounterpartyId && it.archived_at == null
    );
  }, [itemsForSelector, debtSettlementCounterpartyId]);
  const debtCurrencyCode =
    debtSettlementMode === "existing" && debtSettlementItemId != null
      ? itemsById.get(debtSettlementItemId)?.currency_code ?? primaryCurrencyCode
      : primaryCurrencyCode;
  const isDebtCross =
    (debtDirection === "I_PAID" || debtDirection === "THEY_PAID") &&
    !!primaryCurrencyCode &&
    !!debtCurrencyCode &&
    primaryCurrencyCode !== debtCurrencyCode;
  const offsetCross =
    debtDirection === "DEBT_OFFSET" &&
    !!primaryCurrencyCode &&
    !!counterpartyCurrencyCode &&
    primaryCurrencyCode !== counterpartyCurrencyCode;

  const normalizeCategoryValue = useCallback((value: string) => {
    const trimmed = value.trim();
    if (!trimmed || trimmed === "—") return "";
    return trimmed;
  }, []);
  const resolveCategoryId = useCallback(
    (l1: string, l2: string, l3: string) => {
      const key = makeCategoryPathKey(
        normalizeCategoryValue(l1),
        normalizeCategoryValue(l2),
        normalizeCategoryValue(l3)
      );
      return categoryLookup.pathToId.get(key) ?? null;
    },
    [categoryLookup.pathToId, normalizeCategoryValue]
  );
  const cat1 = selectedCategoryPath?.l1 || "";
  const cat2 = selectedCategoryPath?.l2 || "";
  const cat3 = selectedCategoryPath?.l3 || "";

  const buildSpecialInput = useCallback((): SpecialWizardInput | null => {
    if (flowType !== "LOAN_REPAYMENT" && flowType !== "DEBTS") return null;
    const primaryMeta = getEffectiveItemMeta(primaryItemId);
    const counterMeta = getEffectiveItemMeta(counterpartyItemId);
    if (!formTransactionType) return null;
    return {
      flow: flowType,
      debtDirection,
      debtCross: isDebtCross,
      offsetCross,
      transactionType: formTransactionType,
      date,
      time,
      timezone: txTimezone,
      todayKey: nowInTimezone(txTimezone).dateKey,
      primaryItemId,
      counterpartyItemId,
      counterpartyId,
      debtPayForCounterpartyId,
      wherePaidCounterpartyId,
      debtSettlementMode,
      debtSettlementItemId,
      debtSettlementNewName,
      loanTotalStr,
      loanInterestStr,
      amountStr,
      amountCounterpartyStr,
      debtAmountStr,
      debtSplitAmountStr,
      categoryId: resolveCategoryId(cat1, cat2, cat3),
      comment,
      primaryIsMoex: isMoexItem(primaryItem),
      counterpartyIsMoex: isMoexItem(counterpartyItem),
      primaryMinDate: primaryMeta?.minDate ?? "",
      counterpartyMinDate: counterMeta?.minDate ?? "",
      primaryCurrency: primaryCurrencyCode,
      counterpartyCurrency: counterpartyCurrencyCode,
      primarySkipsMinDate: primaryMeta?.typeCode === "counterparty_settlements",
      counterpartySkipsMinDate: counterMeta?.typeCode === "counterparty_settlements",
    };
  }, [
    flowType,
    debtDirection,
    isDebtCross,
    offsetCross,
    formTransactionType,
    date,
    time,
    txTimezone,
    primaryItemId,
    counterpartyItemId,
    counterpartyId,
    debtPayForCounterpartyId,
    wherePaidCounterpartyId,
    debtSettlementMode,
    debtSettlementItemId,
    debtSettlementNewName,
    loanTotalStr,
    loanInterestStr,
    amountStr,
    amountCounterpartyStr,
    debtAmountStr,
    debtSplitAmountStr,
    cat1,
    cat2,
    cat3,
    comment,
    primaryItem,
    counterpartyItem,
    primaryCurrencyCode,
    counterpartyCurrencyCode,
    getEffectiveItemMeta,
    resolveCategoryId,
  ]);

  const applyCategorySelection = useCallback((l1: string, l2: string, l3: string) => {
    if (!l1 || (l1 === "—" && !l2 && !l3)) setSelectedCategoryPath(null);
    else setSelectedCategoryPath({ l1, l2, l3 });
  }, []);

  const getCategoryParts = useCallback(
    (categoryId: number | null): [string, string, string] => {
      if (!categoryId) return ["", "", ""];
      const parts = categoryLookup.idToPath.get(categoryId) ?? [];
      const [l1, l2, l3] = parts;
      return [l1 ?? "", l2 ?? "", l3 ?? ""];
    },
    [categoryLookup.idToPath]
  );

  const counterpartiesById = useMemo(() => new Map(counterparties.map((c) => [c.id, c])), [counterparties]);
  const getItemCounterparty = useCallback(
    (id: number | null | undefined) => {
      if (!id) return null;
      const cpId = itemsById.get(id)?.counterparty_id;
      if (!cpId) return null;
      return counterpartiesById.get(cpId) ?? null;
    },
    [itemsById, counterpartiesById]
  );
  const getCounterpartyForItemId = useCallback((id: number | null | undefined) => getItemCounterparty(id) ?? null, [getItemCounterparty]);
  const getItemDisplayBalanceCents = useCallback(
    (item: ItemOut) => {
      if (item.type_code === "bank_card" && item.card_account_id) {
        const linked = itemsById.get(item.card_account_id);
        if (linked) return getItemPrimaryValueCents(linked);
      }
      return getItemPrimaryValueCents(item);
    },
    [itemsById]
  );
  const itemBankLogoUrl = () => null;
  const itemBankName = () => "";

  const itemsForRelatedSelector = useMemo(
    () => itemsForSelector.filter((it) => it.id !== primaryItemId && it.id !== counterpartyItemId),
    [itemsForSelector, primaryItemId, counterpartyItemId]
  );

  /** Плоский список категорий для мобильного оверлея выбора (фильтр по направлению). */
  const categoryOptionsForOverlay = useMemo(() => {
    const list: { id: number; path: [string, string, string]; label: string }[] = [];
    const idToPath = categoryLookup.idToPath;
    const idToScope = categoryLookup.idToScope;
    idToPath.forEach((path, id) => {
      const scope = idToScope?.get(id);
      if (direction !== "TRANSFER") {
        if (direction === "EXPENSE" && scope === "INCOME") return;
        if (direction === "INCOME" && scope === "EXPENSE") return;
      }
      const l1 = path[0] ?? "";
      const l2 = path[1] ?? "";
      const l3 = path[2] ?? "";
      const label = [l1, l2, l3].filter(Boolean).join(" / ") || l1 || "—";
      list.push({ id, path: [l1, l2, l3], label });
    });
    return list;
  }, [categoryLookup, direction]);

  const selectedCategoryOption =
    categoryOptionsForOverlay.find(
      (opt) =>
        opt.path[0] === cat1 && opt.path[1] === cat2 && opt.path[2] === cat3
    ) ?? null;

  const previewCategoryId = resolveCategoryId(cat1, cat2, cat3);
  const previewCounterparty = counterpartyId != null ? counterpartiesById.get(counterpartyId) ?? null : null;

  const resetToKindStep = useCallback(() => {
    setFlowType("SIMPLE");
    setStep(2);
    setFlowStepId("type");
    setFormError(null);
    setFormErrorStep(null);
    setSplitOpened(false);
  }, []);

  const handleClose = useCallback(() => {
    onClose();
    setFlowType("SIMPLE");
    setStep(2);
    setFormError(null);
    setFormErrorStep(null);
  }, [onClose]);

  const handleSelectLoanRepayment = useCallback(() => {
    setSplitOpened(false);
    setFlowType("LOAN_REPAYMENT");
    setDirection("EXPENSE");
    setFlowStepId("type");
    setStepMotion("forward");
    setFormError(null);
    setFormErrorStep(null);
    setSelectedCategoryPath(null);
  }, []);

  const handleSelectDebt = useCallback(() => {
    setSplitOpened(false);
    setFlowType("DEBTS");
    setDebtDirection("I_PAID");
    setDirection("EXPENSE");
    setFlowStepId("type");
    setStepMotion("forward");
    setFormError(null);
    setFormErrorStep(null);
    setSelectedCategoryPath(null);
  }, []);

  const includeComment = specialCommentOpen || comment.trim().length > 0;

  const specialStepsFor = useCallback(
    (special: SpecialWizardInput, debtDirectionOverride?: DebtDirection) =>
      specialWizardSteps(
        debtDirectionOverride ? { ...special, debtDirection: debtDirectionOverride } : special,
      ),
    [],
  );

  const returnToExtras = useCallback(() => {
    setFormError(null);
    setFormErrorStep(null);
    setStepMotion("back");
    if (flowType === "LOAN_REPAYMENT" || flowType === "DEBTS") {
      setFlowStepId("extras");
      return;
    }
    setStep(STEP_EXTRAS);
  }, [flowType]);

  const advanceFromStep = useCallback((fromStep: number) => {
    setFormError(null);
    setFormErrorStep(null);
    if (OPTIONAL_SIMPLE_STEPS.has(fromStep)) {
      setStepMotion("back");
      setStep(STEP_EXTRAS);
      return;
    }
    const steps = visibleWizardSteps(isTransfer);
    const idx = steps.indexOf(fromStep);
    if (idx >= 0 && idx < steps.length - 1) {
      setStepMotion("forward");
      setStep(steps[idx + 1]);
    }
  }, [isTransfer]);

  const advanceFromStepAfterSelect = useCallback(
    (fromStep: number) => {
      pauseThen(() => advanceFromStep(fromStep));
    },
    [pauseThen, advanceFromStep]
  );

  const advanceSpecial = useCallback((fromStep: string, debtDirectionOverride?: DebtDirection) => {
    const special = buildSpecialInput();
    if (!special) return;
    const steps = specialStepsFor(special, debtDirectionOverride);
    const idx = steps.indexOf(fromStep);
    if (idx >= 0 && idx < steps.length - 1) {
      setFormError(null);
      setFormErrorStep(null);
      setStepMotion("forward");
      setFlowStepId(steps[idx + 1]);
    }
  }, [buildSpecialInput, specialStepsFor]);

  const advanceSpecialAfterSelect = useCallback(
    (fromStep: string, debtDirectionOverride?: DebtDirection) => {
      pauseThen(() => advanceSpecial(fromStep, debtDirectionOverride));
    },
    [pauseThen, advanceSpecial]
  );

  const openSplitStep = useCallback(() => {
    setSplitOpened(true);
    setSplitEnabled(true);
    setSplitParts((prev) => {
      if (prev.length > 0) return prev;
      const totalCents = parseRubToCents(normalizeRubOnBlur(amountStr)) ?? 0;
      const parentCat = resolveCategoryId(cat1, cat2, cat3);
      return [
        {
          amountStr: formatCentsForInput(totalCents),
          categoryId: parentCat ?? null,
          commentStr: comment,
        },
      ];
    });
    setFormError(null);
    setFormErrorStep(null);
    setStepMotion("forward");
    setStep(STEP_SPLIT);
  }, [amountStr, cat1, cat2, cat3, comment, resolveCategoryId]);

  const goNext = useCallback(() => {
    setFormError(null);
    setFormErrorStep(null);
    if (flowType === "LOAN_REPAYMENT" || flowType === "DEBTS") {
      if (flowStepId === "comment") {
        returnToExtras();
        return;
      }
      const special = buildSpecialInput();
      if (!special) return;
      const steps = specialStepsFor(special);
      const idx = steps.indexOf(flowStepId);
      if (idx >= 0 && idx < steps.length - 1) {
        setStepMotion("forward");
        setFlowStepId(steps[idx + 1]);
      }
      return;
    }
    if (flowType !== "SIMPLE") return;
    if (OPTIONAL_SIMPLE_STEPS.has(step)) {
      returnToExtras();
      return;
    }
    advanceFromStep(step);
  }, [flowType, step, buildSpecialInput, flowStepId, specialStepsFor, advanceFromStep, returnToExtras]);

  const goBack = useCallback(() => {
    setFormError(null);
    setFormErrorStep(null);
    if (flowType === "LOAN_REPAYMENT" || flowType === "DEBTS") {
      if (flowStepId === "comment") {
        returnToExtras();
        return;
      }
      const special = buildSpecialInput();
      if (!special) return;
      const steps = specialStepsFor(special);
      const idx = steps.indexOf(flowStepId);
      if (idx > 0) {
        setStepMotion("back");
        setFlowStepId(steps[idx - 1]);
      } else {
        setStepMotion("back");
        resetToKindStep();
      }
      return;
    }
    if (flowType !== "SIMPLE") return;
    if (OPTIONAL_SIMPLE_STEPS.has(step)) {
      returnToExtras();
      return;
    }
    const steps = visibleWizardSteps(isTransfer);
    const idx = steps.indexOf(step);
    if (idx > 0) {
      setStepMotion("back");
      setStep(steps[idx - 1]);
    } else {
      handleClose();
    }
  }, [flowType, step, isTransfer, buildSpecialInput, flowStepId, specialStepsFor, returnToExtras, resetToKindStep, handleClose]);

  const canGoNext = useCallback(() => {
    if (flowType !== "SIMPLE") return true;
    switch (step) {
      case 1:
        return formTransactionType != null;
      case 2:
      case 3:
        return true;
      case 4:
        return !!primaryItemId;
      case STEP_ASSET_TO:
        return !!counterpartyItemId && counterpartyItemId !== primaryItemId;
      case 5: {
        const cents = parseRubToCents(normalizeRubOnBlur(amountStr));
        if (isCrossCurrencyTransfer) {
          const cpCents = parseRubToCents(normalizeRubOnBlur(amountCounterpartyStr));
          return Number.isFinite(cents) && cents > 0 && Number.isFinite(cpCents) && cpCents > 0;
        }
        return Number.isFinite(cents) && cents > 0;
      }
      case 6:
        if (isTransfer) return true;
        return !!resolveCategoryId(cat1, cat2, cat3);
      case 7:
      case 8:
        return true;
      case 9:
        if (!relatedItemId) return true;
        return true;
      case STEP_PREVIEW:
        return true;
      case 10:
        if (!splitEnabled) return true;
        const totalCents = parseRubToCents(normalizeRubOnBlur(amountStr)) ?? 0;
        const partCents = (p: { amountStr: string }) => Math.max(0, parseRubToCents(normalizeRubOnBlur(p.amountStr)) ?? 0);
        const sum = splitParts.reduce((s, p) => s + partCents(p), 0);
        return sum === totalCents && splitParts.some((p) => partCents(p) > 0);
      default:
        return true;
    }
  }, [
    flowType,
    step,
    formTransactionType,
    amountStr,
    amountCounterpartyStr,
    date,
    primaryItemId,
    counterpartyItemId,
    isTransfer,
    cat1,
    cat2,
    cat3,
    resolveCategoryId,
    relatedItemId,
    assetLinkType,
    direction,
    effectiveAssetLinkType,
    splitEnabled,
    splitParts,
    isCrossCurrencyTransfer,
  ]);

  const stepTitles: Record<number, string> = {
    1: "Тип транзакции",
    2: "Вид операции",
    3: "Дата и время",
    4: "Актив",
    5: "Сумма",
    6: "Категория",
    [STEP_SPLIT]: "Разделение",
    [STEP_PREVIEW]: "Проверка",
    [STEP_ASSET_TO]: "Куда",
    [STEP_EXTRAS]: "Дополнительно",
  };

  const handleSubmit = useCallback(async () => {
    if (flowType !== "SIMPLE" || step !== STEP_PREVIEW) return;
    setFormError(null);
    setFormErrorStep(null);
    const fail = (message: string, errorStep: number) => {
      setFormError(message);
      setFormErrorStep(errorStep);
      setStepMotion("back");
      setStep(errorStep);
    };
    if (!formTransactionType) {
      fail("Выберите тип транзакции.", 1);
      return;
    }
    const cents = parseRubToCents(normalizeRubOnBlur(amountStr));
    if (!Number.isFinite(cents) || cents <= 0) {
      fail("Введите корректную сумму.", 5);
      return;
    }
    if (!primaryItemId) {
      fail("Выберите актив/обязательство.", 4);
      return;
    }
    if (isTransfer && !counterpartyItemId) {
      fail("Выберите, куда зачислить.", STEP_ASSET_TO);
      return;
    }
    const resolvedCategoryId = isTransfer ? null : resolveCategoryId(cat1, cat2, cat3);
    if (!isTransfer && !resolvedCategoryId) {
      fail("Выберите категорию.", 6);
      return;
    }
    const transactionDate = buildTransactionDate(date, time);
    const payloadAmount = cents;
    let payloadAmountCounterparty: number | null = null;
    if (isCrossCurrencyTransfer) {
      const counterCents = parseRubToCents(normalizeRubOnBlur(amountCounterpartyStr));
      if (!Number.isFinite(counterCents) || counterCents <= 0) {
        fail("Введите сумму поступления.", 5);
        return;
      }
      payloadAmountCounterparty = counterCents;
    }
    const primaryLotsValue = primaryIsMoex ? (parseInt(primaryQuantityLots, 10) || 0) : null;
    const counterpartyLotsValue = counterpartyIsMoex ? (parseInt(counterpartyQuantityLots, 10) || 0) : null;
    const primaryUnitsValue = primaryIsCrypto ? (parseFloat(primaryQuantityUnitsStr) || null) : null;
    const counterpartyUnitsValue = counterpartyIsCrypto ? (parseFloat(counterpartyQuantityUnitsStr) || null) : null;

    const payload: TransactionCreate = {
      transaction_date: transactionDate,
      primary_item_id: primaryItemId,
      counterparty_item_id: isTransfer ? counterpartyItemId : null,
      counterparty_id: isTransfer ? null : (counterpartyId ?? null),
      amount: payloadAmount,
      amount_counterparty: payloadAmountCounterparty,
      primary_quantity_lots: primaryIsMoex ? primaryLotsValue : null,
      counterparty_quantity_lots: isTransfer && counterpartyIsMoex ? counterpartyLotsValue : null,
      primary_quantity_units: primaryIsCrypto ? primaryUnitsValue : null,
      counterparty_quantity_units: isTransfer && counterpartyIsCrypto ? counterpartyUnitsValue : null,
      direction,
      transaction_type: formTransactionType,
      category_id: resolvedCategoryId,
      comment: comment || null,
      timezone: txTimezone,
      related_item_id: isTransfer ? null : (relatedItemId ?? null),
      asset_link_type: isTransfer ? null : (relatedItemId != null ? effectiveAssetLinkType : null),
    };

    const doSplit = splitEnabled && !isTransfer && splitParts.some((p) => (parseRubToCents(normalizeRubOnBlur(p.amountStr)) ?? 0) > 0);
    if (doSplit) {
      const totalCents = cents;
      const partCents = (p: { amountStr: string; categoryId: number | null; commentStr: string }) =>
        Math.max(0, parseRubToCents(normalizeRubOnBlur(p.amountStr)) ?? 0);
      const filledSum = splitParts.reduce((s, p) => s + partCents(p), 0);
      if (filledSum !== totalCents) {
        fail("Сумма частей должна совпадать с суммой транзакции.", STEP_SPLIT);
        return;
      }
      const partsForApi: TransactionSplitPartCreate[] = splitParts
        .map((p) => ({
          amount_rub: partCents(p),
          category_id: p.categoryId ?? undefined,
          comment: p.commentStr.trim(),
        }))
        .filter((p) => p.amount_rub > 0);
      let remainder = totalCents - filledSum;
      if (remainder > 0) partsForApi.push({ amount_rub: remainder, category_id: undefined, comment: "" });
      setSubmitting(true);
      try {
        const created = await createTransaction({ ...payload, is_split_parent: true });
        await splitTransaction(created.id, { parts: partsForApi });
        handleClose();
        onCreateSuccess();
      } catch (e: unknown) {
        setFormError((e && typeof e === "object" && "message" in e ? String((e as { message: string }).message) : "Не удалось создать транзакцию."));
        setFormErrorStep(STEP_PREVIEW);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      await createTransaction(payload);
      handleClose();
      onCreateSuccess();
    } catch (e: unknown) {
      setFormError((e && typeof e === "object" && "message" in e ? String((e as { message: string }).message) : "Не удалось создать транзакцию."));
      setFormErrorStep(STEP_PREVIEW);
    } finally {
      setSubmitting(false);
    }
  }, [
    flowType,
    step,
    amountStr,
    amountCounterpartyStr,
    date,
    time,
    txTimezone,
    primaryItemId,
    counterpartyItemId,
    counterpartyId,
    direction,
    formTransactionType,
    cat1,
    cat2,
    cat3,
    comment,
    relatedItemId,
    assetLinkType,
    effectiveAssetLinkType,
    splitEnabled,
    splitParts,
    isTransfer,
    isCrossCurrencyTransfer,
    primaryIsMoex,
    counterpartyIsMoex,
    primaryIsCrypto,
    counterpartyIsCrypto,
    primaryQuantityLots,
    counterpartyQuantityLots,
    primaryQuantityUnitsStr,
    counterpartyQuantityUnitsStr,
    resolveCategoryId,
    handleClose,
    onCreateSuccess,
  ]);

  const submitSpecial = useCallback(async () => {
    const special = buildSpecialInput();
    if (!special) return;
    setFormError(null);
    setSubmitting(true);
    try {
      await submitSpecialWizard(special);
      handleClose();
      onCreateSuccess();
    } catch (e: unknown) {
      setFormError(e && typeof e === "object" && "message" in e ? String((e as { message: string }).message) : "Не удалось создать транзакцию.");
    } finally {
      setSubmitting(false);
    }
  }, [buildSpecialInput, handleClose, onCreateSuccess]);

  const handleNextOrSubmit = useCallback(() => {
    if (flowType === "LOAN_REPAYMENT" || flowType === "DEBTS") {
      const special = buildSpecialInput();
      if (!special) return;
      const steps = specialStepsFor(special);
      const idx = steps.indexOf(flowStepId);
      const last = idx >= 0 && idx === steps.length - 1;
      if (!last) {
        const error = specialStepError(flowStepId, special);
        if (error) {
          setFormError(error);
          return;
        }
        goNext();
        return;
      }
      void submitSpecial();
      return;
    }
    if (flowType !== "SIMPLE") return;
    const steps = visibleWizardSteps(isTransfer);
    const idx = steps.indexOf(step);
    const last = idx >= 0 && idx === steps.length - 1;
    if (!last) {
      if (!canGoNext()) {
        if (step === 4) {
          setFormError("Выберите актив.");
          setFormErrorStep(4);
        } else if (step === STEP_ASSET_TO) {
          setFormError(
            counterpartyItemId != null && counterpartyItemId === primaryItemId
              ? "Выберите другой актив."
              : "Выберите, куда зачислить."
          );
          setFormErrorStep(STEP_ASSET_TO);
        } else if (step === 5) {
          setFormError("Введите сумму.");
          setFormErrorStep(5);
        } else if (step === 6 && !isTransfer) {
          setFormError("Выберите категорию.");
          setFormErrorStep(6);
        } else if (step === 10) {
          setFormError("Сумма частей должна совпадать с суммой транзакции.");
          setFormErrorStep(10);
        }
        return;
      }
      goNext();
    } else {
      handleSubmit();
    }
  }, [flowType, step, canGoNext, goNext, handleSubmit, isTransfer, counterpartyItemId, primaryItemId, buildSpecialInput, flowStepId, submitSpecial, specialStepsFor]);

  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const { shouldRender, panelClassName, durationMs } = useMobileSheetSlide(open);
  const setMobileWizardOpen = useMobileWizardOpen()?.setMobileWizardOpen;

  useEffect(() => {
    setMobileWizardOpen?.(shouldRender);
    return () => setMobileWizardOpen?.(false);
  }, [shouldRender, setMobileWizardOpen]);

  // Только для мобильной: при открытом визарде блокируем скролл страницы (в т.ч. iOS)
  useEffect(() => {
    if (!shouldRender || typeof document === "undefined") return;
    const scrollY = window.scrollY;
    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.left = "0";
    document.body.style.right = "0";
    return () => {
      document.body.style.overflow = "";
      document.body.style.position = "";
      document.body.style.top = "";
      document.body.style.left = "";
      document.body.style.right = "";
      window.scrollTo(0, scrollY);
    };
  }, [shouldRender]);

  if (!shouldRender) return null;

  const isSpecialFlow = flowType === "LOAN_REPAYMENT" || flowType === "DEBTS";
  const isFieldFlow = flowType === "SIMPLE" || isSpecialFlow;
  const specialNow = isSpecialFlow ? buildSpecialInput() : null;
  const progressIds = flowType === "SIMPLE"
    ? visibleWizardSteps(isTransfer).map(String)
    : specialNow
      ? specialStepsFor(specialNow)
      : [];
  const progressStepKey = flowType === "SIMPLE"
    ? String(OPTIONAL_SIMPLE_STEPS.has(step) ? STEP_EXTRAS : step)
    : (flowStepId === "comment" ? "extras" : flowStepId);
  const stepIndex = Math.max(0, progressIds.indexOf(progressStepKey));
  const isLastStep = progressIds.length > 0 && progressStepKey === progressIds[progressIds.length - 1];
  const stepAnimClass = stepMotion === "back" ? "wizard-step-back" : "wizard-step-enter";
  const progressTitle = flowType === "SIMPLE"
    ? (step === 4 && isTransfer ? "Откуда" : (stepTitles[step] ?? ""))
    : (SPECIAL_STEP_TITLES[flowStepId] ?? "");
  const nextLabel = isLastStep ? (submitting ? "Создание…" : "Добавить") : "Далее";

  const wizardContent = (
    <div
      className={cn(
        "fixed inset-0 flex flex-col transition-transform ease-out motion-reduce:transition-none",
        panelClassName
      )}
      style={{
        backgroundColor: "#000000",
        zIndex: 120,
        minHeight: "100dvh",
        paddingTop: "env(safe-area-inset-top, 0px)",
        transitionDuration: `${durationMs}ms`,
      }}
      aria-modal
      aria-label={`Добавить транзакцию — ${progressTitle || stepTitles[step] || ""}`}
    >
      <header className="relative flex shrink-0 items-start justify-end p-5 pb-2">
        <IconButton
          type="button"
          aria-label="Закрыть"
          onClick={handleClose}
          appearance="default"
        >
          <img
            src="/images/chat-controls/close.png"
            alt=""
            width={20}
            height={20}
            className="size-5 object-contain"
          />
        </IconButton>
      </header>

      <div
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain"
        style={{
          WebkitOverflowScrolling: "touch",
          touchAction: "pan-y",
        }}
      >
        <div
          className={cn(
            "flex flex-col px-5 min-h-full justify-center py-6",
            "[&_input]:text-base [&_input::placeholder]:text-base [&_button]:text-base"
          )}
          style={
            flowType !== "SIMPLE"
              ? { paddingBottom: "calc(1.5rem + env(safe-area-inset-bottom, 0px))" }
              : undefined
          }
        >
        {(flowType === "LOAN_REPAYMENT" || flowType === "DEBTS") && (
          <MobileSpecialTransactionStep
            key={flowStepId}
            stepId={flowStepId}
            animClass={stepAnimClass}
            error={formError}
            flow={flowType}
            debtDirection={debtDirection}
            onDebtDirection={(value) => {
              setDebtDirection(value);
              setDirection(value === "DEBT_OFFSET" ? "TRANSFER" : "EXPENSE");
              setPrimaryItemId(null);
              setCounterpartyItemId(null);
              setCounterpartyId(null);
              setDebtPayForCounterpartyId(null);
              setWherePaidCounterpartyId(null);
              setDebtSettlementItemId(null);
              setDebtSettlementNewName("");
              setDebtSettlementMode("existing");
              advanceSpecialAfterSelect("debtDirection", value);
            }}
            onAdvance={advanceSpecialAfterSelect}
            commentIncluded={includeComment}
            onIncludeComment={() => {
              setSpecialCommentOpen(true);
              setFormError(null);
              setStepMotion("forward");
              setFlowStepId("comment");
            }}
            onClearComment={() => {
              setSpecialCommentOpen(false);
              setComment("");
              if (flowStepId === "comment") {
                setStepMotion("back");
                setFlowStepId("extras");
              }
            }}
            transactionType={formTransactionType}
            onTransactionType={setFormTransactionType}
            date={date}
            time={time}
            timezone={txTimezone}
            onDate={setDate}
            onTime={setTime}
            onTimezone={setTxTimezone}
            items={itemsForSelector}
            itemsById={itemsById}
            assetItems={assetOnlyItems}
            liabilityItems={liabilityOnlyItems}
            settlementAssetItems={settlementAssetItems}
            settlementLiabilityItems={settlementLiabilityItems}
            settlementItems={settlementItemsForCounterparty}
            primaryItemId={primaryItemId}
            counterpartyItemId={counterpartyItemId}
            onPrimaryItem={setPrimaryItemId}
            onCounterpartyItem={setCounterpartyItemId}
            counterparties={selectableCounterparties}
            counterpartyId={counterpartyId}
            debtPayForCounterpartyId={debtPayForCounterpartyId}
            wherePaidCounterpartyId={wherePaidCounterpartyId}
            onCounterparty={setCounterpartyId}
            onPayFor={setDebtPayForCounterpartyId}
            onWherePaid={setWherePaidCounterpartyId}
            counterpartyName={buildCounterpartyName}
            debtSettlementMode={debtSettlementMode}
            onDebtSettlementMode={(value) => {
              setDebtSettlementMode(value);
              if (value === "existing") setDebtSettlementNewName("");
              else setDebtSettlementItemId(null);
            }}
            debtSettlementItemId={debtSettlementItemId}
            onDebtSettlementItem={setDebtSettlementItemId}
            debtSettlementNewName={debtSettlementNewName}
            onDebtSettlementNewName={setDebtSettlementNewName}
            loanTotalStr={loanTotalStr}
            loanInterestStr={loanInterestStr}
            onLoanTotal={setLoanTotalStr}
            onLoanInterest={setLoanInterestStr}
            amountStr={amountStr}
            amountCounterpartyStr={amountCounterpartyStr}
            debtAmountStr={debtAmountStr}
            debtSplitAmountStr={debtSplitAmountStr}
            onAmount={setAmountStr}
            onAmountCounterparty={setAmountCounterpartyStr}
            onDebtAmount={setDebtAmountStr}
            onDebtSplit={setDebtSplitAmountStr}
            primaryCurrency={primaryCurrencyCode}
            counterpartyCurrency={counterpartyCurrencyCode}
            debtCurrency={debtCurrencyCode}
            categoryOptions={categoryOptionsForOverlay}
            categoryLookup={categoryLookup}
            selectedCategory={selectedCategoryOption}
            onCategory={(path) => applyCategorySelection(path[0], path[1], path[2])}
            comment={comment}
            onComment={setComment}
            accountingStartDate={accountingStartDate}
            getItemDisplayBalanceCents={getItemDisplayBalanceCents}
            getItemCounterparty={getItemCounterparty}
            counterpartiesById={counterpartiesById}
            itemTxCounts={itemTxCounts}
          />
        )}

        {flowType === "SIMPLE" && step === 1 && (
          <div className={stepAnimClass}>
            <MobileWizardStepHeader
              title="Какую транзакцию хотите добавить?"
              description="Фактическая уже произошла, плановая — ещё впереди."
            />
            <div className="flex flex-col gap-2">
              <MobileFieldChoiceButton
                selected={formTransactionType === "ACTUAL"}
                title="Фактическая"
                description="Уже произошла"
                icon={
                  <Image
                    src={transactionTypeIconPath("ACTUAL")}
                    alt=""
                    width={40}
                    height={40}
                    unoptimized
                    className="size-10 object-contain"
                  />
                }
                onClick={() => {
                  setFormTransactionType("ACTUAL");
                  advanceFromStepAfterSelect(1);
                }}
              />
              <MobileFieldChoiceButton
                selected={formTransactionType === "PLANNED"}
                title="Плановая"
                description="Запланирована на будущее"
                icon={
                  <Image
                    src={transactionTypeIconPath("PLANNED")}
                    alt=""
                    width={40}
                    height={40}
                    unoptimized
                    className="size-10 object-contain"
                  />
                }
                onClick={() => {
                  setFormTransactionType("PLANNED");
                  advanceFromStepAfterSelect(1);
                }}
              />
            </div>
          </div>
        )}

        {flowType === "SIMPLE" && step === 2 && (
          <div className={stepAnimClass}>
            <MobileWizardStepHeader
              title="Какую транзакцию хотите добавить?"
              description="Доход, расход, перевод или особый случай."
            />
            <div className="flex flex-col gap-2">
              <MobileFieldChoiceButton
                selected={kindChoice === "INCOME"}
                title="Доход"
                description="Поступление денег"
                icon={
                  <Image
                    src={transactionKindIconPath("income")}
                    alt=""
                    width={40}
                    height={40}
                    unoptimized
                    className="size-10 object-contain"
                  />
                }
                onClick={() => {
                  setKindChoice("INCOME");
                  setDirection("INCOME");
                  setCounterpartyItemId(null);
                  applyCategorySelection("", "", "");
                  advanceFromStepAfterSelect(2);
                }}
              />
              <MobileFieldChoiceButton
                selected={kindChoice === "EXPENSE"}
                title="Расход"
                description="Списание денег"
                icon={
                  <Image
                    src={transactionKindIconPath("expense")}
                    alt=""
                    width={40}
                    height={40}
                    unoptimized
                    className="size-10 object-contain"
                  />
                }
                onClick={() => {
                  setKindChoice("EXPENSE");
                  setDirection("EXPENSE");
                  setCounterpartyItemId(null);
                  applyCategorySelection("", "", "");
                  advanceFromStepAfterSelect(2);
                }}
              />
              <MobileFieldChoiceButton
                selected={kindChoice === "TRANSFER"}
                title="Перевод"
                description="Между своими активами"
                icon={
                  <Image
                    src={transactionKindIconPath("transfer")}
                    alt=""
                    width={40}
                    height={40}
                    unoptimized
                    className="size-10 object-contain"
                  />
                }
                onClick={() => {
                  setKindChoice("TRANSFER");
                  setDirection("TRANSFER");
                  setCounterpartyItemId(null);
                  applyCategorySelection("", "", "");
                  advanceFromStepAfterSelect(2);
                }}
              />
              <MobileFieldChoiceButton
                selected={kindChoice === "LOAN"}
                title="Погашение кредита"
                description="Платёж по кредиту или займу"
                icon={
                  <Image
                    src={transactionKindIconPath("loan")}
                    alt=""
                    width={40}
                    height={40}
                    unoptimized
                    className="size-10 object-contain"
                  />
                }
                onClick={() => {
                  setKindChoice("LOAN");
                  pauseThen(() => handleSelectLoanRepayment());
                }}
              />
              <MobileFieldChoiceButton
                selected={kindChoice === "DEBTS"}
                title="Долги"
                description="Дал в долг или вернули мне"
                icon={
                  <Image
                    src={transactionKindIconPath("debts")}
                    alt=""
                    width={40}
                    height={40}
                    unoptimized
                    className="size-10 object-contain"
                  />
                }
                onClick={() => {
                  setKindChoice("DEBTS");
                  pauseThen(() => handleSelectDebt());
                }}
              />
            </div>
          </div>
        )}

        {flowType === "SIMPLE" && step === 3 && (
          <div className={stepAnimClass}>
            <MobileWizardStepHeader
              title="Когда произошла?"
              description="Дату и время можно оставить текущими или изменить."
            />
            <FormField label="" inlineLabel>
              <MobileTapScale className="block w-full">
              <div className="flex w-full items-stretch gap-2">
                <div className="min-w-0" style={{ flex: "1.45 1 0%" }}>
                  <DateInput
                    className="w-full"
                    value={date}
                    onChange={(next) => {
                      setDate(next);
                    }}
                  />
                </div>
                <div className="min-w-0" style={{ flex: "1 1 0%" }}>
                  <TimeInput
                    className="w-full"
                    value={time}
                    onChange={setTime}
                  />
                </div>
              </div>
              </MobileTapScale>
            </FormField>
            <FormField label="Часовой пояс">
              <TimezoneSelector value={txTimezone} onChange={setTxTimezone} />
            </FormField>
          </div>
        )}

        {flowType === "SIMPLE" && step === 4 && (
          <div className={stepAnimClass}>
            <MobileWizardStepHeader
              title={isTransfer ? "Откуда списать?" : "С какого актива?"}
              description={
                isTransfer
                  ? "Счёт или актив, с которого уходят средства."
                  : "Счёт или актив, с которым связана операция."
              }
            />
          <div className="grid gap-4">
            {isTransfer ? (
              <>
                <FormField label="Откуда" inlineLabel>
                  <MobileTapScale className="block w-full">
                  <MobileSearchSelectOverlay
                    value={primaryItemId != null ? itemsById.get(primaryItemId) ?? null : null}
                    options={primarySelectItems}
                    getOptionLabel={(item) => item.name}
                    getOptionKey={(item) => item.id}
                    getOptionCount={(item) => itemTxCounts.get(item.id) ?? 0}
                    onSelect={(item) => {
                      setPrimaryItemId(item.id);
                      if (!isMoexItem(item) && !isCryptoItem(item)) advanceFromStepAfterSelect(4);
                    }}
                    onClear={() => {
                      setPrimaryItemId(null);
                      setPrimaryQuantityLots("");
                      setPrimaryQuantityUnitsStr("");
                    }}
                    placeholder="Откуда списать"
                    searchPlaceholder="Откуда списать"
                    renderEmptyTriggerContent={() => <EmptyAssetTrigger label="Откуда списать" />}
                    renderTriggerContent={(item) => (
                      <>
                        <AssetItemIcon item={item} counterparty={getItemCounterparty(item.id)} apiBase={API_BASE} size={20} />
                        <span className="truncate">{item.name}</span>
                      </>
                    )}
                    renderOption={(item) => (
                      <MobileAssetSearchOption
                        item={item}
                        counterparty={getItemCounterparty(item.id)}
                        getBalanceCents={getItemDisplayBalanceCents}
                      />
                    )}
                  />
                  </MobileTapScale>
                </FormField>
              </>
            ) : (
              <FormField label="" inlineLabel>
                <MobileTapScale className="block w-full">
                <MobileSearchSelectOverlay
                  value={primaryItemId != null ? itemsById.get(primaryItemId) ?? null : null}
                  options={primarySelectItems}
                  getOptionLabel={(item) => item.name}
                  getOptionKey={(item) => item.id}
                  getOptionCount={(item) => itemTxCounts.get(item.id) ?? 0}
                  onSelect={(item) => {
                    setPrimaryItemId(item.id);
                    if (!isMoexItem(item) && !isCryptoItem(item)) advanceFromStepAfterSelect(4);
                  }}
                  onClear={() => {
                    setPrimaryItemId(null);
                    setPrimaryQuantityLots("");
                    setPrimaryQuantityUnitsStr("");
                  }}
                  placeholder="Актив"
                  searchPlaceholder="Актив"
                  renderEmptyTriggerContent={() => <EmptyAssetTrigger label="Актив" />}
                  renderTriggerContent={(item) => (
                    <>
                      <AssetItemIcon item={item} counterparty={getItemCounterparty(item.id)} apiBase={API_BASE} size={20} />
                      <span className="truncate">{item.name}</span>
                    </>
                  )}
                  renderOption={(item) => (
                    <MobileAssetSearchOption
                      item={item}
                      counterparty={getItemCounterparty(item.id)}
                      getBalanceCents={getItemDisplayBalanceCents}
                    />
                  )}
                />
                </MobileTapScale>
              </FormField>
            )}
            {primaryIsMoex && (
              <WizardAutoFocus>
                <MobileTapScale className="block w-full">
                  <div className="relative">
                    <TextField
                      label="Количество лотов"
                      value={primaryQuantityLots}
                      onChange={(e) => setPrimaryQuantityLots(e.target.value)}
                      inputMode="numeric"
                      placeholder="Например: 10"
                      className={primaryQuantityLots ? "pr-14" : undefined}
                    />
                    {primaryQuantityLots ? (
                      <button
                        type="button"
                        aria-label="Очистить поле"
                        onClick={() => setPrimaryQuantityLots("")}
                        className="absolute bottom-0 right-2 z-10 flex h-10 w-11 items-center justify-center"
                        style={{ color: PLACEHOLDER_COLOR_DARK }}
                      >
                        <X className="size-4" strokeWidth={1.5} />
                      </button>
                    ) : null}
                  </div>
                </MobileTapScale>
              </WizardAutoFocus>
            )}
            {primaryIsCrypto && (
              <WizardAutoFocus>
                <MobileTapScale className="block w-full">
                  <div className="relative">
                    <TextField
                      label="Количество (единиц)"
                      value={primaryQuantityUnitsStr}
                      onChange={(e) => setPrimaryQuantityUnitsStr(e.target.value)}
                      inputMode="decimal"
                      placeholder="Например: 0.5"
                      className={primaryQuantityUnitsStr ? "pr-14" : undefined}
                    />
                    {primaryQuantityUnitsStr ? (
                      <button
                        type="button"
                        aria-label="Очистить поле"
                        onClick={() => setPrimaryQuantityUnitsStr("")}
                        className="absolute bottom-0 right-2 z-10 flex h-10 w-11 items-center justify-center"
                        style={{ color: PLACEHOLDER_COLOR_DARK }}
                      >
                        <X className="size-4" strokeWidth={1.5} />
                      </button>
                    ) : null}
                  </div>
                </MobileTapScale>
              </WizardAutoFocus>
            )}
          </div>
            {formError && formErrorStep === 4 && (
              <div
                className="text-base rounded-md border p-2 mt-2"
                style={{
                  color: "#FB4C4F",
                  backgroundColor: "rgba(251, 76, 79, 0.08)",
                  borderColor: "rgba(251, 76, 79, 0.3)",
                }}
              >
                {formError}
              </div>
            )}
          </div>
        )}

        {flowType === "SIMPLE" && step === STEP_ASSET_TO && isTransfer && (
          <div className={stepAnimClass}>
            <MobileWizardStepHeader
              title="Куда зачислить?"
              description="Счёт или актив, куда поступят средства."
            />
            <div className="grid gap-4">
              <FormField label="" inlineLabel>
                <MobileTapScale className="block w-full">
                  <MobileSearchSelectOverlay
                    autoOpen
                    value={counterpartyItemId != null ? itemsById.get(counterpartyItemId) ?? null : null}
                    options={counterpartySelectItems.filter((it) => it.id !== primaryItemId)}
                    getOptionLabel={(item) => item.name}
                    getOptionKey={(item) => item.id}
                    getOptionCount={(item) => itemTxCounts.get(item.id) ?? 0}
                    onSelect={(item) => {
                      setCounterpartyItemId(item.id);
                      if (!isMoexItem(item) && !isCryptoItem(item)) advanceFromStepAfterSelect(STEP_ASSET_TO);
                    }}
                    onClear={() => {
                      setCounterpartyItemId(null);
                      setCounterpartyQuantityLots("");
                      setCounterpartyQuantityUnitsStr("");
                    }}
                    placeholder="Куда зачислить"
                    searchPlaceholder="Куда зачислить"
                    renderEmptyTriggerContent={() => <EmptyAssetTrigger label="Куда зачислить" />}
                    renderTriggerContent={(item) => (
                      <>
                        <AssetItemIcon item={item} counterparty={getItemCounterparty(item.id)} apiBase={API_BASE} size={20} />
                        <span className="truncate">{item.name}</span>
                      </>
                    )}
                    renderOption={(item) => (
                      <MobileAssetSearchOption
                        item={item}
                        counterparty={getItemCounterparty(item.id)}
                        getBalanceCents={getItemDisplayBalanceCents}
                      />
                    )}
                  />
                </MobileTapScale>
              </FormField>
              <button
                type="button"
                className="flex items-center justify-center gap-2 min-h-11 rounded-lg text-sm font-medium active:opacity-80"
                style={{ color: ACTIVE_TEXT_DARK, backgroundColor: "rgba(255,255,255,0.06)" }}
                onClick={() => {
                  setPrimaryItemId(counterpartyItemId);
                  setCounterpartyItemId(primaryItemId);
                  setAmountStr(amountCounterpartyStr);
                  setAmountCounterpartyStr(amountStr);
                }}
              >
                <ArrowUpDown className="h-4 w-4" strokeWidth={1.5} />
                Поменять местами
              </button>
              {counterpartyIsMoex && (
                <WizardAutoFocus>
                  <MobileTapScale className="block w-full">
                    <div className="relative">
                      <TextField
                        label="Количество лотов"
                        value={counterpartyQuantityLots}
                        onChange={(e) => setCounterpartyQuantityLots(e.target.value)}
                        inputMode="numeric"
                        placeholder="Например: 10"
                        className={counterpartyQuantityLots ? "pr-14" : undefined}
                      />
                      {counterpartyQuantityLots ? (
                        <button
                          type="button"
                          aria-label="Очистить поле"
                          onClick={() => setCounterpartyQuantityLots("")}
                          className="absolute bottom-0 right-2 z-10 flex h-10 w-11 items-center justify-center"
                          style={{ color: PLACEHOLDER_COLOR_DARK }}
                        >
                          <X className="size-4" strokeWidth={1.5} />
                        </button>
                      ) : null}
                    </div>
                  </MobileTapScale>
                </WizardAutoFocus>
              )}
              {counterpartyIsCrypto && (
                <WizardAutoFocus>
                  <MobileTapScale className="block w-full">
                    <div className="relative">
                      <TextField
                        label="Количество (единиц)"
                        value={counterpartyQuantityUnitsStr}
                        onChange={(e) => setCounterpartyQuantityUnitsStr(e.target.value)}
                        inputMode="decimal"
                        placeholder="Например: 0.5"
                        className={counterpartyQuantityUnitsStr ? "pr-14" : undefined}
                      />
                      {counterpartyQuantityUnitsStr ? (
                        <button
                          type="button"
                          aria-label="Очистить поле"
                          onClick={() => setCounterpartyQuantityUnitsStr("")}
                          className="absolute bottom-0 right-2 z-10 flex h-10 w-11 items-center justify-center"
                          style={{ color: PLACEHOLDER_COLOR_DARK }}
                        >
                          <X className="size-4" strokeWidth={1.5} />
                        </button>
                      ) : null}
                    </div>
                  </MobileTapScale>
                </WizardAutoFocus>
              )}
            </div>
            {formError && formErrorStep === STEP_ASSET_TO && (
              <div
                className="text-base rounded-md border p-2 mt-4"
                style={{ color: "#FB4C4F", backgroundColor: "rgba(251, 76, 79, 0.08)", borderColor: "rgba(251, 76, 79, 0.3)" }}
              >
                {formError}
              </div>
            )}
          </div>
        )}

        {flowType === "SIMPLE" && step === 5 && (
          <div className={stepAnimClass}>
            <MobileWizardStepHeader
              title="Какая сумма?"
              description="Сумма в валюте выбранного актива."
            />
            <div className="grid gap-4">
              <WizardAutoFocus>
                <TxAmountField
                  value={amountStr}
                  onChange={setAmountStr}
                  currencyCode={primaryCurrencyCode ?? "RUB"}
                  onSubmit={() => {
                    if (!isCrossCurrencyTransfer) advanceFromStepAfterSelect(5);
                  }}
                />
              </WizardAutoFocus>
              {isCrossCurrencyTransfer && (
                <div className="grid gap-2">
                  <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                    Сумма поступления
                  </p>
                  <TxAmountField
                    value={amountCounterpartyStr}
                    onChange={setAmountCounterpartyStr}
                    currencyCode={counterpartyCurrencyCode ?? "RUB"}
                    autoFocus={false}
                    aria-label="Сумма поступления"
                    onSubmit={() => advanceFromStepAfterSelect(5)}
                  />
                </div>
              )}
            </div>
            {formError && formErrorStep === 5 && (
              <div
                className="text-base rounded-md border p-2 mt-2"
                style={{
                  color: "#FB4C4F",
                  backgroundColor: "rgba(251, 76, 79, 0.08)",
                  borderColor: "rgba(251, 76, 79, 0.3)",
                }}
              >
                {formError}
              </div>
            )}
          </div>
        )}

        {flowType === "SIMPLE" && step === 6 && !isTransfer && (
          <div className={stepAnimClass}>
            <MobileWizardStepHeader
              title="Какая категория?"
              description="Выберите категорию дохода или расхода."
            />
          <FormField label="" inlineLabel>
            <MobileTapScale className="block w-full">
            <MobileSearchSelectOverlay
              value={selectedCategoryOption}
              options={categoryOptionsForOverlay}
              getOptionLabel={(opt) => opt.label}
              getOptionKey={(opt) => opt.id}
              onSelect={(opt) => {
                applyCategorySelection(opt.path[0], opt.path[1], opt.path[2]);
                advanceFromStepAfterSelect(6);
              }}
              onClear={() => applyCategorySelection("", "", "")}
              placeholder="Категория"
              searchPlaceholder="Категория"
              emptyMessage="Нет категорий"
              noResultsMessage="Ничего не найдено"
              renderEmptyTriggerContent={() => (
                <>
                  <img
                    src={categoriesNavIconPath()}
                    alt=""
                    width={20}
                    height={20}
                    className="size-5 shrink-0 object-contain"
                  />
                  <span className="min-w-0 flex-1 truncate font-normal">Категория</span>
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
            />
            </MobileTapScale>
          </FormField>
            {formError && formErrorStep === 6 && (
              <div
                className="text-base rounded-md border p-2 mt-2"
                style={{
                  color: "#FB4C4F",
                  backgroundColor: "rgba(251, 76, 79, 0.08)",
                  borderColor: "rgba(251, 76, 79, 0.3)",
                }}
              >
                {formError}
              </div>
            )}
          </div>
        )}

        {flowType === "SIMPLE" && step === STEP_EXTRAS && (
          <div className={stepAnimClass}>
            <MobileWizardStepHeader
              title="Что ещё добавить?"
              description="Необязательно — можно перейти дальше."
            />
            <div className="grid gap-4">
              {!isTransfer && (
                <MobileSearchSelectOverlay
                  value={counterpartyId != null ? counterpartiesById.get(counterpartyId) ?? null : null}
                  options={selectableCounterparties}
                  getOptionLabel={buildCounterpartyName}
                  getOptionKey={(c) => c.id}
                  getOptionCount={(c) => counterpartyTxCounts.get(c.id) ?? 0}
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
                      <CounterpartyIconImage counterparty={c} apiBase={API_BASE} size={20} fallbackIconColor={ACTIVE_TEXT_DARK} />
                      <span className="truncate">{buildCounterpartyName(c)}</span>
                    </>
                  )}
                  renderOption={(c) => (
                    <>
                      <CounterpartyIconImage counterparty={c} apiBase={API_BASE} size={32} fallbackIconColor={ACTIVE_TEXT_DARK} />
                      <span className="min-w-0 flex-1 truncate text-base">{buildCounterpartyName(c)}</span>
                    </>
                  )}
                />
              )}
              {!isTransfer && (
                <div className="grid gap-3">
                  <MobileSearchSelectOverlay
                    value={relatedItemId != null ? itemsById.get(relatedItemId) ?? null : null}
                    options={itemsForRelatedSelector}
                    getOptionLabel={(item) => item.name}
                    getOptionKey={(item) => item.id}
                    getOptionCount={(item) => itemTxCounts.get(item.id) ?? 0}
                    onSelect={(item) => setRelatedItemId(item.id)}
                    onClear={() => {
                      setRelatedItemId(null);
                      setAssetLinkType(null);
                    }}
                    placeholder="Связанный актив"
                    searchPlaceholder="Связанный актив"
                    ariaLabel="Связанный актив"
                    renderEmptyTriggerContent={() => <EmptyAssetTrigger label="Связанный актив" />}
                    renderTriggerContent={(item) => (
                      <>
                        <AssetItemIcon item={item} counterparty={getItemCounterparty(item.id)} apiBase={API_BASE} size={20} />
                        <span className="truncate">{item.name}</span>
                      </>
                    )}
                    renderOption={(item) => (
                      <MobileAssetSearchOption
                        item={item}
                        counterparty={getItemCounterparty(item.id)}
                        getBalanceCents={getItemDisplayBalanceCents}
                      />
                    )}
                  />
                  {relatedItemId != null && (
                    <div className="flex gap-1.5">
                      {(
                        direction === "EXPENSE"
                          ? [
                              { value: "ASSET_PURCHASE" as const, label: "Приобретение актива" },
                              { value: "ASSET_INVESTMENT" as const, label: "Вложение в актив" },
                              { value: "ASSET_EXPENSE" as const, label: "Расход по активу" },
                            ]
                          : [
                              { value: "ASSET_SALE" as const, label: "Продажа актива" },
                              { value: "ASSET_INCOME" as const, label: "Доход от актива" },
                            ]
                      ).map((opt) => {
                        const selected = effectiveAssetLinkType === opt.value;
                        return (
                          <Button
                            key={opt.value}
                            type="button"
                            variant={selected ? "authPrimary" : "glass"}
                            aria-pressed={selected}
                            onClick={() => setAssetLinkType(opt.value)}
                            className={cn(
                              MOBILE_SHEET_BUTTON_CLASS,
                              "h-auto min-h-0 flex-1 px-1.5 py-2 text-center whitespace-normal leading-tight",
                              selected && "text-white"
                            )}
                            style={
                              selected
                                ? MOBILE_SHEET_PRIMARY_BUTTON_STYLE
                                : MOBILE_SHEET_GLASS_BUTTON_STYLE
                            }
                          >
                            <span
                              className="block text-[11px] font-medium"
                              style={{ color: selected ? "#fff" : ACTIVE_TEXT_DARK }}
                            >
                              {opt.label}
                            </span>
                          </Button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
              <TxCommentField value={comment} onChange={setComment} autoFocus={false} />
              {!isTransfer && (
                <MobileFieldChoiceButton
                  selected={splitOpened && splitEnabled}
                  title="Разделить транзакцию"
                  description={
                    splitOpened && splitEnabled
                      ? `${splitParts.length} ${
                          splitParts.length === 1
                            ? "часть"
                            : splitParts.length >= 2 && splitParts.length <= 4
                              ? "части"
                              : "частей"
                        }`
                      : "Несколько категорий и сумм"
                  }
                  icon={
                    <img
                      src={categoriesNavIconPath()}
                      alt=""
                      width={20}
                      height={20}
                      className="size-5 object-contain"
                    />
                  }
                  onClick={openSplitStep}
                />
              )}
            </div>
          </div>
        )}

        {flowType === "SIMPLE" && step === STEP_SPLIT && (
          <div className={stepAnimClass}>
          {formError && formErrorStep === STEP_SPLIT && (
            <div
              className="text-base rounded-md border p-2 mb-2"
              style={{
                color: "#FB4C4F",
                backgroundColor: "rgba(251, 76, 79, 0.08)",
                borderColor: "rgba(251, 76, 79, 0.3)",
              }}
            >
              {formError}
            </div>
          )}
          <MobileWizardStepHeader
            title="Как разделить?"
            description="Несколько категорий и сумм в одной операции."
          />
          <div className="grid gap-4">
            {splitParts.length > 0 && (() => {
              const formTotalCents = parseRubToCents(normalizeRubOnBlur(amountStr)) ?? 0;
              const partC = (p: { amountStr: string }) => Math.max(0, parseRubToCents(normalizeRubOnBlur(p.amountStr)) ?? 0);
              const sumPartsCents = splitParts.reduce((s, p) => s + partC(p), 0);
              const ratio = formTotalCents > 0 ? Math.min(sumPartsCents / formTotalCents, 1) : 0;
              const isExactMatch = formTotalCents > 0 && sumPartsCents === formTotalCents;
              const barColor = isExactMatch ? GREEN : RED;
              const partsCurrencyCode = primaryCurrencyCode ?? "RUB";
              const parentCat = resolveCategoryId(cat1, cat2, cat3);
              return (
                <div className="space-y-3">
                  <div className="flex flex-col gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span
                        className="text-[28px] font-bold leading-8 tracking-[-0.4px] tabular-nums"
                        style={{ color: barColor }}
                      >
                        {formatCentsForInput(sumPartsCents)}
                      </span>
                      <CurrencyChip code={partsCurrencyCode} />
                      <span className="text-base font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                        /
                      </span>
                      <span
                        className="text-[28px] font-bold leading-8 tracking-[-0.4px] tabular-nums"
                        style={{ color: ACTIVE_TEXT_DARK }}
                      >
                        {formatCentsForInput(formTotalCents)}
                      </span>
                      <CurrencyChip code={partsCurrencyCode} />
                    </div>
                    <GoalProgressBar
                      progress={ratio}
                      color={barColor}
                      percentPlacement="end"
                      mutedColor={PLACEHOLDER_COLOR_DARK}
                    />
                  </div>
                  <div className="space-y-3">
                    {splitParts.map((part, idx) => (
                      <div key={idx} className="overflow-hidden rounded-[10px]">
                        <div
                          className="flex items-center gap-3 px-6 py-3"
                          style={{
                            backgroundColor:
                              direction === "TRANSFER"
                                ? TX_HEADER_TRANSFER_BG
                                : direction === "INCOME"
                                  ? TX_HEADER_INCOME_BG
                                  : TX_HEADER_EXPENSE_BG,
                          }}
                        >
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
                          {splitParts.length > 1 && (
                            <IconButton
                              type="button"
                              aria-label="Удалить часть"
                              onClick={() => setSplitParts(splitParts.filter((_, i) => i !== idx))}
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
                          )}
                        </div>
                        <div className="grid gap-3 px-6 py-3" style={{ backgroundColor: ACCENT_FILL_LIGHT }}>
                          <TxAmountField
                            autoFocus={false}
                            value={part.amountStr}
                            currencyCode={partsCurrencyCode}
                            aria-label={`Сумма части ${idx + 1}`}
                            onChange={(nextAmount) => {
                              const next = [...splitParts];
                              next[idx] = { ...next[idx], amountStr: nextAmount };
                              if (next.length > 1 && idx < next.length - 1) {
                                const sumOthers = next.slice(0, -1).reduce((s, p) => s + partC(p), 0);
                                const remainder = Math.max(0, formTotalCents - sumOthers);
                                next[next.length - 1] = {
                                  ...next[next.length - 1],
                                  amountStr: formatCentsForInput(remainder),
                                };
                              }
                              setSplitParts(next);
                            }}
                          />
                          <MobileTapScale className="block w-full">
                            <MobileSearchSelectOverlay
                              value={part.categoryId != null ? categoryOptionsForOverlay.find((o) => o.id === part.categoryId) ?? null : null}
                              options={categoryOptionsForOverlay}
                              getOptionLabel={(opt) => opt.label}
                              getOptionKey={(opt) => opt.id}
                              onSelect={(opt) => {
                                const next = [...splitParts];
                                next[idx] = { ...next[idx], categoryId: opt.id };
                                setSplitParts(next);
                              }}
                              onClear={() => {
                                const next = [...splitParts];
                                next[idx] = { ...next[idx], categoryId: null };
                                setSplitParts(next);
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
                              const next = [...splitParts];
                              next[idx] = { ...next[idx], commentStr: nextComment };
                              setSplitParts(next);
                            }}
                          />
                        </div>
                      </div>
                    ))}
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
                          const filledSum = splitParts.reduce((s, p) => s + partC(p), 0);
                          const remainder = Math.max(0, formTotalCents - filledSum);
                          setSplitParts([
                            ...splitParts,
                            {
                              amountStr: formatCentsForInput(remainder),
                              categoryId: parentCat ?? null,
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
              );
            })()}
          </div>
          </div>
        )}

        {flowType === "SIMPLE" && step === STEP_PREVIEW && (
          <div className={stepAnimClass}>
            <MobileWizardStepHeader
              title="Проверьте транзакцию"
              description="Так она появится в списке."
            />
            {formError && formErrorStep === STEP_PREVIEW && (
              <div
                className="text-base rounded-md border p-2 mb-4"
                style={{ color: "#FB4C4F", backgroundColor: "rgba(251, 76, 79, 0.08)", borderColor: "rgba(251, 76, 79, 0.3)" }}
              >
                {formError}
              </div>
            )}
            {(() => {
              const primaryAmountCents = Math.max(0, parseRubToCents(normalizeRubOnBlur(amountStr)) ?? 0);
              const counterpartyAmountCents = isCrossCurrencyTransfer
                ? Math.max(0, parseRubToCents(normalizeRubOnBlur(amountCounterpartyStr)) ?? 0)
                : primaryAmountCents;
              const filledSplitParts =
                splitEnabled && !isTransfer
                  ? splitParts
                      .map((part, index) => ({
                        index,
                        amountCents: Math.max(
                          0,
                          parseRubToCents(normalizeRubOnBlur(part.amountStr)) ?? 0
                        ),
                        categoryId: part.categoryId,
                        commentStr: part.commentStr,
                      }))
                      .filter((part) => part.amountCents > 0)
                  : [];
              const isSplitPreview = filledSplitParts.length >= 2;
              const previewBase = {
                transaction_date: buildTransactionDate(date, time),
                timezone: null as string | null,
                primary_item_id: primaryItemId ?? 0,
                primary_card_item_id: null as number | null,
                counterparty_item_id: isTransfer ? counterpartyItemId : null,
                counterparty_card_item_id: null as number | null,
                counterparty_id: isTransfer ? null : counterpartyId,
                chain_id: null as number | null,
                chain_name: null as string | null,
                amount_counterparty: isTransfer ? counterpartyAmountCents : null,
                primary_quantity_lots: null as number | null,
                counterparty_quantity_lots: null as number | null,
                primary_quantity_units: null as number | null,
                counterparty_quantity_units: null as number | null,
                direction,
                transaction_type: (formTransactionType ?? "ACTUAL") as TransactionOut["transaction_type"],
                status: (formTransactionType === "PLANNED"
                  ? "UNCONFIRMED"
                  : "CONFIRMED") as TransactionOut["status"],
                comment: comment.trim() || null,
                created_at: "",
                deleted_at: null as string | null,
                related_item_id: !isTransfer ? relatedItemId : null,
                asset_link_type: !isTransfer && relatedItemId != null ? effectiveAssetLinkType : null,
              };
              const previewTx: TransactionOut = {
                ...previewBase,
                id: -1,
                amount: primaryAmountCents,
                category_id: isTransfer ? null : previewCategoryId,
                parent_transaction_id: null,
                is_split_parent: isSplitPreview,
              };
              const cardShared = {
                itemName: (id: number | null | undefined) =>
                  id != null ? itemsById.get(id)?.name ?? "" : "",
                categoryLookup,
                getCategoryLines: getCategoryParts,
                itemsById,
                getItemCounterparty,
                apiBase: API_BASE,
                actionsDisabled: true as const,
              };
              if (isSplitPreview) {
                const childrenTxs: TransactionOut[] = filledSplitParts.map((part) => ({
                  ...previewBase,
                  id: -100 - part.index,
                  amount: part.amountCents,
                  category_id: part.categoryId,
                  parent_transaction_id: -1,
                  is_split_parent: false,
                  comment: part.commentStr.trim() || null,
                  related_item_id: null,
                  asset_link_type: null,
                }));
                return (
                  <TransactionMobileSplitGroup
                    parent={previewTx}
                    childrenTxs={childrenTxs}
                    defaultExpanded
                    counterpartyFor={(tx) =>
                      tx.counterparty_id != null
                        ? counterpartiesById.get(tx.counterparty_id) ?? null
                        : null
                    }
                    {...cardShared}
                  />
                );
              }
              return (
                <TransactionMobileCard
                  tx={previewTx}
                  counterparty={previewCounterparty}
                  {...cardShared}
                  onActivate={() => {}}
                />
              );
            })()}
          </div>
        )}
        </div>
      </div>

      {isFieldFlow && progressIds.length > 0 && (
        <footer
          className="shrink-0 px-5 pt-3"
          style={{
            paddingBottom: "calc(12px + env(safe-area-inset-bottom, 0px))",
            backgroundColor: "#000000",
          }}
        >
          <div
            className="mb-3 flex w-full items-center justify-center gap-1.5"
            role="progressbar"
            aria-valuenow={stepIndex + 1}
            aria-valuemin={1}
            aria-valuemax={progressIds.length}
            aria-valuetext={`${progressTitle}, ${stepIndex + 1} из ${progressIds.length}`}
          >
            {progressIds.map((id, i) => {
              const isActive = i === stepIndex;
              return (
                <span
                  key={id}
                  className="shrink-0 rounded-full transition-all duration-300 ease-out"
                  style={{
                    height: 6,
                    width: isActive ? 18 : 6,
                    backgroundColor: isActive ? "#7F5CFF" : "rgba(255,255,255,0.28)",
                  }}
                />
              );
            })}
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="glass"
              className={cn(MOBILE_SHEET_BUTTON_CLASS, "w-[30%] shrink-0 px-3")}
              style={MOBILE_SHEET_GLASS_BUTTON_STYLE}
              disabled={submitting}
              onClick={goBack}
            >
              Назад
            </Button>
            <Button
              type="button"
              variant="authPrimary"
              className={cn(MOBILE_SHEET_BUTTON_CLASS, "min-w-0 flex-1")}
              style={MOBILE_SHEET_PRIMARY_BUTTON_STYLE}
              disabled={submitting}
              onClick={handleNextOrSubmit}
            >
              {nextLabel}
            </Button>
          </div>
        </footer>
      )}
    </div>
  );

  if (!mounted || typeof document === "undefined") return null;
  return createPortal(wizardContent, document.body);
}
