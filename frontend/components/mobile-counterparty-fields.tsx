"use client";

import { useRef } from "react";
import { Camera, ImageIcon, Upload } from "lucide-react";
import { CounterpartyMobileCard } from "@/components/counterparty-mobile-card";
import { MobileFieldChoiceButton } from "@/components/mobile-field-flow-shell";
import { MobileSearchField } from "@/components/mobile-search-field";
import { ChipsInput } from "@/components/ui/chips-input";
import { Button } from "@/components/ui/button";
import type { CounterpartyImageField } from "@/hooks/use-counterparty-image-field";
import type { CounterpartyOut, CounterpartyType } from "@/lib/api";
import {
  COUNTERPARTY_ALLOWED_IMAGE_TYPES,
  COUNTERPARTY_MAX_SYNONYM_LENGTH,
  COUNTERPARTY_MAX_SYNONYMS,
  COUNTERPARTY_SYNONYMS_HINT,
} from "@/lib/counterparty-form";
import { PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { assetIconPath, counterpartyDefaultIconPath } from "@/lib/image-paths";
import {
  MOBILE_SHEET_BUTTON_CLASS,
  MOBILE_SHEET_GLASS_BUTTON_STYLE,
} from "@/lib/mobile-sheet-button-styles";

export type CounterpartyFieldId = "image" | "name" | "bank" | "synonyms";

export type CounterpartyWizardStepId =
  | "entityType"
  | "image"
  | "name"
  | "lastName"
  | "firstName"
  | "bank"
  | "synonyms"
  | "extras"
  | "confirm";

export const COUNTERPARTY_FIELD_META: Record<
  CounterpartyFieldId,
  { title: string; description: string; editLabel: string }
> = {
  image: {
    title: "Картинка",
    description: "Логотип организации или фото частного лица.",
    editLabel: "Картинка",
  },
  name: {
    title: "Как назвать?",
    description: "Основное имя контрагента в учёте.",
    editLabel: "Название",
  },
  bank: {
    title: "Это банк?",
    description: "Отметьте, если контрагент — банк.",
    editLabel: "Банк",
  },
  synonyms: {
    title: "Синонимы",
    description: COUNTERPARTY_SYNONYMS_HINT,
    editLabel: "Синонимы",
  },
};

export const COUNTERPARTY_WIZARD_META: Record<
  CounterpartyWizardStepId,
  { title: string; description: string; editLabel: string }
> = {
  entityType: {
    title: "Тип контрагента",
    description: "",
    editLabel: "Тип",
  },
  image: {
    title: "Добавьте картинку",
    description: "Можно пропустить и загрузить позже.",
    editLabel: "Картинка",
  },
  name: {
    title: "Как называется?",
    description: "",
    editLabel: "Название",
  },
  lastName: {
    title: "Фамилия",
    description: "Фамилия частного лица.",
    editLabel: "Фамилия",
  },
  firstName: {
    title: "Имя",
    description: "Имя частного лица.",
    editLabel: "Имя",
  },
  bank: {
    title: "Это банк?",
    description: "Нужно для счетов и импорта выписок.",
    editLabel: "Банк",
  },
  synonyms: {
    title: "Синонимы",
    description: COUNTERPARTY_SYNONYMS_HINT,
    editLabel: "Синонимы",
  },
  extras: {
    title: "Что ещё добавить?",
    description: "Необязательно — можно перейти дальше.",
    editLabel: "Дополнительно",
  },
  confirm: {
    title: "Проверьте контрагента",
    description: "Так он появится в списке.",
    editLabel: "Подтверждение",
  },
};

export function CounterpartyImageFieldControl({
  image,
  kindLabel,
  disabled,
  onFindLogo,
  findLogoBusy,
}: {
  image: CounterpartyImageField;
  kindLabel: string;
  disabled?: boolean;
  onFindLogo?: () => void;
  findLogoBusy?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const uploadLabel = kindLabel === "логотип" ? "Логотип" : "Фото";
  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        className="relative mx-auto flex h-36 w-36 items-center justify-center overflow-hidden rounded-[16px] bg-[rgba(93,95,215,0.22)] active:scale-[0.98] disabled:opacity-40"
        aria-label={`Выбрать ${kindLabel}`}
      >
        {image.preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- blob / API preview
          <img src={image.preview} alt="" className="h-full w-full object-cover" />
        ) : (
          <Camera className="size-12" style={{ color: PLACEHOLDER_COLOR_DARK }} />
        )}
        <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1.5 bg-black/45 py-2 text-xs font-medium text-white">
          <Upload className="size-3.5" />
          {uploadLabel}
        </span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={COUNTERPARTY_ALLOWED_IMAGE_TYPES.join(",")}
        className="hidden"
        disabled={disabled}
        onChange={(e) => {
          void image.select(e.target.files?.[0] ?? null);
          e.target.value = "";
        }}
      />
      {image.error ? (
        <p className="text-center text-xs" style={{ color: "#FB4C4F" }}>
          {image.error}
        </p>
      ) : null}
      {onFindLogo ? (
        <Button
          type="button"
          variant="glass"
          className={MOBILE_SHEET_BUTTON_CLASS}
          style={MOBILE_SHEET_GLASS_BUTTON_STYLE}
          disabled={disabled || findLogoBusy}
          onClick={onFindLogo}
        >
          <ImageIcon className="size-4" />
          {findLogoBusy ? "Ищем…" : "Найти картинку"}
        </Button>
      ) : null}
    </div>
  );
}

