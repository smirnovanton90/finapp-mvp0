"use client";

import Image from "next/image";
import {
  DIRECTION_CHIP_ACTIVE_COLORS,
  MobileFilterChips,
} from "@/components/mobile-filter-chips";
import { FilterSectionTitle } from "@/components/filter-section-title";
import { FILTER_CHIP_ICON_SRC } from "@/components/quick-filter-chip";
import { MobileSearchField } from "@/components/mobile-search-field";
import { GREEN, RED } from "@/lib/colors";

export type CategoriesMobileFiltersFormProps = {
  nameFilter: string;
  setNameFilter: (next: string) => void;
  scopeFilter: Set<string>;
  setScopeFilter: (next: Set<string>) => void;
  sourceFilter: Set<string>;
  setSourceFilter: (next: Set<string>) => void;
  showActiveStatus: boolean;
  setShowActiveStatus: (next: boolean) => void;
  showDeletedStatus: boolean;
  setShowDeletedStatus: (next: boolean) => void;
};

export function CategoriesMobileFiltersForm(props: CategoriesMobileFiltersFormProps) {
  const statusValue = new Set<string>([
    ...(props.showActiveStatus ? ["active"] : []),
    ...(props.showDeletedStatus ? ["deleted"] : []),
  ]);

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
        title="Вид"
        iconSrc="/images/dashboard-widgets/cashflow.png"
        showReset={props.scopeFilter.size > 0}
        onReset={() => props.setScopeFilter(new Set())}
      >
        <MobileFilterChips
          multiple
          options={[
            {
              value: "INCOME",
              label: "Доход",
              activeColor: DIRECTION_CHIP_ACTIVE_COLORS.INCOME,
              iconSrc: FILTER_CHIP_ICON_SRC.income,
            },
            {
              value: "EXPENSE",
              label: "Расход",
              activeColor: DIRECTION_CHIP_ACTIVE_COLORS.EXPENSE,
              iconSrc: FILTER_CHIP_ICON_SRC.expense,
            },
          ]}
          value={props.scopeFilter}
          onChange={(next) =>
            props.setScopeFilter(
              next instanceof Set ? next : new Set(next as string[])
            )
          }
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Источник"
        iconSrc="/images/navigation/settings.png"
        showReset={props.sourceFilter.size > 0}
        onReset={() => props.setSourceFilter(new Set())}
      >
        <MobileFilterChips
          multiple
          options={[
            { value: "default", label: "Системные", iconSrc: FILTER_CHIP_ICON_SRC.settings },
            { value: "added", label: "Мои", iconSrc: FILTER_CHIP_ICON_SRC.creator },
            { value: "finatik", label: "Финатик", iconSrc: FILTER_CHIP_ICON_SRC.finatik },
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
              value: "active",
              label: "Действующий",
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
              value: "deleted",
              label: "Удаленный",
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
            props.setShowActiveStatus(set.has("active"));
            props.setShowDeletedStatus(set.has("deleted"));
          }}
        />
      </FilterSectionTitle>
    </div>
  );
}
