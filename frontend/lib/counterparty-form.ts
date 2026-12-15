import type {
  CounterpartyCreate,
  CounterpartyOut,
  CounterpartyType,
} from "@/lib/api";

export const COUNTERPARTY_MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const COUNTERPARTY_MAX_IMAGE_DIM = 1024;
export const COUNTERPARTY_ALLOWED_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
];
export const COUNTERPARTY_MAX_SYNONYMS = 50;
export const COUNTERPARTY_MAX_SYNONYM_LENGTH = 300;

export const COUNTERPARTY_ENTITY_TYPE_OPTIONS: {
  value: CounterpartyType;
  label: string;
}[] = [
  { value: "LEGAL", label: "Организация" },
  { value: "PERSON", label: "Частное лицо" },
];

export const COUNTERPARTY_SYNONYMS_HINT =
  "Добавьте синонимы — то, как контрагент может называться в документах банков и т.п. Например, можете добавить ИНН для организаций, или то, как указано ФИО человека при переводе ему.";

export type CounterpartyFormState = {
  entityType: CounterpartyType;
  name: string;
  firstName: string;
  lastName: string;
  isBank: boolean;
  synonyms: string[];
};

export function emptyCounterpartyFormState(): CounterpartyFormState {
  return {
    entityType: "LEGAL",
    name: "",
    firstName: "",
    lastName: "",
    isBank: false,
    synonyms: [],
  };
}

export function counterpartyToFormState(
  counterparty: CounterpartyOut
): CounterpartyFormState {
  return {
    entityType: counterparty.entity_type,
    name: counterparty.name ?? "",
    firstName: counterparty.first_name ?? "",
    lastName: counterparty.last_name ?? "",
    isBank: Boolean(counterparty.is_bank),
    synonyms: counterparty.synonyms ?? [],
  };
}

function formatSize(bytes: number) {
  return `${Math.round(bytes / (1024 * 1024))} МБ`;
}

export type CounterpartyImageValidation =
  | { ok: true; objectUrl: string }
  | { ok: false; error: string };

/** Проверка файла логотипа/фото: тип, размер, разрешение. При успехе возвращает blob-URL для превью. */
export function validateCounterpartyImageFile(
  file: File,
  kind: "logo" | "photo"
): Promise<CounterpartyImageValidation> {
  const noun = kind === "logo" ? "логотипа" : "фотографии";
  if (!COUNTERPARTY_ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return Promise.resolve({ ok: false, error: "Разрешены PNG, JPG или WEBP." });
  }
  if (file.size > COUNTERPARTY_MAX_IMAGE_BYTES) {
    return Promise.resolve({
      ok: false,
      error: `Размер ${noun} не больше ${formatSize(COUNTERPARTY_MAX_IMAGE_BYTES)}.`,
    });
  }
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      if (
        image.width > COUNTERPARTY_MAX_IMAGE_DIM ||
        image.height > COUNTERPARTY_MAX_IMAGE_DIM
      ) {
        URL.revokeObjectURL(objectUrl);
        resolve({
          ok: false,
          error: `Разрешение не больше ${COUNTERPARTY_MAX_IMAGE_DIM}px.`,
        });
        return;
      }
      resolve({ ok: true, objectUrl });
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ ok: false, error: "Не удалось прочитать изображение." });
    };
    image.src = objectUrl;
  });
}

export function normalizeCounterpartySynonyms(synonyms: string[]): string[] {
  return synonyms.map((s) => s.trim()).filter((s) => s.length > 0);
}

/** Возвращает текст ошибки или null, если форма корректна. */
export function validateCounterpartyForm(
  state: CounterpartyFormState
): string | null {
  if (state.entityType === "LEGAL") {
    if (!state.name.trim()) return "Укажите название контрагента.";
  } else if (!state.lastName.trim() || !state.firstName.trim()) {
    return "Укажите имя и фамилию.";
  }
  const synonyms = normalizeCounterpartySynonyms(state.synonyms);
  if (synonyms.length > COUNTERPARTY_MAX_SYNONYMS) {
    return `Не более ${COUNTERPARTY_MAX_SYNONYMS} синонимов.`;
  }
  if (synonyms.some((s) => s.length > COUNTERPARTY_MAX_SYNONYM_LENGTH)) {
    return `Каждый синоним не более ${COUNTERPARTY_MAX_SYNONYM_LENGTH} символов.`;
  }
  return null;
}

export function buildCounterpartyPayload(
  state: CounterpartyFormState
): CounterpartyCreate {
  const synonyms = normalizeCounterpartySynonyms(state.synonyms);
  const isLegal = state.entityType === "LEGAL";
  return {
    entity_type: state.entityType,
    name: isLegal ? state.name.trim() : undefined,
    first_name: isLegal ? null : state.firstName.trim(),
    last_name: isLegal ? null : state.lastName.trim(),
    is_bank: isLegal ? state.isBank : false,
    synonyms,
  };
}

/** Человекочитаемое сообщение об ошибке сохранения контрагента. */
export function describeCounterpartySaveError(
  error: unknown,
  fallback = "Не удалось сохранить контрагента. Проверьте данные и попробуйте снова."
): string {
  const msg =
    error && typeof error === "object" && "message" in error
      ? String((error as { message: unknown }).message)
      : "";
  if (
    msg === "Failed to fetch" ||
    msg === "NetworkError when attempting to fetch resource" ||
    msg === "Load failed"
  ) {
    return "Не удалось связаться с сервером. Убедитесь, что бэкенд запущен (например, uvicorn в папке backend).";
  }
  if (msg.includes("синоним") || msg.includes("уже используется")) {
    return "Один из синонимов уже используется другим контрагентом.";
  }
  return msg || fallback;
}