export function CounterpartyNameFields({
  isLegal,
  name,
  firstName,
  lastName,
  onNameChange,
  onFirstNameChange,
  onLastNameChange,
  disabled,
}: {
  isLegal: boolean;
  name: string;
  firstName: string;
  lastName: string;
  onNameChange: (value: string) => void;
  onFirstNameChange: (value: string) => void;
  onLastNameChange: (value: string) => void;
  disabled?: boolean;
}) {
  if (isLegal) {
    return (
      <MobileSearchField
        value={name}
        onChange={onNameChange}
        autoFocus={false}
        showSearchIcon={false}
        leading={
          // eslint-disable-next-line @next/next/no-img-element -- static icon
          <img
            src={counterpartyDefaultIconPath("LEGAL")}
            alt=""
            width={20}
            height={20}
            className="size-5 object-contain"
          />
        }
        placeholder="Например, Пятерочка"
        aria-label="Название"
        clearAriaLabel="Очистить название"
        disabled={disabled}
      />
    );
  }

  return (
    <div className="grid gap-4">
      <MobileSearchField
        value={lastName}
        onChange={onLastNameChange}
        autoFocus={false}
        showSearchIcon={false}
        placeholder="Фамилия"
        aria-label="Фамилия"
        clearAriaLabel="Очистить фамилию"
        disabled={disabled}
      />
      <MobileSearchField
        value={firstName}
        onChange={onFirstNameChange}
        autoFocus={false}
        showSearchIcon={false}
        placeholder="Имя"
        aria-label="Имя"
        clearAriaLabel="Очистить имя"
        disabled={disabled}
      />
    </div>
  );
}

/** Отдельное поле фамилии — для экрана с заголовком FieldBlock. */
export function CounterpartyLastNameField({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <MobileSearchField
      value={value}
      onChange={onChange}
      autoFocus={false}
      showSearchIcon={false}
      placeholder="Фамилия"
      aria-label="Фамилия"
      clearAriaLabel="Очистить фамилию"
      disabled={disabled}
    />
  );
}

/** Отдельное поле имени — для экрана с заголовком FieldBlock. */
export function CounterpartyFirstNameField({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <MobileSearchField
      value={value}
      onChange={onChange}
      autoFocus={false}
      showSearchIcon={false}
      placeholder="Имя"
      aria-label="Имя"
      clearAriaLabel="Очистить имя"
      disabled={disabled}
    />
  );
}

export function CounterpartyBankField({
  value,
  onChange,
  disabled,
}: {
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <MobileFieldChoiceButton
      selected={value}
      title="Это банк"
      description="Для счетов и импорта выписок"
      icon={
        // eslint-disable-next-line @next/next/no-img-element -- static icon
        <img
          src={assetIconPath("bank_account", "png") ?? ""}
          alt=""
          width={40}
          height={40}
          className="size-10 object-contain"
        />
      }
      onClick={() => {
        if (disabled) return;
        onChange(!value);
      }}
    />
  );
}

export function CounterpartySynonymsField({
  value,
  onChange,
  disabled,
  label = "Синонимы",
  labelHint = COUNTERPARTY_SYNONYMS_HINT,
  mobile = false,
}: {
  value: string[];
  onChange: (value: string[]) => void;
  disabled?: boolean;
  label?: string;
  labelHint?: string;
  /** Как у категорий: без FormField-обёртки в мобильном визарде. */
  mobile?: boolean;
}) {
  return (
    <ChipsInput
      variant={mobile ? "mobile" : undefined}
      label={mobile ? "" : label}
      labelHint={mobile ? undefined : labelHint}
      value={value}
      onChange={onChange}
      placeholder="Введите синоним и нажмите Enter"
      maxItems={COUNTERPARTY_MAX_SYNONYMS}
      maxLengthPerItem={COUNTERPARTY_MAX_SYNONYM_LENGTH}
      disabled={disabled}
    />
  );
}

/** Превью карточки на шаге подтверждения — как в списке контрагентов. */
export function CounterpartyConfirmPreview({
  entityType,
  name,
  firstName,
  lastName,
  isBank,
  synonyms,
  imagePreview,
}: {
  entityType: CounterpartyType;
  name: string;
  firstName: string;
  lastName: string;
  isBank: boolean;
  synonyms: string[];
  imagePreview: string | null;
}) {
  const isLegal = entityType === "LEGAL";
  const preview: CounterpartyOut = {
    id: -1,
    entity_type: entityType,
    name: isLegal ? name.trim() || "Организация" : "",
    first_name: isLegal ? null : firstName.trim() || null,
    last_name: isLegal ? null : lastName.trim() || null,
    is_bank: isLegal ? isBank : false,
    synonyms,
    logo_url: isLegal ? imagePreview : null,
    photo_url: isLegal ? null : imagePreview,
    owner_user_id: 1,
    created_at: new Date().toISOString(),
    deleted_at: null,
    source: "MANUAL",
  };

  return (
    <div className="pointer-events-none w-full">
      <CounterpartyMobileCard counterparty={preview} onNavigate={() => {}} />
    </div>
  );
}
