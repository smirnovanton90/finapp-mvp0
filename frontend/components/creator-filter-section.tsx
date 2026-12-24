"use client";

import { MobileFilterChips } from "@/components/mobile-filter-chips";
import { FilterSectionTitle } from "@/components/filter-section-title";
import { FILTER_CHIP_ICON_SRC } from "@/components/quick-filter-chip";

const CREATOR_OPTIONS = [
  { value: "mine", label: "Мои", iconSrc: FILTER_CHIP_ICON_SRC.creator },
  { value: "finatik", label: "Финатик", iconSrc: FILTER_CHIP_ICON_SRC.finatik },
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
