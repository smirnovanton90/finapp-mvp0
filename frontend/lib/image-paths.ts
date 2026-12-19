/**
 * Единые пути к статичным изображениям (public/images/).
 */

export const IMAGES_BASE = "/images";

/** Иконка приложения Финатик (бренд). */
export const APP_ICON_PATH = `${IMAGES_BASE}/brand/finatik-icon.png`;

/** 3D-иконка AI-ассистента (пустой / новый чат). Только портрет Финатика. */
export const AI_ASSISTANT_ICON_PATH = `${IMAGES_BASE}/brand/ai-assistant.png`;

/** Портрет Финатика в ленте чата, без лишних полей. */
export const AI_ASSISTANT_CHAT_PATH = `${IMAGES_BASE}/brand/ai-assistant-chat.png`;

/** Портрет служебного робота в чате. */
export const ROBOT_AVATAR_PATH = `${IMAGES_BASE}/brand/robot-assistant.png`;

export function chatPersonaAvatarPath(personaId: string | null | undefined): string {
  return personaId === "robot" ? ROBOT_AVATAR_PATH : AI_ASSISTANT_CHAT_PATH;
}

/** Анимированное моргание AI-ассистента (webp, редкий цикл). */
export const AI_ASSISTANT_BLINK_PATH = `${IMAGES_BASE}/brand/ai-assistant-blink.webp`;

/** Кадр с закрытыми глазами — для моргания по клику. */
export const AI_ASSISTANT_CLOSED_PATH = `${IMAGES_BASE}/brand/ai-assistant-closed.png`;

/** Иконки провайдеров AI-чата (те же, что в личном кабинете). */
export const AI_PROVIDER_DEEPSEEK_ICON_PATH = `${IMAGES_BASE}/ai-providers/deepseek-icon.svg`;
export const AI_PROVIDER_YANDEX_ICON_PATH = `${IMAGES_BASE}/ai-providers/yandex-icon.svg`;

export function aiProviderIconPath(
  provider: "deepseek" | "yandex"
): string {
  return provider === "yandex"
    ? AI_PROVIDER_YANDEX_ICON_PATH
    : AI_PROVIDER_DEEPSEEK_ICON_PATH;
}

/** PWA / манифест (прозрачный фон). */
export const APP_ICON_192_PATH = "/icons/icon-192.png";
export const APP_ICON_512_PATH = "/icons/icon-512.png";
/** Adaptive/maskable — с непрозрачным фоном под обрезку Android. */
export const APP_ICON_512_MASKABLE_PATH = "/icons/icon-512-maskable.png";

/** Код файла 3D-иконки: legacy `bank_card` → debit/credit по card_kind. */
export function resolveAssetIconCode(
  typeCode: string,
  cardKind?: string | null
): string {
  if (typeCode === "bank_card") {
    return (cardKind ?? "").toUpperCase() === "CREDIT"
      ? "bank_card_credit"
      : "bank_card_debit";
  }
  return typeCode;
}

export function assetIconPath(
  typeCode: string,
  format?: "png" | null,
  cardKind?: string | null
): string | null {
  if (!format || !typeCode) return null;
  const code = resolveAssetIconCode(typeCode, cardKind);
  return `${IMAGES_BASE}/assets/${code}.${format}`;
}

export function categoryIconPath(
  iconName: string,
  format?: "png" | null
): string | null {
  if (!format || !iconName) return null;
  // Windows forbid `/` in filenames; seed uses ASCII `/`, assets use fullwidth `／`.
  const fileName = iconName.replaceAll("/", "／");
  return `${IMAGES_BASE}/categories/${encodeURIComponent(fileName)}.${format}`;
}

export function transferIconPath(format?: "png" | null): string | null {
  if (!format) return null;
  return `${IMAGES_BASE}/assets/transfer-arrow.${format}`;
}

/** 3D-декор шапки раздела на странице активов: `public/images/asset-sections/<sectionId>.png`. */
export function assetSectionIconPath(sectionId: string): string {
  return `${IMAGES_BASE}/asset-sections/${sectionId}.png`;
}

export function counterpartyDefaultIconPath(
  entityType: "PERSON" | "LEGAL"
): string {
  const name = entityType === "PERSON" ? "person" : "legal";
  return `${IMAGES_BASE}/counterparties/${name}.png`;
}

/** Иконка, когда контрагент в транзакции не указан. */
export function counterpartyNoneIconPath(): string {
  return `${IMAGES_BASE}/counterparties/none.png`;
}

/** 3D-иконка поиска (лупа). */
export function searchIconPath(): string {
  return `${IMAGES_BASE}/ui/search.png`;
}

/** 3D-иконка фильтра (воронка). */
export function filterIconPath(): string {
  return `${IMAGES_BASE}/ui/filter.png`;
}

/** 3D-иконка календаря. */
export function calendarIconPath(): string {
  return `${IMAGES_BASE}/ui/calendar.png`;
}

/** 3D-иконка сравнения срезов планов. */
export function compareIconPath(): string {
  return `${IMAGES_BASE}/ui/compare.png`;
}

/** 3D-иконка комментария. */
export function commentIconPath(): string {
  return `${IMAGES_BASE}/ui/comment.png`;
}

