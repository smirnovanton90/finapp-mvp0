"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import {
  CategoryIconField,
  CategoryScopeField,
  CategorySynonymsField,
  validateCategoryIconFile,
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
import { PLACEHOLDER_COLOR_DARK } from "@/lib/colors";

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

export function MobileCategoryEditScreen({
  open,
  category,
  categoryNodes,
  onClose,
  onSaved,
}: {
  open: boolean;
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
  const initializedId = useRef<number | null>(null);
  const photoPreviewUrlRef = useRef<string | null>(null);

  const categoryLookup = buildCategoryLookup(categoryNodes);
  const isGlobal = category?.owner_user_id == null;

  useEffect(() => {
    if (!open || !category) {
      if (!open) initializedId.current = null;
      return;
    }
    if (initializedId.current === category.id) return;
    initializedId.current = category.id;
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
  }, [open, category]);

  useEffect(() => {
    return () => {
      if (photoPreviewUrlRef.current) {
        URL.revokeObjectURL(photoPreviewUrlRef.current);
        photoPreviewUrlRef.current = null;
      }
    };
  }, []);

  if (!category) return null;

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
      const updates: Promise<unknown>[] = [];
      const normalizedIcon = iconName.trim().length > 0 ? iconName : null;
      const currentIcon = resolveCategory3dImageName(category.icon_name, null);

      if (!isGlobal && scope !== category.scope) {
        updates.push(updateCategoryScope(category.id, scope));
      }
      if (normalizedIcon !== currentIcon) {
        updates.push(updateCategoryIcon(category.id, normalizedIcon));
      }
      const synonymsList = synonyms.map((s) => s.trim()).filter((s) => s.length > 0);
      const currentSynonyms = category.synonyms ?? [];
      const synonymsChanged =
        synonymsList.length !== currentSynonyms.length ||
        synonymsList.some((s, i) => s !== currentSynonyms[i]);
      if (synonymsChanged) {
        updates.push(updateCategorySynonyms(category.id, synonymsList));
      }

      if (updates.length > 0) {
        await Promise.all(updates);
      }
      if (photoFile) {
        await uploadCategoryPhoto(category.id, photoFile);
      } else if (clearPhoto && !isGlobal) {
        await deleteCategoryPhoto(category.id);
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
      ariaLabel="Редактировать категорию"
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
        <div className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
          Категория:{" "}
          <span style={{ color: "rgba(255,255,255,0.85)" }}>{category.name}</span>
        </div>

        {!isGlobal ? (
          <FieldBlock label="Тип">
            <CategoryScopeField value={scope} onChange={setScope} />
          </FieldBlock>
        ) : null}

        <FieldBlock label="Иконка">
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
        </FieldBlock>

        <FieldBlock label="Синонимы">
          <CategorySynonymsField value={synonyms} onChange={setSynonyms} />
        </FieldBlock>
      </div>
    </MobileFieldFlowShell>
  );
}
