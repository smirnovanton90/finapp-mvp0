"use client";

import { MobileFilterChips } from "@/components/mobile-filter-chips";
import { FilterSectionTitle } from "@/components/filter-section-title";

const CREATOR_OPTIONS = [
  { value: "mine", label: "Мои" },
  { value: "finatik", label: "Финатик" },
];

export function CreatorFilterSection({
  value,
  onChange,
}: {
  value: Set<string>;
  onChange: (next: Set<string>) => void;
}) {
  return (
    <FilterSectionTitle
      title="Источник"
      iconSrc="/images/ui/edit.png"
      showReset={value.size > 0}
      onReset={() => onChange(new Set())}
    >
      <MobileFilterChips
        multiple
        options={CREATOR_OPTIONS}
        value={value}
        onChange={(next) =>
          onChange(next instanceof Set ? next : new Set(next as string[]))
        }
      />
    </FilterSectionTitle>
  );
}
