"use client";

import { useRef } from "react";
import { Camera, Upload } from "lucide-react";
import { CategoryCard } from "@/components/category-card";
import { CategoryIconImage } from "@/components/category-icon-image";
import { DIRECTION_CHIP_ACTIVE_COLORS } from "@/components/mobile-filter-chips";
import { MobileFieldChoiceButton } from "@/components/mobile-field-flow-shell";
import { MobileSearchField } from "@/components/mobile-search-field";
import { MobileSearchSelectOverlay } from "@/components/mobile-search-select-overlay";
import { ChipsInput } from "@/components/ui/chips-input";
import { CATEGORY_3D_ICON_OPTIONS } from "@/lib/category-icons";
import {
  CATEGORY_SCOPE_LABELS,
  buildCategoryLookup,
  type CategoryLookup,
  type CategoryNode,
  type CategoryScope,
} from "@/lib/categories";
import { ACTIVE_TEXT_DARK, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { categoriesNavIconPath, categoryIconPath } from "@/lib/image-paths";

export { TappableField } from "@/components/mobile-tappable-field";

export type CategoryFieldId = "name" | "scope" | "icon" | "synonyms";

export type CategoryWizardStepId = CategoryFieldId | "confirm";

export const CATEGORY_FIELD_META: Record<
  CategoryFieldId,
  { title: string; description: string; editLabel: string }
> = {
  name: {
    title: "Как назвать категорию?",
    description: "Короткое имя, по которому вы её узнаете.",
    editLabel: "Название",
  },
  scope: {
    title: "Какой тип?",
    description: "Для доходов, расходов или обоих направлений.",
    editLabel: "Тип",
  },
  icon: {
    title: "Выберите иконку",
    description: "3D-иконка из набора или своё изображение.",
    editLabel: "Иконка",
  },
  synonyms: {
    title: "Добавьте синонимы",
    description: "Альтернативные названия для импорта из банков.",
    editLabel: "Синонимы",
  },
};

export const CATEGORY_CONFIRM_META = {
  title: "Проверьте категорию",
  description: "Так она появится в списке",
  editLabel: "Подтверждение",
};

const SCOPE_OPTIONS: {
  value: CategoryScope;
  description: string;
  accent: string;
}[] = [
  {
    value: "INCOME",
    description: "Только для доходов",
    accent: DIRECTION_CHIP_ACTIVE_COLORS.INCOME,
  },
  {
    value: "EXPENSE",
    description: "Только для расходов",
    accent: DIRECTION_CHIP_ACTIVE_COLORS.EXPENSE,
  },
  {
    value: "BOTH",
    description: "Можно использовать и для доходов, и для расходов",
    accent: DIRECTION_CHIP_ACTIVE_COLORS.TRANSFER,
  },
];

const ALLOWED_ICON_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_ICON_BYTES = 2 * 1024 * 1024;

type Icon3dOption = {
  value: string;
  label: string;
};

const NONE_3D_ICON_OPTION: Icon3dOption = {
  value: "",
  label: "Без иконки",
};

const ICON_3D_SELECT_OPTIONS: Icon3dOption[] = [
  NONE_3D_ICON_OPTION,
  ...CATEGORY_3D_ICON_OPTIONS,
];

function Category3dThumb({ name, size = 28 }: { name: string; size?: number }) {
  const src = categoryIconPath(name, "png");
  if (!src) {
    return (
      <span
        className="grid shrink-0 place-items-center text-sm"
        style={{ width: size, height: size, color: PLACEHOLDER_COLOR_DARK }}
      >
        —
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- static 3D asset
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      className="shrink-0 object-contain"
      style={{ width: size, height: size }}
      draggable={false}
    />
  );
}

export function CategoryNameField({
  value,
  onChange,
  onSubmit,
  autoFocus = true,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  autoFocus?: boolean;
}) {
  return (
    <MobileSearchField
      value={value}
      onChange={onChange}
      autoFocus={autoFocus}
      showSearchIcon={false}
      leading={
        <img
          src={categoriesNavIconPath()}
          alt=""
          width={20}
          height={20}
          className="size-5 object-contain"
        />
      }
      placeholder="Например, Продукты"
      aria-label="Название категории"
      clearAriaLabel="Очистить название"
      onKeyDown={(e) => {
        if (e.key === "Enter") onSubmit?.();
      }}
    />
  );
}

export function CategoryScopeField({
  value,
  onChange,
}: {
  value: CategoryScope | null;
  onChange: (value: CategoryScope) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      {SCOPE_OPTIONS.map((option) => (
        <MobileFieldChoiceButton
          key={option.value}
          selected={value === option.value}
          onClick={() => onChange(option.value)}
          title={CATEGORY_SCOPE_LABELS[option.value]}
          description={option.description}
          accent={option.accent}
        />
      ))}
    </div>
  );
}

export function CategoryIconField({
  iconName,
  onIconNameChange,
  photoPreview,
  photoError,
  onPhotoChange,
  categoryId,
  categoryLookup,
  apiBase,
}: {
  iconName: string;
  onIconNameChange: (value: string) => void;
  photoPreview: string | null;
  photoError: string | null;
  onPhotoChange: (file: File | null) => void;
  categoryId?: number | null;
  categoryLookup?: CategoryLookup | null;
  apiBase?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const selected =
    ICON_3D_SELECT_OPTIONS.find((option) => option.value === (iconName || "")) ??
    NONE_3D_ICON_OPTION;
  const selected3dSrc = selected.value
    ? categoryIconPath(selected.value, "png")
    : null;

  const handleSelect3d = (option: Icon3dOption) => {
    onIconNameChange(option.value);
    if (option.value && photoPreview) {
      onPhotoChange(null);
    }
  };

  const handlePhotoChange = (file: File | null) => {
    onPhotoChange(file);
    if (file) onIconNameChange("");
  };

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="relative mx-auto flex h-36 w-36 items-center justify-center overflow-hidden rounded-[16px] bg-[rgba(93,95,215,0.22)] active:scale-[0.98]"
        aria-label="Загрузить изображение"
      >
        {photoPreview ? (
          <img src={photoPreview} alt="" className="h-full w-full object-cover" />
        ) : selected3dSrc ? (
          <img
            src={selected3dSrc}
            alt=""
            className="size-[120px] object-contain"
            draggable={false}
          />
        ) : categoryId != null && categoryLookup && apiBase ? (
          <CategoryIconImage
            categoryId={categoryId}
            categoryLookup={categoryLookup}
            apiBase={apiBase}
            size={120}
            className="size-[120px] object-contain"
            fallbackIconColor={PLACEHOLDER_COLOR_DARK}
          />
        ) : (
          <Camera className="size-12" style={{ color: PLACEHOLDER_COLOR_DARK }} />
        )}
        <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1.5 bg-black/45 py-2 text-xs font-medium text-white">
          <Upload className="size-3.5" />
          Фото
        </span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={ALLOWED_ICON_TYPES.join(",")}
        className="hidden"
        onChange={(e) => handlePhotoChange(e.target.files?.[0] ?? null)}
      />
      {photoError ? (
        <p className="text-center text-xs" style={{ color: "#FB4C4F" }}>
          {photoError}
        </p>
      ) : null}

      <MobileSearchSelectOverlay
        value={selected}
        options={ICON_3D_SELECT_OPTIONS}
        getOptionLabel={(option) => option.label}
        getOptionKey={(option) => option.value || "none"}
        onSelect={handleSelect3d}
        placeholder="3D иконка"
        searchPlaceholder="Поиск 3D-иконки"
        ariaLabel="3D иконка"
        emptyMessage="Нет иконок"
        noResultsMessage="Ничего не найдено"
        renderOption={(option) => (
          <span className="flex items-center gap-3">
            {option.value ? (
              <Category3dThumb name={option.value} size={32} />
            ) : (
              <span
                className="grid size-8 place-items-center text-sm"
                style={{ color: PLACEHOLDER_COLOR_DARK }}
              >
                —
              </span>
            )}
            <span style={{ color: ACTIVE_TEXT_DARK }}>{option.label}</span>
          </span>
        )}
        renderTriggerContent={(option) => (
          <span className="flex items-center gap-2">
            {option.value ? <Category3dThumb name={option.value} size={24} /> : null}
            <span>{option.label}</span>
          </span>
        )}
      />
    </div>
  );
}

export function CategorySynonymsField({
  value,
  onChange,
}: {
  value: string[];
  onChange: (value: string[]) => void;
}) {
  return (
    <ChipsInput
      variant="mobile"
      label=""
      value={value}
      onChange={onChange}
      placeholder="Введите синоним и нажмите Enter"
      maxItems={50}
      maxLengthPerItem={300}
    />
  );
}

export function CategoryConfirmPreview({
  name,
  scope,
  synonyms,
  iconName,
  photoPreview,
  parentName,
  apiBase,
}: {
  name: string;
  scope: CategoryScope;
  synonyms: string[];
  iconName: string;
  photoPreview: string | null;
  parentName: string | null;
  apiBase: string;
}) {
  const previewNode: CategoryNode = {
    id: -1,
    name: name.trim() || "Категория",
    scope,
    icon_name: iconName || null,
    synonyms,
    photo_url: photoPreview,
    owner_user_id: 1,
    children: [],
  };
  const lookup = buildCategoryLookup([previewNode]);
  if (photoPreview) {
    lookup.idToPhotoUrl.set(-1, photoPreview);
  }
  if (iconName) {
    lookup.idToIcon.set(-1, iconName);
  }

  return (
    <CategoryCard
      node={previewNode}
      depth={0}
      parentName={parentName}
      categoryLookup={lookup}
      apiBase={apiBase}
      variant="mobile"
    />
  );
}

export function validateCategoryIconFile(file: File): string | null {
  if (!ALLOWED_ICON_TYPES.includes(file.type)) {
    return "Формат: PNG, JPEG или WebP.";
  }
  if (file.size > MAX_ICON_BYTES) {
    return "Размер файла не более 2 МБ.";
  }
  return null;
}
