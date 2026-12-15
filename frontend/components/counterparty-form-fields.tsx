"use client";

import { useRef } from "react";
import { Camera, ImageIcon, Upload } from "lucide-react";
import { GLASS_BUTTON_STYLE } from "@/components/form-modal";
import { TextField } from "@/components/ui/form-field";
import { ChipsInput } from "@/components/ui/chips-input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SegmentedSelector } from "@/components/ui/segmented-selector";
import type { CounterpartyType } from "@/lib/api";
import type { CounterpartyImageField } from "@/hooks/use-counterparty-image-field";
import {
  COUNTERPARTY_ALLOWED_IMAGE_TYPES,
  COUNTERPARTY_ENTITY_TYPE_OPTIONS,
  COUNTERPARTY_MAX_SYNONYMS,
  COUNTERPARTY_MAX_SYNONYM_LENGTH,
  COUNTERPARTY_SYNONYMS_HINT,
  type CounterpartyFormState,
} from "@/lib/counterparty-form";
import { ACTIVE_TEXT_DARK, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";

export type CounterpartyFormFieldsProps = {
  state: CounterpartyFormState;
  onChange: (patch: Partial<CounterpartyFormState>) => void;
  logo: CounterpartyImageField;
  photo: CounterpartyImageField;
  /** Запретить смену типа (редактирование существующего контрагента). */
  lockEntityType?: boolean;
  /** «Найти картинку» (только для организации и только у сохранённого контрагента). */
  onFindLogo?: () => void;
  findLogoBusy?: boolean;
  disabled?: boolean;
};

/** Общий набор полей контрагента: тип, логотип/фото, название/ФИО, признак банка, синонимы. */
export function CounterpartyFormFields({
  state,
  onChange,
  logo,
  photo,
  lockEntityType = false,
  onFindLogo,
  findLogoBusy = false,
  disabled = false,
}: CounterpartyFormFieldsProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const isLegal = state.entityType === "LEGAL";
  const image = isLegal ? logo : photo;

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-4 items-center">
        <div className="relative grid gap-2">
          <div
            className="relative w-[200px] h-[200px] rounded-lg overflow-hidden cursor-pointer transition-all group"
            onClick={() => inputRef.current?.click()}
          >
            {image.preview ? (
              <img src={image.preview} alt="" className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-[rgba(93,95,215,0.22)]">
                <Camera className="w-12 h-12" style={{ color: PLACEHOLDER_COLOR_DARK }} />
              </div>
            )}
            <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
              <Upload className="w-8 h-8 text-white" />
            </div>
          </div>
          <input
            ref={inputRef}
            key={state.entityType}
            type="file"
            accept={COUNTERPARTY_ALLOWED_IMAGE_TYPES.join(",")}
            className="hidden"
            onChange={(e) => {
              void image.select(e.target.files?.[0] ?? null);
              e.target.value = "";
            }}
          />
          {image.error ? (
            <p className="text-xs" style={{ color: "#FB4C4F" }}>
              {image.error}
            </p>
          ) : null}
          {isLegal && onFindLogo ? (
            <Button
              type="button"
              variant="glass"
              className="rounded-lg border-0 w-[200px]"
              style={GLASS_BUTTON_STYLE}
              disabled={disabled || findLogoBusy}
              onClick={onFindLogo}
            >
              <ImageIcon className="size-4" />
              {findLogoBusy ? "Ищем..." : "Найти картинку"}
            </Button>
          ) : null}
        </div>

        <div className="grid content-start gap-4 min-w-0">
          <div className="grid gap-2" role="group" aria-label="Тип контрагента">
            {lockEntityType ? (
              <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                {COUNTERPARTY_ENTITY_TYPE_OPTIONS.find((o) => o.value === state.entityType)?.label}
              </p>
            ) : (
              <SegmentedSelector
                options={COUNTERPARTY_ENTITY_TYPE_OPTIONS.map((o) => ({
                  ...o,
                  colorScheme: "purple" as const,
                }))}
                value={state.entityType}
                onChange={(value) => onChange({ entityType: value as CounterpartyType })}
              />
            )}
          </div>
          {isLegal ? (
            <div className="flex items-center gap-2 min-w-0">
              <Label style={{ color: ACTIVE_TEXT_DARK }} className="text-sm font-medium">
                Это банк
              </Label>
              <Switch
                checked={state.isBank}
                disabled={disabled}
                onCheckedChange={(checked) => onChange({ isBank: checked })}
              />
            </div>
          ) : null}
        </div>
      </div>

      {isLegal ? (
        <TextField
          label="Название"
          value={state.name}
          onChange={(e) => onChange({ name: e.target.value })}
          placeholder="Например, Пятерочка"
          disabled={disabled}
          required
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <TextField
            label="Фамилия"
            value={state.lastName}
            onChange={(e) => onChange({ lastName: e.target.value })}
            disabled={disabled}
            required
          />
          <TextField
            label="Имя"
            value={state.firstName}
            onChange={(e) => onChange({ firstName: e.target.value })}
            disabled={disabled}
            required
          />
        </div>
      )}

      <div className="space-y-2">
        <ChipsInput
          label="Синонимы"
          labelHint={COUNTERPARTY_SYNONYMS_HINT}
          value={state.synonyms}
          onChange={(synonyms) => onChange({ synonyms })}
          placeholder="Введите синоним и нажмите Enter"
          maxItems={COUNTERPARTY_MAX_SYNONYMS}
          maxLengthPerItem={COUNTERPARTY_MAX_SYNONYM_LENGTH}
          disabled={disabled}
        />
      </div>
    </div>
  );
}
