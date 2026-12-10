"use client";

import { useMemo } from "react";
import Image from "next/image";
import { MobileFilterChips } from "@/components/mobile-filter-chips";
import { PopularFilterChips } from "@/components/popular-filter-chips";
import { FilterSectionTitle } from "@/components/filter-section-title";
import { AuthInput } from "@/components/ui/auth-input";
import { GREEN, RED } from "@/lib/colors";
import type { CounterpartyIndustryOut } from "@/lib/api";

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
  industries: CounterpartyIndustryOut[];
  selectedIndustryIds: Set<number>;
  setSelectedIndustryIds: (next: Set<number>) => void;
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
    props.sourceFilter.size === 1 && props.sourceFilter.has("added");

  const industryOptions = useMemo(
    () =>
      [...props.industries].sort((a, b) =>
        a.name.localeCompare(b.name, "ru", { sensitivity: "base" })
      ),
    [props.industries]
  );

  return (
    <div className="space-y-7 pb-4">
      <FilterSectionTitle
        title="Название"
        iconSrc="/images/ui/search.png"
        showReset={Boolean(props.nameFilter)}
        onReset={() => props.setNameFilter("")}
      >
        <AuthInput
          type="text"
          placeholder="Начните вводить текст"
          value={props.nameFilter}
          onChange={(e) => props.setNameFilter(e.target.value)}
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Источник"
        iconSrc="/images/ui/edit.png"
        showReset={!sourceIsDefault}
        onReset={() => props.setSourceFilter(new Set(["added"]))}
      >
        <MobileFilterChips
          multiple
          options={[
            { value: "added", label: "Добавленные" },
            { value: "default", label: "По умолчанию" },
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
            { value: "LEGAL", label: "ЮЛ/ИП" },
            { value: "PERSON", label: "ФЛ" },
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
        title="Отрасль"
        iconSrc="/images/navigation/categories.png"
        showReset={props.selectedIndustryIds.size > 0}
        onReset={() => props.setSelectedIndustryIds(new Set())}
      >
        <PopularFilterChips
          options={industryOptions}
          getOptionKey={(industry) => industry.id}
          getOptionLabel={(industry) => industry.name}
          selectedKeys={props.selectedIndustryIds}
          onToggleKey={(key) => {
            const next = new Set(props.selectedIndustryIds);
            const id = Number(key);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            props.setSelectedIndustryIds(next);
          }}
          otherLabel="Другие отрасли"
          searchPlaceholder="Отрасль"
          emptyMessage="Нет отраслей"
        />
      </FilterSectionTitle>
    </div>
  );
}
