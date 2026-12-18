"use client";

import { MobileAddCounterpartyWizard } from "@/components/mobile-add-counterparty-wizard";
import type { CounterpartyOut } from "@/lib/api";

export type CreateCounterpartyModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: (created: CounterpartyOut) => void;
  /** Pre-check «Это банк» when opening (e.g. when adding bank from import). */
  initialIsBank?: boolean;
  /** Prefill "Название" (организация) when opening from counterparty search. */
  initialName?: string | null;
  /** Kept for call-site compatibility; wizard uses MobileAppOverlayFrame. */
  overlayClassName?: string;
  containerClassName?: string;
  /** Kept for call-site compatibility; wizard is not a Radix Dialog. */
  modal?: boolean;
};

/**
 * Создание контрагента — тот же пошаговый визард, что и на странице контрагентов
 * (на десктопе — центрированная модалка через MobileAppOverlayFrame).
 */
export function CreateCounterpartyModal({
  open,
  onOpenChange,
  onSuccess,
  initialIsBank = false,
  initialName,
}: CreateCounterpartyModalProps) {
  return (
    <MobileAddCounterpartyWizard
      open={open}
      onClose={() => onOpenChange(false)}
      onSuccess={onSuccess}
      initialIsBank={initialIsBank}
      initialName={initialName?.trim() || undefined}
    />
  );
}
