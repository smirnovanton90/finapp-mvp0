/**
 * URL статичных иконок для фонового прогрева Cache Storage (через SW).
 * Тяжёлые brand/AI и огромные PNG не включаем в первую очередь —
 * они подтянутся cache-first при первом показе.
 */

import { CATEGORY_IMAGE_NAMES } from "@/lib/category-icons";
import {
  AI_ASSISTANT_BLINK_PATH,
  AI_ASSISTANT_CLOSED_PATH,
  AI_ASSISTANT_ICON_PATH,
  APP_ICON_PATH,
  assetIconPath,
  assetSectionIconPath,
  categoryIconPath,
  counterpartyDefaultIconPath,
  counterpartyNoneIconPath,
  transactionKindIconPath,
  transactionTypeIconPath,
} from "@/lib/image-paths";

const ASSET_TYPE_CODES = [
  "air_transport",
  "alimony_debt",
  "art",
  "bank_account",
  "bank_card_credit",
  "bank_card_debit",
  "boat",
  "bonds",
  "bpif",
  "brokerage",
  "business_liability",
  "business_share",
  "car",
  "car_loan",
  "cash",
  "collectibles",
  "commercial_real_estate",
  "consumer_loan",
  "counterparty_settlements",
  "court_debt",
  "court_fine_debt",
  "credit_card_debt",
  "crypto",
  "deposit",
  "education_loan",
  "electronics",
  "enforcement_debt",
  "etf",
  "e_wallet",
  "fns_debt",
  "garage",
  "iis",
  "installment",
  "investment_life_insurance",
  "jewelry",
  "land_plot",
  "land_tax_debt",
  "loan_to_third_party",
  "microloan",
  "mortgage",
  "motorcycle",
  "npf",
  "other_asset",
  "other_liability",
  "other_valuables",
  "personal_income_tax_debt",
  "pif",
  "precious_metals",
  "private_loan",
  "property_tax_debt",
  "real_estate",
  "real_estate_share",
  "savings_account",
  "securities",
  "sole_proprietor",
  "special_vehicle",
  "tax_debt",
  "telecom_debt",
  "third_party_payables",
  "third_party_receivables",
  "townhouse",
  "traffic_fines_debt",
  "trailer",
  "transport_tax_debt",
  "utilities_debt",
] as const;

const ASSET_SECTION_IDS = [
  "cash_assets",
  "credit_liabilities",
  "investment_assets",
  "legal_liabilities",
  "other_assets",
  "other_liabilities",
  "pension_assets",
  "real_estate",
  "tax_liabilities",
  "third_party_assets",
  "third_party_loans",
  "transport",
  "utility_liabilities",
  "valuables",
] as const;

const NAV_AND_UI = [
  "/images/navigation/add.png",
  "/images/navigation/assets.png",
  "/images/navigation/assistant.png",
  "/images/navigation/assistant-blink.webp",
  "/images/navigation/categories.png",
  "/images/navigation/contacts.png",
  "/images/navigation/dashboard.png",
  "/images/navigation/expand.png",
  "/images/navigation/filter.png",
  "/images/navigation/logout.png",
  "/images/navigation/menu.png",
  "/images/navigation/refresh.png",
  "/images/navigation/settings.png",
  "/images/navigation/transactions.png",
  "/images/ui/calculator.png",
  "/images/ui/calendar.png",
  "/images/ui/checkpoint-mismatch.png",
  "/images/ui/checkpoint-ok.png",
  "/images/ui/checkpoint.png",
  "/images/ui/close.png",
  "/images/ui/comment.png",
  "/images/ui/copy.png",
  "/images/ui/delete.png",
  "/images/ui/edit.png",
  "/images/ui/filter.png",
  "/images/ui/search.png",
  "/images/ui/split.png",
  "/images/dashboard-widgets/cashflow.png",
  "/images/dashboard-widgets/goals.png",
  "/images/dashboard-widgets/net-worth.png",
  "/images/toasts/error.png",
  "/images/toasts/success.png",
  "/images/toasts/warning.png",
  "/images/toasts/info.png",
];

function unique(urls: Array<string | null | undefined>): string[] {
  return [...new Set(urls.filter((u): u is string => Boolean(u)))];
}

/** Приоритет 1: то, что видно почти сразу (навбар, UI, типы). */
export function getPriorityWarmupUrls(): string[] {
  return unique([
    APP_ICON_PATH,
    AI_ASSISTANT_ICON_PATH,
    AI_ASSISTANT_BLINK_PATH,
    AI_ASSISTANT_CLOSED_PATH,
    ...NAV_AND_UI,
    transactionTypeIconPath("ACTUAL"),
    transactionTypeIconPath("PLANNED"),
    transactionKindIconPath("income"),
    transactionKindIconPath("expense"),
    transactionKindIconPath("transfer"),
    transactionKindIconPath("loan"),
    transactionKindIconPath("debts"),
    counterpartyDefaultIconPath("PERSON"),
    counterpartyDefaultIconPath("LEGAL"),
    counterpartyNoneIconPath(),
    "/images/assets/transfer-arrow.png",
  ]);
}

/** Приоритет 2: иконки видов активов и секций. */
export function getAssetWarmupUrls(): string[] {
  return unique([
    ...ASSET_TYPE_CODES.map((code) => assetIconPath(code, "png")),
    ...ASSET_SECTION_IDS.map((id) => assetSectionIconPath(id)),
  ]);
}

/** Приоритет 3: категории (больше всего файлов). */
export function getCategoryWarmupUrls(): string[] {
  return unique(
    [...CATEGORY_IMAGE_NAMES].map((name) => categoryIconPath(name, "png"))
  );
}
