"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { useEffect, useMemo, useRef, useState } from "react";
import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import {
  CATEGORY_CONFIRM_META,
  CATEGORY_FIELD_META,
  CategoryConfirmPreview,
  CategoryIconField,
  CategoryNameField,
  CategoryScopeField,
  CategorySynonymsField,
  validateCategoryIconFile,
  type CategoryWizardStepId,
} from "@/components/mobile-category-fields";
import { API_BASE, createCategory, uploadCategoryPhoto } from "@/lib/api";
import {
  CATEGORY_MAX_DEPTH,
  type CategoryNode,
  type CategoryScope,
} from "@/lib/categories";
import { useWizardSelectionPause } from "@/hooks/use-wizard-selection-pause";

function buildSteps(hasParent: boolean): CategoryWizardStepId[] {
  if (hasParent) {
    return ["name", "icon", "synonyms", "confirm"];
  }
  return ["name", "scope", "icon", "synonyms", "confirm"];
}

export function MobileAddCategoryWizard({
  open,
  onClose,
  onSuccess,
  parentId = null,
  parentName = null,
  parentDepth = 0,
  parentScope = null,
  initialName = "",
  initialScope,
  initialIcon = "",
}: {
  open: boolean;
  onClose: () => void;
  onSuccess: (category: CategoryNode) => void | Promise<void>;
  parentId?: number | null;
  parentName?: string | null;
  parentDepth?: number;
  parentScope?: CategoryScope | null;
  initialName?: string;
  initialScope?: CategoryScope;
  initialIcon?: string;
}) {
  const [stepIndex, setStepIndex] = useState(0);
  const [stepMotion, setStepMotion] = useState<"forward" | "back">("forward");
  const [name, setName] = useState("");
  const [scope, setScope] = useState<CategoryScope | null>(null);
  const [iconName, setIconName] = useState("");
  const [synonyms, setSynonyms] = useState<string[]>([]);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoError, setPhotoError] = useToastErrorState();
  const [error, setError] = useToastErrorState();
  const [saving, setSaving] = useState(false);
  const photoPreviewUrlRef = useRef<string | null>(null);
  const pauseThen = useWizardSelectionPause();

  const hasParent = parentId != null;
  const steps = useMemo(() => buildSteps(hasParent), [hasParent]);
  const step = steps[Math.min(stepIndex, steps.length - 1)] ?? "name";
  const meta = step === "confirm" ? CATEGORY_CONFIRM_META : CATEGORY_FIELD_META[step];

  useEffect(() => {
    if (!open) return;
    setStepIndex(0);
    setStepMotion("forward");
    setName(initialName);
    // У корневой категории тип не выбран, пока пользователь не выберет.
    // У подкатегории шаг типа скрыт — наследуем scope родителя.
    setScope(hasParent ? (parentScope ?? initialScope ?? "BOTH") : null);
    setIconName(initialIcon);
    setSynonyms([]);
    setPhotoFile(null);
    setPhotoError(null);
    setError(null);
    setSaving(false);
    if (photoPreviewUrlRef.current) {
      URL.revokeObjectURL(photoPreviewUrlRef.current);
      photoPreviewUrlRef.current = null;
    }
    setPhotoPreview(null);
  }, [open, initialName, initialScope, initialIcon, parentScope, hasParent]);

  useEffect(() => {
    if (stepIndex >= steps.length) setStepIndex(Math.max(0, steps.length - 1));
  }, [stepIndex, steps.length]);

  useEffect(() => {
    return () => {
      if (photoPreviewUrlRef.current) {
        URL.revokeObjectURL(photoPreviewUrlRef.current);
        photoPreviewUrlRef.current = null;
      }
    };
  }, []);

  const handlePhotoChange = (file: File | null) => {
    setPhotoError(null);
    if (photoPreviewUrlRef.current) {
      URL.revokeObjectURL(photoPreviewUrlRef.current);
      photoPreviewUrlRef.current = null;
    }
    if (!file) {
      setPhotoFile(null);
      setPhotoPreview(null);
      return;
    }
    const validationError = validateCategoryIconFile(file);
    if (validationError) {
      setPhotoError(validationError);
      setPhotoFile(null);
      setPhotoPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    photoPreviewUrlRef.current = url;
    setPhotoFile(file);
    setPhotoPreview(url);
  };

  const validateCurrent = (): string | null => {
    if (step === "name" && !name.trim()) return "Укажите название категории.";
    if (step === "scope" && scope == null) return "Выберите тип категории.";
    if (parentDepth >= CATEGORY_MAX_DEPTH) {
      return "Нельзя добавить подкатегорию глубже 3 уровней.";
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

    const trimmed = name.trim();
    if (!trimmed) {
      setError("Укажите название категории.");
      return;
    }
    if (scope == null) {
      setError("Выберите тип категории.");
      return;
    }

    setSaving(true);
    try {
      const synonymsList = synonyms.map((s) => s.trim()).filter((s) => s.length > 0);
      const created = await createCategory({
        name: trimmed,
        parent_id: parentId,
        scope,
        icon_name: iconName ? iconName : null,
        synonyms: synonymsList.length > 0 ? synonymsList : undefined,
      });
      if (photoFile) {
        try {
          await uploadCategoryPhoto(created.id, photoFile);
        } catch (photoErr) {
          console.warn("Failed to upload category photo:", photoErr);
        }
      }
      await onSuccess(created);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Не удалось добавить категорию.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <MobileFieldFlowShell
      open={open}
      mode="create"
      ariaLabel="Добавление категории"
      title={meta.title}
      description={
        hasParent && parentName && step === "name"
          ? `Подкатегория для «${parentName}»`
          : meta.description
      }
      progress={{ current: stepIndex, total: steps.length, label: meta.editLabel }}
      stepKey={step}
      stepMotion={stepMotion}
      error={error}
      onClose={onClose}
      onBack={goBack}
      primaryLabel={step === "confirm" ? "Добавить категорию" : "Далее"}
      onPrimary={() => void goNext()}
      primaryBusy={saving}
    >
      {step === "name" && (
        <CategoryNameField value={name} onChange={setName} onSubmit={() => void goNext()} />
      )}
      {step === "scope" && (
        <CategoryScopeField
          value={scope}
          onChange={(next) => {
            setScope(next);
            advanceAfterSelect();
          }}
        />
      )}
      {step === "icon" && (
        <CategoryIconField
          iconName={iconName}
          onIconNameChange={setIconName}
          photoPreview={photoPreview}
          photoError={photoError}
          onPhotoChange={handlePhotoChange}
        />
      )}
      {step === "synonyms" && (
        <CategorySynonymsField value={synonyms} onChange={setSynonyms} />
      )}
      {step === "confirm" && scope != null ? (
        <CategoryConfirmPreview
          name={name}
          scope={scope}
          synonyms={synonyms}
          iconName={iconName}
          photoPreview={photoPreview}
          parentName={parentName}
          apiBase={API_BASE}
        />
      ) : null}
    </MobileFieldFlowShell>
  );
}
