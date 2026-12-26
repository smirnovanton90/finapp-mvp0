"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { useEffect, useRef, useState } from "react";
import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import {
  COUNTERPARTY_FIELD_META,
  CounterpartyBankField,
  CounterpartyFirstNameField,
  CounterpartyImageFieldControl,
  CounterpartyLastNameField,
  CounterpartyNameFields,
  CounterpartySynonymsField,
  type CounterpartyFieldId,
} from "@/components/mobile-counterparty-fields";
import { useCounterpartyImageField } from "@/hooks/use-counterparty-image-field";
import {
  API_BASE,
  updateCounterparty,
  updateCounterpartySynonyms,
  uploadCounterpartyLogo,
  uploadCounterpartyPhoto,
  type CounterpartyOut,
} from "@/lib/api";
import { resolveApiImageUrlToBase } from "@/lib/api-image-url";
import {
  COUNTERPARTY_MAX_SYNONYM_LENGTH,
  COUNTERPARTY_MAX_SYNONYMS,
  buildCounterpartyPayload,
  counterpartyToFormState,
  describeCounterpartySaveError,
  normalizeCounterpartySynonyms,
} from "@/lib/counterparty-form";
import { PLACEHOLDER_COLOR_DARK } from "@/lib/colors";

function resolveImageUrl(url: string | null | undefined) {
  return url ? resolveApiImageUrlToBase(url, API_BASE) : null;
}

