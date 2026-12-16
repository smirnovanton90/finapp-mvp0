"use client";

import { buildCounterpartyDisplayName } from "@/lib/counterparty-utils";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type FormEvent,
} from "react";
import { createPortal } from "react-dom";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { useAccountingStart } from "@/components/accounting-start-context";
import { useDisplayTimezone } from "@/components/timezone-context";
import { TimezoneSelector } from "@/components/timezone-selector";
import {
  DEFAULT_TIMEZONE,
  dateKeyInTimezone,
  formatInstantDateTimeLabel,
  formatTransactionDateLabel,
  formatTransactionTimeLabel,
  nowInTimezone,
  splitWallClock,
  timeInTimezone,
  todayDateKey,
  transactionDateKey,
  timezoneOptions,
  zonedWallTimeToUtc,
} from "@/lib/timezone";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useSidebar } from "@/components/ui/sidebar-context";
import { CONTENT_WIDTH_CLASS } from "@/lib/content-width";
import { cn } from "@/lib/utils";
import {
  cashflowPresetMatchBuckets,
  classifyCashflowBucket,
  getCashflowApiDateRange,
  parseCashflowPresetBucket,
  resolveCashflowPeriodFromParams,
} from "@/lib/cashflow-buckets";
import {
  ACCENT,
  ACCENT_FILL_LIGHT,
  ACCENT_FILL_MEDIUM,
  SIDEBAR_BG,
  SIDEBAR_TEXT_INACTIVE,
  SIDEBAR_TEXT_ACTIVE,
  PLACEHOLDER_COLOR_DARK,
  ACTIVE_TEXT_DARK,
  GREEN,
  GREEN_TRANSACTION,
  RED,
  RED_FILL,
  GREEN_FILL,
  ACCENT2,
  MODAL_BG,
  BACKGROUND_DT,
  TX_HEADER_EXPENSE_BG,
  TX_HEADER_INCOME_BG,
} from "@/lib/colors";
import { PINK_GRADIENT } from "@/lib/gradients";
import {
  AlertCircle,
  ArrowRight,
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  Ban,
  BadgeCheck,
  Banknote,
  Briefcase,
  Building2,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  CheckCircle2,
  CircleDashed,
  Coins,
  FileDown,
  FileText,
  Folder,
  Info,
  GraduationCap,
  HeartPulse,
  Home,
  Landmark,
  Link2,
  MapPinCheck,
  MapPinX,
  MessageSquare,
  MoreVertical,
  Pencil,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  Shield,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Trophy,
  Trash2,
  Truck,
  Undo2,
  Upload,
  User,
  Users,
  Wallet,
  Wifi,
  Zap,
  type LucideIcon,
} from "lucide-react";
import * as XLSX from "xlsx";
import "@/lib/import/pdfjs-polyfill";
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import jsQR from "jsqr";
import type { PdfTextItem, PdfLineItem } from "@/lib/import";
import {
  PDF_AMOUNT_REGEX,
  PDF_DATE_REGEX,
  PDF_DATE_TIME_REGEX,
} from "@/lib/import";

import NextImage from "next/image";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { AuthInput } from "@/components/ui/auth-input";
import { TimeInput } from "@/components/ui/time-input";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { Tooltip } from "@/components/ui/tooltip";
import { AssetItemIcon } from "@/components/asset-item-icon";
import { TransactionMobileCard as TransactionMobileCardView, TransactionMobileCardSkeleton, TransactionMobileSplitGroup } from "@/components/transaction-mobile-card";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { TransactionsMobileHeader } from "@/components/transactions-mobile-header";
import { TransactionsMobileFilterBar } from "@/components/transactions-mobile-filter-bar";
import { TransactionsMobileFiltersForm } from "@/components/transactions-mobile-filters-form";
import { ItemSelector } from "@/components/item-selector";
import { CounterpartySelector } from "@/components/counterparty-selector";
import { CategorySelector } from "@/components/category-selector";
import { CurrencyChip } from "@/components/currency-chip";
import { SegmentedSelector } from "@/components/ui/segmented-selector";
import { FormModal } from "@/components/form-modal";
import {
  clearTxFilters,
  loadTxFilters,
  saveTxFilters,
  txFiltersStorageKey,
  type PersistedTxFilters,
} from "@/lib/tx-filters-persistence";
import { plannedDueBucket, type PlannedDueFilter } from "@/lib/planned-due";
import { Switch } from "@/components/ui/switch";
import { TextField, DateField, FormField, SelectField } from "@/components/ui/form-field";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ConfirmModal } from "@/components/confirm-modal";
import { EmptyState } from "@/components/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { MobileAddTransactionSheet } from "@/components/mobile-add-transaction-sheet";
import { MobileAddTransactionWizard } from "@/components/mobile-add-transaction-wizard";
import { CreateCategoryModal } from "@/components/create-category-modal";
import { CreateCounterpartyModal } from "@/components/create-counterparty-modal";
import {
  createTransaction,
  createDebtsTransaction,
  createTheyPaidForMeTransaction,
  deleteTransaction,
  restoreTransaction,
  fetchBanks,
  fetchCategories,
  fetchCounterparties,
  fetchItems,
  fetchItemTransactionCounts,
  fetchCounterpartyTransactionCounts,
  fetchFxRatesBatch,
  fetchTransaction,
  type FetchTransactionsPageParams,
  type TransactionFilterFacetsOut,
  fetchTransactionsPage,
  fetchTransactionCounts,
  fetchTransactionFilterFacets,
  fetchPlans,
  fetchBalanceCheckpointsForItems,
  recognizeReceipt,
  splitTransaction,
  unsplitTransaction,
  BankOut,
  BalanceCheckpointWithItemOut,
  checkpointSourceLabel,
  CounterpartyOut,
  FxRateOut,
  ItemOut,
  TransactionCreate,
  TransactionDebtsCreate,
  DebtDirection,
  PlanOut,
  TransactionOut,
  updateTransaction,
  updateTransactionStatus,
  skipPlannedTransaction,
  API_BASE,
  AssetLinkType,
  TransactionSplitCreate,
  TransactionSplitPartCreate,
  TransactionCountsByDirectionOut,
} from "@/lib/api";
import {
  formatRubInput,
  normalizeRubOnBlur,
  parseRubToCents,
  formatCentsForInput,
} from "@/lib/format-rub";
import { getEffectiveItemKind, formatAmount, getItemPrimaryValueCents } from "@/lib/item-utils";
import { minorToRubCents } from "@/lib/amount-rub";
import { getItemTypeLabel } from "@/lib/item-types";
import {
  buildCategoryLookup,
  buildCategoryMaps,
  CategoryNode,
} from "@/lib/categories";
import {
  findCategoryIdByExactNameOrSynonym,
  findExactMatchingCounterpartyId,
} from "@/lib/import-match-helpers";
import {
  CATEGORY_ICON_BY_NAME,
  CATEGORY_ICON_FALLBACK,
} from "@/lib/category-icons";
import {
  commentIconPath,
  copyIconPath,
  counterpartyNoneIconPath,
  deleteIconPath,
  skippedPlannedIconPath,
  transferIconPath,
} from "@/lib/image-paths";
import { resolveApiImageUrl } from "@/lib/api-image-url";
import { getCounterpartyImageUrlCandidates } from "@/lib/counterparty-utils";
import { buildCategoryPaths } from "@/components/category-selector";
import { useOnboarding } from "@/components/onboarding-context";
import { useImagePreloader } from "@/hooks/use-image-preloader";
import { useCounterpartyImage } from "@/hooks/use-counterparty-image";
import { useCategoryImage } from "@/hooks/use-category-icon";
import { CardIcon } from "@/components/card-icon";
import {
  ImportHistoryModalContent,
  type ImportSourceKey,
} from "@/components/import-history-modal-content";
import { ImportAccountsOperationsModal } from "@/components/import-accounts-operations-modal";

type TransactionsViewMode = "actual" | "planning";
type TransactionCard = TransactionOut & { isDeleted?: boolean };

type TransactionFormMode = "STANDARD" | "LOAN_REPAYMENT" | "DEBTS";

type BulkEditBaseline = {
  date: string;
  time: string;
  direction: TransactionOut["direction"];
  primaryItemId: number | null;
  counterpartyItemId: number | null;
  counterpartyId: number | null;
  relatedItemId: number | null;
  assetLinkType: AssetLinkType | null;
  amountStr: string;
  amountCounterpartyStr: string;
  primaryQuantityLots: string;
  counterpartyQuantityLots: string;
  cat1: string;
  cat2: string;
  cat3: string;
  comment: string;
};

type CategoryPathOption = {
  l1: string;
  l2: string;
  l3: string;
  label: string;
  searchKey: string;
};

const PAGE_SIZE = 50;
const EMPTY_NUMBER_ARRAY: number[] = [];
const EMPTY_DIRECTION_ARRAY: TransactionOut["direction"][] = [];

type FilterFacetKey =
  | "items"
  | "related"
  | "transfer"
  | "categories"
  | "plans"
  | "counterparties";

const ALL_FILTER_FACETS: FilterFacetKey[] = [
  "items",
  "related",
  "transfer",
  "categories",
  "plans",
  "counterparties",
];

const FACET_OWN_PARAM_KEYS: Record<FilterFacetKey, string[]> = {
  items: ["item_ids", "card_item_ids"],
  related: ["related_item_ids"],
  transfer: ["transfer_destination_item_ids"],
  categories: ["category_ids"],
  plans: ["plan_ids", "plan_missing"],
  counterparties: ["counterparty_ids", "counterparty_missing"],
};

type FilterFacetMaps = {
  items: Map<number, number>;
  related: Map<number, number>;
  transfer: Map<number, number>;
  categories: Map<number, number>;
  plans: Map<number, number>;
  counterparties: Map<number, number>;
};

const EMPTY_FILTER_FACETS: FilterFacetMaps = {
  items: new Map(),
  related: new Map(),
  transfer: new Map(),
  categories: new Map(),
  plans: new Map(),
  counterparties: new Map(),
};

const FILTER_FACETS_IDLE: Record<FilterFacetKey, boolean> = {
  items: false,
  related: false,
  transfer: false,
  categories: false,
  plans: false,
  counterparties: false,
};

function countMapFromRows(rows: { id: number; count: number }[] | undefined) {
  const map = new Map<number, number>();
  rows?.forEach((row) => {
    if (row.count > 0) map.set(row.id, row.count);
  });
  return map;
}

function facetMapsFromResponse(data: TransactionFilterFacetsOut): FilterFacetMaps {
  return {
    items: countMapFromRows(data.items),
    related: countMapFromRows(data.related_items),
    transfer: countMapFromRows(data.transfer_destinations),
    categories: countMapFromRows(data.categories),
    plans: countMapFromRows(data.plans),
    counterparties: countMapFromRows(data.counterparties),
  };
}

function bumpCount(map: Map<number, number>, id: number | null | undefined) {
  if (id == null) return;
  map.set(id, (map.get(id) ?? 0) + 1);
}

/** Запасной подсчёт, если /transactions/filter-facets недоступен (старый бэкенд на проде). */
function buildClientFilterFacetFallback(
  txs: TransactionOut[],
  itemTxCounts: Map<number, number>
): FilterFacetMaps {
  const items = new Map(itemTxCounts);
  const related = new Map<number, number>();
  const transfer = new Map<number, number>();
  const categories = new Map<number, number>();
  const plans = new Map<number, number>();
  const counterparties = new Map<number, number>();

  txs.forEach((tx) => {
    bumpCount(items, tx.primary_item_id);
    bumpCount(items, tx.counterparty_item_id);
    bumpCount(items, tx.primary_card_item_id);
    bumpCount(items, tx.counterparty_card_item_id);
    bumpCount(related, tx.related_item_id);
    bumpCount(categories, tx.category_id);
    bumpCount(plans, tx.plan_id);
    bumpCount(counterparties, tx.counterparty_id);
    if (tx.direction === "TRANSFER") {
      bumpCount(transfer, tx.counterparty_item_id);
    }
  });

  return { items, related, transfer, categories, plans, counterparties };
}

function filterFacetsHaveData(facets: FilterFacetMaps) {
  return ALL_FILTER_FACETS.some((key) => facets[key].size > 0);
}

function stableTransactionFilterKey(
  params: Omit<FetchTransactionsPageParams, "limit" | "cursor">
) {
  const ids = (values?: number[]) => (values ? [...values].sort((a, b) => a - b) : []);
  const texts = (values?: string[]) => (values ? [...values].sort() : []);
  return JSON.stringify({
    include_deleted: Boolean(params.include_deleted),
    deleted_only: Boolean(params.deleted_only),
    date_from: params.date_from ?? "",
    date_to: params.date_to ?? "",
    status: texts(params.status),
    direction: texts(params.direction),
    transaction_type: texts(params.transaction_type),
    ids: ids(params.ids),
    item_ids: ids(params.item_ids),
    card_item_ids: ids(params.card_item_ids),
    currency_item_ids: ids(params.currency_item_ids),
    category_ids: ids(params.category_ids),
    counterparty_ids: ids(params.counterparty_ids),
    counterparty_missing: Boolean(params.counterparty_missing),
    plan_ids: ids(params.plan_ids),
    plan_missing: Boolean(params.plan_missing),
    comment_query: params.comment_query ?? "",
    search_query: params.search_query ?? "",
    related_item_ids: ids(params.related_item_ids),
    transfer_destination_item_ids: ids(params.transfer_destination_item_ids),
    due_state: params.due_state ?? "",
    due_as_of: params.due_as_of ?? "",
    min_amount: params.min_amount ?? null,
    max_amount: params.max_amount ?? null,
  });
}

/** Разделы, чьи списки зависят от изменившихся фильтров. Свой фильтр раздела список не сужает. */
function facetsToReload(prevKey: string | null, nextKey: string): FilterFacetKey[] {
  if (!prevKey) return ALL_FILTER_FACETS;
  const prev = JSON.parse(prevKey) as Record<string, unknown>;
  const next = JSON.parse(nextKey) as Record<string, unknown>;
  const changedKeys = Object.keys(next).filter(
    (key) => JSON.stringify(prev[key]) !== JSON.stringify(next[key])
  );
  if (changedKeys.length === 0) return [];
  return ALL_FILTER_FACETS.filter((facet) => {
    const own = new Set(FACET_OWN_PARAM_KEYS[facet]);
    return changedKeys.some((key) => !own.has(key));
  });
}
const MOEX_TYPE_CODES = new Set([
  "securities",
  "bonds",
  "etf",
  "bpif",
  "pif",
  "precious_metals",
]);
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

function buildCounterpartyName(counterparty: CounterpartyOut) {
  return buildCounterpartyDisplayName(counterparty);
}

function normalizeCounterpartySearch(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("ru");
}


function formatRub(valueInCents: number) {
  return new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(valueInCents / 100);
}

function formatRate(value: number) {
  return new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function getDateKey(value: string, txTimezone?: string | null) {
  return transactionDateKey(value, txTimezone);
}

function formatDate(value: string, txTimezone?: string | null) {
  const labeled = formatTransactionDateLabel(value, txTimezone);
  if (labeled && labeled !== value) return labeled;
  const dateKey = getDateKey(value, txTimezone);
  const parts = dateKey ? dateKey.split("-") : [];
  if (parts.length === 3) {
    const [year, month, day] = parts;
    if (year && month && day) {
      const dd = day.padStart(2, "0");
      const mm = month.padStart(2, "0");
      const yy = year.slice(-2);
      return `${dd}.${mm}.${yy}`;
    }
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  });
}

function formatTime(value: string, txTimezone?: string | null) {
  return formatTransactionTimeLabel(value, txTimezone);
}

function composeTransactionDate(dateValue: string, timeValue: string) {
  if (!dateValue) return dateValue;
  if (!timeValue) return dateValue;
  const [hours = "00", minutes = "00"] = timeValue.split(":");
  return `${dateValue}T${hours.padStart(2, "0")}:${minutes.padStart(2, "0")}:00`;
}

/** Собирает transaction_date: YYYY-MM-DDTHH:mm:00 (время не указано → 00:00:00). */
function buildTransactionDate(dateKey: string, timeHHmm: string): string {
  const t = /^\d{1,2}:\d{2}$/.test(timeHHmm) ? timeHHmm : "00:00";
  return `${dateKey}T${t}:00`;
}

/**
 * Ключ сортировки по абсолютному моменту. Новее — больше, чтобы localeCompare по убыванию
 * ставил их выше. Цифры транзакции читаются в её поясе, а не как местные часы браузера.
 */
function absoluteSortKey(value: string | null | undefined, txTimezone?: string | null): string {
  if (!value) return "";
  const raw = value.trim();
  const instant = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(raw)
    ? new Date(raw)
    : zonedWallTimeToUtc(raw, txTimezone);
  return Number.isNaN(instant.getTime()) ? "" : instant.toISOString();
}

/** Для разделителей между днями: текущий год — "8 марта", иначе "10 октября 2027". */
function formatDateSectionHeader(dateKey: string): string {
  if (!dateKey) return "";
  const date = new Date(dateKey + "T12:00:00");
  if (Number.isNaN(date.getTime())) return dateKey;
  const currentYear = Number(todayDateKey().slice(0, 4));
  const year = date.getFullYear();
  if (year === currentYear) {
    return date.toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
  }
  const withYear = date.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return withYear.replace(/\s*г\.?\s*$/i, "");
}

const IMPORT_HEADERS = [
  "Дата операции",
  "Дата платежа",
  "Номер карты",
  "Статус",
  "Сумма операции",
  "Валюта операции",
  "Сумма платежа",
  "Валюта платежа",
  "Кэшбэк",
  "Категория",
  "MCC",
  "Описание",
  "Бонусы (включая кэшбэк)",
  "Округление на инвесткопилку",
  "Сумма операции с округлением",
];

const MCC_CATEGORY_BY_CODE: Record<string, string> = {
  "4111": "Транспорт",
  "4121": "Транспорт",
  "4131": "Транспорт",
  "4511": "Транспорт",
  "4784": "Путешествия",
  "4789": "Транспорт",
  "4812": "Интернет и связь",
  "4814": "Интернет и связь",
  "4821": "Интернет и связь",
  "4829": "Интернет и связь",
  "4899": "Интернет и связь",
  "4900": "Хозяйственные расходы",
  "5411": "Питание",
  "5422": "Питание",
  "5441": "Питание",
  "5451": "Питание",
  "5462": "Питание",
  "5499": "Питание",
  "5511": "Личный транспорт",
  "5521": "Личный транспорт",
  "5532": "Личный транспорт",
  "5533": "Личный транспорт",
  "5541": "Личный транспорт",
  "5542": "Личный транспорт",
  "5592": "Личный транспорт",
  "5598": "Личный транспорт",
  "5599": "Личный транспорт",
  "5811": "Питание",
  "5812": "Питание",
  "5813": "Питание",
  "5814": "Питание",
  "5912": "Здоровье",
  "5921": "Вредные привычки",
  "5947": "Подарки",
  "5977": "Здоровье",
  "5995": "Домашние животные",
  "6300": "Страхование",
  "7011": "Путешествия",
  "7012": "Путешествия",
  "7032": "Путешествия",
  "7033": "Путешествия",
  "7230": "Уход за собой",
  "7297": "Уход за собой",
  "7298": "Уход за собой",
  "7299": "Уход за собой",
  "7399": "Услуги",
  "7511": "Личный транспорт",
  "7512": "Личный транспорт",
  "7531": "Личный транспорт",
  "7534": "Личный транспорт",
  "7538": "Личный транспорт",
  "7542": "Личный транспорт",
  "7549": "Личный транспорт",
  "7622": "Прочие расходы",
  "7623": "Прочие расходы",
  "7631": "Прочие расходы",
  "7641": "Прочие расходы",
  "7812": "Отдых и развлечения",
  "7832": "Отдых и развлечения",
  "7911": "Отдых и развлечения",
  "7922": "Отдых и развлечения",
  "7929": "Отдых и развлечения",
  "7932": "Отдых и развлечения",
  "7991": "Отдых и развлечения",
  "7993": "Отдых и развлечения",
  "7994": "Отдых и развлечения",
  "7996": "Отдых и развлечения",
  "7997": "Отдых и развлечения",
  "7999": "Отдых и развлечения",
  "8011": "Здоровье",
  "8021": "Здоровье",
  "8031": "Здоровье",
  "8041": "Здоровье",
  "8042": "Здоровье",
  "8043": "Здоровье",
  "8049": "Здоровье",
  "8050": "Здоровье",
  "8062": "Здоровье",
  "8071": "Здоровье",
  "8099": "Здоровье",
  "5611": "Одежда и обувь",
  "5621": "Одежда и обувь",
  "5631": "Одежда и обувь",
  "5641": "Одежда и обувь",
  "5651": "Одежда и обувь",
  "5661": "Одежда и обувь",
  "5691": "Одежда и обувь",
  "5699": "Одежда и обувь",
  "5732": "Прочие расходы",
  "5734": "Прочие расходы",
};

const MCC_CATEGORY_RANGES: Array<{ from: number; to: number; category: string }> =
  [
    { from: 3000, to: 3299, category: "Путешествия" },
    { from: 3300, to: 3499, category: "Путешествия" },
    { from: 3500, to: 3999, category: "Путешествия" },
  ];

function normalizeHeader(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("ru");
}

function normalizeCategory(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("ru");
}

function resolveCategoryFromMcc(value: unknown) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const code = raw.replace(/\D/g, "");
  if (!code) return null;
  const directMatch = MCC_CATEGORY_BY_CODE[code];
  if (directMatch) return directMatch;
  const numericCode = Number(code);
  if (!Number.isFinite(numericCode)) return null;
  const rangeMatch = MCC_CATEGORY_RANGES.find(
    (range) => numericCode >= range.from && numericCode <= range.to
  );
  return rangeMatch ? rangeMatch.category : null;
}

const CATEGORY_PLACEHOLDER = "-";
const CATEGORY_PATH_SEPARATOR = " / ";

function formatCategoryPath(l1: string, l2: string, l3: string) {
  const parts = [l1, l2, l3]
    .map((value) => value?.trim())
    .filter((value) => value && value !== CATEGORY_PLACEHOLDER);
  return parts.join(CATEGORY_PATH_SEPARATOR);
}

function makeCategoryPathKey(l1?: string, l2?: string, l3?: string) {
  return [l1, l2, l3].map((value) => value?.trim() ?? "").join("||");
}

function parseDateFromString(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const isoMatch =
    /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(
      trimmed
    );
  if (isoMatch) {
    const [, y, m, d, hh = "0", mm = "0", ss = "0"] = isoMatch;
    return new Date(
      Number(y),
      Number(m) - 1,
      Number(d),
      Number(hh),
      Number(mm),
      Number(ss)
    );
  }

  const ruMatch =
    /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})(?:[,\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(
      trimmed
    );
  if (ruMatch) {
    const [, d, m, y, hh = "0", mm = "0", ss = "0"] = ruMatch;
    const year = y.length === 2 ? Number(`20${y}`) : Number(y);
    return new Date(
      year,
      Number(m) - 1,
      Number(d),
      Number(hh),
      Number(mm),
      Number(ss)
    );
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) return parsed;

  return null;
}

function parseExcelDate(value: unknown) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value;
  }
  if (typeof value === "number") {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (!parsed) return null;
    return new Date(
      parsed.y,
      parsed.m - 1,
      parsed.d,
      parsed.H,
      parsed.M,
      parsed.S
    );
  }
  if (typeof value === "string") {
    return parseDateFromString(value);
  }
  return null;
}

function normalizePdfText(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function buildPdfLines(items: PdfTextItem[]) {
  const lines: Array<{ y: number; items: PdfLineItem[] }> = [];
  const tolerance = 2;

  items.forEach((item) => {
    const text = item.str?.trim();
    if (!text) return;
    const x = item.transform[4];
    const y = item.transform[5];
    let line = lines.find((candidate) => Math.abs(candidate.y - y) <= tolerance);
    if (!line) {
      line = { y, items: [] };
      lines.push(line);
    }
    line.items.push({ text: item.str, x, y });
  });

  lines.forEach((line) => line.items.sort((a, b) => a.x - b.x));
  lines.sort((a, b) => b.y - a.y);
  return lines;
}

function extractPdfAmountCandidates(items: PdfLineItem[], pageWidth: number) {
  const rightStart = pageWidth * 0.68;
  const candidates: Array<{ text: string; x: number }> = [];

  items.forEach((item) => {
    if (item.x < rightStart) return;
    const matches = item.text.match(PDF_AMOUNT_REGEX);
    if (!matches) return;
    matches.forEach((match) => {
      candidates.push({ text: match, x: item.x });
    });
  });

  return candidates.sort((a, b) => a.x - b.x);
}

function pickPdfAmountText(candidates: Array<{ text: string; x: number }>) {
  if (candidates.length === 0) return "";
  if (candidates.length >= 2) return candidates[candidates.length - 2].text;
  return candidates[candidates.length - 1].text;
}

function extractPdfCategory(items: PdfLineItem[], pageWidth: number) {
  const middleStart = pageWidth * 0.28;
  const middleEnd = pageWidth * 0.68;
  const text = items
    .filter((item) => item.x >= middleStart && item.x < middleEnd)
    .map((item) => item.text)
    .join(" ");
  return normalizePdfText(text);
}

function parsePdfAmount(value: string) {
  const normalized = value
    .replace(/[ \u00A0]/g, "")
    .replace(",", ".")
    .replace(/\u2212/g, "-");
  if (!normalized) return null;
  const numberValue = Number(normalized.replace(/[+-]/g, ""));
  if (!Number.isFinite(numberValue)) return null;
  return {
    amountCents: Math.round(Math.abs(numberValue) * 100),
    isIncome: normalized.startsWith("+"),
  };
}

function extractPdfRightAmountText(items: PdfLineItem[], pageWidth: number) {
  const rightStart = pageWidth * 0.72;
  const candidates: Array<{ text: string; x: number }> = [];

  items.forEach((item) => {
    if (item.x < rightStart) return;
    const matches = item.text.match(PDF_AMOUNT_REGEX);
    if (!matches) return;
    matches.forEach((match) => {
      candidates.push({ text: match, x: item.x });
    });
  });

  if (candidates.length === 0) return "";
  candidates.sort((a, b) => a.x - b.x);
  return candidates[candidates.length - 1].text;
}

type ParsedPdfRow = {
  dateTime: string;
  category: string;
  descriptionLines: string[];
  amountText: string;
};

async function parsePdfStatementRows(file: File): Promise<ParsedPdfRow[]> {
  const buffer = await file.arrayBuffer();
  const pdf = await getDocument({ data: buffer }).promise;
  const rows: ParsedPdfRow[] = [];

  for (let pageIndex = 1; pageIndex <= pdf.numPages; pageIndex += 1) {
    const page = await pdf.getPage(pageIndex);
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();
    const rawItems = textContent.items as unknown[];
    const items = rawItems.filter((item): item is PdfTextItem => {
      if (!item || typeof item !== "object") return false;
      const candidate = item as PdfTextItem;
      return typeof candidate.str === "string" && Array.isArray(candidate.transform);
    });
    const lines = buildPdfLines(items);

    let inOperations = false;
    let currentRow: ParsedPdfRow | null = null;

    const stopPhrases = [
      "продолжение на следующей странице",
      "дата формирования документа",
      "для проверки подлинности документа",
      "qr-код",
      "документ подписан электронной подписью",
      "сведения о сертификате",
      "генеральная лицензия",
      "проверка квалифицированной электронной подписи",
      "действителен до",
    ];

    lines.forEach((line) => {
      const lineText = normalizePdfText(
        line.items.map((item) => item.text).join(" ")
      );
      if (!lineText) return;
      const lineTextLower = lineText.toLowerCase();

      const isHeaderLine =
        lineTextLower.includes("дата операции") ||
        lineTextLower.includes("категория");
      if (
        lineTextLower.includes("расшифровка операций") ||
        isHeaderLine
      ) {
        inOperations = true;
        return;
      }
      if (!inOperations) return;

      if (stopPhrases.some((phrase) => lineTextLower.includes(phrase))) {
        if (currentRow) rows.push(currentRow);
        currentRow = null;
        inOperations = false;
        return;
      }
      if (lineTextLower.startsWith("выписка по платежному счету")) return;
      if (lineTextLower.startsWith("страница")) return;
      if (
        lineTextLower.includes("дата обработки") ||
        lineTextLower.includes("код авторизации") ||
        lineTextLower.includes("сумма в валюте") ||
        lineTextLower.includes("остаток средств")
      ) {
        return;
      }

      const dateTimeMatch = lineText.match(PDF_DATE_TIME_REGEX);
      if (dateTimeMatch) {
        if (currentRow) rows.push(currentRow);
        const amountCandidates = extractPdfAmountCandidates(
          line.items,
          viewport.width
        );
        const rightStart = viewport.width * 0.68;
        const hasPlusSign = line.items.some(
          (item) => item.x >= rightStart && item.text.trim() === "+"
        );
        const hasMinusSign = line.items.some(
          (item) => item.x >= rightStart && item.text.trim() === "-"
        );
        let amountText = pickPdfAmountText(amountCandidates);
        if (
          amountText &&
          !amountText.startsWith("+") &&
          !amountText.startsWith("-")
        ) {
          if (hasPlusSign) {
            amountText = `+${amountText}`;
          } else if (hasMinusSign) {
            amountText = `-${amountText}`;
          }
        }
        const category = extractPdfCategory(line.items, viewport.width);
        currentRow = {
          dateTime: dateTimeMatch[0],
          category,
          descriptionLines: [],
          amountText,
        };
        return;
      }

      if (!currentRow) return;
      if (PDF_DATE_REGEX.test(lineText)) return;

      currentRow.descriptionLines.push(lineText);
    });

    if (currentRow) rows.push(currentRow);
  }

  return rows;
}

async function parseAlfaStatementRows(file: File): Promise<ParsedPdfRow[]> {
  const buffer = await file.arrayBuffer();
  const pdf = await getDocument({ data: buffer }).promise;
  const rows: ParsedPdfRow[] = [];

  for (let pageIndex = 1; pageIndex <= pdf.numPages; pageIndex += 1) {
    const page = await pdf.getPage(pageIndex);
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();
    const rawItems = textContent.items as unknown[];
    const items = rawItems.filter((item): item is PdfTextItem => {
      if (!item || typeof item !== "object") return false;
      const candidate = item as PdfTextItem;
      return typeof candidate.str === "string" && Array.isArray(candidate.transform);
    });
    const lines = buildPdfLines(items);

    const dateMaxX = viewport.width * 0.22;
    const codeMaxX = viewport.width * 0.38;
    const amountMinX = viewport.width * 0.72;

    let inOperations = false;
    let currentRow: ParsedPdfRow | null = null;

    const stopPhrases = [
      "альфа-банк",
      "alfabank.ru",
      "подпись сотрудника",
      "уполномоченное лицо",
      "телефон",
      "e-mail",
    ];

    lines.forEach((line) => {
      const lineText = normalizePdfText(
        line.items.map((item) => item.text).join(" ")
      );
      if (!lineText) return;
      const lineTextLower = lineText.toLowerCase();

      const isHeaderLine =
        lineTextLower.includes("дата проводки") ||
        lineTextLower.includes("код операции") ||
        lineTextLower.includes("описание");
      if (lineTextLower.includes("операции по счету") || isHeaderLine) {
        inOperations = true;
        return;
      }
      if (!inOperations) {
        const amountMatches = lineText.match(PDF_AMOUNT_REGEX);
        const hasDate = /^\d{2}\.\d{2}\.\d{4}\b/.test(lineText);
        if (!hasDate || !amountMatches) return;
        inOperations = true;
      }

      if (lineTextLower.startsWith("страница")) return;
      if (lineTextLower.startsWith("hold")) {
        if (currentRow) rows.push(currentRow);
        currentRow = null;
        inOperations = false;
        return;
      }

      if (stopPhrases.some((phrase) => lineTextLower.includes(phrase))) {
        if (currentRow) rows.push(currentRow);
        currentRow = null;
        inOperations = false;
        return;
      }

      const dateText = normalizePdfText(
        line.items
          .filter((item) => item.x <= dateMaxX)
          .map((item) => item.text)
          .join(" ")
      );
      const dateMatch =
        dateText.match(PDF_DATE_REGEX) ||
        lineText.match(/^(\d{2}\.\d{2}\.\d{4})\b/);

      if (dateMatch) {
        if (currentRow) rows.push(currentRow);

        let codeText = normalizePdfText(
          line.items
            .filter((item) => item.x > dateMaxX && item.x <= codeMaxX)
            .map((item) => item.text)
            .join(" ")
        );
        let descriptionText = normalizePdfText(
          line.items
            .filter((item) => item.x > codeMaxX && item.x < amountMinX)
            .map((item) => item.text)
            .join(" ")
        );
        let amountText = extractPdfRightAmountText(
          line.items,
          viewport.width
        );
        if (!amountText) {
          const amountMatches = lineText.match(PDF_AMOUNT_REGEX);
          if (amountMatches && amountMatches.length > 0) {
            amountText = amountMatches[amountMatches.length - 1];
          }
        }

        if (!codeText || !descriptionText) {
          const lineDate = dateMatch[0];
          const lineWithoutDate = lineText.replace(lineDate, "").trim();
          const parts = lineWithoutDate.split(" ");
          const codeCandidate = parts[0] ?? "";
          if (!codeText) codeText = codeCandidate;
          if (!descriptionText) {
            const rawDescription = lineWithoutDate
              .slice(codeCandidate.length)
              .trim();
            descriptionText = rawDescription
              .replace(
                /\s*[+\-\u2212]?\d{1,3}(?:[ \u00A0]\d{3})*(?:,\d{2})\s*RUR\s*$/i,
                ""
              )
              .trim();
          }
        }

        const normalizedCode = codeText.replace(/\s+/g, "").toUpperCase();
        if (
          normalizedCode.startsWith("WCRG") ||
          lineText.toUpperCase().includes("WCRG")
        ) {
          currentRow = null;
          return;
        }

        if (amountText) {
          const normalizedAmount = amountText.replace(/\u2212/g, "-");
          const hasNegativeSign =
            normalizedAmount.startsWith("-") ||
            line.items.some((item) => {
              if (item.x < amountMinX) return false;
              const marker = item.text.trim();
              return marker === "-" || marker === "−";
            }) ||
            /[-\u2212]\s*\d/.test(lineText);
          if (!/^[+-]/.test(normalizedAmount)) {
            amountText = hasNegativeSign
              ? `-${normalizedAmount}`
              : `+${normalizedAmount}`;
          } else if (hasNegativeSign && !normalizedAmount.startsWith("-")) {
            amountText = `-${normalizedAmount.replace(/^[+-]/, "")}`;
          } else {
            amountText = normalizedAmount;
          }
        }

        currentRow = {
          dateTime: dateMatch[0],
          category: "",
          descriptionLines: [],
          amountText,
        };
        if (descriptionText) {
          currentRow.descriptionLines.push(descriptionText);
        }
        return;
      }

      if (!currentRow) return;
      const descriptionText = normalizePdfText(
        line.items
          .filter((item) => item.x > codeMaxX && item.x < amountMinX)
          .map((item) => item.text)
          .join(" ")
      );
      if (descriptionText) {
        currentRow.descriptionLines.push(descriptionText);
      }
    });

    if (currentRow) rows.push(currentRow);
  }

  return rows;
}

function formatDateForApi(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDateTimeForApi(date: Date) {
  const dateKey = formatDateForApi(date);
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = date.getSeconds();
  if (hours === 0 && minutes === 0 && seconds === 0) return dateKey;
  const hh = String(hours).padStart(2, "0");
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return `${dateKey}T${hh}:${mm}:${ss}`;
}

function parseAmountCell(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string") {
    const cleaned = value
      .trim()
      .replace(/\s/g, "")
      .replace(",", ".")
      .replace(/[^\d.-]/g, "");
    if (!cleaned) return null;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

function levenshteinDistance(a: string, b: string) {
  if (a === b) return 0;
  const aLen = a.length;
  const bLen = b.length;
  if (aLen === 0) return bLen;
  if (bLen === 0) return aLen;

  const dp = Array.from({ length: aLen + 1 }, () => new Array(bLen + 1).fill(0));
  for (let i = 0; i <= aLen; i += 1) dp[i][0] = i;
  for (let j = 0; j <= bLen; j += 1) dp[0][j] = j;

  for (let i = 1; i <= aLen; i += 1) {
    for (let j = 1; j <= bLen; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }

  return dp[aLen][bLen];
}

function findClosestCategory(input: string, options: string[]) {
  const normalizedInput = normalizeCategory(input);
  if (!normalizedInput || options.length === 0) return null;

  let best: string | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  options.forEach((option) => {
    const normalizedOption = normalizeCategory(option);
    if (!normalizedOption) return;
    let score = 0;
    if (
      normalizedInput === normalizedOption ||
      normalizedInput.includes(normalizedOption) ||
      normalizedOption.includes(normalizedInput)
    ) {
      score = Math.abs(normalizedInput.length - normalizedOption.length);
    } else {
      score = levenshteinDistance(normalizedInput, normalizedOption);
    }
    if (score < bestScore) {
      bestScore = score;
      best = option;
    }
  });

  return best;
}

function parseAmountFilter(value: string) {
  const cleaned = value.trim().replace(/\s/g, "").replace(",", ".");
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  return Math.round(num * 100);
}

function parseLots(input: string): number {
  const trimmed = input.trim();
  if (!trimmed) return NaN;
  const cleaned = trimmed.replace(/\s/g, "");
  const value = Number(cleaned);
  if (!Number.isFinite(value) || !Number.isInteger(value)) return NaN;
  return value;
}

function parseQuantityUnits(input: string): number {
  const trimmed = input.trim().replace(/,/, ".");
  if (!trimmed) return NaN;
  const cleaned = trimmed.replace(/\s/g, "");
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : NaN;
}

type ParsedReceiptData = {
  date: string;
  amount: number;
  fn: string;
  fp: string;
  i: string;
};

async function decodeQRCode(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Не удалось создать контекст canvas"));
          return;
        }
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height);
        if (code) {
          resolve(code.data);
        } else {
          reject(new Error("Не удалось декодировать QR-код. Убедитесь, что изображение содержит QR-код."));
        }
      } catch (error: any) {
        reject(new Error(error?.message || "Не удалось декодировать QR-код. Убедитесь, что изображение содержит QR-код."));
      }
    };
    img.onerror = () => {
      reject(new Error("Ошибка при загрузке изображения"));
    };
    const reader = new FileReader();
    reader.onload = (e) => {
      img.src = e.target?.result as string;
    };
    reader.onerror = () => {
      reject(new Error("Ошибка при чтении файла"));
    };
    reader.readAsDataURL(file);
  });
}

function parseReceiptQR(qrData: string): ParsedReceiptData | null {
  // Формат ФНС: t=YYYYMMDDTHHMM&s=SUM&fn=FN&i=INVOICE&fp=FP&n=N
  const params = new URLSearchParams(qrData);
  const t = params.get("t");
  const s = params.get("s");
  const fn = params.get("fn");
  const fp = params.get("fp");
  const i = params.get("i");

  if (!t || !s) return null;

  // Парсинг даты: YYYYMMDDTHHMM -> YYYY-MM-DD
  const year = t.slice(0, 4);
  const month = t.slice(4, 6);
  const day = t.slice(6, 8);
  const date = `${year}-${month}-${day}`;

  // Парсинг суммы
  const amount = parseFloat(s);
  if (isNaN(amount) || amount <= 0) return null;

  return {
    date,
    amount: Math.round(amount * 100), // конвертируем в копейки
    fn: fn || "",
    fp: fp || "",
    i: i || "",
  };
}

/** Строка таблицы транзакции для мобильной верстки: карточка — 1) сумма+категория (заливка как на десктопе), 2) актив и контрагент (для перевода: откуда/куда), 3) комментарий. */
/** Компактная mobile-карточка: категория → контрагент → счёт. */
function TransactionMobileCard({
  tx,
  counterparty,
  itemName,
  categoryLookup,
  getCategoryLines,
  itemsById,
  getItemCounterparty,
  apiBase,
  onConfirm,
  isConfirming,
  getRubEquivalentCents,
  onCreateFrom,
  onEdit,
  onDelete,
  onRestore,
  onUnsplit,
  onAddChild,
  actionsDisabled,
}: {
  tx: TransactionCard;
  counterparty: CounterpartyOut | null;
  itemName: (id: number | null | undefined) => string;
  categoryLookup: ReturnType<typeof buildCategoryLookup>;
  getCategoryLines: (categoryId: number | null) => [string, string, string];
  itemsById: Map<number, ItemOut>;
  getItemCounterparty: (itemId: number | null | undefined) => CounterpartyOut | null;
  apiBase: string;
  onConfirm?: (tx: TransactionCard) => void;
  isConfirming?: boolean;
  getRubEquivalentCents?: (tx: TransactionCard, currencyCode: string) => number | null;
  onCreateFrom?: (tx: TransactionCard, trigger?: HTMLElement | null) => void;
  onEdit?: (tx: TransactionCard, trigger?: HTMLElement | null) => void;
  onDelete?: (id: number) => void;
  onRestore?: (id: number) => void;
  onUnsplit?: (tx: TransactionCard) => void;
  onAddChild?: (tx: TransactionCard, trigger?: HTMLElement | null) => void;
  actionsDisabled?: boolean;
}) {
  return (
    <TransactionMobileCardView
      tx={tx}
      counterparty={counterparty}
      itemName={itemName}
      categoryLookup={categoryLookup}
      getCategoryLines={getCategoryLines}
      itemsById={itemsById}
      getItemCounterparty={getItemCounterparty}
      apiBase={apiBase}
      onConfirm={onConfirm}
      isConfirming={isConfirming}
      getRubEquivalentCents={getRubEquivalentCents}
      onCreateFrom={onCreateFrom}
      onEdit={onEdit}
      onDelete={onDelete}
      onRestore={onRestore}
      onUnsplit={onUnsplit}
      onAddChild={onAddChild}
      actionsDisabled={actionsDisabled}
      dateContext="list"
    />
  );
}

function TransactionMobileTableRow({
  tx,
  counterparty,
  itemName,
  categoryLookup,
  getCategoryLines,
  resolveCategoryIcon,
  itemsById,
  getItemCounterparty,
  getCounterpartyForItemId,
  apiBase,
  onEdit,
}: {
  tx: TransactionCard;
  counterparty: CounterpartyOut | null;
  itemName: (id: number | null | undefined) => string;
  categoryLookup: ReturnType<typeof buildCategoryLookup>;
  getCategoryLines: (categoryId: number | null) => [string, string, string];
  resolveCategoryIcon: (categoryId: number | null) => ComponentType<{ className?: string; strokeWidth?: number; style?: CSSProperties }>;
  itemsById: Map<number, ItemOut>;
  getItemCounterparty: (itemId: number | null | undefined) => CounterpartyOut | null;
  getCounterpartyForItemId: (itemId: number | null | undefined) => CounterpartyOut | null;
  apiBase: string;
  onEdit: (tx: TransactionCard, trigger?: HTMLElement | null) => void;
}) {
  const primaryDisplayId = tx.primary_card_item_id ?? tx.primary_item_id;
  const counterpartyDisplayId = tx.counterparty_card_item_id ?? tx.counterparty_item_id;
  const primaryItem = primaryDisplayId != null ? itemsById.get(primaryDisplayId) ?? null : null;
  const counterpartyItem = counterpartyDisplayId != null ? itemsById.get(counterpartyDisplayId) ?? null : null;
  const primaryCounterparty = getItemCounterparty(primaryDisplayId);
  const counterpartyItemCounterparty = getItemCounterparty(counterpartyDisplayId);
  const [l1, l2, l3] = getCategoryLines(tx.category_id);
  const t0 = l1?.trim();
  const t1 = l2?.trim();
  const t2 = l3?.trim();
  const visible = [
    t0 && t0 !== "-" ? t0 : null,
    t1 && t1 !== "-" ? t1 : null,
    t2 && t2 !== "-" ? t2 : null,
  ];
  const lastIndex = visible[2] ? 2 : visible[1] ? 1 : visible[0] ? 0 : -1;
  const displayCategoryLabel = lastIndex >= 0 ? visible[lastIndex]! : (tx.direction === "TRANSFER" ? "Перевод" : "—");
  const currencyCode = primaryItem?.currency_code ?? "RUB";
  const counterpartyCurrencyCode = counterpartyItem?.currency_code ?? currencyCode;
  const isIncome = tx.direction === "INCOME";
  const isExpense = tx.direction === "EXPENSE";
  const isTransfer = tx.direction === "TRANSFER";
  const textColor = tx.isDeleted ? PLACEHOLDER_COLOR_DARK : ACTIVE_TEXT_DARK;
  const counterpartyName = counterparty ? buildCounterpartyName(counterparty) : null;
  const accountName = itemName(primaryDisplayId) || "—";
  const accountToName = itemName(counterpartyDisplayId) || "—";
  const commentText = tx.comment?.trim() || null;
  const primaryAmountCents = tx.amount;
  const counterpartyAmountCents = tx.amount_counterparty ?? tx.amount;
  const [transferIconFormat, setTransferIconFormat] = useState<"png" | null>("png");
  const transferIcon3dPath = transferIconPath(transferIconFormat);
  const {
    currentSrc: counterpartyLogoUrl,
    onError: counterpartyLogoOnError,
    showFallbackIcon: counterpartyShowFallbackIcon,
  } = useCounterpartyImage(counterparty ?? null, apiBase);
  const CounterpartyFallbackIcon = counterparty?.entity_type === "PERSON" ? User : Building2;
  const {
    imageSrc: categoryImageSrc,
    onError: categoryImageOnError,
    showFallbackIcon: categoryShowFallbackIcon,
    CategoryIcon: CategoryIconFallback,
    setCategoryIconFormat,
  } = useCategoryImage(tx.category_id, categoryLookup, apiBase);
  // Как на десктопе: подсветка (полоска 10px + тень), фон MODAL_BG; удалённые — полоска PLACEHOLDER_COLOR_DARK, фон BACKGROUND_DT
  const row1HighlightColor = tx.isDeleted ? PLACEHOLDER_COLOR_DARK : isIncome ? GREEN_TRANSACTION : isExpense ? RED : ACCENT2;
  const row1Bg = tx.isDeleted ? BACKGROUND_DT : MODAL_BG;
  const amountColor = tx.isDeleted ? textColor : isTransfer ? RED : isIncome ? GREEN : RED;
  const rightAmountColor = tx.isDeleted ? textColor : isTransfer ? GREEN : textColor;

  return (
    <TableRow
      className="border-b border-border bg-transparent hover:bg-transparent cursor-pointer"
      onClick={() => onEdit(tx)}
    >
      <TableCell colSpan={2} className="py-2 px-0 align-top">
        <div className="flex flex-col gap-0 rounded-none overflow-hidden min-w-0 w-full">
          {/* Строка 1: подсветка как на десктопе (10px полоска + тень), затем контент на MODAL_BG. Доход/расход: слева иконка категории и категория, справа чип и сумма. Перевод: слева −сумма, по центру иконка, справа +сумма */}
          <div className="flex items-stretch rounded-none min-w-0 w-full">
            {/* Подсветка: полоска 10px + тень */}
            <div
              className="shrink-0"
              style={{
                width: 10,
                backgroundColor: row1HighlightColor,
                boxShadow:
                  !tx.isDeleted
                    ? `0 0 250px 50px ${row1HighlightColor}`
                    : "none",
              }}
            />
            <div
              className="flex items-center justify-between gap-2 flex-1 min-w-0 rounded-none"
              style={{
                padding: "10px 12px",
                backgroundColor: row1Bg,
              }}
            >
              {isTransfer ? (
                <>
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="tabular-nums truncate" style={{ fontSize: 20, fontWeight: 600, color: amountColor }}>
                      −{formatAmount(primaryAmountCents)}
                    </span>
                    <CurrencyChip code={currencyCode} tone="expense" />
                  </div>
                  <div className="shrink-0" style={{ width: 28, height: 28 }}>
                    <CardIcon
                      src={transferIcon3dPath}
                      alt=""
                      size={28}
                      shadow
                      fallbackIcon={ArrowRight}
                      fallbackIconColor={tx.isDeleted ? PLACEHOLDER_COLOR_DARK : ACCENT2}
                      onError={() => setTransferIconFormat(null)}
                    />
                  </div>
                  <div className="flex items-center gap-2 min-w-0 justify-end">
                    <span className="tabular-nums truncate" style={{ fontSize: 20, fontWeight: 600, color: rightAmountColor }}>
                      +{formatAmount(counterpartyAmountCents)}
                    </span>
                    <CurrencyChip code={counterpartyCurrencyCode} tone="income" />
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2 min-w-0 shrink-0">
                    <div className="shrink-0" style={{ width: 28, height: 28 }}>
                      {categoryImageSrc && !categoryShowFallbackIcon ? (
                        <CardIcon
                          src={categoryImageSrc}
                          alt=""
                          size={28}
                          shadow
                          fallbackIcon={CategoryIconFallback}
                          fallbackIconColor={tx.isDeleted ? PLACEHOLDER_COLOR_DARK : ACCENT2}
                          onError={() => {
                            categoryImageOnError();
                            setCategoryIconFormat(null);
                          }}
                        />
                      ) : (
                        <div className="flex items-center justify-center w-full h-full">
                          <CategoryIconFallback
                            strokeWidth={1.5}
                            style={{ width: 24, height: 24, color: tx.isDeleted ? PLACEHOLDER_COLOR_DARK : ACCENT2 }}
                          />
                        </div>
                      )}
                    </div>
                    <span className="truncate text-sm font-medium" style={{ color: textColor }}>
                      {displayCategoryLabel}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 min-w-0 justify-end">
                    <span className="tabular-nums truncate" style={{ fontSize: 20, fontWeight: 600, color: amountColor }}>
                      {isExpense ? "−" : "+"}
                      {formatAmount(tx.amount)}
                    </span>
                    <CurrencyChip code={currencyCode} tone={isIncome ? "income" : "expense"} />
                  </div>
                </>
              )}
            </div>
          </div>
          {/* Строка 2: доход/расход — слева актив, справа контрагент. Перевод — слева счёт откуда, справа счёт куда */}
          <div
            className="flex items-center justify-between gap-3 flex-wrap"
            style={{
              padding: "8px 12px",
              paddingBottom: commentText ? 6 : 10,
              backgroundColor: tx.isDeleted ? BACKGROUND_DT : undefined,
            }}
          >
            <div className="flex items-center gap-2 min-w-0 max-w-[50%]">
              <div className="shrink-0 flex items-center justify-center" style={{ width: 24, height: 24 }}>
                {primaryItem ? (
                  <AssetItemIcon
                    item={primaryItem}
                    counterparty={primaryCounterparty}
                    apiBase={apiBase}
                    size={20}
                    fallbackIconColor={PLACEHOLDER_COLOR_DARK}
                    alt=""
                  />
                ) : (
                  <Wallet className="h-5 w-5" style={{ color: PLACEHOLDER_COLOR_DARK }} />
                )}
              </div>
              <span className="truncate text-sm" style={{ color: textColor }}>
                {accountName}
              </span>
            </div>
            <div className="flex items-center gap-2 min-w-0 max-w-[50%]">
              {isTransfer ? (
                <>
                  <span className="shrink-0 flex items-center justify-center" style={{ width: 24, height: 24 }}>
                    {counterpartyItem ? (
                      <AssetItemIcon
                        item={counterpartyItem}
                        counterparty={counterpartyItemCounterparty}
                        apiBase={apiBase}
                        size={20}
                        fallbackIconColor={PLACEHOLDER_COLOR_DARK}
                        alt=""
                      />
                    ) : (
                      <Wallet className="h-5 w-5" style={{ color: PLACEHOLDER_COLOR_DARK }} />
                    )}
                  </span>
                  <span className="truncate text-sm" style={{ color: textColor }}>
                    {accountToName}
                  </span>
                </>
              ) : (
                <>
                  <span className="shrink-0 flex items-center justify-center" style={{ width: 24, height: 24 }}>
                    {counterparty ? (
                      counterpartyLogoUrl && !counterpartyShowFallbackIcon ? (
                        <CardIcon
                          src={counterpartyLogoUrl}
                          alt=""
                          size={20}
                          shadow={false}
                          objectFit="contain"
                          fallbackIconColor={PLACEHOLDER_COLOR_DARK}
                          onError={counterpartyLogoOnError}
                        />
                      ) : (
                        <CardIcon
                          src={null}
                          alt=""
                          fallbackIcon={CounterpartyFallbackIcon}
                          size={20}
                          shadow={false}
                          fallbackIconColor={PLACEHOLDER_COLOR_DARK}
                        />
                      )
                    ) : (
                      <CardIcon
                        src={counterpartyNoneIconPath()}
                        alt=""
                        size={20}
                        shadow={false}
                        objectFit="contain"
                        fallbackIcon={User}
                        fallbackIconColor={PLACEHOLDER_COLOR_DARK}
                      />
                    )}
                  </span>
                  <span className="truncate text-sm" style={{ color: textColor }}>
                    {counterpartyName || "—"}
                  </span>
                </>
              )}
            </div>
          </div>
          {/* Строка 3: комментарий */}
          {commentText && (
            <div
              className="flex items-start gap-2 min-w-0"
              style={{
                paddingLeft: 12,
                paddingRight: 12,
                paddingBottom: 10,
                backgroundColor: tx.isDeleted ? BACKGROUND_DT : undefined,
              }}
            >
              <img
                src={commentIconPath()}
                alt=""
                width={16}
                height={16}
                className="mt-0.5 size-4 shrink-0 object-contain"
              />
              <span className="text-xs break-words min-w-0" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                {commentText}
              </span>
            </div>
          )}
        </div>
      </TableCell>
    </TableRow>
  );
}

/** Левая обводка общего блока «родитель + дочерние» разбиения (как доход/расход на странице актива). */
function splitGroupContainerLeftBorderColor(tx: TransactionCard): string {
  if (tx.isDeleted) return PLACEHOLDER_COLOR_DARK;
  if (tx.direction === "TRANSFER") return ACCENT2;
  if (tx.direction === "INCOME") return GREEN_TRANSACTION;
  return RED;
}

/** Как у заголовка «Доход/Расход» на странице актива: сплошной слой `цвет + 22` (alpha 0x22), без градиента слева направо */
function solidHighlightTintOverModalBg(highlightHex: string): string {
  return `linear-gradient(0deg, ${highlightHex}22, ${highlightHex}22), ${MODAL_BG}`;
}

function TransactionCardRow({
  tx,
  counterparty,
  itemName,
  itemCurrencyCode,
  getItemTypeCode,
  primaryItemCounterparty,
  counterpartyItemCounterparty,
  apiBase,
  itemBankName,
  categoryLookup,
  categoryLinesForId,
  getRubEquivalentCents,
  isSelected,
  onToggleSelection,
  onCreateFrom,
  onRealize,
  onSkip,
  onEdit,
  onDelete,
  onRestore,
  isDeleting,
  onConfirm,
  isConfirming,
  isSkipping = false,
  onReady,
  relatedItem,
  relatedItemCounterparty,
  onUnsplit,
  onAddChild,
  childrenSumCents,
  isSplitGroupParentRow = false,
  isSplitGroupChildRow = false,
}: {
  tx: TransactionCard;
  counterparty: CounterpartyOut | null;
  itemName: (id: number | null | undefined) => string;
  itemCurrencyCode: (id: number | null | undefined) => string;
  getItemTypeCode: (id: number | null | undefined) => string | null | undefined;
  primaryItemCounterparty: CounterpartyOut | null;
  counterpartyItemCounterparty: CounterpartyOut | null;
  apiBase: string;
  itemBankName: (id: number | null | undefined) => string;
  categoryLookup: ReturnType<typeof buildCategoryLookup>;
  categoryLinesForId: (
    categoryId: number | null
  ) => [string, string, string];
  getRubEquivalentCents: (tx: TransactionCard, currencyCode: string) => number | null;
  isSelected: boolean;
  onToggleSelection: (id: number, checked: boolean) => void;
  onCreateFrom: (tx: TransactionCard, trigger?: HTMLElement | null) => void;
  onRealize: (tx: TransactionCard, trigger?: HTMLElement | null) => void;
  onSkip: (tx: TransactionCard) => void;
  onEdit: (tx: TransactionCard, trigger?: HTMLElement | null) => void;
  onDelete: (id: number) => void;
  onRestore?: (id: number) => void;
  isDeleting: boolean;
  onConfirm: (tx: TransactionCard) => void;
  isConfirming: boolean;
  isSkipping?: boolean;
  onReady?: () => void;
  relatedItem: ItemOut | null;
  relatedItemCounterparty: CounterpartyOut | null;
  onUnsplit?: (tx: TransactionCard) => void;
  onAddChild?: (tx: TransactionCard, trigger?: HTMLElement | null) => void;
  childrenSumCents?: number | null;
  /** Родитель в группе разбиения: своя левая 7px-обводка не рисуется (она на общем контейнере); полоса подсветки и свечение — как у обычной строки */
  isSplitGroupParentRow?: boolean;
  /** Дочерняя строка внутри блока разбиения: MODAL_BG как у родителя, без полосы подсветки и без левой 7px */
  isSplitGroupChildRow?: boolean;
}) {
  const router = useRouter();
  const isTransfer = tx.direction === "TRANSFER";
  const isExpense = tx.direction === "EXPENSE";
  const isIncome = tx.direction === "INCOME";
  const isPlanned = tx.transaction_type === "PLANNED";
  const isConfirmed = tx.status === "CONFIRMED";
  const isRealized = tx.status === "REALIZED";
  const isSkipped = tx.status === "SKIPPED";
  const isSplitParent = tx.is_split_parent === true;
  const isChild = tx.parent_transaction_id != null;
  /** Дочерняя внутри блока разбиения — вложенный вид без левой обводки */
  const isNestedChild = isChild && isSplitGroupChildRow;
  const hideRowLeftAccent = isNestedChild;
  const useSplitParentFullTint =
    isSplitGroupParentRow && !isPlanned && !tx.isDeleted;
  const hideLeftStripeColumn = hideRowLeftAccent || useSplitParentFullTint;
  const hasSumMismatch =
    isSplitParent &&
    childrenSumCents != null &&
    childrenSumCents !== tx.amount;
  const primaryDisplayId = tx.primary_card_item_id ?? tx.primary_item_id;
  const counterpartyDisplayId =
    tx.counterparty_card_item_id ?? tx.counterparty_item_id;
  const primaryCurrency = itemCurrencyCode(primaryDisplayId);
  const counterpartyCurrency = itemCurrencyCode(counterpartyDisplayId);

  const isPrimarySettlement = getItemTypeCode(primaryDisplayId) === "counterparty_settlements";
  const isCounterpartySettlement = getItemTypeCode(counterpartyDisplayId) === "counterparty_settlements";
  const isDebtTransfer = isTransfer && tx.amount_counterparty != null && (isPrimarySettlement || isCounterpartySettlement);
  const bothSettlements = isPrimarySettlement && isCounterpartySettlement;
  const txPrimaryIsSettlement = getItemTypeCode(tx.primary_item_id) === "counterparty_settlements";
  const amountForDisplayItem = (itemId: number) => {
    const isSettlement = getItemTypeCode(itemId) === "counterparty_settlements";
    if (isSettlement) return tx.amount_counterparty ?? tx.amount;
    return itemId === tx.primary_item_id ? tx.amount : (txPrimaryIsSettlement ? tx.amount : (tx.amount_counterparty ?? tx.amount));
  };
  const primaryAmountCentsRaw = isDebtTransfer
    ? bothSettlements
      ? tx.amount
      : amountForDisplayItem(primaryDisplayId)
    : tx.amount;
  const counterpartyAmountCentsRaw = isDebtTransfer
    ? bothSettlements
      ? (tx.amount_counterparty ?? tx.amount)
      : counterpartyDisplayId != null
        ? amountForDisplayItem(counterpartyDisplayId)
        : (tx.amount_counterparty ?? tx.amount)
    : (tx.amount_counterparty ?? tx.amount);
  const amountValue = formatAmount(primaryAmountCentsRaw);
  const counterpartyAmountValue = formatAmount(counterpartyAmountCentsRaw);
  const currencyCode = primaryCurrency;
  const rubEquivalent = getRubEquivalentCents(tx, currencyCode);
  const showRubEquivalent =
    !isTransfer && currencyCode && currencyCode !== "RUB" && rubEquivalent !== null;
  const {
    currentSrc: primaryBankLogo,
    onError: primaryBankLogoOnError,
  } = useCounterpartyImage(primaryItemCounterparty, apiBase);
  const primaryBankFallbackIcon =
    primaryItemCounterparty
      ? (primaryItemCounterparty.entity_type === "PERSON" ? User : Building2)
      : undefined;
  const primaryBankName = itemBankName(primaryDisplayId);

  const {
    currentSrc: counterpartyBankLogo,
    onError: counterpartyBankLogoOnError,
  } = useCounterpartyImage(counterpartyItemCounterparty, apiBase);
  const counterpartyBankFallbackIcon =
    counterpartyItemCounterparty
      ? (counterpartyItemCounterparty.entity_type === "PERSON" ? User : Building2)
      : undefined;
  const counterpartyBankName = itemBankName(counterpartyDisplayId);
  const primaryAmountCents = primaryAmountCentsRaw;
  const counterpartyAmountCents = counterpartyAmountCentsRaw;
  const isCrossWithRub =
    isTransfer &&
    ((primaryCurrency === "RUB" &&
      counterpartyCurrency &&
      counterpartyCurrency !== "RUB" &&
      counterpartyCurrency !== "-") ||
      (counterpartyCurrency === "RUB" &&
        primaryCurrency &&
        primaryCurrency !== "RUB" &&
        primaryCurrency !== "-"));
  const rubAmountCents =
    primaryCurrency === "RUB" ? primaryAmountCents : counterpartyAmountCents;
  const foreignAmountCents =
    primaryCurrency === "RUB" ? counterpartyAmountCents : primaryAmountCents;
  const foreignCurrency =
    primaryCurrency === "RUB" ? counterpartyCurrency : primaryCurrency;
  const conversionRate =
    isCrossWithRub && foreignAmountCents > 0
      ? rubAmountCents / foreignAmountCents
      : null;
  const timeValue = formatTime(tx.transaction_date, tx.timezone);

  const dateKey = getDateKey(tx.transaction_date, tx.timezone);
  const todayKey = todayDateKey();
  const isOverduePlanned =
    isPlanned && !isRealized && !isSkipped && dateKey < todayKey;

  // Цвета и заливки по новому дизайну карточки
  const stripeColor = isIncome ? GREEN : isExpense ? RED : ACCENT2;
  const highlightFillColor = isIncome ? GREEN_TRANSACTION : isExpense ? RED : ACCENT2;

  // Фон всей карточки: для фактических — MODAL_BG для всех трёх видов (доход, расход, перевод).
  // Дочерние внутри блока — как у родителя; отдельно стоящие дочерние — как обычные/родительские.
  // Удалённые — BACKGROUND_DT (кроме строк внутри общего блока разбиения — фон даёт контейнер).
  const outerBackgroundColor =
    tx.isDeleted && (isSplitGroupChildRow || isSplitGroupParentRow)
      ? "transparent"
      : tx.isDeleted
        ? BACKGROUND_DT
        : !isPlanned
          ? MODAL_BG
          : "transparent";

  // Обводка: у плановых — по всем сторонам, у фактических — слева 7px (GREEN_TRANSACTION / RED / ACCENT2) с закруглением
  const outerBorderColor = tx.isDeleted
    ? PLACEHOLDER_COLOR_DARK
    : isIncome
      ? GREEN_TRANSACTION
      : stripeColor;

  const outerBorderStyle =
    isNestedChild && tx.isDeleted
      ? {
          borderColor: "transparent" as const,
          borderStyle: "solid" as const,
          borderWidth: 0,
        }
      : isNestedChild && isPlanned
        ? {
            borderColor: outerBorderColor,
            borderStyle: "solid" as const,
            borderWidth: 1,
            borderLeftWidth: 0,
          }
      : isNestedChild
        ? {
            borderColor: "transparent" as const,
            borderStyle: "solid" as const,
            borderWidth: 0,
            borderLeftWidth: 0,
          }
      : isSplitGroupParentRow && tx.isDeleted
        ? {
            borderColor: "transparent" as const,
            borderStyle: "solid" as const,
            borderWidth: 0,
          }
      : isSplitGroupParentRow && isPlanned
        ? {
            borderColor: outerBorderColor,
            borderStyle: "solid" as const,
            borderWidth: 1,
            borderLeftWidth: 0,
          }
      : isSplitGroupParentRow
        ? {
            borderColor: "transparent" as const,
            borderStyle: "solid" as const,
            borderWidth: 0,
            borderLeftWidth: 0,
          }
      : tx.isDeleted
      ? {
          borderColor: PLACEHOLDER_COLOR_DARK,
          borderStyle: "solid" as const,
          borderWidth: 0,
          borderLeftWidth: 7,
        }
      : isPlanned
        ? {
            borderColor: outerBorderColor,
            borderStyle: "solid" as const,
            borderWidth: 1,
            borderLeftWidth: 7,
          }
        : {
            borderColor: highlightFillColor,
            borderStyle: "solid" as const,
            borderWidth: 0,
            borderLeftWidth: 7,
          };

  const textColor = tx.isDeleted ? PLACEHOLDER_COLOR_DARK : ACTIVE_TEXT_DARK;
  const subtleTextColor = PLACEHOLDER_COLOR_DARK;

  // Цвет суммы: доход — GREEN, расход — RED; перевод: уменьшение — RED, увеличение — GREEN
  const leftAmountColor =
    tx.isDeleted ? textColor : isTransfer ? RED : isIncome ? GREEN : RED;
  const amountDisplayColor = hasSumMismatch ? RED : leftAmountColor;
  const rightAmountColor = tx.isDeleted ? textColor : isTransfer ? GREEN : textColor;

  const actionTextClass = tx.isDeleted ? "text-slate-400" : "text-slate-100";
  const actionHoverClass = tx.isDeleted ? "" : "hover:text-white";
  const isEditDisabled = tx.isDeleted || isDeleting;
  const isDeleteDisabled = tx.isDeleted || isDeleting;
  const isCreateDisabled = isDeleting;
  const isRealizeDisabled =
    tx.isDeleted || isDeleting || isRealized || isSkipped || isSkipping;
  const canRealize = isPlanned && !tx.isDeleted && !isRealized && !isSkipped;
  const canSkip = canRealize;

  const StatusIcon = isRealized
    ? BadgeCheck
    : isConfirmed
      ? CheckCircle2
      : CircleDashed;
  const statusBaseClass = tx.isDeleted
    ? "text-slate-400"
    : isSkipped
      ? "text-slate-500"
      : isRealized
        ? "text-sky-600"
        : isConfirmed
          ? "text-emerald-600"
          : "text-amber-600";
  const statusHoverClass = tx.isDeleted
    ? ""
    : isSkipped
      ? ""
      : isRealized
        ? "hover:text-sky-700"
        : isConfirmed
          ? "hover:text-emerald-700"
          : "hover:text-amber-700";

  const statusHint = isSkipped
    ? "Не состоялся"
    : isRealized
      ? "Реализована"
      : isConfirmed
        ? "Подтверждена"
        : "Неподтверждена. Нажмите, чтобы подтвердить";

  const commentText = tx.comment?.trim() ? tx.comment : "-";
  const planLabel =
    tx.plan_id != null
      ? tx.plan_name?.trim() || `План #${tx.plan_id}`
      : null;
  const counterpartyName = counterparty ? buildCounterpartyName(counterparty) : null;
  const {
    currentSrc: counterpartyLogoUrl,
    onError: counterpartyLogoOnError,
    showFallbackIcon: counterpartyShowFallbackIcon,
  } = useCounterpartyImage(counterparty ?? null, API_BASE);
  const CounterpartyFallbackIcon =
    counterparty?.entity_type === "PERSON" ? User : Building2;
  const counterpartyIconTone = tx.isDeleted ? "text-slate-400" : "text-slate-300";

  const categoryLines = categoryLinesForId(tx.category_id);
  const {
    imageSrc: categoryImageSrc,
    onError: categoryImageOnError,
    showFallbackIcon: categoryShowFallbackIcon,
    CategoryIcon: CategoryIconFallback,
    setCategoryIconFormat,
  } = useCategoryImage(tx.category_id, categoryLookup, apiBase);

  const [transferIconFormat, setTransferIconFormat] = useState<"png" | null>("png");
  const transferIcon3dPath = transferIconPath(transferIconFormat);

  const imageUrls = [
    primaryBankLogo,
    isTransfer ? transferIcon3dPath : (categoryImageSrc && !categoryShowFallbackIcon ? categoryImageSrc : null),
    counterpartyBankLogo,
    counterpartyLogoUrl,
  ];
  const { isReady: rowReady, setImageRef, handleImageLoad, handleImageError } =
    useImagePreloader({ imageUrls, cacheCheckDelay: 0 });
  const hasCalledOnReadyRef = useRef(false);
  useEffect(() => {
    if (rowReady && onReady && !hasCalledOnReadyRef.current) {
      hasCalledOnReadyRef.current = true;
      onReady();
    }
  }, [rowReady, onReady]);
  useEffect(() => {
    hasCalledOnReadyRef.current = false;
  }, [tx.id]);

  const checkboxDisabled = tx.isDeleted || isDeleting;

  const isInSplitGroup = isNestedChild || isSplitGroupParentRow;

  return (
    <div
      className={cn(
        "flex items-stretch overflow-hidden @[1400px]:w-full",
        // В группе разбиения ширина задаётся общим контейнером (900px с border-box),
        // чтобы правый край и кнопка «⋯» совпадали с обычными строками.
        isInSplitGroup ? "w-full" : "w-[900px]",
        !isInSplitGroup && "rounded-lg",
        isInSplitGroup && "rounded-none"
      )}
      style={{
        boxSizing: "border-box",
        ...(useSplitParentFullTint
          ? {
              background: solidHighlightTintOverModalBg(highlightFillColor),
            }
          : { backgroundColor: outerBackgroundColor }),
        ...outerBorderStyle,
        opacity: rowReady ? 1 : 0,
        transition: "opacity 0.2s ease-in-out",
      }}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("button, input, a, [role=button], [role=menuitem], [role=menu]")) return;
        router.push(`/transactions/${tx.id}`);
      }}
    >
      {/* Контейнер 1 — подсветка: полоса + свечение (у дочерних и у родителя в группе с полной заливкой не показываем) */}
      <div
        className="flex items-center justify-center shrink-0"
        style={{
          width: hideLeftStripeColumn ? 0 : 10,
          padding: 0,
          marginLeft: !tx.isDeleted && !hideLeftStripeColumn ? -10 : 0,
          backgroundColor: tx.isDeleted || hideLeftStripeColumn ? "transparent" : highlightFillColor,
          boxShadow:
            !isPlanned && !tx.isDeleted && !hideLeftStripeColumn
              ? `0 0 250px 50px ${highlightFillColor}`
              : "none",
        }}
        aria-hidden={hideLeftStripeColumn}
      />

      {/* Контейнер 2 — контент: фиксированная 890px в узком режиме (и с полосой, и без неё),
          чтобы колонка действий и кнопка «⋯» совпадали у всех строк. */}
      <div
        className="flex items-stretch w-[890px] min-w-0 @[1400px]:w-full @[1400px]:flex-1"
        style={{
          paddingTop: 4,
          paddingBottom: 4,
          paddingLeft: 0,
          paddingRight: 0,
          // внутренний контейнер всегда без собственной заливки
        }}
      >
        {/* Контейнер 1: чекбокс */}
        <div
          className="flex items-center justify-center"
          style={{ width: 48, padding: 0 }}
        >
          <input
            type="checkbox"
            className="h-5 w-5 accent-violet-600"
            checked={isSelected}
            onChange={(e) => onToggleSelection(tx.id, e.target.checked)}
            disabled={checkboxDisabled}
            aria-label={`Выбрать транзакцию ${tx.id}`}
          />
        </div>

        {/* Контейнер 2: дата и время */}
        <div
          className="flex flex-col items-center justify-center"
          style={{ width: 80, padding: 0 }}
        >
          <div
            style={{
              fontSize: 16,
              fontWeight: 400,
              color: isOverduePlanned ? RED : tx.isDeleted ? PLACEHOLDER_COLOR_DARK : ACTIVE_TEXT_DARK,
              textShadow: isOverduePlanned
                ? `0 0 15px ${RED}`
                : "none",
            }}
          >
            {formatDate(tx.transaction_date, tx.timezone)}
          </div>
          {timeValue && (
            <div
              style={{
                marginTop: 2,
                fontSize: 10,
                fontWeight: 400,
                color: PLACEHOLDER_COLOR_DARK,
              }}
            >
              {timeValue}
            </div>
          )}
        </div>

        {/* Контейнер 3: сумма, актив/обязательство и иконка банка */}
        <div
          className="flex flex-col items-center justify-center"
          style={{ width: 200, padding: 0 }}
        >
          <div
            className="flex items-center justify-center gap-1.5"
            style={{
              fontSize: 24,
              fontWeight: 500,
              color: amountDisplayColor,
              textAlign: "center",
            }}
          >
            {hasSumMismatch && (
              <Tooltip content="Сумма частей не совпадает с суммой транзакции">
                <AlertCircle className="h-5 w-5 shrink-0" style={{ color: RED }} aria-label="Расхождение сумм" />
              </Tooltip>
            )}
            <span className="tabular-nums">
              {isTransfer ? (
                <>-{amountValue}</>
              ) : (
                <>
                  {isExpense ? "-" : "+"}
                  {amountValue}
                </>
              )}
            </span>
            <CurrencyChip
              code={currencyCode}
              tone={isTransfer ? "expense" : isIncome ? "income" : "expense"}
            />
          </div>
          {showRubEquivalent && !isTransfer && rubEquivalent !== null && (
            <div
              style={{
                marginTop: 2,
                fontSize: 12,
                fontWeight: 400,
                color: subtleTextColor,
              }}
            >
              {formatRub(rubEquivalent)}
            </div>
          )}
          <div
            style={{
              marginTop: 4,
              fontSize: 14,
              fontWeight: 400,
              color: textColor,
              textAlign: "center",
            }}
          >
            {itemName(primaryDisplayId)}
          </div>
          {(primaryItemCounterparty && (primaryBankLogo || primaryBankFallbackIcon)) && (
            <div
              className="flex items-center justify-center"
              style={{ marginTop: 4 }}
            >
              <CardIcon
                src={primaryBankLogo ?? null}
                alt={primaryBankName || ""}
                size={20}
                shadow={false}
                fallbackIcon={primaryBankFallbackIcon}
                fallbackIconColor={tx.isDeleted ? PLACEHOLDER_COLOR_DARK : "rgb(203 213 225)"}
                imgRef={(el) => setImageRef(0, el)}
                onLoad={() => handleImageLoad(0)}
                onError={() => {
                  primaryBankLogoOnError();
                  handleImageError(0);
                }}
              />
            </div>
          )}
        </div>

        {/* Контейнер 4: 3D иконка категории или 3D стрелка перевода */}
        <div
          className="flex flex-col items-center justify-center"
          style={{
            width: 100,
            minHeight: 90,
            padding: 0,
          }}
        >
          {isTransfer ? (
            <>
              {conversionRate !== null && foreignCurrency && (
                <div
                  style={{
                    fontSize: 10,
                    fontWeight: 400,
                    color: subtleTextColor,
                    marginBottom: 2,
                    textAlign: "center",
                  }}
                >
                  {formatRate(conversionRate)} RUB/{foreignCurrency}
                </div>
              )}
              <CardIcon
                src={transferIcon3dPath}
                alt=""
                size={90}
                shadow
                fallbackIcon={ArrowRight}
                fallbackIconColor={tx.isDeleted ? PLACEHOLDER_COLOR_DARK : ACCENT2}
                imgRef={(el) => setImageRef(1, el)}
                onLoad={() => handleImageLoad(1)}
                onError={() => {
                  handleImageError(1);
                  setTransferIconFormat(null);
                }}
              />
            </>
          ) : categoryImageSrc && !categoryShowFallbackIcon ? (
            <CardIcon
              src={categoryImageSrc}
              alt=""
              size={90}
              shadow
              fallbackIcon={CategoryIconFallback}
              fallbackIconColor={tx.isDeleted ? PLACEHOLDER_COLOR_DARK : ACCENT2}
              imgRef={(el) => setImageRef(1, el)}
              onLoad={() => handleImageLoad(1)}
              onError={() => {
                categoryImageOnError();
                setCategoryIconFormat(null);
                handleImageError(1);
              }}
            />
          ) : (
            <div
              className="flex items-center justify-center"
              style={{
                width: 90,
                height: 90,
                filter: "drop-shadow(4px -1px 6.5px rgba(0,0,0,0.3))",
              }}
            >
              <CategoryIconFallback
                strokeWidth={1.5}
                style={{
                  width: 56,
                  height: 56,
                  color: tx.isDeleted ? PLACEHOLDER_COLOR_DARK : ACCENT2,
                }}
              />
            </div>
          )}
        </div>

        {/* Контейнер 5: категории (доход/расход) или корреспондирующий актив (перевод) */}
        <div
          className="flex flex-col items-center justify-center shrink-0 overflow-hidden min-w-0"
          style={{
            width: 260,
            paddingTop: 0,
            paddingBottom: 0,
            paddingLeft: 12,
            paddingRight: 0,
          }}
        >
          {isTransfer ? (
            <>
              <div
                className="flex items-center justify-center gap-2"
                style={{
                  fontSize: 24,
                  fontWeight: 500,
                  color: rightAmountColor,
                  textAlign: "center",
                }}
              >
                <span className="truncate tabular-nums">+{counterpartyAmountValue}</span>
                <CurrencyChip code={counterpartyCurrency} tone="income" />
              </div>
              <div
                className="truncate"
                style={{
                  marginTop: 4,
                  fontSize: 14,
                  fontWeight: 400,
                  color: textColor,
                  textAlign: "center",
                }}
              >
                {itemName(counterpartyDisplayId)}
              </div>
              {(counterpartyItemCounterparty && (counterpartyBankLogo || counterpartyBankFallbackIcon)) && (
                <div
                  className="flex items-center justify-center"
                  style={{ marginTop: 4 }}
                >
                  <CardIcon
                    src={counterpartyBankLogo ?? null}
                    alt={counterpartyBankName || ""}
                    size={20}
                    shadow={false}
                    fallbackIcon={counterpartyBankFallbackIcon}
                    fallbackIconColor={tx.isDeleted ? PLACEHOLDER_COLOR_DARK : "rgb(203 213 225)"}
                    imgRef={(el) => setImageRef(2, el)}
                    onLoad={() => handleImageLoad(2)}
                    onError={() => {
                      counterpartyBankLogoOnError();
                      handleImageError(2);
                    }}
                  />
                </div>
              )}
            </>
          ) : (() => {
              const t0 = categoryLines[0]?.trim();
              const t1 = categoryLines[1]?.trim();
              const t2 = categoryLines[2]?.trim();
              const visible = [
                t0 && t0 !== "-" ? t0 : null,
                t1 && t1 !== "-" ? t1 : null,
                t2 && t2 !== "-" ? t2 : null,
              ];
              const lastIndex = visible[2] ? 2 : visible[1] ? 1 : visible[0] ? 0 : -1;
              if (lastIndex < 0) return null;
              return (
                <>
                  {visible[0] && (
                    <div
                      className="truncate w-full text-center"
                      style={{
                        fontSize: lastIndex === 0 ? 14 : 10,
                        fontWeight: 400,
                        color:
                          tx.isDeleted
                            ? textColor
                            : lastIndex === 0
                              ? ACTIVE_TEXT_DARK
                              : PLACEHOLDER_COLOR_DARK,
                      }}
                    >
                      {visible[0]}
                    </div>
                  )}
                  {visible[1] && (
                    <div
                      className="truncate w-full text-center"
                      style={{
                        marginTop: visible[0] ? 4 : 0,
                        fontSize: lastIndex === 1 ? 14 : 10,
                        fontWeight: 400,
                        color:
                          tx.isDeleted
                            ? textColor
                            : lastIndex === 1
                              ? ACTIVE_TEXT_DARK
                              : PLACEHOLDER_COLOR_DARK,
                      }}
                    >
                      {visible[1]}
                    </div>
                  )}
                  {visible[2] && (
                    <div
                      className="truncate w-full text-center"
                      style={{
                        marginTop: visible[0] || visible[1] ? 4 : 0,
                        fontSize: 14,
                        fontWeight: 400,
                        color: tx.isDeleted ? textColor : ACTIVE_TEXT_DARK,
                      }}
                    >
                      {visible[2]}
                    </div>
                  )}
                </>
              );
            })()}
        </div>

        {/* Контейнер 6: контрагент, связанный актив, комментарий */}
        <div
          className="flex flex-col justify-center w-[200px] shrink-0 overflow-hidden min-w-0 @[1400px]:flex-row @[1400px]:w-[554px] @[1400px]:shrink-0 @[1400px]:justify-end @[1400px]:gap-4"
          style={{
            paddingTop: 0,
            paddingBottom: 0,
            paddingLeft: 12,
            paddingRight: 0,
          }}
        >
          <div className="flex flex-col justify-center min-w-0 @[1400px]:w-[269px] @[1400px]:shrink-0 @[1400px]:overflow-hidden">
            {counterpartyName && (
              <div className="flex items-start gap-2 min-w-0" style={{ marginBottom: 4 }}>
                <CardIcon
                  src={counterpartyLogoUrl ?? null}
                  alt=""
                  size={20}
                  shadow={false}
                  fallbackIcon={CounterpartyFallbackIcon}
                  fallbackIconColor={tx.isDeleted ? PLACEHOLDER_COLOR_DARK : "rgb(203 213 225)"}
                  imgRef={(el) => setImageRef(3, el)}
                  onLoad={() => handleImageLoad(3)}
                  onError={() => {
                    counterpartyLogoOnError();
                    handleImageError(3);
                  }}
                />
                <div
                  className="min-w-0 break-words"
                  style={{
                    fontSize: 14,
                    fontWeight: 400,
                    color: tx.isDeleted ? textColor : ACTIVE_TEXT_DARK,
                  }}
                >
                  {counterpartyName}
                </div>
              </div>
            )}
            {relatedItem && (
              <div className="flex items-start gap-2 min-w-0" style={{ marginBottom: 4 }}>
                <AssetItemIcon
                  item={relatedItem}
                  counterparty={relatedItemCounterparty}
                  apiBase={apiBase}
                  size={20}
                  shadow={false}
                  fallbackIconColor={tx.isDeleted ? PLACEHOLDER_COLOR_DARK : "rgb(203 213 225)"}
                  alt=""
                />
                <div
                  className="min-w-0 break-words"
                  style={{
                    fontSize: 14,
                    fontWeight: 400,
                    color: tx.isDeleted ? textColor : ACTIVE_TEXT_DARK,
                  }}
                >
                  {relatedItem.name}
                </div>
              </div>
            )}
            {planLabel && tx.plan_id != null && (
              <Link
                href={`/transactions?preset=plan&plan_id=${tx.plan_id}`}
                className="inline-flex items-center gap-1 break-words hover:opacity-80"
                style={{
                  marginTop: 4,
                  fontSize: 10,
                  fontWeight: 400,
                  color: subtleTextColor,
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <Calendar className="size-3 shrink-0" aria-hidden />
                <span>В плане: {planLabel}</span>
              </Link>
            )}
          </div>

          <div className="flex flex-col justify-center min-w-0 @[1400px]:w-[269px] @[1400px]:shrink-0 @[1400px]:overflow-hidden">
            {commentText && commentText !== "-" && (
              <div className="flex items-start gap-2 min-w-0">
                <img
                  src={commentIconPath()}
                  alt=""
                  width={20}
                  height={20}
                  className="size-5 shrink-0 object-contain"
                />
                <div
                  className="min-w-0 break-words"
                  style={{
                    fontSize: 14,
                    fontWeight: 400,
                    color: PLACEHOLDER_COLOR_DARK,
                  }}
                >
                  {commentText}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Контейнер 7: действия и иконки справа */}
        <div
          className="flex items-center justify-end gap-2 shrink-0 @[1400px]:shrink @[1400px]:min-w-[100px]"
          style={{
            flex: 1,
            paddingTop: 0,
            paddingBottom: 0,
            paddingLeft: 12,
            paddingRight: 12,
          }}
        >
          {tx.isDeleted && (
            <Tooltip content="Удалена">
              <span
                className="inline-flex items-center"
                style={{ color: PLACEHOLDER_COLOR_DARK }}
                aria-label="Удалена"
              >
                <Ban className="h-4 w-4" />
              </span>
            </Tooltip>
          )}

          <div className="flex flex-col items-center gap-1">
            <Tooltip content={statusHint}>
              <IconButton
                aria-label={statusHint}
                appearance={isConfirmed || isSkipped ? "inactive" : "default"}
                style={
                  isSkipped
                    ? undefined
                    : isConfirmed
                      ? { color: GREEN }
                      : undefined
                }
                onClick={() => onConfirm(tx)}
                disabled={
                  tx.isDeleted ||
                  isDeleting ||
                  isConfirming ||
                  isConfirmed ||
                  isRealized ||
                  isSkipped
                }
                >
                  {isSkipped ? (
                    <NextImage
                      src={skippedPlannedIconPath(tx.direction)}
                      alt=""
                      width={20}
                      height={20}
                      unoptimized
                      className="size-5 object-contain"
                    />
                  ) : (
                    <StatusIcon />
                  )}
                </IconButton>
            </Tooltip>
            {canRealize && (
              <Tooltip content="Реализовать">
                <IconButton
                  aria-label="Реализовать"
                  style={{ color: ACCENT }}
                  onClick={(event) =>
                    onRealize(tx, event.currentTarget as HTMLElement)
                  }
                  disabled={isRealizeDisabled}
                >
                  <Sparkles />
                </IconButton>
              </Tooltip>
            )}
            {canSkip && (
              <Tooltip content="Пропустить">
                <IconButton
                  aria-label="Пропустить плановую транзакцию"
                  onClick={() => onSkip(tx)}
                  disabled={isRealizeDisabled}
                >
                  <NextImage
                    src={skippedPlannedIconPath(tx.direction)}
                    alt=""
                    width={22}
                    height={22}
                    unoptimized
                    className="size-[22px] object-contain"
                  />
                </IconButton>
              </Tooltip>
            )}
          </div>


          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton
                aria-label="Открыть меню действий"
                disabled={isDeleting}
              >
                <MoreVertical />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {isSplitParent && onUnsplit && (
                <>
                  <DropdownMenuItem onSelect={() => onUnsplit(tx)}>
                    <Undo2 className="h-4 w-4" />
                    Отменить разделение
                  </DropdownMenuItem>
                  {onAddChild && (
                    <DropdownMenuItem
                      onSelect={(event) => onAddChild(tx, event.currentTarget as HTMLElement)}
                    >
                      <Plus className="h-4 w-4" />
                      Добавить дочернюю
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                </>
              )}
              <DropdownMenuItem
                onSelect={(event) => {
                  onCreateFrom(tx, event.currentTarget as HTMLElement);
                }}
                disabled={isCreateDisabled}
              >
                <Plus className="h-4 w-4" />
                Копировать
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={(event) => {
                  onEdit(tx, event.currentTarget as HTMLElement);
                }}
                disabled={isEditDisabled}
              >
                <Pencil className="h-4 w-4" />
                Редактировать
              </DropdownMenuItem>
              {tx.isDeleted ? (
                <DropdownMenuItem
                  onSelect={() => onRestore?.(tx.id)}
                  disabled={isDeleting || !onRestore}
                >
                  <Undo2 className="h-4 w-4" />
                  Восстановить
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => onDelete(tx.id)}
                  disabled={isDeleteDisabled}
                >
                  <Trash2 className="h-4 w-4" />
                  Удалить
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </div>
  );
}

function TransactionsView({
  view = "actual",
}: {
  view?: TransactionsViewMode;
}) {
  const { data: session } = useSession();
  const [createCategoryOpen, setCreateCategoryOpen] = useState(false);
  const [createCounterpartyOpen, setCreateCounterpartyOpen] = useState(false);
  const [createCounterpartyDraftName, setCreateCounterpartyDraftName] = useState("");
  const [createCounterpartyTarget, setCreateCounterpartyTarget] = useState<"main" | "debtPayFor" | "wherePaid">("main");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { accountingStartDate } = useAccountingStart();
  const { timezone: displayTimezone } = useDisplayTimezone();
  const zoneChoices = useMemo(() => timezoneOptions(), []);
  const { activeStep, isWizardOpen } = useOnboarding();
  const {
    isCollapsed,
    filtersSlotId,
    isDesktop,
    isFilterPanelCollapsed,
    toggleFilterPanel,
    setMobileFiltersOpen,
    setMobileFiltersOnReset,
  } = useSidebar();
  const isPlanningView = view === "planning";
  const defaultShowActual = !isPlanningView;
  // В обычном списке по умолчанию только фактические; плановые — в planning.
  const defaultShowPlannedRealized = isPlanningView;
  const defaultShowPlannedUnrealized = isPlanningView;
  const planIdParamRaw = searchParams.get("plan_id");
  const planIdParam = planIdParamRaw ? Number(planIdParamRaw) : NaN;
  const hasPlanDeepLink = Number.isFinite(planIdParam) && planIdParam > 0;
  const presetParam = searchParams.get("preset");
  const isOverduePreset = presetParam === "overdue-planned";
  const isTodayPlannedPreset = presetParam === "today-planned";
  /** Конкретный план (plan_id) или сводка по всем планам (preset=plan&plan_filter=…). */
  const isPlanPreset =
    presetParam === "plan" ||
    (hasPlanDeepLink && presetParam === "planned");
  const isPlannedPreset = presetParam === "planned" && !isPlanPreset;
  const isCashflowPreset = searchParams.get("preset") === "cashflow";
  const cashflowDirectionParam = searchParams.get("direction");
  const cashflowBucketParam = searchParams.get("bucket");
  const cashflowMonthParam = searchParams.get("month");
  const cashflowDateFromParam = searchParams.get("date_from");
  const cashflowDateToParam = searchParams.get("date_to");
  const cashflowCategoryL1Param = searchParams.get("category_l1");
  const cashflowUncategorized = searchParams.get("uncategorized") === "1";
  const cashflowDirection =
    cashflowDirectionParam === "INCOME" || cashflowDirectionParam === "EXPENSE"
      ? cashflowDirectionParam
      : null;
  const cashflowBucket = parseCashflowPresetBucket(cashflowBucketParam);
  const cashflowMatchBuckets = cashflowBucket
    ? cashflowPresetMatchBuckets(cashflowBucket)
    : [];
  const cashflowIncludesActual = cashflowMatchBuckets.includes("actual");
  const cashflowIncludesOpenPlan = cashflowMatchBuckets.some(
    (bucket) => bucket !== "actual"
  );
  const cashflowPeriodRange = resolveCashflowPeriodFromParams({
    dateFrom: cashflowDateFromParam,
    dateTo: cashflowDateToParam,
    month: cashflowMonthParam,
  });
  const cashflowPresetActive =
    isCashflowPreset &&
    cashflowDirection != null &&
    cashflowBucket != null &&
    cashflowPeriodRange != null;
  const cashflowTodayKey = new Date().toISOString().slice(0, 10);
  const cashflowApiDates = cashflowPresetActive
    ? getCashflowApiDateRange(
        cashflowPeriodRange.startKey,
        cashflowPeriodRange.endKey,
        cashflowBucket,
        cashflowTodayKey
      )
    : null;
  const planFilterParam = (
    searchParams.get("plan_filter") ??
    searchParams.get("plan_bucket") ??
    searchParams.get("chain_filter") ??
    ""
  ).toLowerCase();
  const planFilterPreset = ((): "total" | "realized" | "overdue" | "upcoming" | "deleted" | null => {
    if (!isPlanPreset) return null;
    if (planFilterParam === "realized") return "realized";
    if (planFilterParam === "overdue") return "overdue";
    if (planFilterParam === "upcoming") return "upcoming";
    if (planFilterParam === "deleted") return "deleted";
    return "total";
  })();
  // Deep-link / AI-chat: /transactions?preset=ids&ids=1,2,3
  const idsFromQuery = (() => {
    const out: number[] = [];
    for (const raw of searchParams.getAll("ids")) {
      for (const part of raw.split(",")) {
        const n = Number(part.trim());
        if (Number.isFinite(n) && n > 0) out.push(n);
      }
    }
    return Array.from(new Set(out)).slice(0, 100);
  })();
  const isIdsPreset = idsFromQuery.length > 0;

  const initialShowActive = isIdsPreset
    ? true
    : isPlanPreset
      ? planFilterPreset === "deleted"
        ? false
        : true
      : true;
  const initialShowDeleted = isIdsPreset
    ? false
    : isPlanPreset
      ? planFilterPreset === "total"
        ? true
        : planFilterPreset === "deleted"
          ? true
          : false
      : false;
  const initialShowActual = isIdsPreset
    ? true
    : isPlanPreset
      ? false
      : isOverduePreset || isTodayPlannedPreset || isPlannedPreset
        ? false
        : cashflowPresetActive
          ? cashflowIncludesActual
          : defaultShowActual;
  const initialShowPlannedRealized = isIdsPreset
    ? true
    : isPlanPreset
      ? planFilterPreset === "realized" || planFilterPreset === "total"
      : isOverduePreset || isTodayPlannedPreset
        ? false
        : isPlannedPreset
          ? true
          : cashflowPresetActive
            ? false // реализованные PLANNED не входят ни в факт, ни в план cashflow
            : defaultShowPlannedRealized;
  const initialShowPlannedUnrealized = isIdsPreset
    ? true
    : isPlanPreset
      ? planFilterPreset === "overdue" || planFilterPreset === "upcoming" || planFilterPreset === "total"
      : isOverduePreset || isTodayPlannedPreset || isPlannedPreset
        ? true
        : cashflowPresetActive
          ? cashflowIncludesOpenPlan
          : defaultShowPlannedUnrealized;
  const initialFormTransactionType = isIdsPreset
    ? "ACTUAL"
    : isPlanPreset
      ? "PLANNED"
      : isOverduePreset || isTodayPlannedPreset || isPlannedPreset
        ? "PLANNED"
        : cashflowPresetActive && !cashflowIncludesActual
          ? "PLANNED"
          : defaultShowActual
            ? "ACTUAL"
            : "PLANNED";
  const todayPlannedDateKey = new Date().toISOString().slice(0, 10);
  /** date_from/date_to из URL (бюджеты и др. deep-link’и вне cashflow-preset). */
  const urlDateFromParam = cashflowDateFromParam?.trim() || "";
  const urlDateToParam = cashflowDateToParam?.trim() || "";
  const initialDateFrom = isIdsPreset
    ? ""
    : isTodayPlannedPreset
      ? todayPlannedDateKey
      : cashflowApiDates?.dateFrom ?? urlDateFromParam;
  const initialDateTo = isIdsPreset
    ? ""
    : isTodayPlannedPreset
      ? todayPlannedDateKey
      : cashflowApiDates?.dateTo ?? urlDateToParam;
  const initialSelectedDirections = ((): Set<TransactionOut["direction"]> => {
    if (cashflowPresetActive && cashflowDirection) {
      return new Set([cashflowDirection]);
    }
    return new Set();
  })();

  const [items, setItems] = useState<ItemOut[]>([]);
  const [itemTxCounts, setItemTxCounts] = useState<Map<number, number>>(new Map());
  const [counterpartyTxCounts, setCounterpartyTxCounts] = useState<Map<number, number>>(new Map());
  const [categoryTxCountsById, setCategoryTxCountsById] = useState<Map<number, number>>(new Map());
  const [banks, setBanks] = useState<BankOut[]>([]);
  const [counterparties, setCounterparties] = useState<CounterpartyOut[]>([]);
  const [counterpartyLoading, setCounterpartyLoading] = useState(false);
  const [counterpartyError, setCounterpartyError] = useState<string | null>(null);
  const [txs, setTxs] = useState<TransactionOut[]>([]);
  const [txCursor, setTxCursor] = useState<string | null>(null);
  const [hasMoreTxs, setHasMoreTxs] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [fxRatesByDate, setFxRatesByDate] = useState<Record<string, FxRateOut[]>>({});
  const [loading, setLoading] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [dialogMode, setDialogMode] = useState<
    "create" | "edit" | "bulk-edit" | null
  >(null);
  const [isLoanRepaymentModalOpen, setIsLoanRepaymentModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<TransactionOut | null>(null);
  const [realizeSource, setRealizeSource] = useState<TransactionCard | null>(null);
  const [bulkEditIds, setBulkEditIds] = useState<number[] | null>(null);
  const [bulkEditBaseline, setBulkEditBaseline] = useState<BulkEditBaseline | null>(
    null
  );
  const [isBulkEditConfirmOpen, setIsBulkEditConfirmOpen] = useState(false);
  const [isBulkEditing, setIsBulkEditing] = useState(false);
  const [splitParts, setSplitParts] = useState<
    { amountStr: string; categoryId: number | null; commentStr: string }[]
  >([]);
  const splitPartsSumCents = useMemo(
    () =>
      splitParts.reduce(
        (s, p) => s + Math.max(0, parseRubToCents(normalizeRubOnBlur(p.amountStr)) ?? 0),
        0
      ),
    [splitParts]
  );
  const [unsplitConfirmTxId, setUnsplitConfirmTxId] = useState<number | null>(null);
  const [unsplitLoading, setUnsplitLoading] = useState(false);
  const [splitSectionOpen, setSplitSectionOpen] = useState(false);
  const [splitEnabled, setSplitEnabled] = useState(false);
  const [addChildParentTx, setAddChildParentTx] = useState<TransactionCard | null>(null);
  const [addChildReturnToParentEdit, setAddChildReturnToParentEdit] = useState(false);
  const [showActive, setShowActive] = useState(initialShowActive);
  const [showDeleted, setShowDeleted] = useState(initialShowDeleted);
  const [showConfirmed, setShowConfirmed] = useState(true);
  const [showUnconfirmed, setShowUnconfirmed] = useState(true);
  const [showCheckpoints, setShowCheckpoints] = useState(false);
  const [formTransactionType, setFormTransactionType] = useState<
    TransactionOut["transaction_type"]
  >(() => initialFormTransactionType);
  const [showActual, setShowActual] = useState(initialShowActual);
  const [showPlanned, setShowPlanned] = useState(
    initialShowPlannedRealized || initialShowPlannedUnrealized
  );
  const [showPlannedRealized, setShowPlannedRealized] = useState(
    initialShowPlannedRealized
  );
  const [showPlannedUnrealized, setShowPlannedUnrealized] = useState(
    initialShowPlannedUnrealized
  );
  const [dateFrom, setDateFrom] = useState(initialDateFrom);
  const [dateTo, setDateTo] = useState(initialDateTo);

  // Deep-link: фильтр по конкретным id транзакций (AI-чат и внешние ссылки)
  const [transactionIdsFilter, setTransactionIdsFilter] = useState<number[]>(() =>
    isIdsPreset ? idsFromQuery : []
  );
  // preset=plan: plan_id (один план) или пусто = все планы; + подтип plan_filter
  const [selectedPlanIds, setSelectedPlanIds] = useState<Set<number>>(() =>
    isPlanPreset && hasPlanDeepLink ? new Set([planIdParam]) : new Set()
  );
  const [filterFacets, setFilterFacets] = useState<FilterFacetMaps>(EMPTY_FILTER_FACETS);
  const [facetLoading, setFacetLoading] = useState<Record<FilterFacetKey, boolean>>(() =>
    ALL_FILTER_FACETS.reduce(
      (acc, key) => {
        acc[key] = true;
        return acc;
      },
      { ...FILTER_FACETS_IDLE }
    )
  );
  const facetParamsKeyRef = useRef<string | null>(null);
  const facetRequestIdRef = useRef(0);
  const [planPresetFilter, setPlanPresetFilter] = useState<
    "total" | "realized" | "overdue" | "upcoming" | "deleted" | null
  >(() => planFilterPreset);
  const [planFilterResetKey, setPlanFilterResetKey] = useState(0);
  const [commentFilter, setCommentFilter] = useState("");
  const [itemFilterResetKey, setItemFilterResetKey] = useState(0);
  const counterpartyIdParam = searchParams.get("counterparty_id");
  const categoryIdParam = searchParams.get("category_id");
  const categoryIdFromUrl = useMemo(() => {
    if (!categoryIdParam) return null;
    const id = Number(categoryIdParam);
    return Number.isFinite(id) && id > 0 ? id : null;
  }, [categoryIdParam]);
  const categoryDeepLinkAppliedRef = useRef(false);
  const [selectedCounterpartyIds, setSelectedCounterpartyIds] = useState<Set<number>>(
    () => {
      if (counterpartyIdParam) {
        const id = Number(counterpartyIdParam);
        if (Number.isFinite(id) && id > 0) return new Set([id]);
      }
      return new Set();
    }
  );
  const [selectedRelatedItemIds, setSelectedRelatedItemIds] = useState<Set<number>>(
    () => new Set()
  );
  const [counterpartyMissing, setCounterpartyMissing] = useState(false);
  const [planMissing, setPlanMissing] = useState(false);
  const [realizeLinkFilter, setRealizeLinkFilter] = useState<
    "missing" | "present" | null
  >(null);
  const [dueFilter, setDueFilter] = useState<PlannedDueFilter | null>(() =>
    isOverduePreset ? "overdue" : null
  );
  const applyDueFilter = useCallback((next: PlannedDueFilter | null) => {
    setDueFilter(next);
    const params = new URLSearchParams(searchParams.toString());
    const preset = params.get("preset");
    const focusOpenPlanned = () => {
      setShowActual(false);
      setShowPlanned(true);
      setShowPlannedRealized(false);
      setShowPlannedUnrealized(true);
    };
    if (next === "overdue") {
      params.set("preset", "overdue-planned");
      focusOpenPlanned();
      if (preset === "today-planned") {
        setDateFrom("");
        setDateTo("");
      }
    } else if (next === "not_overdue") {
      if (preset === "overdue-planned" || preset === "today-planned") {
        params.delete("preset");
      }
      focusOpenPlanned();
      if (preset === "today-planned") {
        setDateFrom("");
        setDateTo("");
      }
    } else {
      if (preset === "overdue-planned") params.delete("preset");
      setShowActual(defaultShowActual);
      setShowPlanned(defaultShowPlannedRealized || defaultShowPlannedUnrealized);
      setShowPlannedRealized(defaultShowPlannedRealized);
      setShowPlannedUnrealized(defaultShowPlannedUnrealized);
    }
    const nextQuery = params.toString();
    if (nextQuery !== searchParams.toString()) {
      router.replace(nextQuery ? `${pathname}?${nextQuery}` : pathname);
    }
  }, [
    defaultShowActual,
    defaultShowPlannedRealized,
    defaultShowPlannedUnrealized,
    pathname,
    router,
    searchParams,
  ]);
  const [selectedTransferDestinationItemIds, setSelectedTransferDestinationItemIds] =
    useState<Set<number>>(() => new Set());
  const [amountFrom, setAmountFrom] = useState("");
  const [amountTo, setAmountTo] = useState("");
  const [selectedDirections, setSelectedDirections] = useState<
    Set<TransactionOut["direction"]>
  >(() => initialSelectedDirections);
  const [selectedCategoryFilterKeys, setSelectedCategoryFilterKeys] = useState<
    Set<string>
  >(() => new Set());
  const [isCurrencyFilterOpen, setIsCurrencyFilterOpen] = useState(false);
  const [selectedCurrencyCodes, setSelectedCurrencyCodes] = useState<Set<string>>(
    () => new Set()
  );
  const itemIdParam = searchParams.get("item_id");
  const [selectedItemIds, setSelectedItemIds] = useState<Set<number>>(
    () => {
      if (itemIdParam) {
        const id = Number(itemIdParam);
        if (Number.isFinite(id) && id > 0) return new Set([id]);
      }
      return new Set();
    }
  );

  const [date, setDate] = useState(() => todayDateKey());
  const [time, setTime] = useState(() => nowInTimezone().time);
  const [txTimezone, setTxTimezone] = useState(DEFAULT_TIMEZONE);
  const [direction, setDirection] = useState<"INCOME" | "EXPENSE" | "TRANSFER">(
    "EXPENSE"
  );
  const [formMode, setFormMode] = useState<TransactionFormMode>("STANDARD");
  const [debtDirection, setDebtDirection] = useState<DebtDirection>("I_PAID");
  const [debtPayForCounterpartyId, setDebtPayForCounterpartyId] = useState<number | null>(null);
  const [debtSplitAmountStr, setDebtSplitAmountStr] = useState("");
  const [wherePaidCounterpartyId, setWherePaidCounterpartyId] = useState<number | null>(null);
  const [debtSettlementMode, setDebtSettlementMode] = useState<"existing" | "new">("existing");
  const [debtSettlementItemId, setDebtSettlementItemId] = useState<number | null>(null);
  const [debtSettlementNewName, setDebtSettlementNewName] = useState("");
  const [primaryItemId, setPrimaryItemId] = useState<number | null>(null);
  const [counterpartyItemId, setCounterpartyItemId] = useState<number | null>(null);
  const [counterpartyId, setCounterpartyId] = useState<number | null>(null);
  const [amountStr, setAmountStr] = useState("");
  const [debtAmountStr, setDebtAmountStr] = useState("");
  const [amountCounterpartyStr, setAmountCounterpartyStr] = useState("");
  const [primaryQuantityLots, setPrimaryQuantityLots] = useState("");
  const [counterpartyQuantityLots, setCounterpartyQuantityLots] = useState("");
  const [primaryQuantityUnitsStr, setPrimaryQuantityUnitsStr] = useState("");
  const [counterpartyQuantityUnitsStr, setCounterpartyQuantityUnitsStr] = useState("");
  const [loanTotalStr, setLoanTotalStr] = useState("");
  const [loanInterestStr, setLoanInterestStr] = useState("");
  const [selectedCategoryPath, setSelectedCategoryPath] = useState<{
    l1: string;
    l2: string;
    l3: string;
  } | null>(null);
  const [categoryNodes, setCategoryNodes] = useState<CategoryNode[]>([]);
  const [plans, setPlans] = useState<PlanOut[]>([]);
  const [comment, setComment] = useState("");
  const [relatedItemId, setRelatedItemId] = useState<number | null>(null);
  const [assetLinkType, setAssetLinkType] = useState<AssetLinkType | null>(null);
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);
  const [importSource, setImportSource] = useState<ImportSourceKey>(null);
  const [importOperationsModalOpen, setImportOperationsModalOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const [isQrCodeLoading, setIsQrCodeLoading] = useState(false);
  const qrCodeInputRef = useRef<HTMLInputElement>(null);
  const [receiptRecognizing, setReceiptRecognizing] = useState(false);
  const [receiptMessage, setReceiptMessage] = useState<{
    type: "success" | "suggest_create";
    inn?: string;
  } | null>(null);
  const receiptToolbarInputRef = useRef<HTMLInputElement>(null);
  /** На мобильной: меню выбора типа добавления (Простая транзакция / Погашение кредита / Долг / Чек) по нажатию "+". */
  const [mobileAddMenuOpen, setMobileAddMenuOpen] = useState(false);
  const [mobileTxSearchOpen, setMobileTxSearchOpen] = useState(false);
  const [mobileTxSearch, setMobileTxSearch] = useState("");
  const [debouncedTxSearch, setDebouncedTxSearch] = useState("");
  useEffect(() => {
    const q = mobileTxSearch.trim();
    const id = window.setTimeout(() => setDebouncedTxSearch(q), 300);
    return () => window.clearTimeout(id);
  }, [mobileTxSearch]);
  const searchQuery = debouncedTxSearch;
  const [wizardEntry, setWizardEntry] = useState<"LOAN_REPAYMENT" | "DEBTS" | null>(null);
  /** На мобильной: полноэкранный визард добавления транзакции (открывается по "+"). */
  const [txWizardOpen, setTxWizardOpen] = useState(false);

  const [selectedTxIds, setSelectedTxIds] = useState<Set<number>>(() => new Set());
  const [deleteIds, setDeleteIds] = useState<number[] | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmingTxId, setConfirmingTxId] = useState<number | null>(null);
  const [skippingTxId, setSkippingTxId] = useState<number | null>(null);
  const [isBulkConfirming, setIsBulkConfirming] = useState(false);
  const txRequestIdRef = useRef(0);
  const onboardingAppliedRef = useRef<string | null>(null);
  const [checkpoints, setCheckpoints] = useState<BalanceCheckpointWithItemOut[]>([]);
  const [countsByDirection, setCountsByDirection] = useState<TransactionCountsByDirectionOut | null>(
    null
  );
  /** При включённых фильтрах: true = загружены все без пагинации (после нажатия «Отобразить все»). */
  const [showAllFiltered, setShowAllFiltered] = useState(false);

  useEffect(() => {
    if (!isWizardOpen) {
      onboardingAppliedRef.current = null;
    }
  }, [isWizardOpen]);

  const loadCategories = useCallback(async () => {
    try {
      const data = await fetchCategories();
      setCategoryNodes(data);
    } catch (err: unknown) {
      const msg = err && typeof err === "object" && "message" in err ? String((err as { message: string }).message) : "Не удалось загрузить категории.";
      setError(msg);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchCategories()
      .then((data) => {
        if (!cancelled) setCategoryNodes(data);
      })
      .catch((err: any) => {
        if (!cancelled) {
          setError(err?.message ?? "Не удалось загрузить категории.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [setError]);

  useEffect(() => {
    let cancelled = false;
    fetchPlans()
      .then((data) => {
        if (!cancelled) setPlans(data);
      })
      .catch(() => {
        if (!cancelled) setPlans([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const normalizeCategoryValue = useCallback((value: string) => {
    const trimmed = value.trim();
    if (!trimmed || trimmed === CATEGORY_PLACEHOLDER) return "";
    return trimmed;
  }, []);

  const categoryMaps = useMemo(
    () => buildCategoryMaps(categoryNodes),
    [categoryNodes]
  );
  const scopedCategoryMaps = useMemo(() => {
    const scope = direction === "TRANSFER" ? undefined : direction;
    return buildCategoryMaps(categoryNodes, scope);
  }, [categoryNodes, direction]);


  // Не сужать по direction формы: по умолчанию он EXPENSE, и доходные категории
  // тогда не резолвятся в id и фильтр списка их молча игнорирует.
  const filterCategoryPaths = useMemo(
    () => buildCategoryPaths(categoryNodes),
    [categoryNodes]
  );


  const categoryFilterPathByKey = useMemo(() => {
    return new Map(
      filterCategoryPaths.map((option) => [
        makeCategoryPathKey(
          normalizeCategoryValue(option.l1),
          normalizeCategoryValue(option.l2),
          normalizeCategoryValue(option.l3)
        ),
        option,
      ])
    );
  }, [filterCategoryPaths, normalizeCategoryValue]);

  const selectedCategoryFilterOptions = useMemo(() => {
    const options: CategoryPathOption[] = [];
    selectedCategoryFilterKeys.forEach((key) => {
      const option = categoryFilterPathByKey.get(key);
      if (option) options.push(option);
    });
    return options;
  }, [selectedCategoryFilterKeys, categoryFilterPathByKey]);

  const categoryLookup = useMemo(
    () => buildCategoryLookup(categoryNodes),
    [categoryNodes]
  );

  useEffect(() => {
    if (!categoryIdFromUrl || categoryNodes.length === 0) return;
    if (categoryDeepLinkAppliedRef.current) return;
    const path = categoryLookup.idToPath.get(categoryIdFromUrl);
    if (!path?.length) return;
    const key = makeCategoryPathKey(
      normalizeCategoryValue(path[0] ?? ""),
      normalizeCategoryValue(path[1] ?? ""),
      normalizeCategoryValue(path[2] ?? "")
    );
    setSelectedCategoryFilterKeys(new Set([key]));
    categoryDeepLinkAppliedRef.current = true;
  }, [
    categoryIdFromUrl,
    categoryNodes.length,
    categoryLookup.idToPath,
    normalizeCategoryValue,
  ]);

  const facetsLoadingAny = useMemo(
    () => ALL_FILTER_FACETS.some((key) => facetLoading[key]),
    [facetLoading]
  );

  const effectiveFilterFacets = useMemo(() => {
    if (filterFacetsHaveData(filterFacets) || facetsLoadingAny) return filterFacets;
    return buildClientFilterFacetFallback(txs, itemTxCounts);
  }, [filterFacets, facetsLoadingAny, txs, itemTxCounts]);

  const categoryTxCounts = useMemo(() => {
    const counts = new Map<string, number>();
    effectiveFilterFacets.categories.forEach((count, id) => {
      const path = categoryLookup.idToPath.get(id);
      if (!path) return;
      const key = makeCategoryPathKey(
        normalizeCategoryValue(path[0] ?? ""),
        normalizeCategoryValue(path[1] ?? ""),
        normalizeCategoryValue(path[2] ?? "")
      );
      counts.set(key, (counts.get(key) ?? 0) + count);
    });
    return counts;
  }, [effectiveFilterFacets.categories, categoryLookup, normalizeCategoryValue]);

  const planTxCounts = effectiveFilterFacets.plans;
  const relatedItemTxCounts = effectiveFilterFacets.related;
  const transferDestinationTxCounts = effectiveFilterFacets.transfer;

  const getCategoryParts = useCallback(
    (categoryId: number | null): [string, string, string] => {
      if (!categoryId) return ["", "", ""];
      const parts = categoryLookup.idToPath.get(categoryId) ?? [];
      const [l1, l2, l3] = parts;
      return [l1 ?? "", l2 ?? "", l3 ?? ""];
    },
    [categoryLookup.idToPath]
  );

  const getCategoryLines = useCallback(
    (categoryId: number | null): [string, string, string] => {
      const [l1, l2, l3] = getCategoryParts(categoryId);
      return [
        l1 || CATEGORY_PLACEHOLDER,
        l2 || CATEGORY_PLACEHOLDER,
        l3 || CATEGORY_PLACEHOLDER,
      ];
    },
    [getCategoryParts]
  );

  const resolveCategoryIcon = useCallback(
    (categoryId: number | null) => {
      if (!categoryId) return CATEGORY_ICON_FALLBACK;
      const path = categoryLookup.idToPath.get(categoryId);
      if (!path || path.length === 0) return CATEGORY_ICON_FALLBACK;
      for (let depth = path.length; depth >= 1; depth -= 1) {
        const key = makeCategoryPathKey(...path.slice(0, depth));
        const targetId = categoryLookup.pathToId.get(key);
        if (!targetId) continue;
        const iconName = categoryLookup.idToIcon.get(targetId);
        if (!iconName) continue;
        const normalizedIconName = iconName.trim();
        if (!normalizedIconName) continue;
        const Icon = CATEGORY_ICON_BY_NAME[normalizedIconName];
        if (Icon) return Icon;
      }
      return CATEGORY_ICON_FALLBACK;
    },
    [categoryLookup.idToIcon, categoryLookup.idToPath, categoryLookup.pathToId]
  );

  const categoryFilterIds = useMemo(() => {
    if (selectedCategoryFilterOptions.length === 0) return EMPTY_NUMBER_ARRAY;
    const ids: number[] = [];
    categoryLookup.idToPath.forEach((path, id) => {
      const [l1 = "", l2 = "", l3 = ""] = path;
      const matches = selectedCategoryFilterOptions.some((option) => {
        if (option.l1 !== l1) return false;
        if (option.l2 !== CATEGORY_PLACEHOLDER && option.l2 !== l2) return false;
        if (option.l3 !== CATEGORY_PLACEHOLDER && option.l3 !== l3) return false;
        return true;
      });
      if (matches) ids.push(id);
    });
    return ids;
  }, [categoryLookup.idToPath, selectedCategoryFilterOptions]);

  const itemsById = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items]
  );
  const currencyItemIds = useMemo(() => {
    if (selectedCurrencyCodes.size === 0) return EMPTY_NUMBER_ARRAY;
    return items
      .filter((item) => selectedCurrencyCodes.has(item.currency_code))
      .map((item) => item.id);
  }, [items, selectedCurrencyCodes]);
  const activeItems = useMemo(
    () => items.filter((item) => !item.archived_at && !item.closed_at),
    [items]
  );
  const itemsForSelector = useMemo(() => items, [items]);
  const banksById = useMemo(
    () => new Map(banks.map((bank) => [bank.id, bank])),
    [banks]
  );
  const counterpartiesById = useMemo(
    () => new Map(counterparties.map((counterparty) => [counterparty.id, counterparty])),
    [counterparties]
  );
  const selectableCounterparties = useMemo(
    () => counterparties.filter((counterparty) => !counterparty.deleted_at),
    [counterparties]
  );
  const sortedCounterparties = useMemo(() => {
    return [...selectableCounterparties].sort((a, b) =>
      buildCounterpartyName(a).localeCompare(buildCounterpartyName(b), "ru", {
        sensitivity: "base",
      })
    );
  }, [selectableCounterparties]);
  const resolveItemEffectiveKind = useCallback(
    (item: ItemOut) => getEffectiveItemKind(item, item.current_value_rub),
    []
  );
  const assetItems = useMemo(
    () => itemsForSelector.filter((item) => resolveItemEffectiveKind(item) === "ASSET"),
    [itemsForSelector, resolveItemEffectiveKind]
  );
  const liabilityItems = useMemo(
    () => itemsForSelector.filter((item) => resolveItemEffectiveKind(item) === "LIABILITY"),
    [itemsForSelector, resolveItemEffectiveKind]
  );
  const currencyOptions = useMemo(() => {
    const values = new Set<string>();
    items.forEach((item) => {
      if (item.currency_code) values.add(item.currency_code);
    });
    return Array.from(values).sort((a, b) => a.localeCompare(b, "ru"));
  }, [items]);

  const itemName = (id: number | null | undefined) => {
    if (!id) return "-";
    return itemsById.get(id)?.name ?? `#${id}`;
  };
  const itemCurrencyCode = (id: number | null | undefined) => {
    if (!id) return "-";
    return itemsById.get(id)?.currency_code ?? "-";
  };
  const getDisplayPrimaryItemId = (tx: TransactionOut) =>
    tx.primary_card_item_id ?? tx.primary_item_id;
  const getDisplayCounterpartyItemId = (tx: TransactionOut) =>
    tx.counterparty_card_item_id ?? tx.counterparty_item_id;
  const getItemCounterparty = (id: number | null | undefined) => {
    if (!id) return null;
    const cpId = itemsById.get(id)?.counterparty_id;
    if (!cpId) return null;
    return counterpartiesById.get(cpId) ?? null;
  };
  const getCounterpartyForItemId = (id: number | null | undefined) => getItemCounterparty(id) ?? null;
  const itemCounterpartyLogoUrl = (id: number | null | undefined) => {
    const cp = getItemCounterparty(id);
    if (!cp) return null;
    const candidates = getCounterpartyImageUrlCandidates(cp, API_BASE);
    return candidates[0] ?? null;
  };
  const itemCounterpartyName = (id: number | null | undefined) => {
    if (!id) return "";
    const cpId = itemsById.get(id)?.counterparty_id;
    if (!cpId) return "";
    const cp = counterpartiesById.get(cpId);
    if (!cp) return "";
    return buildCounterpartyDisplayName(cp);
  };
  const itemBankLogoUrl = itemCounterpartyLogoUrl;
  const itemBankName = itemCounterpartyName;
  /** Основная стоимость актива для отображения (по primary_value_kind). */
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
  const getEffectiveItemMeta = (itemId: number | null | undefined) => {
    if (!itemId) return null;
    const selected = itemsById.get(itemId);
    if (!selected) return null;
    let effective = selected;
    let minDate = accountingStartDate ?? selected.open_date ?? "";
    if (selected.open_date && selected.open_date > minDate) {
      minDate = selected.open_date;
    }
    if (selected.type_code === "bank_card" && selected.card_account_id) {
      const account = itemsById.get(selected.card_account_id);
      if (account) {
        effective = account;
        if (account.open_date && account.open_date > minDate) {
          minDate = account.open_date;
        }
      }
    }
    const currencyCode = effective.currency_code || selected.currency_code || "";
    return { selected, effective, minDate, currencyCode, typeCode: selected.type_code };
  };
  const counterpartyLabel = (id: number | null | undefined) => {
    if (!id) return "";
    const counterparty = counterpartiesById.get(id);
    return counterparty ? buildCounterpartyName(counterparty) : "";
  };
  const primaryItem = primaryItemId ? itemsById.get(primaryItemId) ?? null : null;
  const counterpartyItem = counterpartyItemId
    ? itemsById.get(counterpartyItemId) ?? null
    : null;

  const getFxRateForDate = (date: string, currencyCode: string) => {
    if (!currencyCode || currencyCode === "RUB") return 1;
    const dateKey = getDateKey(date);
    if (!dateKey) return null;
    const rates = fxRatesByDate[dateKey];
    if (!rates) return null;
    return rates.find((rate) => rate.char_code === currencyCode)?.rate ?? null;
  };

  const getRubEquivalentCents = (tx: TransactionCard, currencyCode: string) => {
    const rate =
      !currencyCode || currencyCode.toUpperCase() === "RUB"
        ? 1
        : getFxRateForDate(tx.transaction_date, currencyCode);
    return minorToRubCents(tx.amount, currencyCode, rate);
  };

  const isTransfer = direction === "TRANSFER";
  const primaryIsMoex = isMoexItem(primaryItem);
  const counterpartyIsMoex = isTransfer && isMoexItem(counterpartyItem);
  const primaryIsCrypto = isCryptoItem(primaryItem);
  const counterpartyIsCrypto = isTransfer && isCryptoItem(counterpartyItem);
  const isLoanRepayment = formMode === "LOAN_REPAYMENT";
  const isDebts = formMode === "DEBTS";
  const isActualTransaction = formTransactionType === "ACTUAL";
  const isPlannedTransaction = formTransactionType === "PLANNED";
  const showCounterpartySelect = isTransfer || isLoanRepayment;
  /** Для взаимозачёта: долги в активах (вам должны, баланс > 0) — Откуда; долги в обязательствах (вы должны, баланс < 0) — Куда. */
  const settlementItemsAsset = useMemo(
    () =>
      itemsForSelector.filter(
        (it) =>
          it.type_code === "counterparty_settlements" &&
          (it.current_value_rub ?? 0) > 0 &&
          it.archived_at == null
      ),
    [itemsForSelector]
  );
  const settlementItemsLiability = useMemo(
    () =>
      itemsForSelector.filter(
        (it) =>
          it.type_code === "counterparty_settlements" &&
          (it.current_value_rub ?? 0) < 0 &&
          it.archived_at == null
      ),
    [itemsForSelector]
  );
  const primarySelectItems = isLoanRepayment
    ? assetItems
    : isDebts
      ? debtDirection === "DEBT_OFFSET"
        ? settlementItemsAsset
        : itemsForSelector
      : itemsForSelector;
  const counterpartySelectItems =
    isLoanRepayment
      ? liabilityItems
      : isDebts && debtDirection === "DEBT_OFFSET"
        ? settlementItemsLiability
        : itemsForSelector;
  const currentDebtCounterpartyId = isDebts
    ? debtDirection === "I_PAID_FOR_SOMEONE"
      ? debtPayForCounterpartyId
      : counterpartyId
    : null;
  const settlementItemsForDebtCounterparty = useMemo(() => {
    if (currentDebtCounterpartyId == null) return [];
    return itemsForSelector.filter(
      (it) =>
        it.type_code === "counterparty_settlements" &&
        it.counterparty_id === currentDebtCounterpartyId &&
        it.archived_at == null
    );
  }, [itemsForSelector, currentDebtCounterpartyId]);

  const onCounterpartyChangeMain = useCallback((ids: number[]) => {
    setCounterpartyId(ids[0] ?? null);
  }, []);
  const onAddCounterpartyMain = useCallback((draft: string) => {
    setCreateCounterpartyTarget("main");
    setCreateCounterpartyDraftName(draft);
    setCreateCounterpartyOpen(true);
  }, []);
  const onDebtPayForCounterpartyChange = useCallback((ids: number[]) => {
    setDebtPayForCounterpartyId(ids[0] ?? null);
    setDebtSettlementMode("existing");
    setDebtSettlementItemId(null);
    setDebtSettlementNewName("");
  }, []);
  const onAddCounterpartyDebtPayFor = useCallback((draft: string) => {
    setCreateCounterpartyTarget("debtPayFor");
    setCreateCounterpartyDraftName(draft);
    setCreateCounterpartyOpen(true);
  }, []);
  const onWherePaidCounterpartyChange = useCallback((ids: number[]) => {
    setWherePaidCounterpartyId(ids[0] ?? null);
  }, []);
  const onAddCounterpartyWherePaid = useCallback((draft: string) => {
    setCreateCounterpartyTarget("wherePaid");
    setCreateCounterpartyDraftName(draft);
    setCreateCounterpartyOpen(true);
  }, []);
  const onCounterpartyChangeWithDebtReset = useCallback(
    (ids: number[]) => {
      setCounterpartyId(ids[0] ?? null);
      if (
        formMode === "DEBTS" &&
        (debtDirection === "I_PAID" ||
          debtDirection === "THEY_PAID" ||
          debtDirection === "THEY_PAID_FOR_ME")
      ) {
        setDebtSettlementMode("existing");
        setDebtSettlementItemId(null);
        setDebtSettlementNewName("");
      }
    },
    [formMode, debtDirection]
  );

  const primaryCurrencyCode = primaryItemId
    ? getEffectiveItemMeta(primaryItemId)?.currencyCode ?? null
    : null;
  const debtCurrencyCode =
    isDebts && (debtDirection === "I_PAID" || debtDirection === "THEY_PAID")
      ? debtSettlementMode === "existing" && debtSettlementItemId != null
        ? itemsById.get(debtSettlementItemId)?.currency_code ?? primaryCurrencyCode ?? null
        : primaryCurrencyCode
      : null;
  const isDebtCrossCurrency =
    isDebts &&
    (debtDirection === "I_PAID" || debtDirection === "THEY_PAID") &&
    primaryCurrencyCode != null &&
    debtCurrencyCode != null &&
    primaryCurrencyCode !== debtCurrencyCode;
  const counterpartyCurrencyCode = counterpartyItemId
    ? getEffectiveItemMeta(counterpartyItemId)?.currencyCode ?? null
    : null;
  const isCrossCurrencyTransfer =
    (isTransfer ||
      (isDebts &&
        debtDirection === "DEBT_OFFSET" &&
        primaryItemId != null &&
        counterpartyItemId != null)) &&
    primaryCurrencyCode &&
    counterpartyCurrencyCode &&
    primaryCurrencyCode !== counterpartyCurrencyCode;
  const loanTotals = useMemo(() => {
    const totalCents = loanTotalStr.trim()
      ? parseRubToCents(loanTotalStr)
      : null;
    const interestCents = loanInterestStr.trim()
      ? parseRubToCents(loanInterestStr)
      : null;
    const total =
      totalCents != null && Number.isFinite(totalCents) ? totalCents : null;
    const interest =
      interestCents != null && Number.isFinite(interestCents)
        ? interestCents
        : null;
    const principal =
      total != null && interest != null ? total - interest : null;
    return { total, interest, principal };
  }, [loanTotalStr, loanInterestStr]);
  const loanPrincipalLabel =
    loanTotals.principal == null
      ? "-"
      : `${formatAmount(loanTotals.principal)}${
          primaryCurrencyCode ? ` ${primaryCurrencyCode}` : ""
        }`;

  const getFullAmountForTransfer = useCallback(() => {
    if (!primaryItemId || !isTransfer) return null;
    const item = itemsById.get(primaryItemId);
    if (!item) return null;

    // Для обычных активов получаем текущую сумму
    let balanceCents = getItemDisplayBalanceCents(item);
    
    // Если валюта не RUB, конвертируем в валюту актива
    const currencyCode = primaryCurrencyCode;
    if (currencyCode && currencyCode !== "RUB") {
      const rate = getFxRateForDate(date, currencyCode);
      if (!rate) return null;
      // Конвертируем из рублей в валюту: рубли / курс
      const amountInCurrency = balanceCents / 100 / rate;
      return formatCentsForInput(Math.round(amountInCurrency * 100));
    }

    // Для RUB просто форматируем
    return formatCentsForInput(balanceCents);
  }, [primaryItemId, isTransfer, itemsById, primaryCurrencyCode, date, getItemDisplayBalanceCents, getFxRateForDate]);

  const handleFullAmountClick = useCallback(() => {
    if (!primaryItemId || !isTransfer) return;
    const item = itemsById.get(primaryItemId);
    if (!item) return;

    // Для MOEX активов заполняем поле "Количество лотов"
    if (isMoexItem(item)) {
      const lots = item.position_lots ?? 0;
      if (lots > 0) {
        setPrimaryQuantityLots(String(lots));
      }
      return;
    }
    // Для крипты заполняем поле "Количество (единиц)"
    if (isCryptoItem(item)) {
      const units = item.quantity_units ?? 0;
      if (units > 0) {
        setPrimaryQuantityUnitsStr(String(units));
      }
      return;
    }

    // Для обычных активов заполняем поле "Сумма"
    const fullAmount = getFullAmountForTransfer();
    if (fullAmount !== null) {
      setAmountStr(fullAmount);
    }
  }, [primaryItemId, isTransfer, itemsById, getFullAmountForTransfer]);

  useEffect(() => {
    if (!isCrossCurrencyTransfer) {
      setAmountCounterpartyStr("");
    }
  }, [isCrossCurrencyTransfer]);

  useEffect(() => {
    if (primaryIsMoex) return;
    if (primaryQuantityLots) setPrimaryQuantityLots("");
  }, [primaryIsMoex, primaryQuantityLots]);

  useEffect(() => {
    if (isTransfer && counterpartyIsMoex) return;
    if (counterpartyQuantityLots) setCounterpartyQuantityLots("");
  }, [counterpartyIsMoex, counterpartyQuantityLots, isTransfer]);

  useEffect(() => {
    if (primaryIsCrypto) return;
    if (primaryQuantityUnitsStr) setPrimaryQuantityUnitsStr("");
  }, [primaryIsCrypto, primaryQuantityUnitsStr]);

  useEffect(() => {
    if (isTransfer && counterpartyIsCrypto) return;
    if (counterpartyQuantityUnitsStr) setCounterpartyQuantityUnitsStr("");
  }, [counterpartyIsCrypto, counterpartyQuantityUnitsStr, isTransfer]);

  const isDialogOpen = dialogMode !== null;
  const isEditMode = dialogMode === "edit";
  const isBulkEdit = dialogMode === "bulk-edit";
  const isRealizeMode = realizeSource !== null;
  /** Смена вида (простая / погашение / долги) при редактировании — только для «обычных» транзакций. */
  const canChangeTransactionFormModeInEdit =
    isEditMode &&
    editingTx != null &&
    !editingTx.is_split_parent &&
    editingTx.parent_transaction_id == null &&
    editingTx.asset_link_type == null;

  const applyCategorySelection = (l1: string, l2: string, l3: string) => {
    if (!l1 || (l1 === CATEGORY_PLACEHOLDER && !l2 && !l3)) {
      setSelectedCategoryPath(null);
    } else {
      setSelectedCategoryPath({ l1, l2, l3 });
    }
  };

  const applyCategorySelectionById = (categoryId: number | null) => {
    const [l1, l2, l3] = getCategoryParts(categoryId);
    applyCategorySelection(
      l1,
      l2 || CATEGORY_PLACEHOLDER,
      l3 || CATEGORY_PLACEHOLDER
    );
  };

  const cat1 = selectedCategoryPath?.l1 || "";
  const cat2 = selectedCategoryPath?.l2 || "";
  const cat3 = selectedCategoryPath?.l3 || "";

  const resolveCategoryId = (l1: string, l2: string, l3: string) => {
    const key = makeCategoryPathKey(
      normalizeCategoryValue(l1),
      normalizeCategoryValue(l2),
      normalizeCategoryValue(l3)
    );
    return categoryLookup.pathToId.get(key) ?? null;
  };


  const resetForm = () => {
    const now = nowInTimezone(displayTimezone);
    setDate(now.dateKey);
    setTime(now.time);
    setTxTimezone(displayTimezone);
    setDirection("EXPENSE");
    setFormMode("STANDARD");
    setDebtDirection("I_PAID");
    setDebtPayForCounterpartyId(null);
    setDebtSplitAmountStr("");
    setWherePaidCounterpartyId(null);
    setFormTransactionType(defaultShowActual ? "ACTUAL" : "PLANNED");
    setPrimaryItemId(null);
    setCounterpartyItemId(null);
    setCounterpartyId(null);
    setAmountStr("");
    setDebtAmountStr("");
    setAmountCounterpartyStr("");
    setPrimaryQuantityLots("");
    setCounterpartyQuantityLots("");
    setPrimaryQuantityUnitsStr("");
    setCounterpartyQuantityUnitsStr("");
    setLoanTotalStr("");
    setLoanInterestStr("");
    applyCategorySelection("", "", "");
    setComment("");
    setRelatedItemId(null);
    setAssetLinkType(null);
    setReceiptMessage(null);
    setDebtSettlementMode("existing");
    setDebtSettlementItemId(null);
    setDebtSettlementNewName("");
  };

  const closeDialog = () => {
    setDialogMode(null);
    setEditingTx(null);
    setRealizeSource(null);
    setAddChildParentTx(null);
    setAddChildReturnToParentEdit(false);
    setFormError(null);
    setBulkEditIds(null);
    setBulkEditBaseline(null);
    setIsBulkEditConfirmOpen(false);
    setIsBulkEditing(false);
    setReceiptMessage(null);
    setSplitEnabled(false);
    setSplitParts([]);
    setSplitSectionOpen(false);
  };

  const openCreateDialog = (initialMode?: TransactionFormMode) => {
    lastActiveElementRef.current = null;
    setFormError(null);
    setEditingTx(null);
    setRealizeSource(null);
    setBulkEditIds(null);
    setBulkEditBaseline(null);
    setIsBulkEditConfirmOpen(false);
    resetForm();
    setFormMode(initialMode ?? "STANDARD");
    if (initialMode === "DEBTS") setDebtDirection("I_PAID");
    setDialogMode("create");
  };

  const openLoanRepaymentModal = () => {
    lastActiveElementRef.current = null;
    setFormError(null);
    resetForm();
    setFormMode("LOAN_REPAYMENT");
    setIsLoanRepaymentModalOpen(true);
  };

  const closeLoanRepaymentModal = () => {
    setIsLoanRepaymentModalOpen(false);
    setFormMode("STANDARD");
    setFormError(null);
  };

  const handleLoanRepaymentSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);
    if (!primaryItemId) {
      setFormError("Выберите актив, с которого производится погашение.");
      return;
    }
    if (!counterpartyItemId) {
      setFormError("Выберите обязательство.");
      return;
    }
    const primaryIsMoex = isMoexItem(itemsById.get(primaryItemId) ?? null);
    const counterpartyIsMoex = isMoexItem(itemsById.get(counterpartyItemId) ?? null);
    if (primaryIsMoex || counterpartyIsMoex) {
      setFormError("Операции погашения не поддерживают MOEX инструменты.");
      return;
    }
    const primaryMeta = getEffectiveItemMeta(primaryItemId);
    const counterpartyMeta = getEffectiveItemMeta(counterpartyItemId);
    if (primaryMeta?.minDate && date < primaryMeta.minDate && primaryMeta.typeCode !== "counterparty_settlements") {
      setFormError(
        "Дата транзакции не может быть раньше даты начала действия выбранного актива/обязательства."
      );
      return;
    }
    if (counterpartyMeta?.minDate && date < counterpartyMeta.minDate && counterpartyMeta.typeCode !== "counterparty_settlements") {
      setFormError(
        "Дата транзакции не может быть раньше даты начала действия корреспондирующего актива/обязательства."
      );
      return;
    }
    if (
      primaryMeta?.currencyCode &&
      counterpartyMeta?.currencyCode &&
      primaryMeta.currencyCode !== counterpartyMeta.currencyCode
    ) {
      setFormError(
        "Для погашения кредита выберите актив и обязательство в одной валюте."
      );
      return;
    }
    if (!loanTotalStr.trim()) {
      setFormError("Укажите общую сумму платежа.");
      return;
    }
    const totalCents = parseRubToCents(loanTotalStr);
    if (!Number.isFinite(totalCents) || totalCents < 0) {
      setFormError(
        "Введите корректную общую сумму платежа в формате 1234,56."
      );
      return;
    }
    if (!loanInterestStr.trim()) {
      setFormError("Укажите сумму в погашение процентов.");
      return;
    }
    const interestCents = parseRubToCents(loanInterestStr);
    if (!Number.isFinite(interestCents) || interestCents < 0) {
      setFormError(
        "Введите корректную сумму в погашение процентов в формате 1234,56."
      );
      return;
    }
    const principalCents = totalCents - interestCents;
    if (principalCents < 0) {
      setFormError(
        "Сумма в погашение процентов не может превышать общую сумму платежа."
      );
      return;
    }
    const isPlanned = formTransactionType === "PLANNED";
    if (isPlanned) {
      const today = todayDateKey();
      if (date < today) {
        setFormError(
          "Плановая транзакция не может быть создана ранее текущего дня."
        );
        return;
      }
    }
    const expenseCategoryId = resolveCategoryId(cat1, cat2, cat3);
    if (!expenseCategoryId) {
      setFormError("Выберите категорию из списка.");
      return;
    }
    try {
      const basePayload = {
        transaction_date: buildTransactionDate(date, time),
        timezone: txTimezone,
        primary_item_id: primaryItemId,
        counterparty_id: counterpartyId ?? null,
        transaction_type: formTransactionType,
        comment: comment || null,
      };
      const parentPayload = {
        ...basePayload,
        counterparty_item_id: null,
        amount: totalCents,
        amount_counterparty: null,
        direction: "EXPENSE" as const,
        category_id: expenseCategoryId,
        is_split_parent: true,
      };
      const parent = await createTransaction(parentPayload);
      const childExpensePayload = {
        ...basePayload,
        counterparty_item_id: null,
        amount: interestCents,
        amount_counterparty: null,
        direction: "EXPENSE" as const,
        category_id: expenseCategoryId,
        related_item_id: counterpartyItemId,
        asset_link_type: "ASSET_EXPENSE" as const,
        parent_transaction_id: parent.id,
      };
      const childTransferPayload = {
        ...basePayload,
        counterparty_item_id: counterpartyItemId,
        amount: principalCents,
        amount_counterparty: null,
        direction: "TRANSFER" as const,
        category_id: null,
        parent_transaction_id: parent.id,
      };
      await Promise.all([
        createTransaction(childExpensePayload),
        createTransaction(childTransferPayload),
      ]);
      closeLoanRepaymentModal();
      await loadAll();
    } catch (err: unknown) {
      setFormError(
        (err as Error)?.message ?? "Не удалось создать транзакции."
      );
    }
  };

  /** Загрузка фото чека из тулбара: декодирование QR (дата, сумма, ФН/ФП/ФД) + OCR (ИНН, контрагент), объединение и заполнение формы. */
  const handleReceiptUploadFromToolbar = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.type)) {
      setFormError("Выберите изображение чека (JPEG, PNG или WebP).");
      event.target.value = "";
      openCreateDialog();
      return;
    }
    setReceiptRecognizing(true);
    setFormError(null);
    setReceiptMessage(null);
    try {
      const [qrSettled, ocrSettled] = await Promise.allSettled([
        decodeQRCode(file).then((raw) => parseReceiptQR(raw)),
        recognizeReceipt(file),
      ]);
      const qrData: ParsedReceiptData | null =
        qrSettled.status === "fulfilled" && qrSettled.value ? qrSettled.value : null;
      const ocrResult =
        ocrSettled.status === "fulfilled" ? ocrSettled.value : null;

      openCreateDialog();

      if (qrData) {
        setDate(qrData.date);
        setAmountStr(formatCentsForInput(qrData.amount));
        const commentParts: string[] = [];
        if (qrData.fn) commentParts.push(`ФН: ${qrData.fn}`);
        if (qrData.fp) commentParts.push(`ФП: ${qrData.fp}`);
        if (qrData.i) commentParts.push(`ФД: ${qrData.i}`);
        if (commentParts.length) setComment(commentParts.join(", "));
      } else if (ocrResult) {
        if (ocrResult.transaction_date) {
          setDate(getDateKey(ocrResult.transaction_date));
          setTime(formatTime(ocrResult.transaction_date));
        }
        if (ocrResult.amount != null) setAmountStr(formatCentsForInput(ocrResult.amount));
      }

      if (ocrResult) {
        if (ocrResult.counterparty) {
          setCounterpartyId(ocrResult.counterparty.id);
          setReceiptMessage({ type: "success" });
          const fresh = await fetchCounterparties();
          setCounterparties(fresh);
        } else if (ocrResult.inn) {
          setReceiptMessage({ type: "suggest_create", inn: ocrResult.inn });
        } else if (!qrData) {
          setFormError("На изображении не удалось определить ИНН контрагента. Попробуйте более чёткое фото чека.");
        }
      } else if (!qrData) {
        setFormError("Не удалось распознать чек (ни QR-код, ни текст).");
      }
    } catch (e: any) {
      openCreateDialog();
      setFormError(e?.message ?? "Не удалось обработать чек.");
    } finally {
      setReceiptRecognizing(false);
      event.target.value = "";
    }
  };

  const handleQrCodeUpload = async (file: File) => {
    setIsQrCodeLoading(true);
    try {
      const qrData = await decodeQRCode(file);
      const receiptData = parseReceiptQR(qrData);
      
      if (!receiptData) {
        alert("Не удалось распарсить данные из QR-кода. Убедитесь, что это QR-код чека ФНС.");
        setIsQrCodeLoading(false);
        if (qrCodeInputRef.current) {
          qrCodeInputRef.current.value = "";
        }
        return;
      }

      // Предзаполняем форму данными из чека ПЕРЕД открытием диалога
      lastActiveElementRef.current = null;
      setEditingTx(null);
      setRealizeSource(null);
      setBulkEditIds(null);
      setBulkEditBaseline(null);
      setIsBulkEditConfirmOpen(false);
      setFormError(null);
      
      // Устанавливаем данные формы
      setDate(receiptData.date);
      setDirection("EXPENSE");
      setFormMode("STANDARD");
      setFormTransactionType("ACTUAL");
      setPrimaryItemId(null);
      setCounterpartyItemId(null);
      setCounterpartyId(null);
      setAmountStr(formatCentsForInput(receiptData.amount));
      setAmountCounterpartyStr("");
      setPrimaryQuantityLots("");
      setCounterpartyQuantityLots("");
      setLoanTotalStr("");
      setLoanInterestStr("");
      applyCategorySelection("", "", "");
      
      // Формируем комментарий с параметрами чека
      const commentParts: string[] = [];
      if (receiptData.fn) commentParts.push(`ФН: ${receiptData.fn}`);
      if (receiptData.fp) commentParts.push(`ФП: ${receiptData.fp}`);
      if (receiptData.i) commentParts.push(`ФД: ${receiptData.i}`);
      setComment(commentParts.join(", "));
      
      // Открываем диалог
      setDialogMode("create");
      
      // Очищаем input
      if (qrCodeInputRef.current) {
        qrCodeInputRef.current.value = "";
      }
    } catch (error: any) {
      alert(error?.message ?? "Не удалось обработать QR-код.");
      if (qrCodeInputRef.current) {
        qrCodeInputRef.current.value = "";
      }
    } finally {
      setIsQrCodeLoading(false);
    }
  };

  useEffect(() => {
    if (!isWizardOpen || activeStep?.key !== "transactions") return;
    if (onboardingAppliedRef.current === "transactions") return;
    if (scopedCategoryMaps.l1.length === 0) return;
    onboardingAppliedRef.current = "transactions";
    openCreateDialog();

    const demoItem =
      items.find(
        (item) =>
          !item.archived_at &&
          !item.closed_at &&
          getEffectiveItemKind(item, item.current_value_rub) === "ASSET" &&
          !isMoexItem(item)
      ) ?? null;
    const todayKey = todayDateKey();
    let targetDate = accountingStartDate ?? todayKey;
    if (demoItem?.open_date && demoItem.open_date > targetDate) {
      targetDate = demoItem.open_date;
    }

    setDate(targetDate);
    setDirection("EXPENSE");
    setFormTransactionType("ACTUAL");
    if (demoItem) {
      setPrimaryItemId(demoItem.id);
    }
    setAmountStr("450");

    if (scopedCategoryMaps.l1.length > 0) {
      const l1 = scopedCategoryMaps.l1[0];
      const l2 = (scopedCategoryMaps.l2[l1] ?? [CATEGORY_PLACEHOLDER])[0];
      const l3 =
        l2 && l2 !== CATEGORY_PLACEHOLDER
          ? (scopedCategoryMaps.l3[l2] ?? [CATEGORY_PLACEHOLDER])[0]
          : CATEGORY_PLACEHOLDER;
      applyCategorySelection(l1, l2 ?? CATEGORY_PLACEHOLDER, l3 ?? CATEGORY_PLACEHOLDER);
    }

    if (counterparties.length > 0) {
      const demoCounterparty =
        counterparties.find((item) =>
          (item.name ?? "").toLocaleLowerCase("ru").includes("магазин")
        ) ?? counterparties[0];
      setCounterpartyId(demoCounterparty.id);
    }
  }, [
    accountingStartDate,
    activeStep?.key,
    counterparties,
    isWizardOpen,
    items,
    openCreateDialog,
    scopedCategoryMaps,
  ]);

  // Открытие по ссылке с мобильной плавающей панели (?openCreate=1): на десктопе — форма, на мобильной — полноэкранный визард (первый экран — выбор типа)
  useEffect(() => {
    if (pathname !== "/transactions") return;
    if (searchParams.get("openCreate") !== "1") return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete("openCreate");
    const next = params.toString() ? `/transactions?${params}` : "/transactions";
    router.replace(next);
    if (isDesktop) {
      openCreateDialog();
    } else {
      setWizardEntry(null);
      setTxWizardOpen(true);
    }
  }, [pathname, searchParams, router, isDesktop, openCreateDialog]);

  useEffect(() => {
    if (pathname !== "/transactions") return;
    if (searchParams.get("openFilters") !== "1") return;
    if (isFilterPanelCollapsed) {
      toggleFilterPanel();
    }
    const params = new URLSearchParams(searchParams.toString());
    params.delete("openFilters");
    const next = params.toString() ? `/transactions?${params}` : "/transactions";
    router.replace(next);
  }, [pathname, searchParams, router, isFilterPanelCollapsed, toggleFilterPanel]);

  const openEditDialog = (tx: TransactionCard, trigger?: HTMLElement | null) => {
    if (tx.isDeleted || tx.deleted_at) {
      router.push(`/transactions/${tx.id}`);
      return;
    }
    if (!isDesktop) {
      router.push(`/transactions/${tx.id}`);
      return;
    }
    lastActiveElementRef.current =
      trigger ?? (document.activeElement as HTMLElement | null);
    setFormError(null);
    setEditingTx(tx);
    setRealizeSource(null);
    setBulkEditIds(null);
    setBulkEditBaseline(null);
    setIsBulkEditConfirmOpen(false);
    setDialogMode("edit");
    const wall = splitWallClock(tx.transaction_date);
    setDate(wall.dateKey);
    setTime(wall.time === "00:00" ? "" : wall.time);
    setTxTimezone(tx.timezone || DEFAULT_TIMEZONE);
    setFormTransactionType(tx.transaction_type);
    // Суммы в форме всегда по отображаемым сторонам: Откуда = первый селектор, Куда = второй.
    const displayPrimaryId = getDisplayPrimaryItemId(tx);
    const displayCounterpartyId = getDisplayCounterpartyItemId(tx);
    if (
      tx.direction === "TRANSFER" &&
      tx.amount_counterparty != null &&
      (itemsById.get(tx.primary_item_id)?.type_code === "counterparty_settlements" ||
        itemsById.get(tx.counterparty_item_id ?? 0)?.type_code === "counterparty_settlements")
    ) {
      const amountForItem = (itemId: number) => {
        const isSettlement = itemsById.get(itemId)?.type_code === "counterparty_settlements";
        const primaryIsSettlement = itemsById.get(tx.primary_item_id)?.type_code === "counterparty_settlements";
        if (isSettlement) return tx.amount_counterparty ?? tx.amount;
        return itemId === tx.primary_item_id ? tx.amount : (primaryIsSettlement ? tx.amount : (tx.amount_counterparty ?? tx.amount));
      };
      setAmountStr(formatCentsForInput(amountForItem(displayPrimaryId)));
      setAmountCounterpartyStr(formatCentsForInput(displayCounterpartyId != null ? amountForItem(displayCounterpartyId) : (tx.amount_counterparty ?? tx.amount)));
    } else {
      setAmountStr(formatCentsForInput(tx.amount));
      setAmountCounterpartyStr(
        tx.direction === "TRANSFER" && tx.amount_counterparty != null
          ? formatCentsForInput(tx.amount_counterparty)
          : ""
      );
    }
    setPrimaryQuantityLots(
      tx.primary_quantity_lots != null ? String(tx.primary_quantity_lots) : ""
    );
    setCounterpartyQuantityLots(
      tx.direction === "TRANSFER" && tx.counterparty_quantity_lots != null
        ? String(tx.counterparty_quantity_lots)
        : ""
    );
    setPrimaryQuantityUnitsStr(
      tx.primary_quantity_units != null ? String(tx.primary_quantity_units) : ""
    );
    setCounterpartyQuantityUnitsStr(
      tx.direction === "TRANSFER" && tx.counterparty_quantity_units != null
        ? String(tx.counterparty_quantity_units)
        : ""
    );
    applyCategorySelectionById(tx.category_id);
    setComment(tx.comment ?? "");
    setRelatedItemId(tx.related_item_id ?? null);
    setAssetLinkType(tx.asset_link_type ?? null);

    // При редактировании всегда открываем стандартную форму (доход/расход/перевод),
    // в т.ч. для транзакций, созданных через тип «Долги».
    setFormMode("STANDARD");
    setDirection(tx.direction);
    setPrimaryItemId(getDisplayPrimaryItemId(tx));
    setCounterpartyItemId(getDisplayCounterpartyItemId(tx));
    setCounterpartyId(tx.counterparty_id);
  };

  const openCreateFromDialog = (
    tx: TransactionCard,
    trigger?: HTMLElement | null
  ) => {
    lastActiveElementRef.current =
      trigger ?? (document.activeElement as HTMLElement | null);
    setFormError(null);
    setEditingTx(null);
    setRealizeSource(null);
    setFormMode("STANDARD");
    setBulkEditIds(null);
    setBulkEditBaseline(null);
    setIsBulkEditConfirmOpen(false);
    setDialogMode("create");
    const wall = splitWallClock(tx.transaction_date);
    setDate(wall.dateKey);
    setTime(wall.time === "00:00" ? "" : wall.time);
    setTxTimezone(tx.timezone || DEFAULT_TIMEZONE);
    setDirection(tx.direction);
    setFormTransactionType(tx.transaction_type);
    setPrimaryItemId(getDisplayPrimaryItemId(tx));
    setCounterpartyItemId(
      tx.direction === "TRANSFER" ? getDisplayCounterpartyItemId(tx) : null
    );
    setCounterpartyId(tx.counterparty_id);
    setAmountStr(formatCentsForInput(tx.amount));
    setAmountCounterpartyStr(
      tx.direction === "TRANSFER" && tx.amount_counterparty != null
        ? formatCentsForInput(tx.amount_counterparty)
        : ""
    );
    setPrimaryQuantityLots(
      tx.primary_quantity_lots != null ? String(tx.primary_quantity_lots) : ""
    );
    setCounterpartyQuantityLots(
      tx.direction === "TRANSFER" && tx.counterparty_quantity_lots != null
        ? String(tx.counterparty_quantity_lots)
        : ""
    );
    setPrimaryQuantityUnitsStr(
      tx.primary_quantity_units != null ? String(tx.primary_quantity_units) : ""
    );
    setCounterpartyQuantityUnitsStr(
      tx.direction === "TRANSFER" && tx.counterparty_quantity_units != null
        ? String(tx.counterparty_quantity_units)
        : ""
    );
    applyCategorySelectionById(tx.category_id);
    setComment(tx.comment ?? "");
    setRelatedItemId(tx.related_item_id ?? null);
    setAssetLinkType(tx.asset_link_type ?? null);
  };

  const openAddChildDialog = (
    tx: TransactionCard,
    trigger?: HTMLElement | null
  ) => {
    lastActiveElementRef.current =
      trigger ?? (document.activeElement as HTMLElement | null);
    setFormError(null);
    setAddChildReturnToParentEdit(editingTx != null && editingTx.id === tx.id);
    setEditingTx(null);
    setRealizeSource(null);
    setAddChildParentTx(tx);
    setFormMode("STANDARD");
    setBulkEditIds(null);
    setBulkEditBaseline(null);
    setIsBulkEditConfirmOpen(false);
    setDialogMode("create");
    const wall = splitWallClock(tx.transaction_date);
    setDate(wall.dateKey);
    setTime(wall.time === "00:00" ? "" : wall.time);
    setTxTimezone(tx.timezone || DEFAULT_TIMEZONE);
    setDirection(tx.direction);
    setFormTransactionType(tx.transaction_type);
    setPrimaryItemId(getDisplayPrimaryItemId(tx));
    setCounterpartyItemId(
      tx.direction === "TRANSFER" ? getDisplayCounterpartyItemId(tx) : null
    );
    setCounterpartyId(tx.counterparty_id);
    const childrenSum = childrenSumByParentId.get(tx.id) ?? 0;
    const remainder = Math.max(0, tx.amount - childrenSum);
    setAmountStr(formatCentsForInput(remainder));
    setAmountCounterpartyStr(
      tx.direction === "TRANSFER" && tx.amount_counterparty != null
        ? formatCentsForInput(tx.amount_counterparty)
        : ""
    );
    setPrimaryQuantityLots(
      tx.primary_quantity_lots != null ? String(tx.primary_quantity_lots) : ""
    );
    setCounterpartyQuantityLots(
      tx.direction === "TRANSFER" && tx.counterparty_quantity_lots != null
        ? String(tx.counterparty_quantity_lots)
        : ""
    );
    setPrimaryQuantityUnitsStr(
      tx.primary_quantity_units != null ? String(tx.primary_quantity_units) : ""
    );
    setCounterpartyQuantityUnitsStr(
      tx.direction === "TRANSFER" && tx.counterparty_quantity_units != null
        ? String(tx.counterparty_quantity_units)
        : ""
    );
    applyCategorySelectionById(tx.category_id);
    setComment(tx.comment ?? "");
    setRelatedItemId(tx.related_item_id ?? null);
    setAssetLinkType(tx.asset_link_type ?? null);
  };

  // Deep-link с карточки деталей: ?edit=id | ?createFrom=id | ?addChild=id | ?split=id
  useEffect(() => {
    if (pathname !== "/transactions") return;
    const editRaw = searchParams.get("edit");
    const createFromRaw = searchParams.get("createFrom");
    const addChildRaw = searchParams.get("addChild");
    const splitRaw = searchParams.get("split");
    const mode = editRaw
      ? "edit"
      : createFromRaw
        ? "createFrom"
        : addChildRaw
          ? "addChild"
          : splitRaw
            ? "split"
            : null;
    if (!mode) return;
    const rawId = editRaw ?? createFromRaw ?? addChildRaw ?? splitRaw;
    const txId = Number(rawId);
    if (!Number.isFinite(txId) || txId < 1) return;

    let cancelled = false;
    const params = new URLSearchParams(searchParams.toString());
    params.delete("edit");
    params.delete("createFrom");
    params.delete("addChild");
    params.delete("split");
    const next = params.toString() ? `/transactions?${params}` : "/transactions";
    router.replace(next);

    void (async () => {
      const fromList = txs.find((item) => item.id === txId) ?? null;
      let tx: TransactionOut | null = fromList;
      if (!tx) {
        try {
          tx = await fetchTransaction(txId);
        } catch {
          return;
        }
      }
      if (cancelled || !tx) return;
      if (mode === "edit") {
        if (!isDesktop) {
          router.replace(`/transactions/${tx.id}`);
          return;
        }
        openEditDialog(tx as TransactionCard);
      } else if (mode === "createFrom") {
        if (!isDesktop) {
          // Современный экран «Скопировать» на странице деталей (не legacy FormModal).
          router.replace(`/transactions/${tx.id}?createFrom=1`);
          return;
        }
        openCreateFromDialog(tx as TransactionCard);
      } else if (mode === "addChild") openAddChildDialog(tx as TransactionCard);
      else if (mode === "split") {
        // Современный экран разделения на странице деталей (не legacy FormModal).
        router.replace(`/transactions/${tx.id}?split=1`);
      }
    })();

    return () => {
      cancelled = true;
    };
    // open*Dialog — замыкание текущего рендера; ключ — query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, searchParams, router, txs, isDesktop]);

  const openRealizeDialog = (
    tx: TransactionCard,
    trigger?: HTMLElement | null
  ) => {
    lastActiveElementRef.current =
      trigger ?? (document.activeElement as HTMLElement | null);
    setFormError(null);
    setEditingTx(null);
    setRealizeSource(tx);
    setFormMode("STANDARD");
    setBulkEditIds(null);
    setBulkEditBaseline(null);
    setIsBulkEditConfirmOpen(false);
    setDialogMode("create");
    const wall = splitWallClock(tx.transaction_date);
    setDate(wall.dateKey);
    setTime(wall.time === "00:00" ? "" : wall.time);
    setTxTimezone(tx.timezone || DEFAULT_TIMEZONE);
    setDirection(tx.direction);
    setFormTransactionType("ACTUAL");
    setPrimaryItemId(getDisplayPrimaryItemId(tx));
    setCounterpartyItemId(
      tx.direction === "TRANSFER" ? getDisplayCounterpartyItemId(tx) : null
    );
    setCounterpartyId(tx.counterparty_id);
    setAmountStr(formatCentsForInput(tx.amount));
    setAmountCounterpartyStr(
      tx.direction === "TRANSFER" && tx.amount_counterparty != null
        ? formatCentsForInput(tx.amount_counterparty)
        : ""
    );
    setPrimaryQuantityLots(
      tx.primary_quantity_lots != null ? String(tx.primary_quantity_lots) : ""
    );
    setCounterpartyQuantityLots(
      tx.direction === "TRANSFER" && tx.counterparty_quantity_lots != null
        ? String(tx.counterparty_quantity_lots)
        : ""
    );
    setPrimaryQuantityUnitsStr(
      tx.primary_quantity_units != null ? String(tx.primary_quantity_units) : ""
    );
    setCounterpartyQuantityUnitsStr(
      tx.direction === "TRANSFER" && tx.counterparty_quantity_units != null
        ? String(tx.counterparty_quantity_units)
        : ""
    );
    applyCategorySelectionById(tx.category_id);
    setComment(tx.comment ?? "");
    setRelatedItemId(tx.related_item_id ?? null);
    setAssetLinkType(tx.asset_link_type ?? null);
  };

  const openBulkEditDialog = () => {
    lastActiveElementRef.current = document.activeElement as HTMLElement | null;
    const selectedTxs = sortedTxs.filter(
      (tx) => !tx.isDeleted && selectedTxIds.has(tx.id)
    );
    if (selectedTxs.length < 2) return;

    const baselineTx = selectedTxs[0];
    const [baselineCat1, baselineCat2, baselineCat3] = getCategoryParts(
      baselineTx.category_id
    );
    const baseline = {
      date: getDateKey(baselineTx.transaction_date),
      time: formatTime(baselineTx.transaction_date),
      direction: baselineTx.direction,
      primaryItemId: getDisplayPrimaryItemId(baselineTx),
      counterpartyItemId: getDisplayCounterpartyItemId(baselineTx),
      counterpartyId: baselineTx.counterparty_id,
      amountStr: formatCentsForInput(baselineTx.amount),
      amountCounterpartyStr:
        baselineTx.direction === "TRANSFER" &&
        baselineTx.amount_counterparty != null
          ? formatCentsForInput(baselineTx.amount_counterparty)
          : "",
      primaryQuantityLots:
        baselineTx.primary_quantity_lots != null
          ? String(baselineTx.primary_quantity_lots)
          : "",
      counterpartyQuantityLots:
        baselineTx.direction === "TRANSFER" &&
        baselineTx.counterparty_quantity_lots != null
          ? String(baselineTx.counterparty_quantity_lots)
          : "",
      cat1: baselineCat1,
      cat2: baselineCat2 || CATEGORY_PLACEHOLDER,
      cat3: baselineCat3 || CATEGORY_PLACEHOLDER,
      comment: baselineTx.comment ?? "",
      relatedItemId: baselineTx.related_item_id ?? null,
      assetLinkType: baselineTx.asset_link_type ?? null,
    };

    setFormError(null);
    setEditingTx(null);
    setRealizeSource(null);
    setFormMode("STANDARD");
    setDialogMode("bulk-edit");
    setBulkEditIds(selectedTxs.map((tx) => tx.id));
    setBulkEditBaseline(baseline);
    setIsBulkEditConfirmOpen(false);
    setDate(baseline.date);
    setTime(baseline.time);
    setDirection(baseline.direction);
    setPrimaryItemId(baseline.primaryItemId);
    setCounterpartyItemId(baseline.counterpartyItemId);
    setCounterpartyId(baseline.counterpartyId);
    setAmountStr(baseline.amountStr);
    setAmountCounterpartyStr(baseline.amountCounterpartyStr);
    setPrimaryQuantityLots(baseline.primaryQuantityLots);
    setCounterpartyQuantityLots(baseline.counterpartyQuantityLots);
    applyCategorySelection(baseline.cat1, baseline.cat2, baseline.cat3);
    setComment(baseline.comment);
    setRelatedItemId(baseline.relatedItemId);
    setAssetLinkType(baseline.assetLinkType);
  };

  const handleConfirmStatus = async (tx: TransactionCard) => {
    if (
      tx.status === "CONFIRMED" ||
      tx.status === "REALIZED" ||
      tx.status === "SKIPPED"
    ) {
      return;
    }
    setConfirmingTxId(tx.id);
    setError(null);
    try {
      const updated = await updateTransactionStatus(tx.id, "CONFIRMED");
      setTxs((prev) => {
        const next = prev.map((item) =>
          item.id === tx.id ? { ...item, status: updated.status } : item
        );
        if (!showConfirmed && updated.status === "CONFIRMED") {
          return next.filter((item) => item.id !== tx.id);
        }
        return next;
      });
      if (!showConfirmed) {
        setSelectedTxIds((prev) => {
          if (prev.size === 0) return prev;
          const next = new Set(prev);
          next.delete(tx.id);
          return next;
        });
      }
    } catch (e: any) {
      setError(e?.message ?? "Не удалось подтвердить транзакцию.");
    } finally {
      setConfirmingTxId(null);
    }
  };

  const handleSkipPlanned = async (tx: TransactionCard) => {
    if (
      tx.transaction_type !== "PLANNED" ||
      tx.status === "REALIZED" ||
      tx.status === "SKIPPED" ||
      tx.isDeleted
    ) {
      return;
    }
    setSkippingTxId(tx.id);
    setError(null);
    try {
      const updated = await skipPlannedTransaction(tx.id);
      setTxs((prev) =>
        prev.map((item) =>
          item.id === tx.id ? { ...item, status: updated.status } : item
        )
      );
    } catch (e: any) {
      setError(e?.message ?? "Не удалось закрыть плановую транзакцию без платежа.");
    } finally {
      setSkippingTxId(null);
    }
  };

  const getBulkEditChanges = () => {
    if (!bulkEditBaseline) return null;
    return {
      hasDateChanged: date !== bulkEditBaseline.date || time !== bulkEditBaseline.time,
      hasDirectionChanged: direction !== bulkEditBaseline.direction,
      hasPrimaryItemChanged: primaryItemId !== bulkEditBaseline.primaryItemId,
      hasCounterpartyItemChanged:
        counterpartyItemId !== bulkEditBaseline.counterpartyItemId,
      hasCounterpartyChanged: counterpartyId !== bulkEditBaseline.counterpartyId,
      hasAmountChanged: amountStr !== bulkEditBaseline.amountStr,
      hasAmountCounterpartyChanged:
        amountCounterpartyStr !== bulkEditBaseline.amountCounterpartyStr,
      hasPrimaryQuantityLotsChanged:
        primaryQuantityLots !== bulkEditBaseline.primaryQuantityLots,
      hasCounterpartyQuantityLotsChanged:
        counterpartyQuantityLots !== bulkEditBaseline.counterpartyQuantityLots,
      hasCat1Changed: cat1 !== bulkEditBaseline.cat1,
      hasCat2Changed: cat2 !== bulkEditBaseline.cat2,
      hasCat3Changed: cat3 !== bulkEditBaseline.cat3,
      hasCommentChanged: comment !== bulkEditBaseline.comment,
      hasRelatedItemChanged: relatedItemId !== bulkEditBaseline.relatedItemId,
      hasAssetLinkTypeChanged: assetLinkType !== bulkEditBaseline.assetLinkType,
    };
  };

  const validateBulkEdit = () => {
    if (!bulkEditIds || bulkEditIds.length === 0 || !bulkEditBaseline) {
      return "Выберите транзакции для редактирования.";
    }

    const changes = getBulkEditChanges();
    if (!changes) return "Не удалось подготовить изменения.";

    if (changes.hasDateChanged && !date) {
      return "Выберите дату транзакции.";
    }
    if (changes.hasPrimaryItemChanged && !primaryItemId) {
      return "Выберите актив/обязательство.";
    }
    if (changes.hasDirectionChanged && direction === "TRANSFER" && !counterpartyItemId) {
      return "Выберите корреспондирующий актив.";
    }

    if (changes.hasAmountChanged) {
      const cents = parseRubToCents(amountStr);
      if (!Number.isFinite(cents) || cents < 0) {
        return "Введите сумму в формате 1234,56.";
      }
    }

    let counterpartyCents: number | null = null;
    if (changes.hasAmountCounterpartyChanged) {
      const counterCents = parseRubToCents(amountCounterpartyStr);
      if (!Number.isFinite(counterCents) || counterCents < 0) {
        return "Введите сумму зачисления в формате 1234,56.";
      }
      counterpartyCents = counterCents;
    }

    const targets = txs.filter((tx) => bulkEditIds.includes(tx.id));
    if (targets.length === 0) {
      return "Выберите транзакции для редактирования.";
    }

    const today = todayDateKey();

    for (const tx of targets) {
      const nextDirection = changes.hasDirectionChanged ? direction : tx.direction;
      const nextDate = changes.hasDateChanged
        ? date
        : splitWallClock(tx.transaction_date).dateKey;
      const basePrimaryItemId = getDisplayPrimaryItemId(tx);
      const baseCounterpartyItemId = getDisplayCounterpartyItemId(tx);
      const nextPrimaryItemId = changes.hasPrimaryItemChanged
        ? primaryItemId
        : basePrimaryItemId;
      const resolvedPrimaryItemId = nextPrimaryItemId ?? basePrimaryItemId;
      const nextCounterpartyItemId =
        nextDirection === "TRANSFER"
          ? changes.hasCounterpartyItemChanged
            ? counterpartyItemId
            : baseCounterpartyItemId
          : null;

      if (!resolvedPrimaryItemId) {
        return "Выберите актив/обязательство.";
      }
      if (nextDirection === "TRANSFER" && !nextCounterpartyItemId) {
        return "Выберите корреспондирующий актив.";
      }

      

      const primaryMoex = resolvedPrimaryItemId
        ? isMoexItem(itemsById.get(resolvedPrimaryItemId))
        : false;
      if (primaryMoex) {
        const lotsValue = changes.hasPrimaryQuantityLotsChanged
          ? parseLots(primaryQuantityLots)
          : tx.primary_quantity_lots ?? NaN;
        if (!Number.isFinite(lotsValue) || lotsValue < 0) {
          return "Укажите корректное количество лотов для MOEX инструмента.";
        }
      } else if (changes.hasPrimaryQuantityLotsChanged && primaryQuantityLots.trim()) {
        return "Количество лотов можно указывать только для MOEX инструментов.";
      }

      const counterpartyMoex =
        nextDirection === "TRANSFER" && nextCounterpartyItemId
          ? isMoexItem(itemsById.get(nextCounterpartyItemId))
          : false;
      if (counterpartyMoex) {
        const lotsValue = changes.hasCounterpartyQuantityLotsChanged
          ? parseLots(counterpartyQuantityLots)
          : tx.counterparty_quantity_lots ?? NaN;
        if (!Number.isFinite(lotsValue) || lotsValue < 0) {
          return "Укажите корректное количество лотов для MOEX инструмента.";
        }
      } else if (
        changes.hasCounterpartyQuantityLotsChanged &&
        counterpartyQuantityLots.trim()
      ) {
        return "Количество лотов можно указывать только для MOEX инструментов.";
      }

      if (changes.hasDateChanged || changes.hasPrimaryItemChanged) {
        const primaryMeta = getEffectiveItemMeta(resolvedPrimaryItemId);
        if (primaryMeta?.minDate && nextDate < primaryMeta.minDate && primaryMeta.typeCode !== "counterparty_settlements") {
          return "Дата транзакции не может быть раньше даты начала действия выбранного актива/обязательства.";
        }
      }

      if (
        nextDirection === "TRANSFER" &&
        (changes.hasDateChanged ||
          changes.hasCounterpartyItemChanged ||
          changes.hasDirectionChanged)
      ) {
        if (nextCounterpartyItemId) {
          const counterpartyMeta = getEffectiveItemMeta(nextCounterpartyItemId);
          if (counterpartyMeta?.minDate && nextDate < counterpartyMeta.minDate && counterpartyMeta.typeCode !== "counterparty_settlements") {
            return "Дата транзакции не может быть раньше даты начала действия корреспондирующего актива/обязательства.";
          }
        }
      }

      const primaryCurrency =
        getEffectiveItemMeta(resolvedPrimaryItemId)?.currencyCode ?? null;
      const counterpartyCurrency =
        getEffectiveItemMeta(nextCounterpartyItemId)?.currencyCode ?? null;
      const isCrossCurrencyTransfer =
        nextDirection === "TRANSFER" &&
        primaryCurrency &&
        counterpartyCurrency &&
        primaryCurrency !== counterpartyCurrency;

      if (isCrossCurrencyTransfer) {
        const nextCounterpartyAmount = changes.hasAmountCounterpartyChanged
          ? counterpartyCents
          : tx.amount_counterparty;
        if (nextCounterpartyAmount == null) {
          return "Введите сумму зачисления в формате 1234,56.";
        }
      }
    }

    return null;
  };

  const applyBulkEdit = async () => {
    if (!bulkEditBaseline || !bulkEditIds || bulkEditIds.length === 0) return;

    const validationError = validateBulkEdit();
    if (validationError) {
      setFormError(validationError);
      setIsBulkEditConfirmOpen(false);
      return;
    }

    const changes = getBulkEditChanges();
    if (!changes) return;

    const amountCents = changes.hasAmountChanged
      ? parseRubToCents(amountStr)
      : null;
    const counterpartyCents = changes.hasAmountCounterpartyChanged
      ? parseRubToCents(amountCounterpartyStr)
      : null;

    const targets = txs.filter((tx) => bulkEditIds.includes(tx.id));

    setIsBulkEditing(true);
    setFormError(null);

    try {
      const results = await Promise.allSettled(
        targets.map((tx) => {
          const nextDirection = changes.hasDirectionChanged ? direction : tx.direction;
          const wall = splitWallClock(tx.transaction_date);
          const baseDate = changes.hasDateChanged ? date : wall.dateKey;
          const baseTime = changes.hasDateChanged ? time : wall.time === "00:00" ? "" : wall.time;
          const nextDate = buildTransactionDate(baseDate, baseTime);
          const nextTimezone = changes.hasDateChanged ? txTimezone : tx.timezone || DEFAULT_TIMEZONE;
          const basePrimaryItemId = getDisplayPrimaryItemId(tx);
          const baseCounterpartyItemId = getDisplayCounterpartyItemId(tx);
          const nextPrimaryItemId = changes.hasPrimaryItemChanged
            ? primaryItemId
            : basePrimaryItemId;
          const resolvedPrimaryItemId = nextPrimaryItemId ?? basePrimaryItemId;
          const nextCounterpartyItemId =
            nextDirection === "TRANSFER"
              ? changes.hasCounterpartyItemChanged
                ? counterpartyItemId
                : baseCounterpartyItemId
              : null;
          const nextCounterpartyId = changes.hasCounterpartyChanged
            ? counterpartyId
            : tx.counterparty_id;

          const primaryCurrency =
            getEffectiveItemMeta(resolvedPrimaryItemId)?.currencyCode ?? null;
          const counterpartyCurrency =
            getEffectiveItemMeta(nextCounterpartyItemId)?.currencyCode ?? null;
          const isCrossCurrencyTransfer =
            nextDirection === "TRANSFER" &&
            primaryCurrency &&
            counterpartyCurrency &&
            primaryCurrency !== counterpartyCurrency;

          let nextAmount = changes.hasAmountChanged ? (amountCents as number) : tx.amount;
          let nextAmountCounterparty: number | null =
            nextDirection !== "TRANSFER"
              ? null
              : isCrossCurrencyTransfer
                ? changes.hasAmountCounterpartyChanged
                  ? counterpartyCents
                  : tx.amount_counterparty ?? null
                : null;
          const primaryIsSettlementBulk = (resolvedPrimaryItemId != null) && itemsById.get(resolvedPrimaryItemId)?.type_code === "counterparty_settlements";
          const counterpartyIsSettlementBulk = (nextCounterpartyItemId != null) && itemsById.get(nextCounterpartyItemId)?.type_code === "counterparty_settlements";
          const oneSideDebtBulk = primaryIsSettlementBulk !== counterpartyIsSettlementBulk;
          if (nextDirection === "TRANSFER" && oneSideDebtBulk && nextAmountCounterparty != null) {
            if (primaryIsSettlementBulk) {
              nextAmount = nextAmountCounterparty;
              nextAmountCounterparty = changes.hasAmountChanged ? (amountCents as number) : tx.amount;
            } else {
              nextAmount = changes.hasAmountChanged ? (amountCents as number) : tx.amount;
              nextAmountCounterparty = counterpartyCents ?? nextAmountCounterparty;
            }
          }

          const primaryMoex = resolvedPrimaryItemId
            ? isMoexItem(itemsById.get(resolvedPrimaryItemId))
            : false;
          const counterpartyMoex =
            nextDirection === "TRANSFER" && nextCounterpartyItemId
              ? isMoexItem(itemsById.get(nextCounterpartyItemId))
              : false;
          const nextPrimaryLots = primaryMoex
            ? changes.hasPrimaryQuantityLotsChanged
              ? parseLots(primaryQuantityLots)
              : tx.primary_quantity_lots ?? 0
            : (tx.asset_link_type === "ASSET_PURCHASE" ||
              tx.asset_link_type === "ASSET_SALE"
                ? tx.primary_quantity_lots ?? null
                : null);
          const nextCounterpartyLots = counterpartyMoex
            ? changes.hasCounterpartyQuantityLotsChanged
              ? parseLots(counterpartyQuantityLots)
              : tx.counterparty_quantity_lots ?? 0
            : null;
          const nextPrimaryUnits =
            tx.asset_link_type === "ASSET_PURCHASE" ||
            tx.asset_link_type === "ASSET_SALE"
              ? tx.primary_quantity_units ?? null
              : null;
          const nextCounterpartyUnits =
            nextDirection === "TRANSFER" ? tx.counterparty_quantity_units ?? null : null;

          const payload: TransactionCreate = {
            transaction_date: nextDate,
            timezone: nextTimezone,
            primary_item_id: resolvedPrimaryItemId ?? basePrimaryItemId,
            counterparty_item_id: nextCounterpartyItemId,
            counterparty_id: nextCounterpartyId ?? null,
            amount: nextAmount,
            amount_counterparty: nextAmountCounterparty,
            primary_quantity_lots: primaryMoex ? nextPrimaryLots : nextPrimaryLots,
            counterparty_quantity_lots: counterpartyMoex ? nextCounterpartyLots : null,
            primary_quantity_units: nextPrimaryUnits,
            counterparty_quantity_units: nextCounterpartyUnits,
            direction: nextDirection,
            transaction_type: tx.transaction_type,
            category_id: (() => {
              if (nextDirection === "TRANSFER") return null;
              const [existingL1, existingL2, existingL3] = getCategoryParts(
                tx.category_id
              );
              const nextL1 = changes.hasCat1Changed ? cat1 : existingL1;
              const nextL2 = changes.hasCat2Changed ? cat2 : existingL2;
              const nextL3 = changes.hasCat3Changed ? cat3 : existingL3;
              return resolveCategoryId(nextL1, nextL2, nextL3);
            })(),
            comment: changes.hasCommentChanged ? comment || null : tx.comment ?? null,
            related_item_id: changes.hasRelatedItemChanged ? relatedItemId ?? null : tx.related_item_id ?? null,
            asset_link_type: changes.hasAssetLinkTypeChanged ? assetLinkType ?? null : tx.asset_link_type ?? null,
          };

          return updateTransaction(tx.id, payload);
        })
      );

      const hasErrors = results.some((result) => result.status === "rejected");
      await loadAll();
      if (hasErrors) {
        setFormError("Не удалось обновить часть выбранных транзакций.");
        return;
      }
      closeDialog();
    } catch (e: any) {
      setFormError(e?.message ?? "Не удалось обновить выбранные транзакции.");
    } finally {
      setIsBulkEditing(false);
      setIsBulkEditConfirmOpen(false);
    }
  };

  const handleBulkConfirm = async () => {
    if (selectedConfirmableIds.length === 0) return;
    setIsBulkConfirming(true);
    setError(null);
    const idsToConfirm = [...selectedConfirmableIds];
    try {
      const results = await Promise.allSettled(
        idsToConfirm.map((id) => updateTransactionStatus(id, "CONFIRMED"))
      );
      const confirmedIds = new Set<number>();
      let hasErrors = false;

      results.forEach((result, index) => {
        if (result.status === "fulfilled") {
          confirmedIds.add(idsToConfirm[index]);
        } else {
          hasErrors = true;
        }
      });

      if (confirmedIds.size > 0) {
        setTxs((prev) => {
          const next = prev.map((item) =>
            confirmedIds.has(item.id) ? { ...item, status: "CONFIRMED" as const } : item
          );
          if (!showConfirmed) {
            return next.filter((item) => !confirmedIds.has(item.id));
          }
          return next;
        });
        if (!showConfirmed) {
          setSelectedTxIds((prev) => {
            if (prev.size === 0) return prev;
            const next = new Set(prev);
            confirmedIds.forEach((id) => next.delete(id));
            return next;
          });
        }
      }

      if (hasErrors) {
        setError("Не удалось подтвердить часть выбранных транзакций.");
      }
    } catch (e: any) {
      setError(e?.message ?? "Не удалось подтвердить выбранные транзакции.");
    } finally {
      setIsBulkConfirming(false);
    }
  };

  const handleImportOpenChange = (open: boolean) => {
    setIsImportDialogOpen(open);
  };

  const statusFilter = useMemo(() => {
    const values: TransactionOut["status"][] = [];
    const allowConfirmed = showActual || (showPlanned && showPlannedUnrealized);
    if (allowConfirmed) {
      if (showConfirmed) values.push("CONFIRMED");
      if (showUnconfirmed) values.push("UNCONFIRMED");
    }
    if (showPlanned && showPlannedRealized) values.push("REALIZED");
    return values;
  }, [
    showActual,
    showConfirmed,
    showPlanned,
    showPlannedRealized,
    showPlannedUnrealized,
    showUnconfirmed,
  ]);
  const transactionTypeFilter = useMemo(() => {
    const values: TransactionOut["transaction_type"][] = [];
    if (showActual) values.push("ACTUAL");
    if (showPlanned) values.push("PLANNED");
    return values;
  }, [showActual, showPlanned]);
  const directionFilter = useMemo(() => {
    if (selectedDirections.size === 0) return EMPTY_DIRECTION_ARRAY;
    return Array.from(selectedDirections);
  }, [selectedDirections]);
  const { itemFilterIds, cardItemFilterIds } = useMemo(() => {
    if (selectedItemIds.size === 0) {
      return { itemFilterIds: EMPTY_NUMBER_ARRAY, cardItemFilterIds: EMPTY_NUMBER_ARRAY };
    }
    const itemIds: number[] = [];
    const cardIds: number[] = [];
    selectedItemIds.forEach((id) => {
      const item = itemsById.get(id);
      if (item?.type_code === "bank_card" && item.card_account_id) {
        cardIds.push(id);
      } else {
        itemIds.push(id);
      }
    });
    return { itemFilterIds: itemIds, cardItemFilterIds: cardIds };
  }, [itemsById, selectedItemIds]);
  const counterpartyFilterIds = useMemo(() => {
    if (selectedCounterpartyIds.size === 0) return EMPTY_NUMBER_ARRAY;
    return Array.from(selectedCounterpartyIds);
  }, [selectedCounterpartyIds]);
  const relatedItemFilterIds = useMemo(() => {
    if (selectedRelatedItemIds.size === 0) return undefined;
    return Array.from(selectedRelatedItemIds);
  }, [selectedRelatedItemIds]);
  const transferDestinationItemFilterIds = useMemo(() => {
    if (selectedTransferDestinationItemIds.size === 0) return undefined;
    return Array.from(selectedTransferDestinationItemIds);
  }, [selectedTransferDestinationItemIds]);
  const chainFilterIds = useMemo(() => {
    if (selectedPlanIds.size === 0) return EMPTY_NUMBER_ARRAY;
    return Array.from(selectedPlanIds);
  }, [selectedPlanIds]);
  const commentQuery = useMemo(() => commentFilter.trim(), [commentFilter]);
  const minAmount = useMemo(() => parseAmountFilter(amountFrom), [amountFrom]);
  const maxAmount = useMemo(() => parseAmountFilter(amountTo), [amountTo]);
  const includeDeleted = showActive && showDeleted;
  const deletedOnly = showDeleted && !showActive;

  const txQuery = useMemo(() => {
    const disabled =
      (!showActive && !showDeleted) ||
      statusFilter.length === 0 ||
      transactionTypeFilter.length === 0;
    return {
      disabled,
      params: {
        include_deleted: includeDeleted,
        deleted_only: deletedOnly,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
        status: statusFilter,
        direction: directionFilter,
        transaction_type: transactionTypeFilter,
        ids: transactionIdsFilter.length > 0 ? transactionIdsFilter : undefined,
        item_ids: itemFilterIds,
        card_item_ids: cardItemFilterIds,
        currency_item_ids: currencyItemIds,
        category_ids: categoryFilterIds,
        counterparty_ids: counterpartyMissing ? undefined : counterpartyFilterIds,
        counterparty_missing: counterpartyMissing || undefined,
        plan_ids:
          planMissing || chainFilterIds.length === 0 ? undefined : chainFilterIds,
        plan_missing: planMissing || undefined,
        realize_link_missing: realizeLinkFilter === "missing" || undefined,
        realize_link_present: realizeLinkFilter === "present" || undefined,
        due_state: dueFilter ?? undefined,
        due_as_of: dueFilter ? todayDateKey(displayTimezone) : undefined,
        comment_query: commentQuery || undefined,
        search_query: searchQuery || undefined,
        related_item_ids: relatedItemFilterIds,
        transfer_destination_item_ids: transferDestinationItemFilterIds,
        min_amount: minAmount ?? undefined,
        max_amount: maxAmount ?? undefined,
      },
    };
  }, [
    cardItemFilterIds,
    categoryFilterIds,
    chainFilterIds,
    planMissing,
    realizeLinkFilter,
    dueFilter,
    displayTimezone,
    commentQuery,
    searchQuery,
    counterpartyFilterIds,
    counterpartyMissing,
    relatedItemFilterIds,
    transferDestinationItemFilterIds,
    currencyItemIds,
    dateFrom,
    dateTo,
    deletedOnly,
    transactionIdsFilter,
    directionFilter,
    includeDeleted,
    itemFilterIds,
    maxAmount,
    minAmount,
    showActive,
    showDeleted,
    statusFilter,
    transactionTypeFilter,
  ]);

  const hasAnyFilter = useMemo(() => {
    if (dateFrom || dateTo) return true;
    if (selectedDirections.size > 0) return true;
    if (itemFilterIds.length > 0 || cardItemFilterIds.length > 0) return true;
    if (currencyItemIds.length > 0) return true;
    if (categoryFilterIds.length > 0) return true;
    if (selectedPlanIds.size > 0) return true;
    if (transactionIdsFilter.length > 0) return true;
    if (selectedCounterpartyIds.size > 0 || counterpartyMissing) return true;
    if (selectedRelatedItemIds.size > 0 || selectedTransferDestinationItemIds.size > 0)
      return true;
    if (commentQuery) return true;
    if (searchQuery) return true;
    if (minAmount != null || maxAmount != null) return true;
    if (!(showConfirmed && showUnconfirmed)) return true;
    if (showActual !== defaultShowActual) return true;
    if (showPlanned !== (defaultShowPlannedRealized || defaultShowPlannedUnrealized))
      return true;
    if (
      showPlanned &&
      (showPlannedRealized !== defaultShowPlannedRealized ||
        showPlannedUnrealized !== defaultShowPlannedUnrealized)
    )
      return true;
    if (!showActive || showDeleted) return true;
    if (
      isOverduePreset ||
      isTodayPlannedPreset ||
      isPlanPreset ||
      isIdsPreset ||
      cashflowPresetActive
    )
      return true;
    if (planMissing) return true;
    if (realizeLinkFilter != null) return true;
    if (dueFilter != null) return true;
    return false;
  }, [
    dateFrom,
    dateTo,
    selectedDirections.size,
    itemFilterIds.length,
    cardItemFilterIds.length,
    currencyItemIds.length,
    categoryFilterIds.length,
    selectedPlanIds,
    transactionIdsFilter.length,
    selectedCounterpartyIds.size,
    counterpartyMissing,
    selectedRelatedItemIds.size,
    selectedTransferDestinationItemIds.size,
    commentQuery,
    searchQuery,
    minAmount,
    maxAmount,
    showConfirmed,
    showUnconfirmed,
    showActual,
    showPlanned,
    showPlannedRealized,
    showPlannedUnrealized,
    showActive,
    showDeleted,
    defaultShowActual,
    defaultShowPlannedRealized,
    defaultShowPlannedUnrealized,
    isOverduePreset,
    isTodayPlannedPreset,
    isPlanPreset,
    isIdsPreset,
    cashflowPresetActive,
    planMissing,
    realizeLinkFilter,
    dueFilter,
  ]);

  const loadItems = useCallback(async () => {
    try {
      const itemsData = await fetchItems({
        includeArchived: true,
        includeClosed: true,
      });
      setItems(itemsData);
    } catch (e: any) {
      setError(
        e?.message ?? "گ?گç ‘?گ?г?г>г?‘?‘? гْгّг?‘?‘?гْгٌ‘'‘? ‘'‘?гّг?гْгّгَ‘إгٌгٌ."
      );
    }
  }, []);

  const loadItemTransactionCounts = useCallback(async () => {
    try {
      const [itemCounts, counterpartyCounts, categoryFacets] = await Promise.all([
        fetchItemTransactionCounts(),
        fetchCounterpartyTransactionCounts(),
        fetchTransactionFilterFacets({}),
      ]);
      const itemMap = new Map<number, number>();
      Object.entries(itemCounts).forEach(([id, count]) => {
        itemMap.set(Number(id), count);
      });
      setItemTxCounts(itemMap);

      const counterpartyMap = new Map<number, number>();
      Object.entries(counterpartyCounts).forEach(([id, count]) => {
        counterpartyMap.set(Number(id), count);
      });
      setCounterpartyTxCounts(counterpartyMap);

      setCategoryTxCountsById(countMapFromRows(categoryFacets.categories));
    } catch {
      setItemTxCounts(new Map());
      setCounterpartyTxCounts(new Map());
      setCategoryTxCountsById(new Map());
    }
  }, []);

  const loadBanks = useCallback(async () => {
    const banksData = await fetchBanks().catch(() => []);
    setBanks(banksData);
  }, []);

  const loadCounterparties = useCallback(async () => {
    setCounterpartyLoading(true);
    setCounterpartyError(null);
    try {
      const counterpartiesData = await fetchCounterparties({ include_deleted: true });
      setCounterparties(counterpartiesData);
    } catch (e: any) {
      setCounterpartyError(
        e?.message ?? "Не удалось загрузить контрагентов."
      );
    } finally {
      setCounterpartyLoading(false);
    }
  }, []);

  const loadTransactions = useCallback(
    async ({
      cursor,
      append = false,
      silent = false,
    }: {
      cursor?: string | null;
      append?: boolean;
      silent?: boolean;
    } = {}) => {
      if (!session) return;
      if (txQuery.disabled) {
        setTxs([]);
        setTxCursor(null);
        setHasMoreTxs(false);
        setLoading(false);
        setIsLoadingMore(false);
        setIsInitialLoading(false);
        return;
      }
      const requestId = (txRequestIdRef.current += 1);
      if (append) {
        setIsLoadingMore(true);
      } else if (!silent) {
        setLoading(true);
        setIsInitialLoading(true);
      }
      setError(null);
      try {
        const useNoPagination = hasAnyFilter && showAllFiltered && !append;
        const page = await fetchTransactionsPage({
          ...txQuery.params,
          limit: useNoPagination ? 10000 : PAGE_SIZE,
          cursor: useNoPagination ? undefined : (cursor ?? undefined),
        });
        if (requestId !== txRequestIdRef.current) return;
        setTxs((prev) => (append ? [...prev, ...page.items] : page.items));
        setTxCursor(useNoPagination ? null : page.next_cursor);
        setHasMoreTxs(useNoPagination ? false : page.has_more);
      } catch (e: any) {
        if (requestId !== txRequestIdRef.current) return;
        setError(
          e?.message ?? "г?гç ‘?г?гّг>г?‘?‘? гْгّг?‘?‘?гْгٌ‘'‘? ‘'‘?гّг?гْгّгَ‘إгٌгٌ."
        );
      } finally {
        if (requestId !== txRequestIdRef.current) return;
        if (append) {
          setIsLoadingMore(false);
        } else {
          setLoading(false);
          setIsInitialLoading(false);
        }
      }
    },
    [session, txQuery, hasAnyFilter, showAllFiltered]
  );

  const refreshAfterMutation = useCallback(async () => {
    await loadItems();
    await loadTransactions({ cursor: null, append: false });
    await loadItemTransactionCounts();
  }, [loadItems, loadTransactions, loadItemTransactionCounts]);

  usePullToRefresh(async () => {
    const ids = itemFilterIds.length > 0 ? itemFilterIds : undefined;
    const opts: { date_from?: string; date_to?: string } = {};
    if (dateFrom) opts.date_from = dateFrom;
    if (dateTo) opts.date_to = dateTo;
    await Promise.all([
      loadItems(),
      loadItemTransactionCounts(),
      loadBanks(),
      loadCounterparties(),
      loadCategories(),
      loadTransactions({ cursor: null, append: false, silent: true }),
      fetchBalanceCheckpointsForItems(ids, opts)
        .then((list) => setCheckpoints(list))
        .catch(() => setCheckpoints([])),
    ]);
  });

  async function loadAll() {
    await refreshAfterMutation();
    await loadBanks();
    await loadCategories();
    return;
    /*
    setLoading(true);
    setError(null);
    try {
      const [itemsData, txData, deletedData, banksData] = await Promise.all([
        fetchItems({ includeArchived: true, includeClosed: true }),
        fetchTransactions(),
        fetchDeletedTransactions(),
        fetchBanks().catch(() => []),
      ]);
      setItems(itemsData);
      setTxs(txData);
      setDeletedTxs(deletedData);
      setBanks(banksData);
    } catch (e: any) {
      setError(e?.message ?? "Не удалось загрузить транзакции.");
    } finally {
      setLoading(false);
    }
    */
  }

  useEffect(() => {
    if (!session) return;
    loadItems();
    loadItemTransactionCounts();
    loadBanks();
    loadCounterparties();
  }, [session, loadBanks, loadCounterparties, loadItems, loadItemTransactionCounts]);

  useEffect(() => {
    setShowAllFiltered(false);
  }, [txQuery]);

  useEffect(() => {
    if (!session) return;
    // При смене запроса (фильтры/пресеты) сразу убираем старые транзакции,
    // чтобы скелетон не отображался поверх предыдущего списка.
    if (txQuery.disabled) {
      setTxs([]);
      setTxCursor(null);
      setHasMoreTxs(false);
      setLoading(false);
      setIsLoadingMore(false);
      setIsInitialLoading(false);
      return;
    }
    txRequestIdRef.current += 1; // инвалидируем предыдущие запросы
    setTxs([]);
    setTxCursor(null);
    setHasMoreTxs(false);
    setLoading(true);
    setIsInitialLoading(true);
    const handle = setTimeout(() => {
      loadTransactions({ cursor: null, append: false });
    }, 300);
    return () => clearTimeout(handle);
  }, [session, loadTransactions, txQuery]);

  useEffect(() => {
    if (!session || !hasAnyFilter || txQuery.disabled) {
      setCountsByDirection(null);
      return;
    }
    let cancelled = false;
    fetchTransactionCounts(txQuery.params)
      .then((counts) => {
        if (!cancelled) setCountsByDirection(counts);
      })
      .catch(() => {
        if (!cancelled) setCountsByDirection(null);
      });
    return () => {
      cancelled = true;
    };
  }, [session, hasAnyFilter, txQuery.disabled, txQuery.params]);

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    const ids = itemFilterIds.length > 0 ? itemFilterIds : undefined;
    const opts: { date_from?: string; date_to?: string } = {};
    if (dateFrom) opts.date_from = dateFrom;
    if (dateTo) opts.date_to = dateTo;
    fetchBalanceCheckpointsForItems(ids, opts)
      .then((list) => {
        if (!cancelled) setCheckpoints(list);
      })
      .catch(() => {
        if (!cancelled) setCheckpoints([]);
      });
    return () => {
      cancelled = true;
    };
  }, [session, itemFilterIds, dateFrom, dateTo]);

  useEffect(() => {
    const dates = new Set<string>();
    txs.forEach((tx) => {
      const dateKey = getDateKey(tx.transaction_date, tx.timezone);
      if (dateKey) dates.add(dateKey);
    });
    if (isDialogOpen && date) {
      const dateKey = getDateKey(date);
      if (dateKey) dates.add(dateKey);
    }

    const missingDates = Array.from(dates).filter(
      (date) => !fxRatesByDate[date]
    );
    if (missingDates.length === 0) return;

    let cancelled = false;
    (async () => {
      try {
        const ratesByDate = await fetchFxRatesBatch(missingDates);
        if (cancelled) return;
        setFxRatesByDate((prev) => {
          const next = { ...prev };
          Object.entries(ratesByDate).forEach(([date, rates]) => {
            if (rates && rates.length) next[date] = rates;
          });
          return next;
        });
      } catch {
        // ignore fx-rate batch errors
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [txs, fxRatesByDate, isDialogOpen, date]);

  useEffect(() => {
    setSelectedTxIds((prev) => {
      if (prev.size === 0) return prev;
      const availableIds = new Set(txs.map((tx) => tx.id));
      let changed = false;
      const next = new Set<number>();
      prev.forEach((id) => {
        if (availableIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [txs]);

  const filteredTxs = useMemo(() => {
    let enriched = txs.map((tx) => ({ ...tx, isDeleted: Boolean(tx.deleted_at) }));
    const todayKey = todayDateKey(displayTimezone);

    // Клиентский страховочный фильтр связи план↔факт (не полагаться только на API).
    if (realizeLinkFilter != null) {
      enriched = enriched.filter((tx) => {
        const hasLink =
          (tx.transaction_type === "ACTUAL" && tx.realizes_planned_id != null) ||
          (tx.transaction_type === "PLANNED" &&
            (tx.realizing_actual_id != null || tx.status === "REALIZED"));
        return realizeLinkFilter === "present" ? hasLink : !hasLink;
      });
    }

    if (dueFilter) {
      enriched = enriched.filter((tx) => {
        const bucket = plannedDueBucket(tx, todayKey, displayTimezone);
        return dueFilter === "overdue" ? bucket === "overdue" : bucket === "upcoming";
      });
    }

    if (isTodayPlannedPreset && dueFilter == null) {
      return enriched.filter((tx) => {
        if (tx.isDeleted || tx.is_split_parent) return false;
        if (tx.transaction_type !== "PLANNED") return false;
        if (tx.status === "REALIZED" || tx.status === "SKIPPED") return false;
        return getDateKey(tx.transaction_date, tx.timezone) === todayKey;
      });
    }

    if (
      cashflowPresetActive &&
      cashflowDirection &&
      cashflowMatchBuckets.length > 0 &&
      cashflowPeriodRange
    ) {
      const { startKey, endKey } = cashflowPeriodRange;
      const allowedBuckets = new Set(cashflowMatchBuckets);
      return enriched.filter((tx) => {
        if (tx.isDeleted) return false;
        const bucket = classifyCashflowBucket(
          tx,
          cashflowDirection,
          startKey,
          endKey,
          todayKey
        );
        if (!bucket || !allowedBuckets.has(bucket)) return false;
        if (cashflowUncategorized) {
          return !tx.category_id;
        }
        if (cashflowCategoryL1Param) {
          if (!tx.category_id) return false;
          const path = categoryLookup.idToPath.get(tx.category_id);
          const top = path?.[0]?.trim();
          return top === cashflowCategoryL1Param;
        }
        return true;
      });
    }

    // Сводка/карточка плана: planPresetFilter без выбранных планов = все планы.
    if (planMissing) return enriched;
    if (selectedPlanIds.size === 0 && planPresetFilter == null) return enriched;

    const mode = planPresetFilter ?? "total";
    const restrictToPlans = selectedPlanIds.size > 0;

    return enriched
      // Только плановые операции (выбранного плана или любого плана)
      .filter((tx) => tx.transaction_type === "PLANNED")
      .filter((tx) => tx.plan_id != null)
      .filter((tx) => !restrictToPlans || selectedPlanIds.has(tx.plan_id as number))
      .filter((tx) => {
        if (mode === "deleted") return tx.isDeleted;
        if (tx.isDeleted) return false;
        if (mode === "realized") return tx.status === "REALIZED";
        if (mode === "total") return true;

        // overdue/upcoming: открытые (не REALIZED и не SKIPPED)
        if (tx.status === "REALIZED" || tx.status === "SKIPPED") return false;
        const dateKey = getDateKey(tx.transaction_date, tx.timezone);
        if (!dateKey) return false;
        if (mode === "overdue") return dateKey < todayKey;
        if (mode === "upcoming") return dateKey >= todayKey;
        return true;
      });
  }, [
    txs,
    selectedPlanIds,
    planPresetFilter,
    planMissing,
    realizeLinkFilter,
    dueFilter,
    isTodayPlannedPreset,
    cashflowPresetActive,
    cashflowDirection,
    cashflowBucket,
    cashflowPeriodRange,
    cashflowUncategorized,
    cashflowCategoryL1Param,
    categoryLookup.idToPath,
    displayTimezone,
  ]);

  const sortedTxs = useMemo(() => {
    const list = [...filteredTxs];
    const familyInstantByParentId = new Map<number, string>();
    for (const t of list) {
      if (t.is_split_parent) {
        familyInstantByParentId.set(t.id, absoluteSortKey(t.transaction_date, t.timezone));
      }
    }
    const getFamilyInstant = (tx: TransactionCard) => {
      if (tx.parent_transaction_id != null) {
        return familyInstantByParentId.get(tx.parent_transaction_id) ?? absoluteSortKey(tx.transaction_date, tx.timezone);
      }
      return absoluteSortKey(tx.transaction_date, tx.timezone);
    };
    list.sort((a, b) => {
      const dateA = getDateKey(a.transaction_date, a.timezone);
      const dateB = getDateKey(b.transaction_date, b.timezone);
      if (dateB !== dateA) return dateB.localeCompare(dateA);
      const familyInstantA = getFamilyInstant(a);
      const familyInstantB = getFamilyInstant(b);
      if (familyInstantB !== familyInstantA) return familyInstantB.localeCompare(familyInstantA);
      const groupA = a.parent_transaction_id ?? a.id;
      const groupB = b.parent_transaction_id ?? b.id;
      if (groupA !== groupB) return groupA - groupB;
      const parentFirstA = a.is_split_parent ? 0 : 1;
      const parentFirstB = b.is_split_parent ? 0 : 1;
      if (parentFirstA !== parentFirstB) return parentFirstA - parentFirstB;
      const createdA = a.created_at ?? "";
      const createdB = b.created_at ?? "";
      if (createdA !== createdB) return createdB.localeCompare(createdA);
      return a.id - b.id;
    });
    return list;
  }, [filteredTxs, displayTimezone]);

  // Сервер ищет по всей глубине (search_query) и отдаёт страницы результатов.
  // Клиентский фильтр всегда активен, пока в поле есть текст — иначе в момент
  // совпадения debounce со старым списком на долю секунды мелькают все транзакции.
  const feedTxs = useMemo(() => {
    const qRaw = mobileTxSearch.trim();
    if (!qRaw) return sortedTxs;

    const q = qRaw.toLocaleLowerCase("ru");
    const compactQuery = q.replace(/\s/g, "");
    const amountQuery = compactQuery.replace(",", ".");
    const hasAmountDigits = /[0-9]/.test(amountQuery);

    const amountMatches = (cents: number) => {
      const formatted = formatAmount(Math.abs(cents)).toLocaleLowerCase("ru");
      const compactFormatted = formatted.replace(/\s/g, "");
      if (formatted.includes(q) || compactFormatted.includes(compactQuery)) return true;
      if (!hasAmountDigits) return false;
      const valueDot = (Math.abs(cents) / 100).toFixed(2);
      const valueComma = valueDot.replace(".", ",");
      return (
        valueDot.includes(amountQuery) ||
        valueComma.includes(compactQuery) ||
        String(Math.abs(cents)).includes(amountQuery.replace(".", ""))
      );
    };

    return sortedTxs.filter((tx) => {
      if (tx.comment?.toLocaleLowerCase("ru").includes(q)) return true;

      if (tx.counterparty_id) {
        const cp = counterpartiesById.get(tx.counterparty_id);
        if (cp && buildCounterpartyName(cp).toLocaleLowerCase("ru").includes(q)) return true;
      }

      const primaryId = getDisplayPrimaryItemId(tx);
      const destinationId = getDisplayCounterpartyItemId(tx);
      if (itemName(primaryId).toLocaleLowerCase("ru").includes(q)) return true;
      if (destinationId && itemName(destinationId).toLocaleLowerCase("ru").includes(q)) return true;

      if (tx.category_id) {
        const path = categoryLookup.idToPath.get(tx.category_id);
        if (path) {
          const joined = path.join(" ").toLocaleLowerCase("ru");
          const joinedSlash = path.join(" / ").toLocaleLowerCase("ru");
          if (joined.includes(q) || joinedSlash.includes(q)) return true;
          if (path.some((part) => part.toLocaleLowerCase("ru").includes(q))) return true;
        }
      }

      if (amountMatches(tx.amount)) return true;
      if (tx.amount_counterparty != null && amountMatches(tx.amount_counterparty)) return true;

      return false;
    });
  }, [
    sortedTxs,
    mobileTxSearch,
    counterpartiesById,
    categoryLookup.idToPath,
    itemsById,
  ]);

  const childrenSumByParentId = useMemo(() => {
    const map = new Map<number, number>();
    for (const tx of sortedTxs) {
      if (tx.parent_transaction_id != null && !tx.isDeleted) {
        const prev = map.get(tx.parent_transaction_id) ?? 0;
        map.set(tx.parent_transaction_id, prev + tx.amount);
      }
    }
    return map;
  }, [sortedTxs]);
  const editFormChildParts = useMemo(() => {
    if (!editingTx?.is_split_parent) return [];
    return sortedTxs
      .filter(
        (tx) =>
          tx.parent_transaction_id === editingTx.id && !(tx as TransactionCard).isDeleted
      )
      .sort((a, b) => a.id - b.id);
  }, [sortedTxs, editingTx?.id, editingTx?.is_split_parent]);
  const checkpointsInWindow = useMemo(() => {
    if (dateFrom || dateTo) return checkpoints;
    const txDates = sortedTxs
      .map((tx) => getDateKey(tx.transaction_date, tx.timezone))
      .filter((d): d is string => !!d);
    const cpDates = checkpoints
      .map((cp) => dateKeyInTimezone(new Date(cp.checkpoint_at), displayTimezone))
      .filter((d): d is string => !!d);
    const allDates = [...txDates, ...cpDates];
    if (allDates.length === 0) return [];
    const minDate = allDates.reduce((a, b) => (a < b ? a : b));
    const maxDate = allDates.reduce((a, b) => (a > b ? a : b));
    return checkpoints.filter((cp) => {
      const d = dateKeyInTimezone(new Date(cp.checkpoint_at), displayTimezone);
      return d >= minDate && d <= maxDate;
    });
  }, [checkpoints, dateFrom, dateTo, sortedTxs, displayTimezone]);

  type MergedRow =
    | { type: "date_header"; dateKey: string }
    | { type: "checkpoint_line"; dateKey: string; timeKey: string; checkpoints: BalanceCheckpointWithItemOut[] }
    | { type: "transaction"; tx: TransactionCard }
    | { type: "split_group"; parent: TransactionCard; children: TransactionCard[] };

  const mergedRows = useMemo((): MergedRow[] => {
    const dateKeys = new Set<string>();
    feedTxs.forEach((tx) => {
      const d = getDateKey(tx.transaction_date, tx.timezone);
      if (d) dateKeys.add(d);
    });
    // При активном поиске контрольные точки в ленте не показываем — только найденные транзакции.
    const includeCheckpoints = !mobileTxSearch.trim();
    if (includeCheckpoints) {
      checkpointsInWindow.forEach((cp) => {
        dateKeys.add(dateKeyInTimezone(new Date(cp.checkpoint_at), displayTimezone));
      });
    }
    const sortedDates = Array.from(dateKeys).sort((a, b) => b.localeCompare(a));
    const rows: MergedRow[] = [];
    for (const dateKey of sortedDates) {
      rows.push({ type: "date_header", dateKey });
      type PendingDayRow =
        | {
            kind: "checkpoint_line";
            sortKey: string;
            tie: string;
            timeKey: string;
            checkpoints: BalanceCheckpointWithItemOut[];
          }
        | {
            kind: "split_group";
            sortKey: string;
            tie: string;
            parent: TransactionCard;
            children: TransactionCard[];
          }
        | {
            kind: "transaction";
            sortKey: string;
            tie: string;
            tx: TransactionCard;
          };

      const pending: PendingDayRow[] = [];

      if (includeCheckpoints) {
        const cpsOnDate = checkpointsInWindow.filter(
          (c) => dateKeyInTimezone(new Date(c.checkpoint_at), displayTimezone) === dateKey
        );
        const byTime = new Map<string, BalanceCheckpointWithItemOut[]>();
        for (const cp of cpsOnDate) {
          const timeKey = timeInTimezone(new Date(cp.checkpoint_at), displayTimezone);
          if (!byTime.has(timeKey)) byTime.set(timeKey, []);
          byTime.get(timeKey)!.push(cp);
        }
        for (const [, cps] of byTime) {
          const first = cps[0]!;
          const sortKey = absoluteSortKey(first.checkpoint_at);
          pending.push({
            kind: "checkpoint_line",
            sortKey,
            tie: `cp:${first.id}`,
            timeKey: timeInTimezone(new Date(first.checkpoint_at), displayTimezone),
            checkpoints: cps,
          });
        }
      }

      const txsOnDate = feedTxs.filter((tx) => getDateKey(tx.transaction_date, tx.timezone) === dateKey);
      const skipTxIds = new Set<number>();
      for (const tx of txsOnDate) {
        if (skipTxIds.has(tx.id)) continue;
        if (tx.is_split_parent) {
          const splitChildren = txsOnDate.filter((t) => t.parent_transaction_id === tx.id);
          splitChildren.forEach((c) => skipTxIds.add(c.id));
          const sortKey = absoluteSortKey(tx.transaction_date, tx.timezone);
          const tie = `sg:${tx.id}`;
          if (splitChildren.length > 0) {
            pending.push({
              kind: "split_group",
              sortKey,
              tie,
              parent: tx,
              children: splitChildren,
            });
          } else {
            pending.push({
              kind: "transaction",
              sortKey,
              tie: `tx:${tx.id}`,
              tx,
            });
          }
        } else {
          pending.push({
            kind: "transaction",
            sortKey: absoluteSortKey(tx.transaction_date, tx.timezone),
            tie: `tx:${tx.id}`,
            tx,
          });
        }
      }

      pending.sort((a, b) => {
        const c = b.sortKey.localeCompare(a.sortKey);
        if (c !== 0) return c;
        return b.tie.localeCompare(a.tie);
      });

      for (const p of pending) {
        if (p.kind === "checkpoint_line") {
          rows.push({
            type: "checkpoint_line",
            dateKey,
            timeKey: p.timeKey,
            checkpoints: p.checkpoints,
          });
        } else if (p.kind === "split_group") {
          rows.push({ type: "split_group", parent: p.parent, children: p.children });
        } else {
          rows.push({ type: "transaction", tx: p.tx });
        }
      }
    }
    return rows;
  }, [feedTxs, checkpointsInWindow, mobileTxSearch, displayTimezone]);

  /** Для мобильной верстки: те же дни и порядок, что и у mergedRows (включая КТ). */
  const mobileDaySections = useMemo(() => {
    const sections: {
      dateKey: string;
      items: Array<
        | { type: "checkpoint_line"; dateKey: string; timeKey: string; checkpoints: BalanceCheckpointWithItemOut[] }
        | { type: "transaction"; tx: TransactionCard }
        | { type: "split_group"; parent: TransactionCard; children: TransactionCard[] }
      >;
    }[] = [];
    let cur: (typeof sections)[number] | null = null;
    for (const row of mergedRows) {
      if (row.type === "date_header") {
        if (cur) sections.push(cur);
        cur = { dateKey: row.dateKey, items: [] };
      } else if (cur) {
        cur.items.push(row);
      }
    }
    if (cur) sections.push(cur);
    return sections;
  }, [mergedRows]);

  const checkpointsVisible = useMemo(() => {
    if (!showCheckpoints) return false;
    const hasOtherFilter =
      selectedDirections.size > 0 ||
      !!amountFrom ||
      !!amountTo ||
      selectedCurrencyCodes.size > 0 ||
      selectedRelatedItemIds.size > 0 ||
      selectedTransferDestinationItemIds.size > 0 ||
      selectedCategoryFilterKeys.size > 0 ||
      selectedPlanIds.size > 0 ||
      planMissing ||
      selectedCounterpartyIds.size > 0 ||
      counterpartyMissing ||
      commentFilter.trim() !== "" ||
      !(showConfirmed && showUnconfirmed) ||
      showActual !== defaultShowActual ||
      showPlanned !== (defaultShowPlannedRealized || defaultShowPlannedUnrealized) ||
      (showPlanned &&
        (showPlannedRealized !== defaultShowPlannedRealized ||
          showPlannedUnrealized !== defaultShowPlannedUnrealized)) ||
      !showActive ||
      showDeleted;
    return !hasOtherFilter;
  }, [
    showCheckpoints,
    selectedDirections.size,
    amountFrom,
    amountTo,
    selectedCurrencyCodes.size,
    selectedRelatedItemIds.size,
    selectedTransferDestinationItemIds.size,
    selectedCategoryFilterKeys.size,
    selectedPlanIds,
    planMissing,
    selectedCounterpartyIds.size,
    counterpartyMissing,
    commentFilter,
    showConfirmed,
    showUnconfirmed,
    showActual,
    showPlanned,
    showPlannedRealized,
    showPlannedUnrealized,
    showActive,
    showDeleted,
    defaultShowActual,
    defaultShowPlannedRealized,
    defaultShowPlannedUnrealized,
  ]);

  const selectableIds = useMemo(
    () => sortedTxs.filter((tx) => !tx.isDeleted).map((tx) => tx.id),
    [sortedTxs]
  );
  const selectedVisibleIds = useMemo(
    () => selectableIds.filter((id) => selectedTxIds.has(id)),
    [selectableIds, selectedTxIds]
  );
  const selectedVisibleCount = selectedVisibleIds.length;
  const selectedConfirmableIds = useMemo(
    () =>
      sortedTxs
        .filter(
          (tx) =>
            !tx.isDeleted &&
            selectedTxIds.has(tx.id) &&
            tx.status === "UNCONFIRMED"
        )
        .map((tx) => tx.id),
    [sortedTxs, selectedTxIds]
  );
  const selectedConfirmableIdSet = useMemo(
    () => new Set(selectedConfirmableIds),
    [selectedConfirmableIds]
  );
  const allSelected =
    selectableIds.length > 0 && selectedVisibleCount === selectableIds.length;
  const someSelected = selectedVisibleCount > 0 && !allSelected;

  /** Скелетон только на запросе списка; готовность картинок в карточках — через opacity строки, без скрытия всего списка (иначе visibility:hidden ломает загрузку img и бесконечный скелетон). */
  const showDesktopSkeleton = isDesktop && loading;

  const handleLoadMore = useCallback(() => {
    if ((hasAnyFilter && showAllFiltered) || !hasMoreTxs || isLoadingMore || loading) return;
    loadTransactions({ cursor: txCursor, append: true });
  }, [hasAnyFilter, showAllFiltered, hasMoreTxs, isLoadingMore, loading, loadTransactions, txCursor]);
  const selectAllRef = useRef<HTMLInputElement | null>(null);
  const lastActiveElementRef = useRef<HTMLElement | null>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isDesktop || (hasAnyFilter && showAllFiltered) || !hasMoreTxs) return;
    const el = loadMoreSentinelRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const [entry] = entries;
        if (entry?.isIntersecting && !isLoadingMore && !loading) {
          handleLoadMore();
        }
      },
      { rootMargin: "200px", threshold: 0 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [isDesktop, hasAnyFilter, showAllFiltered, hasMoreTxs, isLoadingMore, loading, handleLoadMore]);

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected;
    }
  }, [someSelected]);

  const toggleTxSelection = (id: number, checked: boolean) => {
    setSelectedTxIds((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  };

  const openDeleteDialog = (ids: number[]) => {
    if (ids.length === 0) return;
    setDeleteIds(ids);
  };

  const handleRestoreTransaction = async (id: number) => {
    if (isDeleting) return;
    setIsDeleting(true);
    setError(null);
    try {
      await restoreTransaction(id);
      await loadAll();
    } catch (e: unknown) {
      setError(
        e && typeof e === "object" && "message" in e
          ? String((e as { message: string }).message)
          : "Не удалось восстановить транзакцию."
      );
    } finally {
      setIsDeleting(false);
    }
  };
  const resetItemFilters = () => {
    setSelectedItemIds(new Set());
    setItemFilterResetKey((prev) => prev + 1);
  };
  const toggleAllSelection = (checked: boolean) => {
    setSelectedTxIds((prev) => {
      const next = new Set(prev);
      selectableIds.forEach((id) => {
        if (checked) {
          next.add(id);
        } else {
          next.delete(id);
        }
      });
      return next;
    });
  };
  const toggleCategoryFilterSelection = (path: { l1: string; l2: string; l3: string }) => {
    const key = makeCategoryPathKey(
      normalizeCategoryValue(path.l1),
      normalizeCategoryValue(path.l2),
      normalizeCategoryValue(path.l3)
    );
    setSelectedCategoryFilterKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };
  const resetCategoryFilters = () => {
    setSelectedCategoryFilterKeys(new Set());
  };
  const resetCounterpartyFilters = () => {
    setSelectedCounterpartyIds(new Set());
    setCounterpartyMissing(false);
  };

  const filtersStorageKey = txFiltersStorageKey(view);
  const urlLocksFilters =
    isOverduePreset ||
    isTodayPlannedPreset ||
    isPlannedPreset ||
    cashflowPresetActive ||
    isPlanPreset ||
    isIdsPreset ||
    Boolean(searchParams.get("item_id")) ||
    Boolean(searchParams.get("counterparty_id")) ||
    Boolean(searchParams.get("category_id"));

  const [filtersReady, setFiltersReady] = useState(false);

  useEffect(() => {
    if (filtersReady) return;
    if (!urlLocksFilters) {
      const saved = loadTxFilters(filtersStorageKey);
      if (saved) {
        setSelectedDirections(new Set(saved.selectedDirections));
        setAmountFrom(saved.amountFrom);
        setAmountTo(saved.amountTo);
        setDateFrom(saved.dateFrom);
        setDateTo(saved.dateTo);
        setSelectedCurrencyCodes(new Set(saved.selectedCurrencyCodes));
        setSelectedItemIds(new Set(saved.selectedItemIds));
        setItemFilterResetKey((prev) => prev + 1);
        setSelectedRelatedItemIds(new Set(saved.selectedRelatedItemIds));
        setSelectedTransferDestinationItemIds(
          new Set(saved.selectedTransferDestinationItemIds)
        );
        setSelectedCategoryFilterKeys(new Set(saved.selectedCategoryFilterKeys));
        setSelectedPlanIds(
          new Set(
            Array.isArray(saved.selectedPlanIds)
              ? saved.selectedPlanIds
              : saved.planIdFilter != null
                ? [saved.planIdFilter]
                : []
          )
        );
        setPlanPresetFilter(saved.planPresetFilter);
        setPlanMissing(Boolean(saved.planMissing ?? saved.planMissing));
        setRealizeLinkFilter(
          saved.realizeLinkFilter === "missing" || saved.realizeLinkFilter === "present"
            ? saved.realizeLinkFilter
            : null
        );
        setDueFilter(
          saved.dueFilter === "overdue" || saved.dueFilter === "not_overdue"
            ? saved.dueFilter
            : null
        );
        setPlanFilterResetKey((prev) => prev + 1);
        setSelectedCounterpartyIds(new Set(saved.selectedCounterpartyIds));
        setCounterpartyMissing(saved.counterpartyMissing);
        setCommentFilter(saved.commentFilter);
        setTransactionIdsFilter(saved.transactionIdsFilter);
        setShowConfirmed(saved.showConfirmed);
        setShowUnconfirmed(saved.showUnconfirmed);
        setShowActual(saved.showActual);
        setShowPlanned(saved.showPlanned);
        setShowPlannedRealized(saved.showPlannedRealized);
        setShowPlannedUnrealized(saved.showPlannedUnrealized);
        setShowActive(saved.showActive);
        setShowDeleted(saved.showDeleted);
        setShowCheckpoints(saved.showCheckpoints);
      }
    }
    setFiltersReady(true);
  }, [filtersReady, filtersStorageKey, urlLocksFilters]);

  useEffect(() => {
    if (!session || !filtersReady) return;
    if (txQuery.disabled) {
      facetParamsKeyRef.current = null;
      facetRequestIdRef.current += 1;
      setFilterFacets(EMPTY_FILTER_FACETS);
      setFacetLoading(FILTER_FACETS_IDLE);
      return;
    }

    const nextKey = stableTransactionFilterKey(txQuery.params);
    const reload = facetsToReload(facetParamsKeyRef.current, nextKey);
    if (reload.length === 0) return;

    let requestId = 0;
    const handle = window.setTimeout(() => {
      requestId = facetRequestIdRef.current += 1;
      facetParamsKeyRef.current = nextKey;
      setFacetLoading((prev) => {
        const next = { ...prev };
        reload.forEach((key) => {
          next[key] = true;
        });
        return next;
      });
      fetchTransactionFilterFacets(txQuery.params)
        .then((data) => {
          if (requestId !== facetRequestIdRef.current) return;
          setFilterFacets(facetMapsFromResponse(data));
        })
        .catch((err) => {
          // Старый бэкенд без /filter-facets (или сеть) — дальше сработает client fallback.
          console.warn("[transactions] filter-facets unavailable", err);
        })
        .finally(() => {
          if (requestId !== facetRequestIdRef.current) return;
          setFacetLoading(FILTER_FACETS_IDLE);
        });
    }, 300);

    return () => {
      window.clearTimeout(handle);
    };
  }, [session, filtersReady, txQuery]);

  useEffect(() => {
    if (!filtersReady) return;
    const payload: PersistedTxFilters = {
      v: 1,
      dateFrom,
      dateTo,
      amountFrom,
      amountTo,
      selectedDirections: Array.from(selectedDirections),
      selectedCurrencyCodes: Array.from(selectedCurrencyCodes),
      selectedItemIds: Array.from(selectedItemIds),
      selectedRelatedItemIds: Array.from(selectedRelatedItemIds),
      selectedTransferDestinationItemIds: Array.from(
        selectedTransferDestinationItemIds
      ),
      selectedCategoryFilterKeys: Array.from(selectedCategoryFilterKeys),
      planIdFilter:
        selectedPlanIds.size === 1 ? Array.from(selectedPlanIds)[0] : null,
      selectedPlanIds: Array.from(selectedPlanIds),
      planMissing,
      realizeLinkFilter,
      dueFilter,
      planPresetFilter,
      selectedCounterpartyIds: Array.from(selectedCounterpartyIds),
      counterpartyMissing,
      commentFilter,
      showConfirmed,
      showUnconfirmed,
      showActual,
      showPlanned,
      showPlannedRealized,
      showPlannedUnrealized,
      showActive,
      showDeleted,
      showCheckpoints,
      transactionIdsFilter,
    };
    saveTxFilters(filtersStorageKey, payload);
  }, [
    filtersReady,
    filtersStorageKey,
    dateFrom,
    dateTo,
    amountFrom,
    amountTo,
    selectedDirections,
    selectedCurrencyCodes,
    selectedItemIds,
    selectedRelatedItemIds,
    selectedTransferDestinationItemIds,
    selectedCategoryFilterKeys,
    selectedPlanIds,
    planMissing,
    realizeLinkFilter,
    dueFilter,
    planPresetFilter,
    selectedCounterpartyIds,
    counterpartyMissing,
    commentFilter,
    showConfirmed,
    showUnconfirmed,
    showActual,
    showPlanned,
    showPlannedRealized,
    showPlannedUnrealized,
    showActive,
    showDeleted,
    showCheckpoints,
    transactionIdsFilter,
  ]);

  const resetAllFilters = useCallback(() => {
    setSelectedDirections(new Set());
    setAmountFrom("");
    setAmountTo("");
    setDateFrom("");
    setDateTo("");
    setSelectedCurrencyCodes(new Set());
    setSelectedItemIds(new Set());
    setItemFilterResetKey((prev) => prev + 1);
    setSelectedRelatedItemIds(new Set());
    setSelectedTransferDestinationItemIds(new Set());
    setSelectedCategoryFilterKeys(new Set());
    setSelectedPlanIds(new Set());
    setPlanPresetFilter(null);
    setPlanMissing(false);
    setRealizeLinkFilter(null);
    setDueFilter(null);
    setPlanFilterResetKey((prev) => prev + 1);
    setSelectedCounterpartyIds(new Set());
    setCounterpartyMissing(false);
    setCommentFilter("");
    setTransactionIdsFilter([]);
    setShowConfirmed(true);
    setShowUnconfirmed(true);
    setShowActual(defaultShowActual);
    setShowPlanned(defaultShowPlannedRealized || defaultShowPlannedUnrealized);
    setShowPlannedRealized(defaultShowPlannedRealized);
    setShowPlannedUnrealized(defaultShowPlannedUnrealized);
    setShowActive(true);
    setShowDeleted(false);
    setShowCheckpoints(false);
    setShowAllFiltered(false);
    setMobileTxSearch("");
    setMobileTxSearchOpen(false);
    clearTxFilters(filtersStorageKey);

    // Сбрасываем URL-пресеты (cashflow / chain / overdue / ids / item_id),
    // иначе локальный сброс не вернёт список к значениям по умолчанию.
    const params = new URLSearchParams(searchParams.toString());
    const filterParamKeys = [
      "preset",
      "direction",
      "bucket",
      "month",
      "date_from",
      "date_to",
      "category_l1",
      "uncategorized",
      "plan_id",
      "plan_filter",
      "plan_bucket",
      "chain_filter",
      "ids",
      "item_id",
    ] as const;
    let changed = false;
    for (const key of filterParamKeys) {
      if (params.has(key)) {
        params.delete(key);
        changed = true;
      }
    }
    if (changed) {
      const next = params.toString() ? `${pathname}?${params}` : pathname;
      router.replace(next);
    }
  }, [
    defaultShowActual,
    defaultShowPlannedRealized,
    defaultShowPlannedUnrealized,
    filtersStorageKey,
    pathname,
    router,
    searchParams,
  ]);

  useEffect(() => {
    if (isDesktop || !hasAnyFilter) {
      setMobileFiltersOnReset(null);
      return;
    }
    setMobileFiltersOnReset(resetAllFilters);
    return () => setMobileFiltersOnReset(null);
  }, [isDesktop, hasAnyFilter, resetAllFilters, setMobileFiltersOnReset]);
  const toggleCurrencySelection = (value: string) => {
    setSelectedCurrencyCodes((prev) => {
      const next = new Set(prev);
      if (next.has(value)) {
        next.delete(value);
      } else {
        next.add(value);
      }
      return next;
    });
  };
  const toggleDirectionFilter = (dir: TransactionOut["direction"]) => {
    setSelectedDirections((prev) => {
      const next = new Set(prev);
      if (next.has(dir)) {
        next.delete(dir);
      } else {
        next.add(dir);
      }
      return next;
    });
  };
  const deleteCount = deleteIds?.length ?? 0;
  const isBulkDelete = deleteCount > 1;
  const hasSplitParentInDelete = (deleteIds ?? []).some(
    (id) => sortedTxs.find((t) => t.id === id)?.is_split_parent === true
  );
  const deleteConfirmDescription = hasSplitParentInDelete
    ? isBulkDelete
      ? "Выбранные транзакции и все части разделённых транзакций будут перемещены в список удалённых."
      : "Транзакция и все её части будут перемещены в список удалённых."
    : "Транзакции будут перемещены в список удаленных.";
  const isIncomeSelected = selectedDirections.has("INCOME");
  const isExpenseSelected = selectedDirections.has("EXPENSE");
  const isTransferSelected = selectedDirections.has("TRANSFER");

  const renderDesktopTransactionCardRow = (
    tx: TransactionCard,
    opts?: { splitGroupParent?: boolean; splitGroupChild?: boolean }
  ) => (
    <TransactionCardRow
      tx={tx}
      counterparty={tx.counterparty_id ? counterpartiesById.get(tx.counterparty_id) ?? null : null}
      itemName={itemName}
      itemCurrencyCode={itemCurrencyCode}
      getItemTypeCode={(id: number | null | undefined) => (id != null ? itemsById.get(id)?.type_code : undefined)}
      primaryItemCounterparty={getItemCounterparty(tx.primary_card_item_id ?? tx.primary_item_id)}
      counterpartyItemCounterparty={getItemCounterparty(tx.counterparty_card_item_id ?? tx.counterparty_item_id)}
      apiBase={API_BASE}
      itemBankName={itemBankName}
      categoryLookup={categoryLookup}
      categoryLinesForId={getCategoryLines}
      getRubEquivalentCents={getRubEquivalentCents}
      isSelected={!tx.isDeleted && selectedTxIds.has(tx.id)}
      onToggleSelection={toggleTxSelection}
      onCreateFrom={openCreateFromDialog}
      onRealize={openRealizeDialog}
      onSkip={handleSkipPlanned}
      onEdit={openEditDialog}
      onDelete={(id) => openDeleteDialog([id])}
      onRestore={handleRestoreTransaction}
      isDeleting={isDeleting}
      onConfirm={handleConfirmStatus}
      isConfirming={
        confirmingTxId === tx.id ||
        (isBulkConfirming && selectedConfirmableIdSet.has(tx.id))
      }
      isSkipping={skippingTxId === tx.id}
      relatedItem={tx.related_item_id != null ? itemsById.get(tx.related_item_id) ?? null : null}
      relatedItemCounterparty={tx.related_item_id != null ? getCounterpartyForItemId(tx.related_item_id) ?? null : null}
      onUnsplit={(t) => setUnsplitConfirmTxId(t.id)}
      onAddChild={openAddChildDialog}
      childrenSumCents={tx.is_split_parent ? (childrenSumByParentId.get(tx.id) ?? null) : undefined}
      isSplitGroupParentRow={opts?.splitGroupParent === true}
      isSplitGroupChildRow={opts?.splitGroupChild === true}
    />
  );

  const mobileCardActionProps = {
    onCreateFrom: (tx: TransactionCard) => {
      router.push(`/transactions/${tx.id}?createFrom=1`);
    },
    onEdit: openEditDialog,
    onDelete: (id: number) => openDeleteDialog([id]),
    onRestore: handleRestoreTransaction,
    onUnsplit: (tx: TransactionCard) => setUnsplitConfirmTxId(tx.id),
    onAddChild: openAddChildDialog,
    actionsDisabled: isDeleting,
  };

  return (
    <main
      className={cn(
        "min-h-0 pb-2 md:min-h-screen md:pb-8",
        isCollapsed ? "pl-0" : "pl-0"
      )}
    >
      {error && <div className="mb-4 text-sm text-red-600">{error}</div>}

      {mounted && typeof document !== "undefined" && (() => {
        const el = document.getElementById(filtersSlotId);
        return el
          ? createPortal(
              <div className="flex min-h-0 flex-col gap-3">
                {isDesktop && hasAnyFilter ? (
                  <Button
                    type="button"
                    variant="authPrimary"
                    onClick={resetAllFilters}
                    className="min-h-11 w-full rounded-lg border-0 text-base font-medium"
                    style={
                      {
                        "--auth-primary-bg":
                          "linear-gradient(135deg, #483BA6 0%, #6C5DD7 57%, #6C5DD7 79%, #9487F3 100%)",
                        "--auth-primary-bg-hover":
                          "linear-gradient(315deg, #9487F3 0%, #6C5DD7 57%, #6C5DD7 79%, #483BA6 100%)",
                      } as CSSProperties
                    }
                  >
                    <NextImage
                      src="/images/chat-controls/close.png"
                      alt=""
                      width={20}
                      height={20}
                      unoptimized
                      className="size-5 shrink-0"
                      aria-hidden
                    />
                    Сбросить
                  </Button>
                ) : null}
                <TransactionsMobileFiltersForm
                  displayTimezone={displayTimezone}
                  selectedDirections={selectedDirections}
                  setSelectedDirections={setSelectedDirections}
                  amountFrom={amountFrom}
                  setAmountFrom={setAmountFrom}
                  amountTo={amountTo}
                  setAmountTo={setAmountTo}
                  dateFrom={dateFrom}
                  dateTo={dateTo}
                  setDateFrom={setDateFrom}
                  setDateTo={setDateTo}
                  currencyOptions={currencyOptions}
                  selectedCurrencyCodes={selectedCurrencyCodes}
                  toggleCurrencySelection={toggleCurrencySelection}
                  setSelectedCurrencyCodes={setSelectedCurrencyCodes}
                  itemsForSelector={itemsForSelector}
                  selectedItemIds={selectedItemIds}
                  setSelectedItemIds={setSelectedItemIds}
                  itemFilterResetKey={itemFilterResetKey}
                  resetItemFilters={resetItemFilters}
                  selectedRelatedItemIds={selectedRelatedItemIds}
                  setSelectedRelatedItemIds={setSelectedRelatedItemIds}
                  selectedTransferDestinationItemIds={selectedTransferDestinationItemIds}
                  setSelectedTransferDestinationItemIds={setSelectedTransferDestinationItemIds}
                  getItemTypeLabel={getItemTypeLabel}
                  resolveItemEffectiveKind={resolveItemEffectiveKind}
                  getCounterpartyForItemId={getCounterpartyForItemId}
                  apiBase={API_BASE}
                  itemBankLogoUrl={itemBankLogoUrl}
                  itemBankName={itemBankName}
                  getItemDisplayBalanceCents={getItemDisplayBalanceCents}
                  itemTxCounts={effectiveFilterFacets.items}
                  relatedItemTxCounts={relatedItemTxCounts}
                  transferDestinationTxCounts={transferDestinationTxCounts}
                  categoryNodes={categoryNodes}
                  selectedCategoryFilterKeys={selectedCategoryFilterKeys}
                  toggleCategoryFilterSelection={toggleCategoryFilterSelection}
                  resetCategoryFilters={resetCategoryFilters}
                  categoryTxCounts={categoryTxCounts}
                  plans={plans}
                  selectedPlanIds={selectedPlanIds}
                  setSelectedPlanIds={setSelectedPlanIds}
                  setPlanPresetFilter={setPlanPresetFilter}
                  planMissing={planMissing}
                  setPlanMissing={setPlanMissing}
                  realizeLinkFilter={realizeLinkFilter}
                  setRealizeLinkFilter={setRealizeLinkFilter}
                  dueFilter={dueFilter}
                  setDueFilter={applyDueFilter}
                  planFilterResetKey={planFilterResetKey}
                  setPlanFilterResetKey={setPlanFilterResetKey}
                  planTxCounts={planTxCounts}
                  selectableCounterparties={selectableCounterparties}
                  selectedCounterpartyIds={selectedCounterpartyIds}
                  setSelectedCounterpartyIds={setSelectedCounterpartyIds}
                  counterpartyMissing={counterpartyMissing}
                  setCounterpartyMissing={setCounterpartyMissing}
                  resetCounterpartyFilters={resetCounterpartyFilters}
                  counterpartyTxCounts={effectiveFilterFacets.counterparties}
                  facetLoading={facetLoading}
                  commentFilter={commentFilter}
                  setCommentFilter={setCommentFilter}
                  showConfirmed={showConfirmed}
                  setShowConfirmed={setShowConfirmed}
                  showUnconfirmed={showUnconfirmed}
                  setShowUnconfirmed={setShowUnconfirmed}
                  showActual={showActual}
                  setShowActual={setShowActual}
                  showPlanned={showPlanned}
                  setShowPlanned={setShowPlanned}
                  showPlannedRealized={showPlannedRealized}
                  setShowPlannedRealized={setShowPlannedRealized}
                  showPlannedUnrealized={showPlannedUnrealized}
                  setShowPlannedUnrealized={setShowPlannedUnrealized}
                  defaultShowActual={defaultShowActual}
                  defaultShowPlannedRealized={defaultShowPlannedRealized}
                  defaultShowPlannedUnrealized={defaultShowPlannedUnrealized}
                  showActive={showActive}
                  setShowActive={setShowActive}
                  showDeleted={showDeleted}
                  setShowDeleted={setShowDeleted}
                  showCheckpoints={showCheckpoints}
                  setShowCheckpoints={setShowCheckpoints}
                  normalizeCategoryValue={normalizeCategoryValue}
                />
              </div>,
              el
            )
          : null;
      })()}

            {/* Тулбар: фото чека — OCR (распознавание по изображению) */}
            <input
              ref={receiptToolbarInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              aria-label="Загрузить фото чека"
              onChange={handleReceiptUploadFromToolbar}
            />
            {/* QR-код чека ФНС (отдельный поток) */}
            <input
              ref={qrCodeInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              aria-label="Загрузить QR-код чека"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleQrCodeUpload(file);
              }}
            />

            {/* Мобильная нижняя панель выбора типа добавления: раздвигается вверх от бара, свайп вниз закрывает */}
            <MobileAddTransactionSheet
              open={mobileAddMenuOpen}
              onOpenChange={setMobileAddMenuOpen}
              onSimpleTransaction={() => {
                setMobileAddMenuOpen(false);
                openCreateDialog();
              }}
              onLoanRepayment={() => {
                setMobileAddMenuOpen(false);
                setWizardEntry("LOAN_REPAYMENT");
                setTxWizardOpen(true);
              }}
              onDebt={() => {
                setMobileAddMenuOpen(false);
                setWizardEntry("DEBTS");
                setTxWizardOpen(true);
              }}
              onReceipt={() => {
                setMobileAddMenuOpen(false);
                setTimeout(() => receiptToolbarInputRef.current?.click(), 0);
              }}
              receiptRecognizing={receiptRecognizing}
            />

            {/* Мобильный полноэкранный визард добавления транзакции (открывается по "+", первый экран — выбор типа). */}
            {!isDesktop && (
              <MobileAddTransactionWizard
                open={txWizardOpen}
                onClose={() => setTxWizardOpen(false)}
                entryFlow={wizardEntry}
                onSelectReceipt={() => setTimeout(() => receiptToolbarInputRef.current?.click(), 0)}
                items={items}
                categoryNodes={categoryNodes}
                counterparties={counterparties}
                itemTxCounts={itemTxCounts}
                counterpartyTxCounts={counterpartyTxCounts}
                categoryTxCounts={categoryTxCountsById}
                accountingStartDate={accountingStartDate ?? null}
                onCreateSuccess={loadAll}
              />
            )}

            {/* Unified Import: source selection then step-by-step modal */}
            <Dialog open={isImportDialogOpen} onOpenChange={handleImportOpenChange}>
              <DialogContent
                showCloseButton={true}
                title="Импорт"
                className={cn(
                  "w-full max-w-[calc(100%-2rem)] sm:max-w-xl md:max-w-2xl lg:max-w-4xl xl:max-w-5xl h-[920px] max-h-[min(920px,100dvh)] p-0 gap-0 overflow-hidden flex flex-col",
                  "bg-black border-0 rounded-[9px]"
                )}
              >
                <ImportHistoryModalContent
                  selectedSource={importSource}
                  onSelectSource={setImportSource}
                  onLater={() => handleImportOpenChange(false)}
                  onStartImport={() => {
                    if (importSource) {
                      handleImportOpenChange(false);
                      setImportOperationsModalOpen(true);
                    }
                  }}
                />
              </DialogContent>
            </Dialog>

            <ImportAccountsOperationsModal
              open={importOperationsModalOpen}
              onOpenChange={setImportOperationsModalOpen}
              importSource={importSource ?? undefined}
              onFinish={loadAll}
            />
            
            {/* Dialog for creating/editing transactions. На мобильной — полноэкранное окно, на десктопе — модалка. */}
            <FormModal
              open={isDialogOpen}
              modal={isDesktop}
              variant={isDesktop ? "modal" : "fullscreen"}
              onOpenChange={(open) => {
                if (open) {
                  if (dialogMode === "edit" || dialogMode === "bulk-edit") return;
                  openCreateDialog();
                } else {
                  closeDialog();
                }
              }}
              title={
                isBulkEdit
                  ? "Редактировать транзакции"
                  : isEditMode
                    ? "Редактировать транзакцию"
                    : "Добавить транзакцию"
              }
              icon={<ArrowLeftRight className="w-8 h-8" style={{ color: ACTIVE_TEXT_DARK }} />}
              formError={formError}
              onSubmit={async (e) => {
                    e.preventDefault();
                    setFormError(null);

                    if (isBulkEdit) {
                      const validationError = validateBulkEdit();
                      if (validationError) {
                        setFormError(validationError);
                        return;
                      }
                      setIsBulkEditConfirmOpen(true);
                      return;
                    }

                    if (isEditMode && editingTx && isLoanRepayment) {
                      if (!primaryItemId) {
                        setFormError("Выберите актив, с которого производится погашение.");
                        return;
                      }
                      if (!counterpartyItemId) {
                        setFormError("Выберите обязательство.");
                        return;
                      }
                      const primaryIsMoex = isMoexItem(itemsById.get(primaryItemId) ?? null);
                      const counterpartyIsMoex = isMoexItem(itemsById.get(counterpartyItemId) ?? null);
                      if (primaryIsMoex || counterpartyIsMoex) {
                        setFormError("Операции погашения не поддерживают MOEX инструменты.");
                        return;
                      }
                      const primaryMeta = getEffectiveItemMeta(primaryItemId);
                      const counterpartyMeta = getEffectiveItemMeta(counterpartyItemId);
                      if (primaryMeta?.minDate && date < primaryMeta.minDate && primaryMeta.typeCode !== "counterparty_settlements") {
                        setFormError(
                          "Дата транзакции не может быть раньше даты начала действия выбранного актива/обязательства."
                        );
                        return;
                      }
                      if (counterpartyMeta?.minDate && date < counterpartyMeta.minDate && counterpartyMeta.typeCode !== "counterparty_settlements") {
                        setFormError(
                          "Дата транзакции не может быть раньше даты начала действия корреспондирующего актива/обязательства."
                        );
                        return;
                      }
                      if (
                        primaryMeta?.currencyCode &&
                        counterpartyMeta?.currencyCode &&
                        primaryMeta.currencyCode !== counterpartyMeta.currencyCode
                      ) {
                        setFormError(
                          "Для погашения кредита выберите актив и обязательство в одной валюте."
                        );
                        return;
                      }
                      if (!loanTotalStr.trim()) {
                        setFormError("Укажите общую сумму платежа.");
                        return;
                      }
                      const totalCents = parseRubToCents(loanTotalStr);
                      if (!Number.isFinite(totalCents) || totalCents < 0) {
                        setFormError(
                          "Введите корректную общую сумму платежа в формате 1234,56."
                        );
                        return;
                      }
                      if (!loanInterestStr.trim()) {
                        setFormError("Укажите сумму в погашение процентов.");
                        return;
                      }
                      const interestCents = parseRubToCents(loanInterestStr);
                      if (!Number.isFinite(interestCents) || interestCents < 0) {
                        setFormError(
                          "Введите корректную сумму в погашение процентов в формате 1234,56."
                        );
                        return;
                      }
                      const principalCents = totalCents - interestCents;
                      if (principalCents < 0) {
                        setFormError(
                          "Сумма в погашение процентов не может превышать общую сумму платежа."
                        );
                        return;
                      }
                      const expenseCategoryId = resolveCategoryId(cat1, cat2, cat3);
                      if (!expenseCategoryId) {
                        setFormError("Выберите категорию из списка.");
                        return;
                      }
                      try {
                        await deleteTransaction(editingTx.id);
                        const transactionDate = buildTransactionDate(date, time);
                        const basePayload = {
                          transaction_date: transactionDate,
              timezone: txTimezone,
                          primary_item_id: primaryItemId,
                          counterparty_id: counterpartyId ?? null,
                          transaction_type: formTransactionType,
                          comment: comment || null,
                        };
                        await Promise.all([
                          createTransaction({
                            ...basePayload,
                            counterparty_item_id: null,
                            amount: interestCents,
                            amount_counterparty: null,
                            direction: "EXPENSE",
                            category_id: expenseCategoryId,
                            related_item_id: counterpartyItemId,
                            asset_link_type: "ASSET_EXPENSE",
                          }),
                          createTransaction({
                            ...basePayload,
                            counterparty_item_id: counterpartyItemId,
                            amount: principalCents,
                            amount_counterparty: null,
                            direction: "TRANSFER",
                            category_id: null,
                          }),
                        ]);
                        closeDialog();
                        await loadAll();
                      } catch (err: unknown) {
                        setFormError(
                          (err as Error)?.message ?? "Не удалось превратить транзакцию в погашение кредита."
                        );
                      }
                      return;
                    }

                    if (isDebts && debtDirection === "THEY_PAID_FOR_ME") {
                      if (!counterpartyId) {
                        setFormError("Выберите, кто платит.");
                        return;
                      }
                      if (!wherePaidCounterpartyId) {
                        setFormError("Выберите, где платит.");
                        return;
                      }
                      if (counterpartyId === wherePaidCounterpartyId) {
                        setFormError("Кто платит и Где платит должны различаться.");
                        return;
                      }
                      const theyPaidHasExisting = debtSettlementMode === "existing" && debtSettlementItemId != null;
                      const theyPaidHasNew = debtSettlementMode === "new" && debtSettlementNewName.trim() !== "";
                      if (!theyPaidHasExisting && !theyPaidHasNew) {
                        setFormError(
                          debtSettlementMode === "existing"
                            ? "Выберите существующий долг по контрагенту «Кто платит» или укажите название нового."
                            : "Укажите название нового долга."
                        );
                        return;
                      }
                      const theyPaidCents = parseRubToCents(amountStr);
                      if (!Number.isFinite(theyPaidCents) || theyPaidCents <= 0) {
                        setFormError("Введите сумму в формате 1234,56 (больше нуля).");
                        return;
                      }
                      const theyPaidCategoryId = resolveCategoryId(cat1, cat2, cat3);
                      if (!theyPaidCategoryId) {
                        setFormError("Выберите категорию.");
                        return;
                      }
                      const transactionDate = buildTransactionDate(date, time);
                      try {
                        if (isEditMode && editingTx) {
                          await deleteTransaction(editingTx.id);
                        }
                        const theyPaidPayload: Parameters<typeof createTheyPaidForMeTransaction>[0] = {
                          who_paid_counterparty_id: counterpartyId,
                          where_paid_counterparty_id: wherePaidCounterpartyId,
                          amount: theyPaidCents,
                          transaction_date: transactionDate,
              timezone: txTimezone,
                          category_id: theyPaidCategoryId,
                          comment: comment || null,
                        };
                        if (debtSettlementMode === "existing" && debtSettlementItemId != null) {
                          theyPaidPayload.counterparty_settlements_item_id = debtSettlementItemId;
                        } else {
                          theyPaidPayload.new_settlement_name = debtSettlementNewName.trim();
                        }
                        await createTheyPaidForMeTransaction(theyPaidPayload);
                        closeDialog();
                        await loadAll();
                      } catch (err: unknown) {
                        setFormError(
                          (err as Error)?.message ?? "Не удалось создать транзакцию."
                        );
                      }
                      return;
                    }

                    if (isDebts && debtDirection === "I_PAID_FOR_SOMEONE") {
                      if (!primaryItemId) {
                        setFormError("Выберите актив (откуда заплатили).");
                        return;
                      }
                      if (!counterpartyId) {
                        setFormError("Выберите, где платите.");
                        return;
                      }
                      if (!debtPayForCounterpartyId) {
                        setFormError("Выберите, за кого платите.");
                        return;
                      }
                      const payForHasExisting = debtSettlementMode === "existing" && debtSettlementItemId != null;
                      const payForHasNew = debtSettlementMode === "new" && debtSettlementNewName.trim() !== "";
                      if (!payForHasExisting && !payForHasNew) {
                        setFormError(
                          debtSettlementMode === "existing"
                            ? "Выберите существующий долг по контрагенту «За кого платите» или укажите название нового."
                            : "Укажите название нового долга."
                        );
                        return;
                      }
                      const fullCents = parseRubToCents(amountStr);
                      const splitCents = parseRubToCents(debtSplitAmountStr);
                      if (!Number.isFinite(fullCents) || fullCents <= 0) {
                        setFormError("Введите полную сумму платежа (больше нуля).");
                        return;
                      }
                      if (!Number.isFinite(splitCents) || splitCents < 0) {
                        setFormError("Введите часть суммы за контрагента (0 или больше).");
                        return;
                      }
                      if (splitCents > fullCents) {
                        setFormError("Часть за контрагента не может быть больше полной суммы.");
                        return;
                      }
                      const expenseCents = fullCents - splitCents;
                      const primaryMeta = getEffectiveItemMeta(primaryItemId);
                      if (primaryMeta?.minDate && date < primaryMeta.minDate && primaryMeta.typeCode !== "counterparty_settlements") {
                        setFormError(
                          "Дата не может быть раньше даты начала действия выбранного актива."
                        );
                        return;
                      }
                      const resolvedCategoryId = resolveCategoryId(cat1, cat2, cat3);
                      if (!resolvedCategoryId) {
                        setFormError("Выберите категорию расхода.");
                        return;
                      }
                      const transactionDate = buildTransactionDate(date, time);
                      try {
                        if (isEditMode && editingTx) {
                          const idToDelete =
                            editingTx.parent_transaction_id != null
                              ? editingTx.parent_transaction_id
                              : editingTx.id;
                          await deleteTransaction(idToDelete);
                        }
                        const basePayload = {
                          transaction_date: transactionDate,
                          primary_item_id: primaryItemId,
                          counterparty_id: counterpartyId ?? null,
                          transaction_type: formTransactionType,
                          comment: comment || null,
                        };
                        if (expenseCents > 0 && splitCents > 0) {
                          const parent = await createTransaction({
                            ...basePayload,
                            counterparty_item_id: null,
                            amount: fullCents,
                            amount_counterparty: null,
                            primary_quantity_lots: null,
                            counterparty_quantity_lots: null,
                            direction: "EXPENSE",
                            category_id: resolvedCategoryId,
                            is_split_parent: true,
                          });
                          const childExpensePayload: Parameters<typeof createTransaction>[0] = {
                            ...basePayload,
                            counterparty_item_id: null,
                            amount: expenseCents,
                            amount_counterparty: null,
                            primary_quantity_lots: null,
                            counterparty_quantity_lots: null,
                            direction: "EXPENSE",
                            category_id: resolvedCategoryId,
                            parent_transaction_id: parent.id,
                          };
                          const payForPayload: Parameters<typeof createDebtsTransaction>[0] = {
                            debt_direction: "I_PAID",
                            counterparty_id: debtPayForCounterpartyId,
                            transaction_counterparty_id: counterpartyId,
                            primary_item_id: primaryItemId,
                            transaction_date: transactionDate,
              timezone: txTimezone,
                            amount: splitCents,
                            transaction_type: formTransactionType,
                            comment: comment || null,
                            parent_transaction_id: parent.id,
                          };
                          if (debtSettlementMode === "existing" && debtSettlementItemId != null) {
                            payForPayload.counterparty_settlements_item_id = debtSettlementItemId;
                          } else {
                            payForPayload.new_settlement_name = debtSettlementNewName.trim();
                          }
                          await Promise.all([
                            createTransaction(childExpensePayload),
                            createDebtsTransaction(payForPayload),
                          ]);
                        } else {
                          if (expenseCents > 0) {
                            await createTransaction({
                              transaction_date: transactionDate,
                              primary_item_id: primaryItemId,
                              counterparty_item_id: null,
                              counterparty_id: counterpartyId,
                              amount: expenseCents,
                              amount_counterparty: null,
                              primary_quantity_lots: null,
                              counterparty_quantity_lots: null,
                              direction: "EXPENSE",
                              transaction_type: formTransactionType,
                              category_id: resolvedCategoryId,
                              comment: comment || null,
                            });
                          }
                          if (splitCents > 0) {
                            const payForPayloadSingle: Parameters<typeof createDebtsTransaction>[0] = {
                              debt_direction: "I_PAID",
                              counterparty_id: debtPayForCounterpartyId,
                              transaction_counterparty_id: counterpartyId,
                              primary_item_id: primaryItemId,
                              transaction_date: transactionDate,
                              amount: splitCents,
                              transaction_type: formTransactionType,
                              comment: comment || null,
                            };
                            if (debtSettlementMode === "existing" && debtSettlementItemId != null) {
                              payForPayloadSingle.counterparty_settlements_item_id = debtSettlementItemId;
                            } else {
                              payForPayloadSingle.new_settlement_name = debtSettlementNewName.trim();
                            }
                            await createDebtsTransaction(payForPayloadSingle);
                          }
                        }
                        closeDialog();
                        await loadAll();
                      } catch (err: unknown) {
                        setFormError(
                          (err as Error)?.message ?? "Не удалось создать транзакцию."
                        );
                      }
                      return;
                    }

                    if (isDebts && (debtDirection === "I_PAID" || debtDirection === "THEY_PAID")) {
                      if (!counterpartyId) {
                        setFormError("Выберите контрагента.");
                        return;
                      }
                      if (!primaryItemId) {
                        setFormError("Выберите актив или обязательство.");
                        return;
                      }
                      const hasExisting = debtSettlementMode === "existing" && debtSettlementItemId != null;
                      const hasNew = debtSettlementMode === "new" && debtSettlementNewName.trim() !== "";
                      if (!hasExisting && !hasNew) {
                        setFormError(
                          debtSettlementMode === "existing"
                            ? "Выберите существующий долг по контрагенту или переключитесь на «Новый долг» и укажите название."
                            : "Укажите название нового долга."
                        );
                        return;
                      }
                      const debtCents = parseRubToCents(normalizeRubOnBlur(amountStr.trim()) || "0");
                      if (!Number.isFinite(debtCents) || debtCents <= 0) {
                        setFormError("Введите сумму в формате 1234,56 (больше нуля).");
                        return;
                      }
                      let debtCounterpartyCents: number | null = null;
                      if (isDebtCrossCurrency) {
                        const parsed = parseRubToCents(debtAmountStr);
                        if (!Number.isFinite(parsed) || parsed <= 0) {
                          setFormError("Введите изменение суммы долга в валюте долга (больше нуля).");
                          return;
                        }
                        debtCounterpartyCents = parsed;
                      }
                      const primaryMeta = getEffectiveItemMeta(primaryItemId);
                      if (primaryMeta?.minDate && date < primaryMeta.minDate && primaryMeta.typeCode !== "counterparty_settlements") {
                        setFormError(
                          "Дата транзакции не может быть раньше даты начала действия выбранного актива/обязательства."
                        );
                        return;
                      }
                      if (isPlannedTransaction && !(isEditMode && editingTx)) {
                        const today = new Date().toISOString().slice(0, 10);
                        if (date < today) {
                          setFormError(
                            "Плановая транзакция не может быть создана ранее текущего дня."
                          );
                          return;
                        }
                      }
                      try {
                        const transactionDate = buildTransactionDate(date, time);
                        if (isEditMode && editingTx) {
                          await deleteTransaction(editingTx.id);
                        }
                        const createPayload: Parameters<typeof createDebtsTransaction>[0] = {
                          debt_direction: debtDirection,
                          counterparty_id: counterpartyId,
                          primary_item_id: primaryItemId,
                          transaction_date: transactionDate,
              timezone: txTimezone,
                          amount: debtCents,
                          transaction_type: formTransactionType,
                          comment: comment || null,
                          parent_transaction_id: editingTx?.parent_transaction_id ?? undefined,
                        };
                        if (debtCounterpartyCents != null) {
                          createPayload.amount_counterparty = debtCounterpartyCents;
                        }
                        if (debtSettlementMode === "existing" && debtSettlementItemId != null) {
                          createPayload.counterparty_settlements_item_id = debtSettlementItemId;
                        } else {
                          createPayload.new_settlement_name = debtSettlementNewName.trim();
                        }
                        await createDebtsTransaction(createPayload);
                        closeDialog();
                        await loadAll();
                      } catch (err: unknown) {
                        setFormError(
                          (err as Error)?.message ?? "Не удалось создать транзакцию «Долги»."
                        );
                      }
                      return;
                    }

                      const cents = parseRubToCents(amountStr);
                      let counterpartyCents: number | null = null;

                      if (!primaryItemId) {
                        setFormError("Выберите актив/обязательство.");
                        return;
                      }
                      let primaryLotsValue: number | null = null;
                      let counterpartyLotsValue: number | null = null;
                      let primaryUnitsValue: number | null = null;
                      let counterpartyUnitsValue: number | null = null;

                      if (primaryIsMoex) {
                        const parsedLots = parseLots(primaryQuantityLots);
                        if (!Number.isFinite(parsedLots) || parsedLots < 0) {
                          setFormError("Укажите корректное количество лотов для MOEX инструмента.");
                          return;
                        }
                        primaryLotsValue = parsedLots;
                      } else if (primaryQuantityLots.trim()) {
                        setFormError("Количество лотов можно указывать только для MOEX инструментов.");
                        return;
                      }

                      if (primaryIsCrypto) {
                        const parsedUnits = parseQuantityUnits(primaryQuantityUnitsStr);
                        if (!Number.isFinite(parsedUnits) || parsedUnits <= 0) {
                          setFormError("Укажите корректное количество (единиц) для криптовалюты.");
                          return;
                        }
                        primaryUnitsValue = parsedUnits;
                      } else if (primaryQuantityUnitsStr.trim()) {
                        setFormError("Количество единиц можно указывать только для криптовалют.");
                        return;
                      }

                      if (isTransfer && counterpartyIsMoex) {
                        const parsedLots = parseLots(counterpartyQuantityLots);
                        if (!Number.isFinite(parsedLots) || parsedLots < 0) {
                          setFormError("Укажите корректное количество лотов для MOEX инструмента.");
                          return;
                        }
                        counterpartyLotsValue = parsedLots;
                      } else if (counterpartyQuantityLots.trim()) {
                        setFormError("Количество лотов можно указывать только для MOEX инструментов.");
                        return;
                      }

                      if (isTransfer && counterpartyIsCrypto) {
                        const parsedUnits = parseQuantityUnits(counterpartyQuantityUnitsStr);
                        if (!Number.isFinite(parsedUnits) || parsedUnits <= 0) {
                          setFormError("Укажите корректное количество (единиц) для криптовалюты.");
                          return;
                        }
                        counterpartyUnitsValue = parsedUnits;
                      } else if (counterpartyQuantityUnitsStr.trim()) {
                        setFormError("Количество единиц можно указывать только для криптовалют.");
                        return;
                      }

                      const primaryMeta = getEffectiveItemMeta(primaryItemId);
                      if (primaryMeta?.minDate && date < primaryMeta.minDate && primaryMeta.typeCode !== "counterparty_settlements") {
                        setFormError(
                          "Дата транзакции не может быть раньше даты начала действия выбранного актива/обязательства."
                        );
                        return;
                      }
                      if (!Number.isFinite(cents) || cents < 0) {
                        setFormError("Введите сумму в формате 1234,56.");
                        return;
                      }
                      if (isTransfer && !counterpartyItemId) {
                        setFormError("Выберите корреспондирующий актив.");
                        return;
                      }
                      if (isTransfer && counterpartyItemId) {
                        const counterpartyMeta = getEffectiveItemMeta(counterpartyItemId);
                        if (
                          counterpartyMeta?.minDate &&
                          date < counterpartyMeta.minDate &&
                          counterpartyMeta.typeCode !== "counterparty_settlements"
                        ) {
                          setFormError(
                            "Дата транзакции не может быть раньше даты начала действия корреспондирующего актива/обязательства."
                          );
                          return;
                        }
                      }
                      if (isTransfer && isCrossCurrencyTransfer) {
                        const counterCents = parseRubToCents(amountCounterpartyStr);
                        if (!Number.isFinite(counterCents) || counterCents < 0) {
                          setFormError("Введите сумму зачисления в формате 1234,56.");
                          return;
                        }
                        counterpartyCents = counterCents;
                      }
                      if (isPlannedTransaction && !(isEditMode && editingTx)) {
                        const today = new Date().toISOString().slice(0, 10);
                        if (date < today) {
                          setFormError(
                            "Плановая транзакция не может быть создана ранее текущего дня."
                          );
                          return;
                        }
                      }

                      try {
                        const payloadTransactionType = isRealizeMode
                          ? "ACTUAL"
                          : formTransactionType;
                        const transactionDate = buildTransactionDate(date, time);
                        const resolvedCategoryId = isTransfer
                          ? null
                          : resolveCategoryId(cat1, cat2, cat3);
                        if (!isTransfer && !resolvedCategoryId) {
                          setFormError("Выберите категорию из списка.");
                          return;
                        }
                        // Логика по типу перевода (в API поля amount/amount_counterparty — по факту суммы в любых валютах, не только RUB):
                        // — Перевод с долгом (одна сторона — settlement): amount_rub = сумма по счёту, amount_counterparty = сумма по долгу.
                        // — Перевод без долгов: по позициям (primary → amount, counterparty → amount_counterparty).
                        const primaryIsSettlementPayload = isTransfer && (primaryItemId != null) && itemsById.get(primaryItemId)?.type_code === "counterparty_settlements";
                        const counterpartyIsSettlementPayload = isTransfer && (counterpartyItemId != null) && itemsById.get(counterpartyItemId)?.type_code === "counterparty_settlements";
                        const oneSideDebtTransfer = primaryIsSettlementPayload !== counterpartyIsSettlementPayload;
                        let payloadAmount = cents;
                        let payloadAmountCounterparty: number | null = isTransfer ? counterpartyCents : null;
                        if (isTransfer && oneSideDebtTransfer && counterpartyCents != null) {
                          if (primaryIsSettlementPayload) {
                            payloadAmount = counterpartyCents;
                            payloadAmountCounterparty = cents;
                          } else {
                            payloadAmount = cents;
                            payloadAmountCounterparty = counterpartyCents;
                          }
                        }
                        const payload = {
                          transaction_date: transactionDate,
              timezone: txTimezone,
                          primary_item_id: primaryItemId,
                          counterparty_item_id: isTransfer
                            ? counterpartyItemId
                            : null,
                          counterparty_id: isTransfer ? null : (counterpartyId ?? null),
                          amount: payloadAmount,
                          amount_counterparty: payloadAmountCounterparty,
                          primary_quantity_lots:
                            primaryIsMoex
                              ? primaryLotsValue
                              : isEditMode &&
                                editingTx &&
                                (editingTx.asset_link_type === "ASSET_PURCHASE" ||
                                  editingTx.asset_link_type === "ASSET_SALE")
                                ? editingTx.primary_quantity_lots ?? null
                                : null,
                          counterparty_quantity_lots: isTransfer && counterpartyIsMoex ? counterpartyLotsValue : null,
                          primary_quantity_units:
                            primaryIsCrypto
                              ? primaryUnitsValue
                              : isEditMode &&
                                editingTx &&
                                (editingTx.asset_link_type === "ASSET_PURCHASE" ||
                                  editingTx.asset_link_type === "ASSET_SALE")
                                ? editingTx.primary_quantity_units ?? null
                                : null,
                          counterparty_quantity_units: isTransfer && counterpartyIsCrypto ? counterpartyUnitsValue : null,
                          direction,
                          transaction_type: payloadTransactionType,
                          category_id: resolvedCategoryId,
                          comment: comment || null,
                          related_item_id: isTransfer ? null : (relatedItemId ?? null),
                          asset_link_type: isTransfer ? null : (assetLinkType ?? null),
                          parent_transaction_id:
                            !isEditMode && addChildParentTx
                              ? addChildParentTx.id
                              : isEditMode && editingTx?.parent_transaction_id != null
                                ? editingTx.parent_transaction_id
                                : undefined,
                          // Создание копией/с нуля — без связи план↔факт; при редактировании связь сохраняем.
                          realizes_planned_id:
                            isRealizeMode && realizeSource
                              ? realizeSource.id
                              : isEditMode
                                ? editingTx?.realizes_planned_id ?? null
                                : null,
                          ...(isRealizeMode && realizeSource
                            ? {
                                plan_id: realizeSource.plan_id ?? null,
                                status: "CONFIRMED" as const,
                              }
                            : {}),
                        };

                        const doSplitOnSubmit = splitEnabled && !isTransfer && !isBulkEdit && formMode === "STANDARD" && !isDebts && !isLoanRepayment && (!isEditMode || (editingTx && !editingTx.is_split_parent));
                        if (doSplitOnSubmit) {
                          const totalCents = isEditMode && editingTx ? editingTx.amount : cents;
                          const partCents = (p: {
                            amountStr: string;
                            categoryId: number | null;
                            commentStr: string;
                          }) => Math.max(0, parseRubToCents(normalizeRubOnBlur(p.amountStr)) ?? 0);
                          const filledSum = splitParts.reduce((s, p) => s + partCents(p), 0);
                          if (filledSum !== totalCents) {
                            setFormError("Сумма частей должна совпадать с суммой транзакции.");
                            return;
                          }
                          const hasNonZero = splitParts.some((p) => partCents(p) > 0);
                          if (!hasNonZero) {
                            setFormError("Добавьте хотя бы одну часть с ненулевой суммой.");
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
                          if (remainder > 0) {
                            partsForApi.push({ amount_rub: remainder, category_id: undefined, comment: "" });
                          }
                          try {
                            if (!isEditMode) {
                              const created = await createTransaction(payload);
                              await splitTransaction(created.id, { parts: partsForApi });
                            } else {
                              await splitTransaction(editingTx!.id, { parts: partsForApi });
                            }
                            closeDialog();
                            await loadAll();
                          } catch (e: unknown) {
                            setFormError((e && typeof e === "object" && "message" in e ? String((e as { message: string }).message) : "Не удалось разделить транзакцию."));
                          }
                          return;
                        }

                        if (isEditMode && editingTx) {
                          if (editingTx.is_split_parent && editFormChildParts.length > 0) {
                            const childrenSumCents = editFormChildParts.reduce((s, p) => s + p.amount, 0);
                            if (childrenSumCents !== editingTx.amount) {
                              setFormError("Сумма частей должна совпадать с суммой транзакции.");
                              return;
                            }
                          }
                          await updateTransaction(editingTx.id, payload);
                        } else {
                          await createTransaction(payload);
                          const parentToReturnTo = addChildParentTx;
                          const returnToParentEdit = addChildReturnToParentEdit;
                          setAddChildParentTx(null);
                          setAddChildReturnToParentEdit(false);
                          if (parentToReturnTo && returnToParentEdit) {
                            openEditDialog(parentToReturnTo as TransactionCard);
                            await loadAll();
                            return;
                          }
                        }

                        // При create с realizes_planned_id backend сам ставит PLANNED → REALIZED.
                        if (!isEditMode && realizeSource) {
                          setRealizeSource(null);
                        }

                        closeDialog();
                        await loadAll();
                      } catch (e: any) {
                        setFormError(e?.message ?? "Не удалось создать транзакцию.");
                      }
                    }}
                  onCancel={closeDialog}
                  submitLabel={
                    isEditMode || isBulkEdit
                      ? "Сохранить изменения"
                      : "Добавить"
                  }
                  loading={loading}
                  disabled={
                    isBulkEditing ||
                    (editingTx?.is_split_parent === true &&
                      editFormChildParts.length > 0 &&
                      editFormChildParts.reduce((s, p) => s + p.amount, 0) !== editingTx.amount)
                  }
                  size="medium"
                  onCloseAutoFocus={(event) => {
                    const lastActive = lastActiveElementRef.current;
                    if (!lastActive) return;
                    event.preventDefault();
                    if (lastActive.isConnected) {
                      lastActive.focus({ preventScroll: true });
                    }
                    lastActiveElementRef.current = null;
                  }}
                >
                  <div className="grid gap-4">
                    {!isBulkEdit && !isRealizeMode && !addChildParentTx && (
                      <FormField label="Фактическая/плановая">
                        <SegmentedSelector
                          options={[
                            { value: "ACTUAL", label: "Фактическая", colorScheme: "purple" },
                            { value: "PLANNED", label: "Плановая", colorScheme: "orange" },
                          ]}
                          value={formTransactionType}
                          onChange={(v) => setFormTransactionType(v as TransactionOut["transaction_type"])}
                        />
                      </FormField>
                    )}

                    {!isBulkEdit &&
                      ((!isEditMode && isDesktop) || canChangeTransactionFormModeInEdit) && (
                      <FormField label="Вид транзакции">
                        <SegmentedSelector
                          options={[
                            { value: "STANDARD", label: "Доход / Расход / Перевод", colorScheme: "purple" },
                            { value: "LOAN_REPAYMENT", label: "Погашение кредита", colorScheme: "orange" },
                            { value: "DEBTS", label: "Долги", colorScheme: "green" },
                          ]}
                          value={formMode}
                          onChange={(v) => {
                            setFormMode(v as TransactionFormMode);
                            if (v === "DEBTS") setDebtDirection("I_PAID");
                            if (v === "STANDARD") {
                              if (isEditMode && editingTx) {
                                setDirection(editingTx.direction);
                              } else {
                                setDirection("EXPENSE");
                              }
                            }
                            if (v === "LOAN_REPAYMENT") {
                              if (isEditMode && editingTx) {
                                setLoanTotalStr(formatCentsForInput(editingTx.amount));
                                setLoanInterestStr(formatCentsForInput(0));
                              } else {
                                setLoanTotalStr("");
                                setLoanInterestStr("");
                              }
                            }
                          }}
                        />
                      </FormField>
                    )}

                    {isDebts ? (
                      <SelectField
                        label="Направление"
                        value={debtDirection}
                        onValueChange={(v) => {
                          setDebtDirection(v as DebtDirection);
                          if (v === "DEBT_OFFSET") {
                            setDirection("TRANSFER");
                            setPrimaryItemId(null);
                            setCounterpartyItemId(null);
                            setCounterpartyId(null);
                          }
                        }}
                        placeholder="Выберите направление"
                        options={[
                          {
                            value: "I_PAID",
                            label: (
                              <span className="inline-flex items-center gap-2 whitespace-nowrap leading-none [&_svg]:shrink-0 [&_svg]:block [&_svg]:text-current">
                                <ArrowRight className="size-4" />
                                Вы дали в долг / заплатили по долгу
                              </span>
                            ),
                          },
                          {
                            value: "I_PAID_FOR_SOMEONE",
                            label: (
                              <span className="inline-flex items-center gap-2 whitespace-nowrap leading-none [&_svg]:shrink-0 [&_svg]:block [&_svg]:text-current">
                                <ArrowRight className="size-4" />
                                Вы заплатили за кого-то
                              </span>
                            ),
                          },
                          {
                            value: "THEY_PAID",
                            label: (
                              <span className="inline-flex items-center gap-2 whitespace-nowrap leading-none [&_svg]:shrink-0 [&_svg]:block [&_svg]:text-current">
                                <ArrowLeft className="size-4" />
                                Вам дали в долг / заплатили по долгу
                              </span>
                            ),
                          },
                          {
                            value: "THEY_PAID_FOR_ME",
                            label: (
                              <span className="inline-flex items-center gap-2 whitespace-nowrap leading-none [&_svg]:shrink-0 [&_svg]:block [&_svg]:text-current">
                                <ArrowLeft className="size-4" />
                                Кто-то заплатил за вас
                              </span>
                            ),
                          },
                          {
                            value: "DEBT_OFFSET",
                            label: (
                              <span className="inline-flex items-center gap-2 whitespace-nowrap leading-none [&_svg]:shrink-0 [&_svg]:block [&_svg]:text-current">
                                <RefreshCw className="size-4" />
                                Взаимозачет долгов
                              </span>
                            ),
                          },
                        ]}
                      />
                    ) : isLoanRepayment ? null : (
                    <FormField
                      label="Характер транзакции"
                      inlineLabel={!isDesktop}
                    >
                      <SegmentedSelector
                        options={[
                          { value: "INCOME", label: "Доход", colorScheme: "green" },
                          { value: "EXPENSE", label: "Расход", colorScheme: "red" },
                          { value: "TRANSFER", label: "Перевод", colorScheme: "purple" },
                        ]}
                        value={direction}
                        onChange={(v) => {
                          setFormMode("STANDARD");
                          setDirection(v as "INCOME" | "EXPENSE" | "TRANSFER");
                          setCounterpartyItemId(null);
                          applyCategorySelection("", "", "");
                        }}
                      />
                    </FormField>
                    )}

                    <FormField
                      label="Дата и время"
                      required
                      inlineLabel={!isDesktop}
                      icon={!isDesktop ? <Calendar className="h-5 w-5" /> : undefined}
                    >
                      <div className={`relative flex items-center gap-2 [&_input]:text-sm [&_input]:font-normal [&_div.relative.flex.items-center]:h-10 [&_div.relative.flex.items-center]:min-h-[40px] ${isDesktop ? "flex-nowrap" : "flex-wrap"}`}>
                        <div className="relative flex items-center min-h-[40px] shrink-0">
                          <DateInput value={date} onChange={setDate} />
                        </div>
                        <div className="relative flex items-center min-h-[40px] shrink-0">
                          <TimeInput value={time} onChange={setTime} />
                        </div>
                        {isDesktop && (
                          <div className="relative min-h-[40px] min-w-0 flex-1">
                            <TimezoneSelector value={txTimezone} onChange={setTxTimezone} />
                          </div>
                        )}
                      </div>
                    </FormField>
                    {!isDesktop && (
                      <FormField label="Часовой пояс">
                        <TimezoneSelector value={txTimezone} onChange={setTxTimezone} />
                      </FormField>
                    )}

                    {(direction === "TRANSFER" || (isDebts && debtDirection === "DEBT_OFFSET")) ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <FormField
                        label="Откуда"
                        inlineLabel={!isDesktop}
                        icon={!isDesktop ? <Wallet className="h-5 w-5" /> : undefined}
                      >
                        <ItemSelector
                          items={primarySelectItems}
                          selectedIds={primaryItemId ? [primaryItemId] : []}
                          onChange={(ids) => setPrimaryItemId(ids[0] ?? null)}
                          selectionMode="single"
                          placeholder={!isDesktop ? "Откуда" : "Выберите"}
                          getItemTypeLabel={getItemTypeLabel}
                          getItemKind={resolveItemEffectiveKind}
                          getCounterpartyForItemId={getCounterpartyForItemId}
                          apiBase={API_BASE}
                          getBankLogoUrl={itemBankLogoUrl}
                          getBankName={itemBankName}
                          getItemBalance={getItemDisplayBalanceCents}
                          itemCounts={itemTxCounts}
                          disabled={false}
                        />
                      </FormField>
                      <FormField
                        label="Куда"
                        inlineLabel={!isDesktop}
                        icon={!isDesktop ? <Wallet className="h-5 w-5" /> : undefined}
                      >
                        <ItemSelector
                          items={counterpartySelectItems.filter(
                            (it) => it.id !== primaryItemId
                          )}
                          selectedIds={
                            counterpartyItemId ? [counterpartyItemId] : []
                          }
                          onChange={(ids) => setCounterpartyItemId(ids[0] ?? null)}
                          selectionMode="single"
                          placeholder={!isDesktop ? "Куда" : "Выберите"}
                          getItemTypeLabel={getItemTypeLabel}
                          getItemKind={resolveItemEffectiveKind}
                          getCounterpartyForItemId={getCounterpartyForItemId}
                          apiBase={API_BASE}
                          getBankLogoUrl={itemBankLogoUrl}
                          getBankName={itemBankName}
                          getItemBalance={getItemDisplayBalanceCents}
                          itemCounts={itemTxCounts}
                        />
                      </FormField>
                    </div>
                    ) : (
                    <>
                    {!(isDebts && debtDirection === "THEY_PAID_FOR_ME") && (
                    <FormField
                      label={
                        isLoanRepayment
                          ? "Актив, с которого производится погашение"
                          : isDebts
                            ? debtDirection === "I_PAID" || debtDirection === "I_PAID_FOR_SOMEONE"
                              ? "Откуда заплатили"
                              : debtDirection === "THEY_PAID"
                                ? "Куда заплатили"
                                : "Актив / обязательство"
                            : "Актив / обязательство"
                      }
                      inlineLabel={!isDesktop}
                      icon={!isDesktop ? <Wallet className="h-5 w-5" /> : undefined}
                    >
                      <ItemSelector
                        items={primarySelectItems}
                        selectedIds={primaryItemId ? [primaryItemId] : []}
                        onChange={(ids) => setPrimaryItemId(ids[0] ?? null)}
                        selectionMode="single"
                        placeholder={!isDesktop ? (isLoanRepayment ? "Актив, с которого производится погашение" : isDebts ? (debtDirection === "I_PAID" || debtDirection === "I_PAID_FOR_SOMEONE" ? "Откуда заплатили" : debtDirection === "THEY_PAID" ? "Куда заплатили" : "Актив / обязательство") : "Актив / обязательство") : "Выберите"}
                        getItemTypeLabel={getItemTypeLabel}
                        getItemKind={resolveItemEffectiveKind}
                        getCounterpartyForItemId={getCounterpartyForItemId}
                        apiBase={API_BASE}
                        getBankLogoUrl={itemBankLogoUrl}
                        getBankName={itemBankName}
                        getItemBalance={getItemDisplayBalanceCents}
                        itemCounts={itemTxCounts}
                        disabled={false}
                      />
                    </FormField>
                    )}

                    {showCounterpartySelect && (
                      <FormField
                        label={
                          isLoanRepayment
                            ? "Обязательство"
                            : "Корреспондирующий актив"
                        }
                        inlineLabel={!isDesktop}
                        icon={!isDesktop ? <Wallet className="h-5 w-5" /> : undefined}
                      >
                        <ItemSelector
                          items={counterpartySelectItems.filter(
                            (it) => it.id !== primaryItemId
                          )}
                          selectedIds={
                            counterpartyItemId ? [counterpartyItemId] : []
                          }
                          onChange={(ids) => setCounterpartyItemId(ids[0] ?? null)}
                          selectionMode="single"
                          placeholder={!isDesktop ? (isLoanRepayment ? "Обязательство" : "Корреспондирующий актив") : "Выберите"}
                          getItemTypeLabel={getItemTypeLabel}
                          getItemKind={resolveItemEffectiveKind}
                          getCounterpartyForItemId={getCounterpartyForItemId}
                          apiBase={API_BASE}
                          getBankLogoUrl={itemBankLogoUrl}
                          getBankName={itemBankName}
                          getItemBalance={getItemDisplayBalanceCents}
                          itemCounts={itemTxCounts}
                        />
                      </FormField>
                    )}
                    </>
                    )}

                    {isDebts && debtDirection === "I_PAID_FOR_SOMEONE" && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <FormField
                          label="Где платите"
                          error={counterpartyError ?? undefined}
                          inlineLabel={!isDesktop}
                          icon={!isDesktop ? <User className="h-5 w-5" /> : undefined}
                        >
                          <CounterpartySelector
                            counterparties={selectableCounterparties}
                            selectedIds={counterpartyId ? [counterpartyId] : []}
                            onChange={onCounterpartyChangeMain}
                            selectionMode="single"
                            placeholder={!isDesktop ? "Где платите" : "Начните вводить название"}
                            disabled={counterpartyLoading}
                            counterpartyCounts={counterpartyTxCounts}
                            apiBase={API_BASE}
                            onAddCounterparty={onAddCounterpartyMain}
                          />
                        </FormField>
                        <FormField
                          label="За кого платите"
                          inlineLabel={!isDesktop}
                          icon={!isDesktop ? <User className="h-5 w-5" /> : undefined}
                        >
                          <CounterpartySelector
                            counterparties={selectableCounterparties}
                            selectedIds={debtPayForCounterpartyId ? [debtPayForCounterpartyId] : []}
                            onChange={onDebtPayForCounterpartyChange}
                            selectionMode="single"
                            placeholder={!isDesktop ? "За кого платите" : "Начните вводить название"}
                            disabled={counterpartyLoading}
                            counterpartyCounts={counterpartyTxCounts}
                            apiBase={API_BASE}
                            onAddCounterparty={onAddCounterpartyDebtPayFor}
                          />
                        </FormField>
                      </div>
                    )}
                    {isDebts && debtDirection === "THEY_PAID_FOR_ME" && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <FormField
                          label="Кто платит"
                          error={counterpartyError ?? undefined}
                          inlineLabel={!isDesktop}
                          icon={!isDesktop ? <User className="h-5 w-5" /> : undefined}
                        >
                          <CounterpartySelector
                            counterparties={selectableCounterparties}
                            selectedIds={counterpartyId ? [counterpartyId] : []}
                            onChange={onCounterpartyChangeMain}
                            selectionMode="single"
                            placeholder={!isDesktop ? "Кто платит" : "Начните вводить название"}
                            disabled={counterpartyLoading}
                            counterpartyCounts={counterpartyTxCounts}
                            apiBase={API_BASE}
                            onAddCounterparty={onAddCounterpartyMain}
                          />
                        </FormField>
                        <FormField
                          label="Где платит"
                          inlineLabel={!isDesktop}
                          icon={!isDesktop ? <User className="h-5 w-5" /> : undefined}
                        >
                          <CounterpartySelector
                            counterparties={selectableCounterparties}
                            selectedIds={wherePaidCounterpartyId ? [wherePaidCounterpartyId] : []}
                            onChange={onWherePaidCounterpartyChange}
                            selectionMode="single"
                            placeholder={!isDesktop ? "Где платит" : "Начните вводить название"}
                            disabled={counterpartyLoading}
                            counterpartyCounts={counterpartyTxCounts}
                            apiBase={API_BASE}
                            onAddCounterparty={onAddCounterpartyWherePaid}
                          />
                        </FormField>
                      </div>
                    )}
                    {(!isTransfer || isDebts) && !(isDebts && (debtDirection === "I_PAID_FOR_SOMEONE" || debtDirection === "THEY_PAID_FOR_ME" || debtDirection === "DEBT_OFFSET")) && (
                      <>
                        <FormField
                          label={
                            isDebts
                              ? debtDirection === "I_PAID"
                                ? "Кому платите"
                                : "Кто платит"
                              : "Контрагент"
                          }
                          error={counterpartyError ?? undefined}
                          inlineLabel={!isDesktop}
                          icon={!isDesktop ? <User className="h-5 w-5" /> : undefined}
                        >
                          <CounterpartySelector
                            counterparties={selectableCounterparties}
                            selectedIds={counterpartyId ? [counterpartyId] : []}
                            onChange={onCounterpartyChangeWithDebtReset}
                            selectionMode="single"
                            placeholder={!isDesktop ? (isDebts ? (debtDirection === "I_PAID" ? "Кому платите" : "Кто платит") : "Контрагент") : "Начните вводить название"}
                            disabled={counterpartyLoading}
                            counterpartyCounts={counterpartyTxCounts}
                            apiBase={API_BASE}
                            onAddCounterparty={onAddCounterpartyMain}
                          />
                          {receiptMessage && (
                            <div className="flex flex-wrap items-center gap-2">
                              {receiptMessage.type === "success" && (
                                <span className="text-sm" style={{ color: GREEN }}>
                                  Контрагент по чеку выбран.
                                </span>
                              )}
                              {receiptMessage.type === "suggest_create" && receiptMessage.inn && (
                                <span className="text-sm text-muted-foreground">
                                  По чеку определён ИНН {receiptMessage.inn}. Контрагент не найден.{" "}
                                  <Link
                                    href={`/counterparties?create=1&inn=${encodeURIComponent(receiptMessage.inn)}`}
                                    className="font-medium text-violet-600 hover:underline"
                                  >
                                    Создать контрагента
                                  </Link>
                                </span>
                              )}
                            </div>
                          )}
                        </FormField>
                      </>
                    )}

                    {isDebts && debtDirection !== "DEBT_OFFSET" && currentDebtCounterpartyId != null && (
                      <FormField
                        label="Долг по контрагенту"
                        inlineLabel={!isDesktop}
                        icon={!isDesktop ? <Coins className="h-5 w-5" /> : undefined}
                      >
                        <div className="grid gap-4">
                          <SegmentedSelector
                            options={[
                              { value: "existing", label: "Существующий долг", colorScheme: "purple" },
                              { value: "new", label: "Новый долг", colorScheme: "green" },
                            ]}
                            value={debtSettlementMode}
                            onChange={(v) => {
                              setDebtSettlementMode(v as "existing" | "new");
                              if (v === "existing") {
                                setDebtSettlementItemId(null);
                                setDebtSettlementNewName("");
                              } else {
                                setDebtSettlementItemId(null);
                              }
                            }}
                          />
                          {debtSettlementMode === "existing" ? (
                            <ItemSelector
                              items={settlementItemsForDebtCounterparty}
                              selectedIds={debtSettlementItemId ? [debtSettlementItemId] : []}
                              onChange={(ids) => setDebtSettlementItemId(ids[0] ?? null)}
                              selectionMode="single"
                              placeholder="Выберите долг"
                              getItemTypeLabel={(it) => `${it.name ?? ""} (${it.currency_code ?? ""})`}
                              getItemKind={resolveItemEffectiveKind}
                              getCounterpartyForItemId={getCounterpartyForItemId}
                              apiBase={API_BASE}
                              getBankLogoUrl={itemBankLogoUrl}
                              getBankName={itemBankName}
                              getItemBalance={getItemDisplayBalanceCents}
                              itemCounts={itemTxCounts}
                            />
                          ) : (
                            <TextField
                              label="Название"
                              value={debtSettlementNewName}
                              onChange={(e) => setDebtSettlementNewName(e.target.value)}
                              placeholder="Например: Займ на ремонт"
                            />
                          )}
                        </div>
                      </FormField>
                    )}

                    {isLoanRepayment ? (
                      <>
                        <TextField
                          label="Общая сумма платежа"
                          currencyCode={primaryCurrencyCode ?? undefined}
                          value={loanTotalStr}
                          onChange={(e) =>
                            setLoanTotalStr(formatRubInput(e.target.value))
                          }
                          onBlur={() =>
                            setLoanTotalStr((prev) => normalizeRubOnBlur(prev))
                          }
                          inputMode="decimal"
                          placeholder="Например: 1 234,56"
                        />
                        <div className="grid gap-2">
                          <TextField
                            label="Сумма в погашение процентов"
                            currencyCode={primaryCurrencyCode ?? undefined}
                            value={loanInterestStr}
                            onChange={(e) =>
                              setLoanInterestStr(formatRubInput(e.target.value))
                            }
                            onBlur={() =>
                              setLoanInterestStr((prev) => normalizeRubOnBlur(prev))
                            }
                            inputMode="decimal"
                            placeholder="Например: 1 234,56"
                          />
                          <div className="text-xs text-muted-foreground">
                            Сумма в погашение основного долга: {loanPrincipalLabel}
                          </div>
                        </div>
                      </>
                    ) : isDebts && debtDirection === "I_PAID_FOR_SOMEONE" ? (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <TextField
                            label="Полная сумма"
                            currencyCode={primaryCurrencyCode ?? undefined}
                            value={amountStr}
                            onChange={(e) =>
                              setAmountStr(formatRubInput(e.target.value))
                            }
                            onBlur={() =>
                              setAmountStr((prev) => normalizeRubOnBlur(prev))
                            }
                            inputMode="decimal"
                            placeholder="Например: 1 234,56"
                          />
                          <TextField
                            label="Часть суммы в долг"
                            currencyCode={primaryCurrencyCode ?? undefined}
                            value={debtSplitAmountStr}
                            onChange={(e) =>
                              setDebtSplitAmountStr(formatRubInput(e.target.value))
                            }
                            onBlur={() =>
                              setDebtSplitAmountStr((prev) => normalizeRubOnBlur(prev))
                            }
                            inputMode="decimal"
                            placeholder="Например: 300,00"
                          />
                        </div>
                        <FormField
                          label="Категория"
                          inlineLabel={!isDesktop}
                          icon={!isDesktop ? <Tag className="h-5 w-5" /> : undefined}
                        >
                          <CategorySelector
                            categoryNodes={categoryNodes}
                            selectedPath={selectedCategoryPath}
                            onChange={(path) => {
                              if (path) {
                                applyCategorySelection(path.l1, path.l2, path.l3);
                              } else {
                                applyCategorySelection("", "", "");
                              }
                            }}
                            placeholder={!isDesktop ? "Категория" : "Поиск категории"}
                            direction="EXPENSE"
                            disabled={false}
                            onAddCategory={() => setCreateCategoryOpen(true)}
                            categoryCounts={categoryTxCountsById}
                          />
                        </FormField>
                      </>
                    ) : isTransfer && isCrossCurrencyTransfer ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <TextField
                          label="Сумма списания"
                          currencyCode={primaryCurrencyCode ?? undefined}
                          value={amountStr}
                          onChange={(e) =>
                            setAmountStr(formatRubInput(e.target.value))
                          }
                          onBlur={() =>
                            setAmountStr((prev) => normalizeRubOnBlur(prev))
                          }
                          inputMode="decimal"
                          placeholder="Например: 1 234,56"
                        />
                        <TextField
                          label="Сумма поступления"
                          currencyCode={counterpartyCurrencyCode ?? undefined}
                          value={amountCounterpartyStr}
                          onChange={(e) =>
                            setAmountCounterpartyStr(formatRubInput(e.target.value))
                          }
                          onBlur={() =>
                            setAmountCounterpartyStr((prev) =>
                              normalizeRubOnBlur(prev)
                            )
                          }
                          inputMode="decimal"
                          placeholder="Например: 1 234,56"
                        />
                      </div>
                    ) : (
                      <div className="grid gap-2">
                        {isDesktop && isTransfer && primaryItemId ? (
                          <div className="flex items-center justify-between">
                            <Label style={{ color: ACTIVE_TEXT_DARK }}>Сумма</Label>
                            <button
                              type="button"
                              onClick={handleFullAmountClick}
                              className="text-sm font-medium text-violet-600 hover:underline"
                            >
                              Вся сумма
                            </button>
                          </div>
                        ) : null}
                        <FormField
                          label={isDesktop && isTransfer && primaryItemId ? "" : "Сумма"}
                          inlineLabel={!isDesktop}
                          icon={!isDesktop ? <Banknote className="h-5 w-5" /> : undefined}
                        >
                          <TextField
                            label=""
                            currencyCode={primaryCurrencyCode ?? undefined}
                            value={amountStr}
                            onChange={(e) => setAmountStr(formatRubInput(e.target.value))}
                            onBlur={() =>
                              setAmountStr((prev) => normalizeRubOnBlur(prev))
                            }
                            inputMode="decimal"
                            placeholder={!isDesktop ? "Сумма" : "Например: 1 234,56"}
                          />
                        </FormField>
                        {isDebtCrossCurrency && (
                          <div className="grid gap-2">
                            <Label>Изменение суммы долга</Label>
                            <TextField
                              label=""
                              currencyCode={debtCurrencyCode ?? undefined}
                              value={debtAmountStr}
                              onChange={(e) => setDebtAmountStr(formatRubInput(e.target.value))}
                              onBlur={() =>
                                setDebtAmountStr((prev) => normalizeRubOnBlur(prev))
                              }
                              inputMode="decimal"
                              placeholder="Например: 1 234,56"
                            />
                          </div>
                        )}
                      </div>
                    )}
                    {!isBulkEdit &&
                      !isLoanRepayment &&
                      (primaryIsMoex ||
                        primaryIsCrypto ||
                        (isTransfer && (counterpartyIsMoex || counterpartyIsCrypto))) && (
                        <div className="grid gap-3 rounded-lg border border-dashed border-violet-200 bg-violet-50/40 p-3">
                          {primaryIsMoex && (
                            <TextField
                              label="Количество лотов (основной актив)"
                              value={primaryQuantityLots}
                              onChange={(e) => setPrimaryQuantityLots(e.target.value)}
                              inputMode="numeric"
                              placeholder="Например: 10"
                            />
                          )}
                          {primaryIsCrypto && (
                            <TextField
                              label="Количество (единиц) — основной актив"
                              value={primaryQuantityUnitsStr}
                              onChange={(e) => setPrimaryQuantityUnitsStr(e.target.value)}
                              inputMode="decimal"
                              placeholder="Например: 0.5"
                            />
                          )}
                          {isTransfer && counterpartyIsMoex && (
                            <TextField
                              label="Количество лотов (контрагент)"
                              value={counterpartyQuantityLots}
                              onChange={(e) => setCounterpartyQuantityLots(e.target.value)}
                              inputMode="numeric"
                              placeholder="Например: 10"
                            />
                          )}
                          {isTransfer && counterpartyIsCrypto && (
                            <TextField
                              label="Количество (единиц) — контрагент"
                              value={counterpartyQuantityUnitsStr}
                              onChange={(e) => setCounterpartyQuantityUnitsStr(e.target.value)}
                              inputMode="decimal"
                              placeholder="Например: 0.5"
                            />
                          )}
                        </div>
                      )}

                    {(!isTransfer && !isDebts) || (isDebts && debtDirection === "THEY_PAID_FOR_ME") || isLoanRepayment ? (
                      <FormField
                        label="Категория"
                        inlineLabel={!isDesktop}
                        icon={!isDesktop ? <Tag className="h-5 w-5" /> : undefined}
                      >
                        <CategorySelector
                          categoryNodes={categoryNodes}
                          selectedPath={selectedCategoryPath}
                          onChange={(path) => {
                            if (path) {
                              applyCategorySelection(path.l1, path.l2, path.l3);
                            } else {
                              applyCategorySelection("", "", "");
                            }
                          }}
                          placeholder={!isDesktop ? "Категория" : "Поиск категории"}
                          direction={isLoanRepayment || (isDebts && debtDirection === "THEY_PAID_FOR_ME") ? "EXPENSE" : direction === "TRANSFER" ? undefined : direction}
                          disabled={false}
                          onAddCategory={() => setCreateCategoryOpen(true)}
                          categoryCounts={categoryTxCountsById}
                        />
                      </FormField>
                    ) : null}

                    {!(direction === "TRANSFER" || (isDebts && debtDirection === "DEBT_OFFSET")) && (
                    <FormField
                      label="Связанный актив"
                      inlineLabel={!isDesktop}
                      icon={!isDesktop ? <Link2 className="h-5 w-5" /> : undefined}
                    >
                      <ItemSelector
                        items={itemsForSelector}
                        selectedIds={relatedItemId ? [relatedItemId] : []}
                        onChange={(ids) => {
                          const next = ids[0] ?? null;
                          setRelatedItemId(next);
                          if (next == null) setAssetLinkType(null);
                        }}
                        selectionMode="single"
                        placeholder={!isDesktop ? "Связанный актив" : "Выберите"}
                        getItemTypeLabel={getItemTypeLabel}
                        getItemKind={resolveItemEffectiveKind}
                        getCounterpartyForItemId={getCounterpartyForItemId}
                        apiBase={API_BASE}
                        getBankLogoUrl={itemBankLogoUrl}
                        getBankName={itemBankName}
                        getItemBalance={getItemDisplayBalanceCents}
                        itemCounts={itemTxCounts}
                        disabled={false}
                        ariaLabel="Связанный актив"
                      />
                    </FormField>
                    )}

                    {direction !== "TRANSFER" && relatedItemId != null && (
                      <FormField
                        label="Тип привязки к активу"
                        inlineLabel={!isDesktop}
                        icon={!isDesktop ? <Link2 className="h-5 w-5" /> : undefined}
                      >
                        <SelectField
                          value={assetLinkType ?? "__none"}
                          onValueChange={(v) =>
                            setAssetLinkType(v === "__none" ? null : (v as AssetLinkType))
                          }
                            options={[
                            { value: "__none", label: "Не выбрано" },
                            ...(direction === "EXPENSE"
                              ? [
                                  { value: "ASSET_PURCHASE", label: "Приобретение актива" },
                                  { value: "ASSET_INVESTMENT", label: "Вложение в актив" },
                                  { value: "ASSET_EXPENSE", label: "Расход по активу" },
                                ]
                              : [
                                  { value: "ASSET_SALE", label: "Продажа актива" },
                                  { value: "ASSET_INCOME", label: "Доход от актива" },
                                ]),
                          ]}
                          placeholder={!isDesktop ? "Тип привязки к активу" : "Выберите тип"}
                        />
                      </FormField>
                    )}

                    <FormField
                      label="Комментарий"
                      inlineLabel={!isDesktop}
                      icon={
                        !isDesktop ? (
                          <img src={commentIconPath()} alt="" width={20} height={20} className="size-5 object-contain" />
                        ) : undefined
                      }
                    >
                      <div className="relative [&_div.relative.flex.items-center]:h-10 [&_div.relative.flex.items-center]:min-h-[40px] [&_input]:text-sm [&_input]:font-normal">
                        <AuthInput
                          value={comment}
                          onChange={(e) => setComment(e.target.value)}
                          placeholder={!isDesktop ? "Комментарий" : "Например: с коллегами"}
                          className="w-full"
                        />
                      </div>
                    </FormField>

                    {(!isBulkEdit && formMode === "STANDARD" && !isDebts && !isLoanRepayment && !addChildParentTx) || (!isDesktop && !isBulkEdit && !addChildParentTx) ? (
                      <div>
                        {(() => {
                          const isSplitParent = editingTx?.is_split_parent === true;
                          const formCents = parseRubToCents(normalizeRubOnBlur(amountStr));
                          const hasValidAmount = Number.isFinite(formCents) && (formCents ?? 0) > 0;
                          const hasCategory = direction === "TRANSFER" || !!resolveCategoryId(cat1, cat2, cat3);
                          const canEnableSplit = direction !== "TRANSFER" && !!date && !!primaryItemId && hasValidAmount && hasCategory;
                          const splitToggleDisabled = !isSplitParent && !canEnableSplit;
                          const splitSectionVisible = formMode === "STANDARD" && !isDebts && !isLoanRepayment;
                          return (
                        <div
                          className="flex w-full items-center justify-between gap-2 py-1 cursor-pointer hover:opacity-90"
                          onClick={() => splitSectionVisible && setSplitSectionOpen((v) => !v)}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <IconButton
                              type="button"
                              aria-label={splitSectionOpen ? "Свернуть" : "Развернуть"}
                              onClick={(e) => { e.stopPropagation(); splitSectionVisible && setSplitSectionOpen((v) => !v); }}
                            >
                              {splitSectionOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                            </IconButton>
                            <span className="text-sm font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
                              Разделение транзакции
                            </span>
                          </div>
                          <span onClick={(e) => e.stopPropagation()}>
                            <Switch
                              checked={(editingTx?.is_split_parent === true) || splitEnabled}
                              disabled={splitToggleDisabled || !splitSectionVisible}
                              onCheckedChange={(checked) => {
                                if (!checked) {
                                  if (editingTx?.is_split_parent === true) setUnsplitConfirmTxId(editingTx.id);
                                  else setSplitEnabled(false);
                                } else {
                                  setSplitEnabled(true);
                                  setSplitSectionOpen(true);
                                  const totalCents = editingTx
                                    ? editingTx.amount
                                    : (parseRubToCents(normalizeRubOnBlur(amountStr)) ?? 0);
                                  if (totalCents > 0) {
                                    const parentCat = editingTx?.category_id ?? resolveCategoryId(cat1, cat2, cat3);
                                    setSplitParts([
                                      {
                                        amountStr: formatCentsForInput(totalCents),
                                        categoryId: parentCat ?? null,
                                        commentStr: comment,
                                      },
                                    ]);
                                  }
                                }
                              }}
                              aria-label="Включить или отключить разделение транзакции"
                            />
                          </span>
                        </div>
                          );
                        })()}
                        {splitSectionOpen && (() => {
                          const isSplitParent = editingTx?.is_split_parent === true;
                          const formTotalCents =
                            isEditMode && editingTx
                              ? editingTx.amount
                              : (parseRubToCents(normalizeRubOnBlur(amountStr)) ?? 0);
                          const primaryItemIdForParts = editingTx ? editingTx.primary_item_id : primaryItemId;
                          const partsCurrencyCode =
                            (primaryItemIdForParts ? itemsById.get(primaryItemIdForParts)?.currency_code : null) ?? "RUB";

                          if (isSplitParent && editFormChildParts.length > 0) {
                            const sumPartsCents = editFormChildParts.reduce((s, p) => s + p.amount, 0);
                            const totalCents = editingTx!.amount;
                            const ratio = totalCents > 0 ? Math.min(sumPartsCents / totalCents, 1) : 0;
                            const isExactMatch = totalCents > 0 && sumPartsCents === totalCents;
                            const barColor = isExactMatch ? GREEN : RED;
                            return (
                              <div className="space-y-3 pt-2">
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
                                      {formatCentsForInput(totalCents)}
                                    </span>
                                    <CurrencyChip code={partsCurrencyCode} />
                                  </div>
                                  <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                                    <div className="h-full rounded-full transition-[width]" style={{ width: `${ratio * 100}%`, backgroundColor: barColor }} />
                                  </div>
                                </div>
                                <div className="space-y-3">
                                  {editFormChildParts.map((part) => (
                                    <div key={part.id} className="rounded-lg border p-3 flex items-center justify-between gap-2" style={{ borderColor: "rgba(148, 163, 184, 0.4)" }}>
                                      <div className="flex items-center gap-2 min-w-0">
                                        <span className="text-sm font-medium flex items-center gap-2 flex-wrap" style={{ color: ACTIVE_TEXT_DARK }}>
                                          {formatRub(part.amount)}
                                          <CurrencyChip code={partsCurrencyCode} />
                                        </span>
                                        {part.direction === "TRANSFER" ? (
                                          <span className="text-sm flex items-center gap-1.5 min-w-0 truncate" style={{ color: ACTIVE_TEXT_DARK }}>
                                            <ArrowLeftRight className="h-4 w-4 shrink-0" style={{ color: ACTIVE_TEXT_DARK }} aria-hidden />
                                            <span className="truncate">Перевод</span>
                                          </span>
                                        ) : part.category_id != null ? (() => {
                                          const lines = getCategoryLines(part.category_id);
                                          const existing = lines.filter((s) => s && s !== CATEGORY_PLACEHOLDER);
                                          const lowest = existing.length > 0 ? existing[existing.length - 1] : null;
                                          if (!lowest) return null;
                                          const PartCategoryIcon = resolveCategoryIcon(part.category_id);
                                          return (
                                            <span className="text-sm flex items-center gap-1.5 min-w-0 truncate" style={{ color: ACTIVE_TEXT_DARK }}>
                                              <PartCategoryIcon className="h-4 w-4 shrink-0" style={{ color: ACTIVE_TEXT_DARK }} aria-hidden />
                                              <span className="truncate">{lowest}</span>
                                            </span>
                                          );
                                        })() : null}
                                      </div>
                                      <Tooltip content="Удалить дочернюю транзакцию">
                                        <IconButton type="button" aria-label="Удалить дочернюю транзакцию" style={{ color: RED }} onClick={() => openDeleteDialog([part.id])}>
                                          <Trash2 className="h-4 w-4" />
                                        </IconButton>
                                      </Tooltip>
                                    </div>
                                  ))}
                                  <div className="w-full">
                                    <Tooltip content="Добавить дочернюю" className="block w-full">
                                      <IconButton type="button" aria-label="Добавить дочернюю" className="!w-full" onClick={() => editingTx && openAddChildDialog(editingTx as TransactionCard)}>
                                        <Plus className="h-4 w-4" />
                                      </IconButton>
                                    </Tooltip>
                                  </div>
                                </div>
                              </div>
                            );
                          }

                          if (splitEnabled && direction !== "TRANSFER") {
                            const sumPartsCents = splitParts.reduce((s, p) => s + Math.max(0, parseRubToCents(normalizeRubOnBlur(p.amountStr)) ?? 0), 0);
                            const totalCents = formTotalCents;
                            const ratio = totalCents > 0 ? Math.min(sumPartsCents / totalCents, 1) : 0;
                            const isExactMatch = totalCents > 0 && sumPartsCents === totalCents;
                            const barColor = isExactMatch ? GREEN : RED;
                            const parentCat = editingTx?.category_id ?? resolveCategoryId(cat1, cat2, cat3);
                            return (
                              <div className="space-y-3 pt-2">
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
                                      {formatCentsForInput(totalCents)}
                                    </span>
                                    <CurrencyChip code={partsCurrencyCode} />
                                  </div>
                                  <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                                    <div className="h-full rounded-full transition-[width]" style={{ width: `${ratio * 100}%`, backgroundColor: barColor }} />
                                  </div>
                                </div>
                                <div className="space-y-3">
                                  {splitParts.map((part, idx) => (
                                    <div key={idx} className="overflow-hidden rounded-[10px]">
                                      <div
                                        className="flex items-center gap-3 px-6 py-3"
                                        style={{
                                          backgroundColor:
                                            direction === "INCOME"
                                              ? TX_HEADER_INCOME_BG
                                              : TX_HEADER_EXPENSE_BG,
                                        }}
                                      >
                                        <img
                                          src={copyIconPath()}
                                          alt=""
                                          width={36}
                                          height={36}
                                          className="size-9 shrink-0 object-contain"
                                        />
                                        <p className="min-w-0 flex-1 truncate text-base font-semibold leading-[14px]" style={{ color: ACTIVE_TEXT_DARK }}>
                                          Часть {idx + 1}
                                        </p>
                                        {splitParts.length > 1 && (
                                          <Tooltip content="Удалить часть">
                                            <IconButton type="button" aria-label="Удалить часть" onClick={() => setSplitParts(splitParts.filter((_, i) => i !== idx))}>
                                              <img
                                                src={deleteIconPath()}
                                                alt=""
                                                width={20}
                                                height={20}
                                                className="size-5 object-contain"
                                              />
                                            </IconButton>
                                          </Tooltip>
                                        )}
                                      </div>
                                      <div className="grid gap-3 px-6 py-3" style={{ backgroundColor: ACCENT_FILL_LIGHT }}>
                                        <TextField
                                          label=""
                                          currencyCode={partsCurrencyCode ?? undefined}
                                          value={part.amountStr}
                                          onChange={(e) => {
                                            const next = [...splitParts];
                                            next[idx] = { ...next[idx], amountStr: formatRubInput(e.target.value) };
                                            if (next.length > 1 && idx < next.length - 1) {
                                              const partC = (p: { amountStr: string }) => Math.max(0, parseRubToCents(normalizeRubOnBlur(p.amountStr)) ?? 0);
                                              const sumOthers = next.slice(0, -1).reduce((s, p) => s + partC(p), 0);
                                              const remainder = Math.max(0, formTotalCents - sumOthers);
                                              next[next.length - 1] = { ...next[next.length - 1], amountStr: formatCentsForInput(remainder) };
                                            }
                                            setSplitParts(next);
                                          }}
                                          onBlur={() => {
                                            const next = [...splitParts];
                                            next[idx] = { ...next[idx], amountStr: normalizeRubOnBlur(part.amountStr) };
                                            if (next.length > 1 && idx < next.length - 1) {
                                              const partC = (p: { amountStr: string }) => Math.max(0, parseRubToCents(normalizeRubOnBlur(p.amountStr)) ?? 0);
                                              const sumOthers = next.slice(0, -1).reduce((s, p) => s + partC(p), 0);
                                              const remainder = Math.max(0, formTotalCents - sumOthers);
                                              next[next.length - 1] = { ...next[next.length - 1], amountStr: formatCentsForInput(remainder) };
                                            }
                                            setSplitParts(next);
                                          }}
                                          inputMode="decimal"
                                          placeholder="Сумма"
                                        />
                                        <CategorySelector
                                          categoryNodes={categoryNodes}
                                          direction={direction}
                                          selectedPath={part.categoryId != null ? (() => { const [l1, l2, l3] = getCategoryParts(part.categoryId!); return { l1: l1 ?? "", l2: l2 ?? "", l3: l3 ?? "" }; })() : null}
                                          onChange={(path) => {
                                            const next = [...splitParts];
                                            const id = path ? resolveCategoryId(path.l1, path.l2, path.l3) : null;
                                            next[idx] = { ...next[idx], categoryId: id ?? null };
                                            setSplitParts(next);
                                          }}
                                          placeholder="Категория"
                                          categoryCounts={categoryTxCountsById}
                                        />
                                        <FormField
                                          label=""
                                          inlineLabel={!isDesktop}
                                          icon={
                                            !isDesktop ? (
                                              <img
                                                src={commentIconPath()}
                                                alt=""
                                                width={20}
                                                height={20}
                                                className="size-5 object-contain"
                                              />
                                            ) : undefined
                                          }
                                        >
                                          <div className="relative [&_div.relative.flex.items-center]:h-10 [&_div.relative.flex.items-center]:min-h-[40px] [&_input]:text-sm [&_input]:font-normal">
                                            <AuthInput
                                              value={part.commentStr}
                                              onChange={(e) => {
                                                const next = [...splitParts];
                                                next[idx] = {
                                                  ...next[idx],
                                                  commentStr: e.target.value,
                                                };
                                                setSplitParts(next);
                                              }}
                                              placeholder={
                                                !isDesktop
                                                  ? "Комментарий"
                                                  : `Комментарий части ${idx + 1}`
                                              }
                                              className="w-full"
                                              aria-label={`Комментарий части ${idx + 1}`}
                                            />
                                          </div>
                                        </FormField>
                                      </div>
                                    </div>
                                  ))}
                                  <div className="w-full">
                                    <Tooltip content="Добавить часть" className="block w-full">
                                      <IconButton
                                        type="button"
                                        aria-label="Добавить часть"
                                        className="!w-full"
                                        onClick={() => {
                                          const pc = (p: { amountStr: string }) => Math.max(0, parseRubToCents(normalizeRubOnBlur(p.amountStr)) ?? 0);
                                          const filledSum = splitParts.reduce((s, p) => s + pc(p), 0);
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
                                        <Plus className="h-4 w-4" />
                                      </IconButton>
                                    </Tooltip>
                                  </div>
                                </div>
                              </div>
                            );
                          }

                          return null;
                        })()}
                      </div>
                    ) : null}
                  </div>
                </FormModal>

            {/* Модалка «Погашение кредитов» — отдельно от доходов/расходов/переводов. На мобильной — полноэкранное окно. */}
            <FormModal
              open={isLoanRepaymentModalOpen}
              variant={isDesktop ? "modal" : "fullscreen"}
              onOpenChange={(open) => {
                if (!open) closeLoanRepaymentModal();
                else setIsLoanRepaymentModalOpen(true);
              }}
              title="Погашение кредитов"
              icon={isDesktop ? <GraduationCap className="w-8 h-8" style={{ color: ACTIVE_TEXT_DARK }} /> : undefined}
              formError={formError}
              onSubmit={handleLoanRepaymentSubmit}
              onCancel={closeLoanRepaymentModal}
              submitLabel="Создать"
              loading={loading}
              size="medium"
            >
              <div className="grid gap-4">
                <FormField label="Тип транзакции">
                  <SegmentedSelector
                    options={[
                      { value: "ACTUAL", label: "Фактическая", colorScheme: "purple" },
                      { value: "PLANNED", label: "Плановая", colorScheme: "orange" },
                    ]}
                    value={formTransactionType}
                    onChange={(v) => setFormTransactionType(v as TransactionOut["transaction_type"])}
                  />
                </FormField>
                <FormField label="Дата и время" required>
                  <div className={`relative flex items-center gap-2 [&_input]:text-sm [&_input]:font-normal [&_div.relative.flex.items-center]:h-10 [&_div.relative.flex.items-center]:min-h-[40px] ${isDesktop ? "flex-nowrap" : "flex-wrap"}`}>
                    <div className="relative flex items-center min-h-[40px] shrink-0">
                      <DateInput value={date} onChange={setDate} />
                    </div>
                    <div className="relative flex items-center min-h-[40px] shrink-0">
                      <TimeInput value={time} onChange={setTime} />
                    </div>
                    {isDesktop && (
                      <div className="relative min-h-[40px] min-w-0 flex-1">
                        <TimezoneSelector value={txTimezone} onChange={setTxTimezone} />
                      </div>
                    )}
                  </div>
                </FormField>
                {!isDesktop && (
                  <FormField label="Часовой пояс">
                    <TimezoneSelector value={txTimezone} onChange={setTxTimezone} />
                  </FormField>
                )}
                <FormField label="Актив, с которого производится погашение">
                  <ItemSelector
                    items={assetItems}
                    selectedIds={primaryItemId ? [primaryItemId] : []}
                    onChange={(ids) => setPrimaryItemId(ids[0] ?? null)}
                    selectionMode="single"
                    placeholder="Выберите"
                    getItemTypeLabel={getItemTypeLabel}
                    getItemKind={resolveItemEffectiveKind}
                    getCounterpartyForItemId={getCounterpartyForItemId}
                    apiBase={API_BASE}
                    getBankLogoUrl={itemBankLogoUrl}
                    getBankName={itemBankName}
                    getItemBalance={getItemDisplayBalanceCents}
                    itemCounts={itemTxCounts}
                  />
                </FormField>
                <FormField label="Обязательство">
                  <ItemSelector
                    items={liabilityItems.filter((it) => it.id !== primaryItemId)}
                    selectedIds={counterpartyItemId ? [counterpartyItemId] : []}
                    onChange={(ids) => setCounterpartyItemId(ids[0] ?? null)}
                    selectionMode="single"
                    placeholder="Выберите"
                    getItemTypeLabel={getItemTypeLabel}
                    getItemKind={resolveItemEffectiveKind}
                    getCounterpartyForItemId={getCounterpartyForItemId}
                    apiBase={API_BASE}
                    getBankLogoUrl={itemBankLogoUrl}
                    getBankName={itemBankName}
                    getItemBalance={getItemDisplayBalanceCents}
                    itemCounts={itemTxCounts}
                  />
                </FormField>
                <TextField
                  label="Общая сумма платежа"
                  currencyCode={primaryCurrencyCode ?? undefined}
                  value={loanTotalStr}
                  onChange={(e) => setLoanTotalStr(formatRubInput(e.target.value))}
                  onBlur={() => setLoanTotalStr((prev) => normalizeRubOnBlur(prev))}
                  inputMode="decimal"
                  placeholder="Например: 1 234,56"
                />
                <div className="grid gap-2">
                  <TextField
                    label="Сумма в погашение процентов"
                    currencyCode={primaryCurrencyCode ?? undefined}
                    value={loanInterestStr}
                    onChange={(e) => setLoanInterestStr(formatRubInput(e.target.value))}
                    onBlur={() => setLoanInterestStr((prev) => normalizeRubOnBlur(prev))}
                    inputMode="decimal"
                    placeholder="Например: 1 234,56"
                  />
                  <div className="text-xs text-muted-foreground">
                    Сумма в погашение основного долга: {loanPrincipalLabel}
                  </div>
                </div>
                <FormField label="Категория">
                  <CategorySelector
                    categoryNodes={categoryNodes}
                    selectedPath={selectedCategoryPath}
                    onChange={(path) => {
                      if (path) {
                        applyCategorySelection(path.l1, path.l2, path.l3);
                      } else {
                        applyCategorySelection("", "", "");
                      }
                    }}
                    placeholder="Поиск категории"
                    direction="EXPENSE"
                    disabled={false}
                    onAddCategory={() => setCreateCategoryOpen(true)}
                    categoryCounts={categoryTxCountsById}
                  />
                </FormField>
                <TextField
                  label="Комментарий"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Например: ежемесячный платёж"
                />
              </div>
            </FormModal>

        <div className={cn("min-w-0 flex-1", isDesktop ? "pt-[30px]" : "pt-0")}>
          <div className={CONTENT_WIDTH_CLASS}>
            {!isDesktop && (
              <>
                <TransactionsMobileHeader
                  searchOpen={mobileTxSearchOpen}
                  onToggleSearch={() => {
                    setMobileTxSearchOpen((open) => {
                      if (open) setMobileTxSearch("");
                      return !open;
                    });
                  }}
                  searchValue={mobileTxSearch}
                  onSearchChange={setMobileTxSearch}
                  searchAriaLabel="Поиск транзакций"
                  onAdd={() => {
                    setWizardEntry(null);
                    setTxWizardOpen(true);
                  }}
                  addAriaLabel="Добавить транзакцию"
                />
                <TransactionsMobileFilterBar
                  filtersActive={hasAnyFilter}
                  selectedDirections={selectedDirections}
                  dateFrom={dateFrom}
                  dateTo={dateTo}
                  accountActive={selectedItemIds.size > 0}
                  categoryActive={selectedCategoryFilterKeys.size > 0}
                  onOpenFilters={() => setMobileFiltersOpen(true)}
                  onToggleDirection={toggleDirectionFilter}
                  onChangeDates={(from, to) => {
                    setDateFrom(from);
                    setDateTo(to);
                  }}
                  items={itemsForSelector}
                  selectedItemIds={selectedItemIds}
                  onToggleItemId={(id) => {
                    setSelectedItemIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(id)) next.delete(id);
                      else next.add(id);
                      return next;
                    });
                  }}
                  getCounterpartyForItemId={getCounterpartyForItemId}
                  apiBase={API_BASE}
                  categoryNodes={categoryNodes}
                  selectedCategoryFilterKeys={selectedCategoryFilterKeys}
                  onToggleCategoryPath={toggleCategoryFilterSelection}
                  normalizeCategoryValue={normalizeCategoryValue}
                  itemTxCounts={effectiveFilterFacets.items}
                  categoryTxCounts={categoryTxCounts}
                />
              </>
            )}
            {isDesktop && (
            <div className="mb-4 flex flex-wrap items-center gap-2">
                <>
                  <Dialog
                    open={isDialogOpen}
                    modal
                    onOpenChange={(open) => {
                      if (open) {
                        if (dialogMode === "edit" || dialogMode === "bulk-edit") return;
                        openCreateDialog();
                      } else {
                        closeDialog();
                      }
                    }}
                  >
                    <div className="flex rounded-[9px] overflow-hidden border-0">
                      <DialogTrigger asChild>
                        <Button
                          className="rounded-r-none rounded-l-[9px] border-0 flex items-center justify-center transition-colors hover:opacity-90 text-sm font-normal"
                          style={{ backgroundColor: ACCENT }}
                        >
                          <Plus className="h-5 w-5 mr-2" style={{ color: "white", opacity: 0.85 }} />
                          <span style={{ color: "white", opacity: 0.85 }}>Простая транзакция</span>
                        </Button>
                      </DialogTrigger>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            className="rounded-l-none rounded-r-[9px] border-0 border-l border-white/30 flex items-center justify-center transition-colors hover:opacity-90 text-sm font-normal min-w-[44px] px-2"
                            style={{ backgroundColor: ACCENT }}
                            aria-label="Специальная транзакция"
                          >
                            <SlidersHorizontal className="h-5 w-5" style={{ color: "white", opacity: 0.85 }} />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                          <DropdownMenuItem
                            onSelect={openLoanRepaymentModal}
                          >
                            <GraduationCap className="mr-2 h-4 w-4" />
                            Погашение кредитов
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => openCreateDialog("DEBTS")}
                          >
                            <Coins className="mr-2 h-4 w-4" />
                            Долги
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </Dialog>
                  <Button
                    type="button"
                    variant="glass"
                    className="rounded-[9px] border-0 flex items-center justify-center text-sm font-normal"
                    style={
                      {
                        "--glass-bg": "rgba(108, 93, 215, 0.22)",
                        "--glass-bg-hover": "rgba(108, 93, 215, 0.4)",
                      } as CSSProperties
                    }
                    onClick={() => receiptToolbarInputRef.current?.click()}
                    disabled={receiptRecognizing}
                  >
                    {receiptRecognizing ? (
                      <span style={{ color: "white", opacity: 0.85 }}>Распознавание…</span>
                    ) : (
                      <>
                        <Receipt className="h-5 w-5 mr-2" style={{ color: "white", opacity: 0.85 }} />
                        <span style={{ color: "white", opacity: 0.85 }}>Загрузить чек</span>
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="glass"
                    className="rounded-[9px] border-0 flex items-center justify-center text-sm font-normal"
                    style={
                      {
                        "--glass-bg": "rgba(108, 93, 215, 0.22)",
                        "--glass-bg-hover": "rgba(108, 93, 215, 0.4)",
                      } as CSSProperties
                    }
                    onClick={() => handleImportOpenChange(true)}
                  >
                    <FileDown className="h-5 w-5 mr-2" style={{ color: "white", opacity: 0.85 }} />
                    <span style={{ color: "white", opacity: 0.85 }}>Импорт</span>
                  </Button>
                </>
            </div>
            )}
            <div className={cn("space-y-4", !isDesktop && "pt-6")}>
              {isDesktop && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                <div className="flex items-center gap-2">
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    className="h-5 w-5 accent-violet-600"
                    checked={allSelected}
                    onChange={(e) => toggleAllSelection(e.target.checked)}
                    disabled={selectableIds.length === 0}
                    aria-label="Выбрать все транзакции"
                  />
                  <span>Выбрать все</span>
                  {hasAnyFilter && !showAllFiltered && (
                    <Button
                      type="button"
                      variant="glass"
                      className="rounded-[9px] border-0 flex items-center justify-center text-sm font-normal"
                      style={
                        {
                          "--glass-bg": "rgba(108, 93, 215, 0.22)",
                          "--glass-bg-hover": "rgba(108, 93, 215, 0.4)",
                        } as CSSProperties
                      }
                      onClick={() => {
                        setShowAllFiltered(true);
                        loadTransactions({ cursor: null, append: false });
                      }}
                      disabled={loading || isInitialLoading}
                    >
                      <span style={{ color: "white", opacity: 0.85 }}>Отобразить все</span>
                    </Button>
                  )}
                  {hasAnyFilter && countsByDirection && (
                    <div className="flex items-center gap-1.5">
                      <div
                        className="flex items-stretch overflow-hidden rounded-lg min-w-[2.5rem]"
                        style={{
                          boxSizing: "border-box",
                          backgroundColor: MODAL_BG,
                          borderStyle: "solid",
                          borderWidth: 0,
                          borderLeftWidth: 7,
                          borderColor: GREEN_TRANSACTION,
                        }}
                        title="Доход"
                      >
                        <div
                          className="flex items-center justify-center shrink-0"
                          style={{
                            width: 10,
                            marginLeft: -10,
                            backgroundColor: GREEN_TRANSACTION,
                            boxShadow: `0 0 250px 50px ${GREEN_TRANSACTION}`,
                          }}
                        />
                        <div
                          className="flex items-center justify-center flex-1 px-2 py-1 text-sm font-medium tabular-nums"
                          style={{ color: GREEN_TRANSACTION }}
                        >
                          {countsByDirection.income}
                        </div>
                      </div>
                      <div
                        className="flex items-stretch overflow-hidden rounded-lg min-w-[2.5rem]"
                        style={{
                          boxSizing: "border-box",
                          backgroundColor: MODAL_BG,
                          borderStyle: "solid",
                          borderWidth: 0,
                          borderLeftWidth: 7,
                          borderColor: RED,
                        }}
                        title="Расход"
                      >
                        <div
                          className="flex items-center justify-center shrink-0"
                          style={{
                            width: 10,
                            marginLeft: -10,
                            backgroundColor: RED,
                            boxShadow: `0 0 250px 50px ${RED}`,
                          }}
                        />
                        <div
                          className="flex items-center justify-center flex-1 px-2 py-1 text-sm font-medium tabular-nums"
                          style={{ color: RED }}
                        >
                          {countsByDirection.expense}
                        </div>
                      </div>
                      <div
                        className="flex items-stretch overflow-hidden rounded-lg min-w-[2.5rem]"
                        style={{
                          boxSizing: "border-box",
                          backgroundColor: MODAL_BG,
                          borderStyle: "solid",
                          borderWidth: 0,
                          borderLeftWidth: 7,
                          borderColor: ACCENT2,
                        }}
                        title="Перевод"
                      >
                        <div
                          className="flex items-center justify-center shrink-0"
                          style={{
                            width: 10,
                            marginLeft: -10,
                            backgroundColor: ACCENT2,
                            boxShadow: `0 0 250px 50px ${ACCENT2}`,
                          }}
                        />
                        <div
                          className="flex items-center justify-center flex-1 px-2 py-1 text-sm font-medium tabular-nums"
                          style={{ color: ACCENT2 }}
                        >
                          {countsByDirection.transfer}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 ml-auto">
                {selectedVisibleCount > 1 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <IconButton
                      type="button"
                      aria-label="Подтвердить выбранные транзакции"
                      onClick={handleBulkConfirm}
                      disabled={
                        isBulkConfirming ||
                        isBulkEditing ||
                        selectedConfirmableIds.length === 0
                      }
                      style={{ color: GREEN }}
                    >
                      <CheckCircle2 />
                    </IconButton>
                    <IconButton
                      type="button"
                      aria-label="Редактировать выбранные транзакции"
                      onClick={openBulkEditDialog}
                      disabled={isBulkEditing || isBulkConfirming}
                    >
                      <Pencil />
                    </IconButton>
                    <IconButton
                      type="button"
                      aria-label="Удалить выбранные транзакции"
                      onClick={() => openDeleteDialog(selectedVisibleIds)}
                      disabled={isDeleting || isBulkEditing || isBulkConfirming}
                      style={{ color: RED }}
                    >
                      <Trash2 />
                    </IconButton>
                  </div>
                )}
                </div>
              </div>
              )}
            {isDesktop ? (
              <div className="relative">
                {mergedRows.length === 0 ? (
                  loading ? (
                    <div className="h-1 w-full" aria-hidden />
                  ) : hasAnyFilter ? (
                    <p className="text-sm py-6 text-center" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                      Отсутствуют транзакции, подходящие под установленные фильтры
                    </p>
                  ) : (
                    <EmptyState />
                  )
                ) : (
                  <div className="space-y-3">
                    {mergedRows.map((row, idx) => {
                      if (row.type === "date_header") {
                        if (!checkpointsVisible) {
                          let hasTransactionOnDate = false;
                          for (let i = idx + 1; i < mergedRows.length; i++) {
                            const r = mergedRows[i];
                            if (r.type === "date_header") break;
                            if (r.type === "transaction" || r.type === "split_group") {
                              hasTransactionOnDate = true;
                              break;
                            }
                          }
                          if (!hasTransactionOnDate) return null;
                        }
                        return (
                          <div
                            key={`date-${row.dateKey}`}
                            className="text-2xl font-medium pt-1 pb-0.5 first:pt-0"
                            style={{ color: ACTIVE_TEXT_DARK }}
                          >
                            {formatDateSectionHeader(row.dateKey)}
                          </div>
                        );
                      }
                      if (row.type === "checkpoint_line") {
                        if (!checkpointsVisible) return null;
                        const hasMismatch = row.checkpoints.some((c) => c.status === "MISMATCH");
                        const lineColor = hasMismatch ? RED : GREEN;
                        return (
                          <div
                            key={`cp-${row.dateKey}-${row.timeKey}-${idx}`}
                            className="rounded-lg overflow-hidden"
                          >
                            <div className="px-3 py-2 space-y-1.5">
                              {row.checkpoints.map((cp) => {
                                const item = itemsById.get(cp.item_id);
                                const currencyCode = item?.currency_code ?? "RUB";
                                const dateTimeLabel = formatInstantDateTimeLabel(cp.checkpoint_at, displayTimezone);
                                const cpOk = cp.status === "OK";
                                return (
                                  <div key={cp.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                                    <span className="flex items-center gap-2 tabular-nums shrink-0" style={{ color: ACTIVE_TEXT_DARK }}>
                                      {cpOk ? <MapPinCheck className="h-6 w-6 shrink-0" style={{ color: GREEN }} aria-hidden /> : <MapPinX className="h-6 w-6 shrink-0" style={{ color: RED }} aria-hidden />}
                                      {dateTimeLabel}
                                    </span>
                                    {item ? (
                                      <div className="flex items-center gap-2 shrink-0">
                                        <div className="h-8 w-8 shrink-0 rounded overflow-hidden flex items-center justify-center">
                                          <AssetItemIcon
                                            item={item}
                                            counterparty={getCounterpartyForItemId(cp.item_id)}
                                            apiBase={API_BASE}
                                            size={20}
                                            className="h-5 w-5 rounded object-contain"
                                            fallbackIconColor={ACTIVE_TEXT_DARK}
                                            alt={cp.item_name}
                                          />
                                        </div>
                                        <span className="font-medium" style={{ color: ACTIVE_TEXT_DARK }}>{cp.item_name}</span>
                                      </div>
                                    ) : (
                                      <span className="font-medium" style={{ color: ACTIVE_TEXT_DARK }}>{cp.item_name}</span>
                                    )}
                                    <span className="tabular-nums flex items-center gap-1.5">
                                      <span style={{ color: PLACEHOLDER_COLOR_DARK }}>Расчётное сальдо:</span>
                                      <span style={{ color: ACTIVE_TEXT_DARK }}>{formatAmount(cp.computed_balance_cents)}</span>
                                      <CurrencyChip code={currencyCode} />
                                    </span>
                                    <span className="tabular-nums flex items-center gap-1.5">
                                      <span style={{ color: PLACEHOLDER_COLOR_DARK }}>Должно быть:</span>
                                      <span style={{ color: ACTIVE_TEXT_DARK }}>{formatAmount(cp.stated_balance_cents)}</span>
                                      <CurrencyChip code={currencyCode} />
                                    </span>
                                    <span
                                      className="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium shrink-0"
                                      style={{
                                        backgroundColor: "rgba(148, 163, 184, 0.2)",
                                        color: PLACEHOLDER_COLOR_DARK,
                                      }}
                                    >
                                      {checkpointSourceLabel(cp.source)}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                            <div
                              className="h-1 w-full"
                              style={{ backgroundColor: lineColor, opacity: 0.9 }}
                              aria-hidden
                            />
                          </div>
                        );
                      }
                      if (row.type === "split_group") {
                        const { parent, children } = row;
                        return (
                          <div
                            key={`split-${parent.id}-${parent.isDeleted ? "deleted" : "active"}`}
                            className="rounded-[9px] overflow-hidden w-[900px] @[1400px]:w-full"
                            style={{
                              boxSizing: "border-box",
                              backgroundColor: BACKGROUND_DT,
                              borderLeftWidth: 7,
                              borderLeftStyle: "solid",
                              borderLeftColor: splitGroupContainerLeftBorderColor(parent),
                            }}
                          >
                            {renderDesktopTransactionCardRow(parent, { splitGroupParent: true })}
                            {children.map((child) => (
                              <Fragment key={`${child.id}-${child.isDeleted ? "deleted" : "active"}`}>
                                {renderDesktopTransactionCardRow(child, { splitGroupChild: true })}
                              </Fragment>
                            ))}
                          </div>
                        );
                      }
                      const tx = row.tx;
                      return (
                        <Fragment key={`${tx.id}-${tx.isDeleted ? "deleted" : "active"}`}>
                          {renderDesktopTransactionCardRow(tx)}
                        </Fragment>
                      );
                    })}
                  </div>
                )}
                {showDesktopSkeleton && (
                  <div className="absolute inset-0 z-10 pointer-events-none">
                    <div className="space-y-3">
                      {[1, 2, 3].map((sectionIdx) => (
                        <div key={sectionIdx} className="space-y-3">
                          <Skeleton className="h-8 w-32 rounded-[9px]" aria-hidden />
                          {[1, 2, 3, 4, 5].map((rowIdx) => (
                            <Skeleton
                              key={rowIdx}
                              className="h-20 w-[900px] @[1400px]:w-full rounded-lg"
                            />
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : isInitialLoading && !isDesktop ? (
              <div className="flex flex-col gap-8">
                {[1, 2, 3].map((sectionIdx) => (
                  <div key={sectionIdx} className="flex flex-col gap-3">
                    <Skeleton className="h-[23px] w-40 rounded-[4px]" />
                    <div className="flex flex-col gap-3">
                      {[1, 2].map((cardIdx) => (
                        <TransactionMobileCardSkeleton key={cardIdx} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : mergedRows.length === 0 && !loading ? (
              hasAnyFilter ? (
                <p className="text-sm py-6 text-center" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                  Отсутствуют транзакции, подходящие под установленные фильтры
                </p>
              ) : (
                <EmptyState />
              )
            ) : !isDesktop ? (
              <div className="flex flex-col gap-8">
                {mobileDaySections.map(({ dateKey, items }) => {
                  const hasTx = items.some(
                    (r) => r.type === "transaction" || r.type === "split_group"
                  );
                  const hasCp = items.some((r) => r.type === "checkpoint_line");
                  if (!checkpointsVisible && !hasTx) return null;
                  if (checkpointsVisible && !hasTx && !hasCp) return null;
                  if (items.length === 0) return null;
                  return (
                    <section key={dateKey} className="flex flex-col gap-3">
                      <h2 className="sticky top-[4.25rem] z-20 -mx-4 bg-black px-4 py-2 text-[22px] font-semibold leading-[23px] tracking-[-0.3px] text-white/95">
                        {formatDateSectionHeader(dateKey)}
                      </h2>
                      <div className="flex flex-col gap-3">
                          {items.flatMap((row, itemIdx) => {
                            if (row.type === "checkpoint_line") {
                              if (!checkpointsVisible) return [];
                              const hasMismatch = row.checkpoints.some((c) => c.status === "MISMATCH");
                              const lineColor = hasMismatch ? RED : GREEN;
                              return [
                                <div
                                  key={`cp-${dateKey}-${row.timeKey}-${itemIdx}`}
                                  className="overflow-hidden rounded-[10px]"
                                >
                                    <div className="space-y-1.5 px-6 py-[18px]">
                                        {row.checkpoints.map((cp) => {
                                          const item = itemsById.get(cp.item_id);
                                          const currencyCode = item?.currency_code ?? "RUB";
                                          const dateTimeLabel = formatInstantDateTimeLabel(cp.checkpoint_at, displayTimezone);
                                          const cpOk = cp.status === "OK";
                                          return (
                                            <div key={cp.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                                              <span className="flex items-center gap-2 tabular-nums shrink-0" style={{ color: ACTIVE_TEXT_DARK }}>
                                                {cpOk ? <MapPinCheck className="h-5 w-5 shrink-0" style={{ color: GREEN }} aria-hidden /> : <MapPinX className="h-5 w-5 shrink-0" style={{ color: RED }} aria-hidden />}
                                                {dateTimeLabel}
                                              </span>
                                              {item ? (
                                                <div className="flex items-center gap-2 shrink-0 min-w-0">
                                                  <div className="h-7 w-7 shrink-0 rounded overflow-hidden flex items-center justify-center">
                                                    <AssetItemIcon
                                                      item={item}
                                                      counterparty={getCounterpartyForItemId(cp.item_id)}
                                                      apiBase={API_BASE}
                                                      size={18}
                                                      className="h-4 w-4 rounded object-contain"
                                                      fallbackIconColor={ACTIVE_TEXT_DARK}
                                                      alt={cp.item_name}
                                                    />
                                                  </div>
                                                  <span className="font-medium truncate" style={{ color: ACTIVE_TEXT_DARK }}>{cp.item_name}</span>
                                                </div>
                                              ) : (
                                                <span className="font-medium" style={{ color: ACTIVE_TEXT_DARK }}>{cp.item_name}</span>
                                              )}
                                              <span className="tabular-nums flex items-center gap-1.5 flex-wrap">
                                                <span style={{ color: PLACEHOLDER_COLOR_DARK }}>Расчётное сальдо:</span>
                                                <span style={{ color: ACTIVE_TEXT_DARK }}>{formatAmount(cp.computed_balance_cents)}</span>
                                                <CurrencyChip code={currencyCode} />
                                              </span>
                                              <span className="tabular-nums flex items-center gap-1.5 flex-wrap">
                                                <span style={{ color: PLACEHOLDER_COLOR_DARK }}>Должно быть:</span>
                                                <span style={{ color: ACTIVE_TEXT_DARK }}>{formatAmount(cp.stated_balance_cents)}</span>
                                                <CurrencyChip code={currencyCode} />
                                              </span>
                                            </div>
                                          );
                                        })}
                                      </div>
                                      <div
                                        className="h-1 w-full"
                                        style={{ backgroundColor: lineColor, opacity: 0.9 }}
                                        aria-hidden
                                      />
                                </div>,
                              ];
                            }
                            if (row.type === "split_group") {
                              const { parent, children } = row;
                              return [
                                <TransactionMobileSplitGroup
                                  key={`${parent.id}-split-${parent.isDeleted ? "deleted" : "active"}`}
                                  parent={parent}
                                  childrenTxs={children}
                                  counterpartyFor={(tx) =>
                                    tx.counterparty_id ? counterpartiesById.get(tx.counterparty_id) ?? null : null
                                  }
                                  itemName={itemName}
                                  categoryLookup={categoryLookup}
                                  getCategoryLines={getCategoryLines}
                                  itemsById={itemsById}
                                  getItemCounterparty={getItemCounterparty}
                                  apiBase={API_BASE}
                                  getRubEquivalentCents={getRubEquivalentCents}
                                  onConfirm={handleConfirmStatus}
                                  confirmingTxId={confirmingTxId}
                                  dateContext="list"
                                  {...mobileCardActionProps}
                                />,
                              ];
                            }
                            const tx = row.tx;
                            return [
                              <TransactionMobileCard
                                key={`${tx.id}-${tx.isDeleted ? "deleted" : "active"}`}
                                tx={tx}
                                counterparty={tx.counterparty_id ? counterpartiesById.get(tx.counterparty_id) ?? null : null}
                                itemName={itemName}
                                categoryLookup={categoryLookup}
                                getCategoryLines={getCategoryLines}
                                itemsById={itemsById}
                                getItemCounterparty={getItemCounterparty}
                                apiBase={API_BASE}
                                getRubEquivalentCents={getRubEquivalentCents}
                                onConfirm={handleConfirmStatus}
                                isConfirming={confirmingTxId === tx.id}
                                {...mobileCardActionProps}
                              />,
                            ];
                          })}
                      </div>
                    </section>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-3">
                {mergedRows.map((row, idx) => {
                  if (row.type === "date_header") {
                    if (!checkpointsVisible) {
                      let hasTransactionOnDate = false;
                      for (let i = idx + 1; i < mergedRows.length; i++) {
                        const r = mergedRows[i];
                        if (r.type === "date_header") break;
                        if (r.type === "transaction" || r.type === "split_group") {
                          hasTransactionOnDate = true;
                          break;
                        }
                      }
                      if (!hasTransactionOnDate) return null;
                    }
                    return (
                      <div
                        key={`date-${row.dateKey}`}
                        className="text-2xl font-medium pt-1 pb-0.5 first:pt-0"
                        style={{ color: ACTIVE_TEXT_DARK }}
                      >
                        {formatDateSectionHeader(row.dateKey)}
                      </div>
                    );
                  }
                  if (row.type === "checkpoint_line") {
                    if (!checkpointsVisible) return null;
                    const hasMismatch = row.checkpoints.some((c) => c.status === "MISMATCH");
                    const lineColor = hasMismatch ? RED : GREEN;
                    return (
                      <div
                        key={`cp-${row.dateKey}-${row.timeKey}-${idx}`}
                        className="rounded-lg overflow-hidden"
                      >
                        <div className="px-3 py-2 space-y-1.5">
                          {row.checkpoints.map((cp) => {
                            const item = itemsById.get(cp.item_id);
                            const currencyCode = item?.currency_code ?? "RUB";
                            const dateTimeLabel = formatInstantDateTimeLabel(cp.checkpoint_at, displayTimezone);
                            const cpOk = cp.status === "OK";
                            return (
                              <div key={cp.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                                <span className="flex items-center gap-2 tabular-nums shrink-0" style={{ color: ACTIVE_TEXT_DARK }}>
                                  {cpOk ? <MapPinCheck className="h-6 w-6 shrink-0" style={{ color: GREEN }} aria-hidden /> : <MapPinX className="h-6 w-6 shrink-0" style={{ color: RED }} aria-hidden />}
                                  {dateTimeLabel}
                                </span>
                                {item ? (
                                  <div className="flex items-center gap-2 shrink-0">
                                    <div className="h-8 w-8 shrink-0 rounded overflow-hidden flex items-center justify-center">
                                      <AssetItemIcon
                                        item={item}
                                        counterparty={getCounterpartyForItemId(cp.item_id)}
                                        apiBase={API_BASE}
                                        size={20}
                                        className="h-5 w-5 rounded object-contain"
                                        fallbackIconColor={ACTIVE_TEXT_DARK}
                                        alt={cp.item_name}
                                      />
                                    </div>
                                    <span className="font-medium" style={{ color: ACTIVE_TEXT_DARK }}>{cp.item_name}</span>
                                  </div>
                                ) : (
                                  <span className="font-medium" style={{ color: ACTIVE_TEXT_DARK }}>{cp.item_name}</span>
                                )}
                                <span className="tabular-nums flex items-center gap-1.5">
                                  <span style={{ color: PLACEHOLDER_COLOR_DARK }}>Расчётное сальдо:</span>
                                  <span style={{ color: ACTIVE_TEXT_DARK }}>{formatAmount(cp.computed_balance_cents)}</span>
                                  <CurrencyChip code={currencyCode} />
                                </span>
                                <span className="tabular-nums flex items-center gap-1.5">
                                  <span style={{ color: PLACEHOLDER_COLOR_DARK }}>Должно быть:</span>
                                  <span style={{ color: ACTIVE_TEXT_DARK }}>{formatAmount(cp.stated_balance_cents)}</span>
                                  <CurrencyChip code={currencyCode} />
                                </span>
                                <span
                                  className="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium shrink-0"
                                  style={{
                                    backgroundColor: "rgba(148, 163, 184, 0.2)",
                                    color: PLACEHOLDER_COLOR_DARK,
                                  }}
                                >
                                  {checkpointSourceLabel(cp.source)}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                        <div
                          className="h-1 w-full"
                          style={{ backgroundColor: lineColor, opacity: 0.9 }}
                          aria-hidden
                        />
                      </div>
                    );
                  }
                  if (row.type === "split_group") {
                    const { parent, children } = row;
                    return (
                      <div
                        key={`split-${parent.id}-${parent.isDeleted ? "deleted" : "active"}`}
                        className="rounded-[9px] overflow-hidden w-[900px] @[1400px]:w-full"
                        style={{
                          boxSizing: "border-box",
                          backgroundColor: BACKGROUND_DT,
                          borderLeftWidth: 7,
                          borderLeftStyle: "solid",
                          borderLeftColor: splitGroupContainerLeftBorderColor(parent),
                        }}
                      >
                        {renderDesktopTransactionCardRow(parent, { splitGroupParent: true })}
                        {children.map((child) => (
                          <Fragment key={`${child.id}-${child.isDeleted ? "deleted" : "active"}`}>
                            {renderDesktopTransactionCardRow(child, { splitGroupChild: true })}
                          </Fragment>
                        ))}
                      </div>
                    );
                  }
                  const tx = row.tx;
                  return (
                    <Fragment key={`${tx.id}-${tx.isDeleted ? "deleted" : "active"}`}>
                      {renderDesktopTransactionCardRow(tx)}
                    </Fragment>
                  );
                })}
              </div>
            )}
            {hasMoreTxs && (!hasAnyFilter || !showAllFiltered) && (
              <>
                <div ref={loadMoreSentinelRef} className="h-1 w-full" aria-hidden />
                <div className="flex justify-center pt-2">
                  <IconButton
                    type="button"
                    aria-label={isLoadingMore ? "Загрузка..." : "Загрузить ещё"}
                    onClick={handleLoadMore}
                    disabled={isLoadingMore || loading}
                  >
                    <ChevronDown className="h-4 w-4" />
                  </IconButton>
                </div>
              </>
            )}
            </div>
          </div>
        </div>

      <CreateCategoryModal
        open={createCategoryOpen}
        onOpenChange={setCreateCategoryOpen}
        onSuccess={async (created) => {
          await loadCategories();
          try {
            applyCategorySelection(created.name, "", "");
          } catch {
            // ignore
          }
        }}
        categoryNodes={categoryNodes}
      />
      <CreateCounterpartyModal
        open={createCounterpartyOpen}
        onOpenChange={(next) => {
          setCreateCounterpartyOpen(next);
          if (!next) setCreateCounterpartyDraftName("");
        }}
        initialName={createCounterpartyDraftName || undefined}
        onSuccess={async (created) => {
          await loadCounterparties();
          if (createCounterpartyTarget === "debtPayFor") setDebtPayForCounterpartyId(created.id);
          else if (createCounterpartyTarget === "wherePaid") setWherePaidCounterpartyId(created.id);
          else setCounterpartyId(created.id);
        }}
      />
      <ConfirmModal
        open={isBulkEditConfirmOpen}
        onOpenChange={setIsBulkEditConfirmOpen}
        title="Применить изменения ко всем выбранным транзакциям?"
        description="Изменения из формы будут применены ко всем выбранным транзакциям. Подтвердите действие перед сохранением."
        confirmLabel="Подтвердить"
        variant="primary"
        loading={isBulkEditing}
        onConfirm={applyBulkEdit}
      />

      <ConfirmModal
        open={unsplitConfirmTxId != null}
        onOpenChange={(open) => {
          if (!open) setUnsplitConfirmTxId(null);
        }}
        title="Отменить разделение?"
        description="Части будут удалены, транзакция снова будет учитываться одной суммой."
        confirmLabel="Отменить разделение"
        variant="primary"
        loading={unsplitLoading}
        onConfirm={async () => {
          if (unsplitConfirmTxId == null) return;
          setUnsplitLoading(true);
          try {
            const updated = await unsplitTransaction(unsplitConfirmTxId);
            setUnsplitConfirmTxId(null);
            if (editingTx?.id === unsplitConfirmTxId) {
              setEditingTx(updated);
            }
            await loadAll();
          } catch (e: unknown) {
            setError(e && typeof e === "object" && "message" in e ? String((e as { message: string }).message) : "Не удалось отменить разделение.");
            setUnsplitConfirmTxId(null);
            throw e;
          } finally {
            setUnsplitLoading(false);
          }
        }}
      />

      <ConfirmModal
        open={deleteCount > 0}
        onOpenChange={(open) => {
          if (!open) setDeleteIds(null);
        }}
        title={isBulkDelete ? "Удалить выбранные транзакции?" : "Удалить транзакцию?"}
        description={deleteConfirmDescription}
        confirmLabel="Удалить"
        variant="destructive"
        loading={isDeleting}
        onConfirm={async () => {
          if (!deleteIds || deleteIds.length === 0) return;
          const idsToDelete = deleteIds;
          setIsDeleting(true);
          try {
            await Promise.all(idsToDelete.map((id) => deleteTransaction(id)));
            setSelectedTxIds((prev) => {
              if (prev.size === 0) return prev;
              const next = new Set(prev);
              idsToDelete.forEach((id) => next.delete(id));
              return next;
            });
            setDeleteIds(null);
            await loadAll();
          } catch (e: any) {
            setError(e?.message ?? "Не удалось удалить транзакции.");
            setDeleteIds(null);
            throw e;
          } finally {
            setIsDeleting(false);
          }
        }}
      />
    </main>
  );
}

export default function TransactionsPage() {
  return <TransactionsView view="actual" />;
}
