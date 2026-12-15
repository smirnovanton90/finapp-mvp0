"use client";

import { SelectField } from "@/components/ui/form-field";
import { CATEGORY_3D_ICON_OPTIONS } from "@/lib/category-icons";
import { PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { categoryIconPath } from "@/lib/image-paths";

function Thumb({ name }: { name: string }) {
  const src = categoryIconPath(name, "png");
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- static 3D asset
    <img
      src={src}
      alt=""
      width={20}
      height={20}
      className="size-5 shrink-0 object-contain"
      draggable={false}
    />
  );
}

/** Десктопный выбор 3D-иконки из набора дефолтных категорий. */
export function Category3dIconSelect({
  value,
  onChange,
  label = "3D иконка",
}: {
  value: string;
  onChange: (value: string) => void;
  label?: string;
}) {
  return (
    <SelectField
      label={label}
      value={value || "none"}
      onValueChange={(next) => onChange(next === "none" ? "" : next)}
      options={[
        { value: "none", label: "Без иконки" },
        ...CATEGORY_3D_ICON_OPTIONS.map((option) => ({
          value: option.value,
          label: (
            <span className="flex items-center gap-2">
              <Thumb name={option.value} />
              <span>{option.label}</span>
            </span>
          ),
        })),
      ]}
      placeholder="Без иконки"
    />
  );
}

export function Category3dIconPreview({
  iconName,
  photoPreview,
  className,
}: {
  iconName: string;
  photoPreview?: string | null;
  className?: string;
}) {
  if (photoPreview) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={photoPreview} alt="" className={className ?? "h-full w-full object-cover"} />
    );
  }
  const src = iconName ? categoryIconPath(iconName, "png") : null;
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        className={className ?? "h-full w-full object-contain p-6"}
        draggable={false}
      />
    );
  }
  return (
    <div
      className="flex h-full w-full items-center justify-center text-sm"
      style={{ color: PLACEHOLDER_COLOR_DARK }}
    >
      Нет иконки
    </div>
  );
}
