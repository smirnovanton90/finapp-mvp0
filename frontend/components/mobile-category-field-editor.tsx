"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { useEffect, useRef, useState } from "react";
import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import {
  CATEGORY_FIELD_META,
  CategoryIconField,
  CategoryScopeField,
  CategorySynonymsField,
  validateCategoryIconFile,
  type CategoryFieldId,
} from "@/components/mobile-category-fields";
import {
  API_BASE,
  deleteCategoryPhoto,
  updateCategoryIcon,
  updateCategoryScope,
  updateCategorySynonyms,
  uploadCategoryPhoto,
} from "@/lib/api";
import {
  buildCategoryLookup,
  getCategoryPhotoUrl,
  type CategoryNode,
  type CategoryScope,
} from "@/lib/categories";
import { resolveCategory3dImageName } from "@/lib/category-icons";

export function MobileCategoryFieldEditor({
  open,
  field,
  category,
  categoryNodes,
  onClose,
  onSaved,
}: {
  open: boolean;
  field: CategoryFieldId | null;
  category: CategoryNode | null;
  categoryNodes: CategoryNode[];
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [scope, setScope] = useState<CategoryScope>("BOTH");
  const [iconName, setIconName] = useState("");
  const [synonyms, setSynonyms] = useState<string[]>([]);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoError, setPhotoError] = useToastErrorState();
  const [clearPhoto, setClearPhoto] = useState(false);
  const [error, setError] = useToastErrorState();
  const [saving, setSaving] = useState(false);
  const photoPreviewUrlRef = useRef<string | null>(null);

  const categoryLookup = buildCategoryLookup(categoryNodes);
  const isGlobal = category?.owner_user_id == null;

  useEffect(() => {
    if (!open || !category || !field) return;
    setScope(category.scope);
    setIconName(resolveCategory3dImageName(category.icon_name, null) ?? "");
    setSynonyms(category.synonyms ?? []);
    setPhotoFile(null);
    setPhotoError(null);
    setClearPhoto(false);
    setError(null);
    setSaving(false);
    if (photoPreviewUrlRef.current) {
      URL.revokeObjectURL(photoPreviewUrlRef.current);
      photoPreviewUrlRef.current = null;
    }
    setPhotoPreview(getCategoryPhotoUrl(category, API_BASE));
  }, [open, category, field]);

  useEffect(() => {
    return () => {
      if (photoPreviewUrlRef.current) {
        URL.revokeObjectURL(photoPreviewUrlRef.current);
        photoPreviewUrlRef.current = null;
      }
    };
  }, []);

  if (!field || !category) return null;
  if (field === "name") return null;
  if (field === "scope" && isGlobal) return null;

  const meta = CATEGORY_FIELD_META[field];

  const handlePhotoChange = (file: File | null) => {
    setPhotoError(null);
    if (photoPreviewUrlRef.current) {
      URL.revokeObjectURL(photoPreviewUrlRef.current);
      photoPreviewUrlRef.current = null;
    }
    if (!file) {
      setPhotoFile(null);
      setPhotoPreview(null);
      setClearPhoto(true);
      return;
    }
    const validationError = validateCategoryIconFile(file);
    if (validationError) {
      setPhotoError(validationError);
      return;
    }
    const url = URL.createObjectURL(file);
    photoPreviewUrlRef.current = url;
    setPhotoFile(file);
    setPhotoPreview(url);
    setClearPhoto(false);
    setIconName("");
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      if (field === "scope") {
        if (scope !== category.scope) {
          await updateCategoryScope(category.id, scope);
        }
      } else if (field === "icon") {
        const normalizedIcon = iconName.trim().length > 0 ? iconName : null;
        const currentIcon = resolveCategory3dImageName(category.icon_name, null);
        if (normalizedIcon !== currentIcon) {
          await updateCategoryIcon(category.id, normalizedIcon);
        }
        if (photoFile) {
          await uploadCategoryPhoto(category.id, photoFile);
        } else if (clearPhoto && !isGlobal) {
          await deleteCategoryPhoto(category.id);
        }
      } else if (field === "synonyms") {
        const synonymsList = synonyms.map((s) => s.trim()).filter((s) => s.length > 0);
        await updateCategorySynonyms(category.id, synonymsList);
      }
      await onSaved();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <MobileFieldFlowShell
      open={open}
      mode="edit-field"
      ariaLabel={`Изменить: ${meta.editLabel}`}
      title={meta.title}
      description={meta.description}
      error={error}
      onClose={onClose}
      onBack={onClose}
      primaryLabel="Сохранить"
      onPrimary={() => void save()}
      primaryBusy={saving}
    >
      {field === "scope" ? (
        <CategoryScopeField
          value={scope}
          onChange={setScope}
        />
      ) : null}
      {field === "icon" ? (
        <CategoryIconField
          iconName={iconName}
          onIconNameChange={setIconName}
          photoPreview={photoPreview}
          photoError={photoError}
          onPhotoChange={handlePhotoChange}
          categoryId={category.id}
          categoryLookup={categoryLookup}
          apiBase={API_BASE}
        />
      ) : null}
      {field === "synonyms" ? (
        <CategorySynonymsField value={synonyms} onChange={setSynonyms} />
      ) : null}
    </MobileFieldFlowShell>
  );
}
