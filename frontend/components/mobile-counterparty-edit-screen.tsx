"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import {
  CounterpartyBankField,
  CounterpartyFirstNameField,
  CounterpartyImageFieldControl,
  CounterpartyLastNameField,
  CounterpartyNameFields,
  CounterpartySynonymsField,
} from "@/components/mobile-counterparty-fields";
import { useCounterpartyImageField } from "@/hooks/use-counterparty-image-field";
import {
  API_BASE,
  updateCounterparty,
  uploadCounterpartyLogo,
  uploadCounterpartyPhoto,
  type CounterpartyOut,
} from "@/lib/api";
import { resolveApiImageUrlToBase } from "@/lib/api-image-url";
import {
  buildCounterpartyPayload,
  counterpartyToFormState,
  describeCounterpartySaveError,
  emptyCounterpartyFormState,
  validateCounterpartyForm,
  type CounterpartyFormState,
} from "@/lib/counterparty-form";
import { PLACEHOLDER_COLOR_DARK } from "@/lib/colors";

function resolveImageUrl(url: string | null | undefined) {
  return url ? resolveApiImageUrlToBase(url, API_BASE) : null;
}

function FieldBlock({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-2">
      <p className="text-sm font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>
        {label}
      </p>
      <div className="min-w-0 max-w-full">{children}</div>
    </div>
  );
}

export function MobileCounterpartyEditScreen({
  open,
  counterparty,
  onClose,
  onSaved,
}: {
  open: boolean;
  counterparty: CounterpartyOut | null;
  onClose: () => void;
  onSaved: (updated: CounterpartyOut) => void | Promise<void>;
}) {
  const [formState, setFormState] = useState<CounterpartyFormState>(() =>
    emptyCounterpartyFormState()
  );
  const logo = useCounterpartyImageField("logo");
  const photo = useCounterpartyImageField("photo");
  const [error, setError] = useToastErrorState();
  const [saving, setSaving] = useState(false);
  const initializedId = useRef<number | null>(null);

  useEffect(() => {
    if (!open || !counterparty) {
      if (!open) initializedId.current = null;
      return;
    }
    if (initializedId.current === counterparty.id) return;
    initializedId.current = counterparty.id;
    setFormState(counterpartyToFormState(counterparty));
    logo.reset(resolveImageUrl(counterparty.logo_url));
    photo.reset(resolveImageUrl(counterparty.photo_url));
    setError(null);
    setSaving(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- init once per open/id
  }, [open, counterparty]);

  if (!counterparty) return null;

  const isLegal = formState.entityType === "LEGAL";
  const image = isLegal ? logo : photo;
  const kindLabel = isLegal ? "логотип" : "фотографию";

  const save = async () => {
    const validationError = validateCounterpartyForm(formState);
    if (validationError) {
      setError(validationError);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      let saved = await updateCounterparty(
        counterparty.id,
        buildCounterpartyPayload(formState)
      );
      if (isLegal && logo.file) {
        try {
          saved = await uploadCounterpartyLogo(saved.id, logo.file);
        } catch (e: unknown) {
          setError(
            describeCounterpartySaveError(
              e,
              "Контрагент сохранен, но логотип загрузить не удалось."
            )
          );
          await onSaved(saved);
          return;
        }
      }
      if (!isLegal && photo.file) {
        try {
          saved = await uploadCounterpartyPhoto(saved.id, photo.file);
        } catch (e: unknown) {
          setError(
            describeCounterpartySaveError(
              e,
              "Контрагент сохранен, но фотографию загрузить не удалось."
            )
          );
          await onSaved(saved);
          return;
        }
      }
      await onSaved(saved);
      onClose();
    } catch (e: unknown) {
      setError(describeCounterpartySaveError(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <MobileFieldFlowShell
      open={open}
      mode="edit-field"
      ariaLabel="Редактировать контрагента"
      title="Редактировать"
      description="Измените нужные поля — механика как при создании."
      error={error}
      onClose={onClose}
      onBack={onClose}
      primaryLabel="Сохранить"
      onPrimary={() => void save()}
      primaryBusy={saving}
    >
      <div className="grid min-w-0 w-full max-w-full gap-5">
        <FieldBlock label={isLegal ? "Логотип" : "Фото"}>
          <CounterpartyImageFieldControl
            image={image}
            kindLabel={kindLabel}
            disabled={saving}
          />
        </FieldBlock>

        {isLegal ? (
          <FieldBlock label="Банк">
            <CounterpartyBankField
              value={formState.isBank}
              onChange={(isBank) => setFormState((prev) => ({ ...prev, isBank }))}
              disabled={saving}
            />
          </FieldBlock>
        ) : null}

        {isLegal ? (
          <FieldBlock label="Название">
            <CounterpartyNameFields
              isLegal
              name={formState.name}
              firstName={formState.firstName}
              lastName={formState.lastName}
              onNameChange={(name) => setFormState((prev) => ({ ...prev, name }))}
              onFirstNameChange={(firstName) =>
                setFormState((prev) => ({ ...prev, firstName }))
              }
              onLastNameChange={(lastName) =>
                setFormState((prev) => ({ ...prev, lastName }))
              }
              disabled={saving}
            />
          </FieldBlock>
        ) : (
          <>
            <FieldBlock label="Фамилия">
              <CounterpartyLastNameField
                value={formState.lastName}
                onChange={(lastName) =>
                  setFormState((prev) => ({ ...prev, lastName }))
                }
                disabled={saving}
              />
            </FieldBlock>
            <FieldBlock label="Имя">
              <CounterpartyFirstNameField
                value={formState.firstName}
                onChange={(firstName) =>
                  setFormState((prev) => ({ ...prev, firstName }))
                }
                disabled={saving}
              />
            </FieldBlock>
          </>
        )}

        <FieldBlock label="Синонимы">
          <CounterpartySynonymsField
            value={formState.synonyms}
            onChange={(synonyms) => setFormState((prev) => ({ ...prev, synonyms }))}
            disabled={saving}
            mobile
          />
        </FieldBlock>
      </div>
    </MobileFieldFlowShell>
  );
}
