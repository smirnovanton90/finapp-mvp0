export type ActualizationFrequency =
  | "DAILY"
  | "WEEKLY"
  | "MONTHLY"
  | "SEMIANNUAL"
  | "YEARLY"
  | "NEVER";

export const ACTUALIZATION_FREQUENCY_OPTIONS: {
  value: ActualizationFrequency;
  label: string;
}[] = [
  { value: "DAILY", label: "Раз в день" },
  { value: "WEEKLY", label: "Раз в неделю" },
  { value: "MONTHLY", label: "Раз в месяц" },
  { value: "SEMIANNUAL", label: "Раз в полгода" },
  { value: "YEARLY", label: "Раз в год" },
  { value: "NEVER", label: "Не актуализировать" },
];

export function actualizationFrequencyLabel(
  value: string | null | undefined
): string {
  const found = ACTUALIZATION_FREQUENCY_OPTIONS.find((o) => o.value === value);
  return found?.label ?? "Раз в месяц";
}

export function normalizeActualizationFrequency(
  value: string | null | undefined
): ActualizationFrequency {
  const found = ACTUALIZATION_FREQUENCY_OPTIONS.find((option) => option.value === value);
  return found?.value ?? "MONTHLY";
}

export function shiftActualizationFrequency(
  value: string | null | undefined,
  delta: number
): ActualizationFrequency {
  const current = normalizeActualizationFrequency(value);
  const index = ACTUALIZATION_FREQUENCY_OPTIONS.findIndex((option) => option.value === current);
  const nextIndex = Math.min(
    ACTUALIZATION_FREQUENCY_OPTIONS.length - 1,
    Math.max(0, index + delta)
  );
  return ACTUALIZATION_FREQUENCY_OPTIONS[nextIndex].value;
}
