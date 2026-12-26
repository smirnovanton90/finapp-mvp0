"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import {
  MobileFieldChoiceButton,
  MobileFieldFlowShell,
} from "@/components/mobile-field-flow-shell";
import {
  COUNTERPARTY_WIZARD_META,
  CounterpartyBankField,
  CounterpartyConfirmPreview,
  CounterpartyImageFieldControl,
  CounterpartyNameFields,
  CounterpartySynonymsField,
  type CounterpartyWizardStepId,
} from "@/components/mobile-counterparty-fields";
import { useCounterpartyImageField } from "@/hooks/use-counterparty-image-field";
import { useWizardSelectionPause } from "@/hooks/use-wizard-selection-pause";
import {
  createCounterparty,
  uploadCounterpartyLogo,
  uploadCounterpartyPhoto,
  type CounterpartyOut,
  type CounterpartyType,
} from "@/lib/api";
import {
  buildCounterpartyPayload,
  describeCounterpartySaveError,
  emptyCounterpartyFormState,
  type CounterpartyFormState,
} from "@/lib/counterparty-form";
import { PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { counterpartyDefaultIconPath } from "@/lib/image-paths";

function buildSteps(
  entityType: CounterpartyType | null
): CounterpartyWizardStepId[] {
  if (entityType === "PERSON" || entityType === "LEGAL") {
    return ["entityType", "name", "extras", "confirm"];
  }
  return ["entityType"];
}

export function MobileAddCounterpartyWizard({
  open,
  onClose,
  onSuccess,
  initialEntityType,
  initialName,
  initialSynonyms,
  initialIsBank,
}: {
  open: boolean;
  onClose: () => void;
  onSuccess: (created: CounterpartyOut) => void | Promise<void>;
  initialEntityType?: CounterpartyType;
  initialName?: string;
  initialSynonyms?: string[];
  initialIsBank?: boolean;
}) {
  const [stepIndex, setStepIndex] = useState(0);
  const [stepMotion, setStepMotion] = useState<"forward" | "back">("forward");
  const [entityType, setEntityType] = useState<CounterpartyType | null>(null);
  const [formState, setFormState] = useState<CounterpartyFormState>(() =>
    emptyCounterpartyFormState()
  );
  const logo = useCounterpartyImageField("logo");
  const photo = useCounterpartyImageField("photo");
  const [error, setError] = useToastErrorState();
  const [saving, setSaving] = useState(false);
  const pauseThen = useWizardSelectionPause();

  const steps = useMemo(() => buildSteps(entityType), [entityType]);
  const step = steps[Math.min(stepIndex, steps.length - 1)] ?? "entityType";
  const meta = COUNTERPARTY_WIZARD_META[step];
  const isLegal = entityType === "LEGAL";
  const image = isLegal ? logo : photo;
  const kindLabel = isLegal ? "логотип" : "фотографию";
  const stepTitle =
    step === "name" && !isLegal ? "Фамилия и имя" : meta.title;
  const stepDescription =
    step === "name" && !isLegal ? "" : meta.description;

  useEffect(() => {
    if (!open) return;
    setStepIndex(0);
    setStepMotion("forward");
    setEntityType(initialEntityType ?? null);
    setFormState({
      ...emptyCounterpartyFormState(),
      entityType: initialEntityType ?? "LEGAL",
      name: initialName ?? "",
      synonyms: initialSynonyms ?? [],
      isBank: initialIsBank ?? false,
    });
    logo.reset(null);
    photo.reset(null);
    setError(null);
    setSaving(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset once per open
  }, [open, initialEntityType, initialName, initialSynonyms, initialIsBank]);

  useEffect(() => {
    if (stepIndex >= steps.length) setStepIndex(Math.max(0, steps.length - 1));
  }, [stepIndex, steps.length]);

  const validateCurrent = (): string | null => {
    if (step === "entityType" && !entityType) {
      return "Выберите тип контрагента.";
    }
    if (step === "name") {
      if (isLegal && !formState.name.trim()) {
        return "Укажите название контрагента.";
      }
      if (!isLegal && !formState.lastName.trim()) {
        return "Укажите фамилию.";
      }
      if (!isLegal && !formState.firstName.trim()) {
        return "Укажите имя.";
      }
    }
    return null;
  };

  const goBack = () => {
    setError(null);
    if (stepIndex === 0) {
      onClose();
      return;
    }
    setStepMotion("back");
    setStepIndex((i) => i - 1);
  };

  const advanceAfterSelect = () => {
    setError(null);
    pauseThen(() => {
      setStepMotion("forward");
      setStepIndex((i) => i + 1);
    });
  };

  const goNext = async () => {
    const validationError = validateCurrent();
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    if (stepIndex < steps.length - 1) {
      setStepMotion("forward");
      setStepIndex((i) => i + 1);
      return;
    }

    setSaving(true);
    try {
      let saved = await createCounterparty(buildCounterpartyPayload(formState));
      if (isLegal && logo.file) {
        try {
          saved = await uploadCounterpartyLogo(saved.id, logo.file);
        } catch {
          // Контрагент уже создан — уходим в карточку даже если логотип не загрузился.
        }
      }
      if (!isLegal && photo.file) {
        try {
          saved = await uploadCounterpartyPhoto(saved.id, photo.file);
        } catch {
          // Контрагент уже создан — уходим в карточку даже если фото не загрузилось.
        }
      }
      await onSuccess(saved);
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
      mode="create"
      ariaLabel="Добавление контрагента"
      title={stepTitle}
      description={stepDescription}
      progress={{ current: stepIndex, total: steps.length, label: meta.editLabel }}
      stepKey={step}
      stepMotion={stepMotion}
      error={error}
      onClose={onClose}
      onBack={goBack}
      primaryLabel={step === "confirm" ? "Добавить" : "Далее"}
      onPrimary={() => void goNext()}
      primaryBusy={saving}
      primaryDisabled={step === "entityType" && !entityType}
    >
      {step === "entityType" ? (
        <div className="flex flex-col gap-2">
          <MobileFieldChoiceButton
            selected={entityType === "LEGAL"}
            title="Организация"
            description="Компания, ИП, магазин и т.п."
            icon={
              <Image
                src={counterpartyDefaultIconPath("LEGAL")}
                alt=""
                width={40}
                height={40}
                unoptimized
                className="size-10 object-contain"
              />
            }
            onClick={() => {
              setEntityType("LEGAL");
              setFormState((prev) => ({
                ...prev,
                entityType: "LEGAL",
                firstName: "",
                lastName: "",
              }));
              advanceAfterSelect();
            }}
          />
          <MobileFieldChoiceButton
            selected={entityType === "PERSON"}
            title="Частное лицо"
            description="Человек"
            icon={
              <Image
                src={counterpartyDefaultIconPath("PERSON")}
                alt=""
                width={40}
                height={40}
                unoptimized
                className="size-10 object-contain"
              />
            }
            onClick={() => {
              setEntityType("PERSON");
              setFormState((prev) => ({
                ...prev,
                entityType: "PERSON",
                name: "",
                isBank: false,
              }));
              advanceAfterSelect();
            }}
          />
        </div>
      ) : null}

      {step === "name" ? (
        <CounterpartyNameFields
          isLegal={isLegal}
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
      ) : null}

      {step === "extras" ? (
        <div className="grid gap-5">
          <CounterpartyImageFieldControl
            image={image}
            kindLabel={kindLabel}
            disabled={saving}
          />
          {isLegal ? (
            <CounterpartyBankField
              value={formState.isBank}
              onChange={(isBank) => setFormState((prev) => ({ ...prev, isBank }))}
              disabled={saving}
            />
          ) : null}
          <div className="grid gap-2">
            <p className="text-sm font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>
              Синонимы
            </p>
            <CounterpartySynonymsField
              value={formState.synonyms}
              onChange={(synonyms) => setFormState((prev) => ({ ...prev, synonyms }))}
              disabled={saving}
              mobile
            />
          </div>
        </div>
      ) : null}

      {step === "confirm" && entityType ? (
        <CounterpartyConfirmPreview
          entityType={entityType}
          name={formState.name}
          firstName={formState.firstName}
          lastName={formState.lastName}
          isBank={formState.isBank}
          synonyms={formState.synonyms}
          imagePreview={image.preview}
        />
      ) : null}
    </MobileFieldFlowShell>
  );
}
