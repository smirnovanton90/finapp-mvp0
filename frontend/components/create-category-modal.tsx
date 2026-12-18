"use client";

import { MobileAddCategoryWizard } from "@/components/mobile-add-category-wizard";
import type { CategoryNode } from "@/lib/api";

export type CreateCategoryModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: (created: { id: number; name: string }) => void;
  /** Kept for call-site compatibility; parent is chosen on the categories page. */
  categoryNodes?: CategoryNode[];
};

/**
 * Создание категории — тот же пошаговый визард, что и на странице категорий
 * (на десктопе — центрированная модалка через MobileAppOverlayFrame).
 */
export function CreateCategoryModal({
  open,
  onOpenChange,
  onSuccess,
}: CreateCategoryModalProps) {
  return (
    <MobileAddCategoryWizard
      open={open}
      onClose={() => onOpenChange(false)}
      onSuccess={onSuccess}
    />
  );
}
