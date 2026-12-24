"use client";

import { useMemo } from "react";
import Image from "next/image";
import { MobileFilterChips } from "@/components/mobile-filter-chips";
import { FilterSectionTitle } from "@/components/filter-section-title";
import { FILTER_CHIP_ICON_SRC } from "@/components/quick-filter-chip";
import { MobileSearchField } from "@/components/mobile-search-field";
import { GREEN, RED } from "@/lib/colors";
export type CounterpartiesMobileFiltersFormProps = {
  nameFilter: string;
  setNameFilter: (next: string) => void;
  sourceFilter: Set<string>;
  setSourceFilter: (next: Set<string>) => void;
  showActiveStatus: boolean;
  setShowActiveStatus: (next: boolean) => void;
  showDeletedStatus: boolean;
  setShowDeletedStatus: (next: boolean) => void;
  showLegalEntities: boolean;
  setShowLegalEntities: (next: boolean) => void;
  showPersonEntities: boolean;
  setShowPersonEntities: (next: boolean) => void;
  onlyBanks: boolean;
  setOnlyBanks: (next: boolean) => void;
};

export function CounterpartiesMobileFiltersForm(
  props: CounterpartiesMobileFiltersFormProps
) {
  const statusValue = useMemo(() => {
    const values: string[] = [];
    if (props.showActiveStatus) values.push("ACTIVE");
    if (props.showDeletedStatus) values.push("DELETED");
    return new Set(values);
  }, [props.showActiveStatus, props.showDeletedStatus]);

  const entityValue = useMemo(() => {
    const values: string[] = [];
    if (props.showLegalEntities) values.push("LEGAL");
    if (props.showPersonEntities) values.push("PERSON");
    return new Set(values);
  }, [props.showLegalEntities, props.showPersonEntities]);

  const sourceIsDefault =
    props.sourceFilter.size === 3 &&
    props.sourceFilter.has("added") &&
    props.sourceFilter.has("default") &&
    props.sourceFilter.has("finatik");

  const bankValue = useMemo(
    () => new Set(props.onlyBanks ? ["BANK"] : []),
    [props.onlyBanks]
  );

  return (
    <div className="space-y-7 pb-4">
      <FilterSectionTitle
        title="Название"
        iconSrc="/images/ui/search.png"
        showReset={Boolean(props.nameFilter)}
        onReset={() => props.setNameFilter("")}
      >
        <MobileSearchField
          value={props.nameFilter}
          onChange={props.setNameFilter}
          placeholder="Начните вводить текст"
          aria-label="Название"
          showSearchIcon={false}
          noTapScale
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Источник"
        iconSrc="/images/ui/edit.png"
        showReset={!sourceIsDefault}
        onReset={() => props.setSourceFilter(new Set(["added", "default", "finatik"]))}
      >
        <MobileFilterChips
          multiple
          options={[
            { value: "added", label: "Мои", iconSrc: FILTER_CHIP_ICON_SRC.creator },
            { value: "finatik", label: "Финатик", iconSrc: FILTER_CHIP_ICON_SRC.finatik },
            { value: "default", label: "Системные", iconSrc: FILTER_CHIP_ICON_SRC.settings },
          ]}
          value={props.sourceFilter}
          onChange={(next) =>
            props.setSourceFilter(
              next instanceof Set ? next : new Set(next as string[])
            )
          }
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Статус"
        iconSrc="/images/transaction-status/confirmed.png"
        showReset={!props.showActiveStatus || props.showDeletedStatus}
        onReset={() => {
          props.setShowActiveStatus(true);
          props.setShowDeletedStatus(false);
        }}
      >
        <MobileFilterChips
          multiple
          options={[
            {
              value: "ACTIVE",
              label: "Активный",
              activeColor: GREEN,
              icon: (
                <Image
                  src="/images/transaction-status/confirmed.png"
                  alt=""
                  width={16}
                  height={16}
                  unoptimized
                  className="size-4 shrink-0 object-contain"
                />
              ),
            },
            {
              value: "DELETED",
              label: "Удалено",
              activeColor: RED,
              icon: (
                <Image
                  src="/images/ui/delete.png"
                  alt=""
                  width={16}
                  height={16}
                  unoptimized
                  className="size-4 shrink-0 object-contain"
                />
              ),
            },
          ]}
          value={statusValue}
          onChange={(next) => {
            const set = next instanceof Set ? next : new Set(next as string[]);
            props.setShowActiveStatus(set.has("ACTIVE"));
            props.setShowDeletedStatus(set.has("DELETED"));
          }}
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Тип контрагента"
        iconSrc="/images/navigation/contacts.png"
        showReset={!(props.showLegalEntities && props.showPersonEntities)}
        onReset={() => {
          props.setShowLegalEntities(true);
          props.setShowPersonEntities(true);
        }}
      >
        <MobileFilterChips
          multiple
          options={[
            { value: "LEGAL", label: "Организация", iconSrc: FILTER_CHIP_ICON_SRC.legal },
            { value: "PERSON", label: "Частное лицо", iconSrc: FILTER_CHIP_ICON_SRC.person },
          ]}
          value={entityValue}
          onChange={(next) => {
            const set = next instanceof Set ? next : new Set(next as string[]);
            props.setShowLegalEntities(set.has("LEGAL"));
            props.setShowPersonEntities(set.has("PERSON"));
          }}
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Банки"
        iconSrc="/images/navigation/categories.png"
        showReset={props.onlyBanks}
        onReset={() => props.setOnlyBanks(false)}
      >
        <MobileFilterChips
          multiple
          options={[{ value: "BANK", label: "Банки", iconSrc: FILTER_CHIP_ICON_SRC.categories }]}
          value={bankValue}
          onChange={(next) => {
            const set = next instanceof Set ? next : new Set(next as string[]);
            props.setOnlyBanks(set.has("BANK"));
          }}
        />
      </FilterSectionTitle>
    </div>
  );
}
