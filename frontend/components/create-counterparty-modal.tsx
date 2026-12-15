"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Users } from "lucide-react";
import { FormModal } from "@/components/form-modal";
import { CounterpartyFormFields } from "@/components/counterparty-form-fields";
import { useCounterpartyImageField } from "@/hooks/use-counterparty-image-field";
import {
  CounterpartyOut,
  createCounterparty,
  uploadCounterpartyLogo,
  uploadCounterpartyPhoto,
} from "@/lib/api";
import {
  buildCounterpartyPayload,
  describeCounterpartySaveError,
  emptyCounterpartyFormState,
  validateCounterpartyForm,
  type CounterpartyFormState,
} from "@/lib/counterparty-form";
import { ACTIVE_TEXT_DARK } from "@/lib/colors";

export type CreateCounterpartyModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: (created: CounterpartyOut) => void;
  /** Pre-check «Это банк» when opening (e.g. when adding bank from import). */
  initialIsBank?: boolean;
  /** Prefill "Название" (организация) when opening from counterparty search. */
  initialName?: string | null;
  /** For nested modal: e.g. "z-[100]" to appear above parent. */
  overlayClassName?: string;
  containerClassName?: string;
  /** When false, no focus trap — use when opening from another modal so parent stays open. */
  modal?: boolean;
};

export function CreateCounterpartyModal({
  open,
  onOpenChange,
  onSuccess,
  initialIsBank = false,
  initialName,
  overlayClassName,
  containerClassName,
  modal = true,
}: CreateCounterpartyModalProps) {
  const [state, setState] = useState<CounterpartyFormState>(emptyCounterpartyFormState);
  const logo = useCounterpartyImageField("logo");
  const photo = useCounterpartyImageField("photo");
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const wasOpenRef = useRef(false);

  const patchState = useCallback(
    (patch: Partial<CounterpartyFormState>) =>
      setState((prev) => ({ ...prev, ...patch })),
    []
  );

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setState({
        ...emptyCounterpartyFormState(),
        name: (initialName ?? "").trim(),
        isBank: initialIsBank,
      });
    }
    wasOpenRef.current = open;
  }, [open, initialName, initialIsBank]);

  const resetForm = useCallback(() => {
    setState(emptyCounterpartyFormState());
    logo.reset(null);
    photo.reset(null);
    setFormError(null);
  }, [logo, photo]);

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (!next) resetForm();
      onOpenChange(next);
    },
    [onOpenChange, resetForm]
  );

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const validationError = validateCounterpartyForm(state);
    if (validationError) {
      setFormError(validationError);
      return;
    }

    setIsSubmitting(true);
    try {
      const saved = await createCounterparty(buildCounterpartyPayload(state));

      if (state.entityType === "LEGAL" && logo.file) {
        try {
          await uploadCounterpartyLogo(saved.id, logo.file);
        } catch (e: unknown) {
          setFormError(
            describeCounterpartySaveError(
              e,
              "Контрагент сохранен, но логотип загрузить не удалось."
            )
          );
          return;
        }
      }
      if (state.entityType === "PERSON" && photo.file) {
        try {
          await uploadCounterpartyPhoto(saved.id, photo.file);
        } catch (e: unknown) {
          setFormError(
            describeCounterpartySaveError(
              e,
              "Контрагент сохранен, но фотографию загрузить не удалось."
            )
          );
          return;
        }
      }

      handleOpenChange(false);
      onSuccess(saved);
    } catch (e: unknown) {
      setFormError(describeCounterpartySaveError(e, "Не удалось сохранить контрагента."));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <FormModal
      open={open}
      onOpenChange={handleOpenChange}
      title="Добавить контрагента"
      overlayClassName={overlayClassName}
      containerClassName={containerClassName}
      modal={modal}
      icon={<Users className="w-8 h-8" style={{ color: ACTIVE_TEXT_DARK }} />}
      formError={formError}
      onSubmit={handleSubmit}
      onCancel={() => handleOpenChange(false)}
      submitLabel={isSubmitting ? "Добавляем..." : "Добавить"}
      loading={isSubmitting}
      size="medium"
    >
      <CounterpartyFormFields
        state={state}
        onChange={patchState}
        logo={logo}
        photo={photo}
      />
    </FormModal>
  );
}