/** 3D-иконка раздела контрольных точек (заголовок). */
export function checkpointsSectionIconPath(): string {
  return `${IMAGES_BASE}/ui/checkpoint.png`;
}

/** 3D-иконка контрольной точки (совпала / не совпала). */
export function checkpointIconPath(status: "OK" | "MISMATCH"): string {
  return status === "OK"
    ? `${IMAGES_BASE}/ui/checkpoint-ok.png`
    : `${IMAGES_BASE}/ui/checkpoint-mismatch.png`;
}

/** 3D-иконка калькулятора (расчётное сальдо). */
export function calculatorIconPath(): string {
  return `${IMAGES_BASE}/ui/calculator.png`;
}

/** 3D-иконка раздела/фильтра контрагентов. */
export function contactsIconPath(): string {
  return `${IMAGES_BASE}/navigation/contacts.png`;
}

/** 3D-иконка раздела/фильтра активов. */
export function assetsNavIconPath(): string {
  return `${IMAGES_BASE}/navigation/assets.png`;
}

/** 3D-иконка раздела транзакций (как в нижней панели). */
export function transactionsNavIconPath(): string {
  return `${IMAGES_BASE}/navigation/transactions.png`;
}

/** 3D-иконка раздела/фильтра категорий. */
export function categoriesNavIconPath(): string {
  return `${IMAGES_BASE}/navigation/categories.png`;
}

/** 3D-иконка целей. */
export function goalsIconPath(): string {
  return `${IMAGES_BASE}/dashboard-widgets/goals.png`;
}

/** 3D-иконка редактирования. */
export function editIconPath(): string {
  return `${IMAGES_BASE}/ui/edit.png`;
}

/** 3D-иконка разделения транзакции. */
export function splitIconPath(): string {
  return `${IMAGES_BASE}/ui/split.png`;
}

/** 3D-иконка копирования / «на основе». */
export function copyIconPath(): string {
  return `${IMAGES_BASE}/ui/copy.png`;
}

/** 3D-иконка удаления. */
export function deleteIconPath(): string {
  return `${IMAGES_BASE}/ui/delete.png`;
}

/** 3D-иконка закрытия актива. */
export function closeIconPath(): string {
  return `${IMAGES_BASE}/ui/close.png`;
}

/** 3D-иконка «плюс» (как на виджетах дашборда). */
export function addIconPath(): string {
  return `${IMAGES_BASE}/navigation/add.png`;
}

/** 3D-иконка обновления / refresh. */
export function refreshIconPath(): string {
  return `${IMAGES_BASE}/navigation/refresh.png`;
}

/** 3D-иконка меню разделов (сетка). */
export function menuIconPath(): string {
  return `${IMAGES_BASE}/navigation/menu.png`;
}

/** 3D-иконка типа транзакции: фактическая / плановая. */
export function transactionTypeIconPath(type: "ACTUAL" | "PLANNED"): string {
  return type === "ACTUAL"
    ? `${IMAGES_BASE}/transaction-type/actual.png`
    : `${IMAGES_BASE}/transaction-type/planned.png`;
}

/** 3D-иконка «Пропустить» плановую: доход / расход (перевод — как расход). */
export function skippedPlannedIconPath(
  direction: "INCOME" | "EXPENSE" | "TRANSFER"
): string {
  return direction === "INCOME"
    ? `${IMAGES_BASE}/transaction-status/skipped-income.png`
    : `${IMAGES_BASE}/transaction-status/skipped-expense.png`;
}

/** 3D-иконка вида операции в мобильном визарде транзакции. */
export type TransactionKindIcon =
  | "income"
  | "expense"
  | "transfer"
  | "loan"
  | "debts";

export function transactionKindIconPath(kind: TransactionKindIcon): string {
  return `${IMAGES_BASE}/transaction-kind/${kind}.png`;
}

/**
 * Статичная иконка контрагента по бывшему ИНН (legacy filenames).
 * counterparty-<INN>.png. Возвращает null, если нет ИНН.
 */
export function counterpartyStaticIconPath(
  inn: string | null | undefined
): string | null {
  const hasInn = Boolean(inn?.trim());
  if (hasInn) return `${IMAGES_BASE}/counterparties/counterparty-${inn}.png`;
  return null;
}

/** Статичная иконка по id: counterparty-<id>.png */
export function counterpartyStaticIconPathById(
  id: number | null | undefined
): string | null {
  if (id == null || !Number.isFinite(id)) return null;
  return `${IMAGES_BASE}/counterparties/counterparty-${id}.png`;
}

/** Ключи банков в модалке импорта → ИНН (те же файлы, что и иконки контрагентов). */
export const IMPORT_BANK_INN: Record<"tbank" | "sber" | "alfa" | "ozon", string> = {
  tbank: "7710140679",
  sber: "7707083893",
  alfa: "7728168971",
  ozon: "9703077050",
};

/**
 * Путь к иконке банка для модалки импорта (тот же каталог и именование, что у контрагентов).
 */
export function importBankIconPath(
  bankKey: "tbank" | "sber" | "alfa" | "ozon"
): string {
  const inn = IMPORT_BANK_INN[bankKey];
  return counterpartyStaticIconPath(inn) ?? counterpartyDefaultIconPath("LEGAL");
}