export function MobileCounterpartyFieldEditor({
  open,
  field,
  counterparty,
  onClose,
  onSaved,
}: {
  open: boolean;
  field: CounterpartyFieldId | null;
  counterparty: CounterpartyOut | null;
  onClose: () => void;
  onSaved: (updated: CounterpartyOut) => void | Promise<void>;
}) {
  const [name, setName] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [isBank, setIsBank] = useState(false);
  const [synonyms, setSynonyms] = useState<string[]>([]);
  const [error, setError] = useToastErrorState();
  const [saving, setSaving] = useState(false);
  const logo = useCounterpartyImageField("logo");
  const photo = useCounterpartyImageField("photo");
  const initKey = useRef<string | null>(null);

  const isOwn = Boolean(counterparty?.owner_user_id);
  const isLegal = counterparty?.entity_type === "LEGAL";

  useEffect(() => {
    if (!open || !counterparty || !field) {
      if (!open) initKey.current = null;
      return;
    }
    const key = `${counterparty.id}:${field}`;
    if (initKey.current === key) return;
    initKey.current = key;
    const state = counterpartyToFormState(counterparty);
    setName(state.name);
    setFirstName(state.firstName);
    setLastName(state.lastName);
    setIsBank(state.isBank);
    setSynonyms(state.synonyms);
    logo.reset(resolveImageUrl(counterparty.logo_url));
    photo.reset(resolveImageUrl(counterparty.photo_url));
    setError(null);
    setSaving(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- init once per open/field/id
  }, [open, counterparty, field]);

  if (!field || !counterparty) return null;
  if (!isOwn && field !== "synonyms") return null;
  if (field === "bank" && !isLegal) return null;

  const meta = COUNTERPARTY_FIELD_META[field];
  const image = isLegal ? logo : photo;
  const kindLabel = isLegal ? "логотип" : "фотографию";

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      if (field === "image") {
        let saved = counterparty;
        if (isLegal && logo.file) {
          saved = await uploadCounterpartyLogo(counterparty.id, logo.file);
        } else if (!isLegal && photo.file) {
          saved = await uploadCounterpartyPhoto(counterparty.id, photo.file);
        } else if (!image.file) {
          setError(`Выберите ${kindLabel}.`);
          setSaving(false);
          return;
        }
        await onSaved(saved);
        onClose();
        return;
      }

      if (field === "synonyms" && !isOwn) {
        const list = normalizeCounterpartySynonyms(synonyms);
        if (list.length > COUNTERPARTY_MAX_SYNONYMS) {
          setError(`Не более ${COUNTERPARTY_MAX_SYNONYMS} синонимов.`);
          setSaving(false);
          return;
        }
        if (list.some((s) => s.length > COUNTERPARTY_MAX_SYNONYM_LENGTH)) {
          setError(
            `Каждый синоним не более ${COUNTERPARTY_MAX_SYNONYM_LENGTH} символов.`
          );
          setSaving(false);
          return;
        }
        const updated = await updateCounterpartySynonyms(counterparty.id, list);
        await onSaved(updated);
        onClose();
        return;
      }

      const nextState = {
        ...counterpartyToFormState(counterparty),
        name,
        firstName,
        lastName,
        isBank,
        synonyms: field === "synonyms" ? synonyms : counterparty.synonyms ?? [],
      };
      if (field === "name") {
        if (isLegal && !name.trim()) {
          setError("Укажите название контрагента.");
          setSaving(false);
          return;
        }
        if (!isLegal && (!firstName.trim() || !lastName.trim())) {
          setError("Укажите имя и фамилию.");
          setSaving(false);
          return;
        }
      }
      if (field === "synonyms") {
        const list = normalizeCounterpartySynonyms(synonyms);
        if (list.length > COUNTERPARTY_MAX_SYNONYMS) {
          setError(`Не более ${COUNTERPARTY_MAX_SYNONYMS} синонимов.`);
          setSaving(false);
          return;
        }
        if (list.some((s) => s.length > COUNTERPARTY_MAX_SYNONYM_LENGTH)) {
          setError(
            `Каждый синоним не более ${COUNTERPARTY_MAX_SYNONYM_LENGTH} символов.`
          );
          setSaving(false);
          return;
        }
        nextState.synonyms = list;
      }
      if (field === "bank") {
        nextState.isBank = isBank;
      }

      const updated = await updateCounterparty(
        counterparty.id,
        buildCounterpartyPayload(nextState)
      );
      await onSaved(updated);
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
      ariaLabel={`Редактировать: ${meta.editLabel}`}
      title={meta.title}
      description={meta.description}
      error={error}
      onClose={onClose}
      onBack={onClose}
      primaryLabel="Сохранить"
      onPrimary={() => void save()}
      primaryBusy={saving}
    >
      <div className="grid min-w-0 w-full max-w-full gap-5">
        {field === "image" ? (
          <CounterpartyImageFieldControl
            image={image}
            kindLabel={kindLabel}
            disabled={saving}
          />
        ) : null}

        {field === "name" ? (
          isLegal ? (
            <CounterpartyNameFields
              isLegal
              name={name}
              firstName={firstName}
              lastName={lastName}
              onNameChange={setName}
              onFirstNameChange={setFirstName}
              onLastNameChange={setLastName}
              disabled={saving}
            />
          ) : (
            <div className="grid min-w-0 w-full gap-5">
              <div className="grid min-w-0 gap-2">
                <p
                  className="text-sm font-medium"
                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                >
                  Фамилия
                </p>
                <CounterpartyLastNameField
                  value={lastName}
                  onChange={setLastName}
                  disabled={saving}
                />
              </div>
              <div className="grid min-w-0 gap-2">
                <p
                  className="text-sm font-medium"
                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                >
                  Имя
                </p>
                <CounterpartyFirstNameField
                  value={firstName}
                  onChange={setFirstName}
                  disabled={saving}
                />
              </div>
            </div>
          )
        ) : null}

        {field === "bank" ? (
          <CounterpartyBankField
            value={isBank}
            onChange={setIsBank}
            disabled={saving}
          />
        ) : null}

        {field === "synonyms" ? (
          <CounterpartySynonymsField
            value={synonyms}
            onChange={setSynonyms}
            disabled={saving}
            mobile
          />
        ) : null}
      </div>
    </MobileFieldFlowShell>
  );
}
