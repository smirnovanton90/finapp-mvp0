"use client";

import {
  MobileFieldChoiceButton,
  MobileFieldFlowShell,
} from "@/components/mobile-field-flow-shell";

export type MobileFieldEditOption = {
  id: string;
  label: string;
  valueLabel?: string | null;
  disabled?: boolean;
};

/** Полноэкранный выбор поля для точечного edit (новый стиль визардов). */
export function MobileFieldEditChooser({
  open,
  title = "Что изменить?",
  description = "Выберите поле, которое хотите отредактировать.",
  options,
  onClose,
  onSelect,
}: {
  open: boolean;
  title?: string;
  description?: string;
  options: MobileFieldEditOption[];
  onClose: () => void;
  onSelect: (id: string) => void;
}) {
  return (
    <MobileFieldFlowShell
      open={open}
      mode="edit-field"
      ariaLabel={title}
      title={title}
      description={description}
      onClose={onClose}
      primaryLabel="Готово"
      onPrimary={onClose}
      hideFooter
    >
      <div className="flex flex-col gap-3">
        {options.map((option) => (
          <div
            key={option.id}
            className={option.disabled ? "pointer-events-none opacity-40" : undefined}
          >
            <MobileFieldChoiceButton
              title={option.label}
              description={option.valueLabel ?? undefined}
              onClick={() => {
                if (option.disabled) return;
                onSelect(option.id);
              }}
            />
          </div>
        ))}
      </div>
    </MobileFieldFlowShell>
  );
}
