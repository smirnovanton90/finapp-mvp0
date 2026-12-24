"use client";

import { useMemo } from "react";
import {
  DIRECTION_CHIP_ACTIVE_COLORS,
  MobileFilterChips,
} from "@/components/mobile-filter-chips";
import { PopularFilterChips } from "@/components/popular-filter-chips";
import { FilterSectionTitle } from "@/components/filter-section-title";
import { FILTER_CHIP_ICON_SRC } from "@/components/quick-filter-chip";
import { CategoryIconImage } from "@/components/category-icon-image";
import { CounterpartyIconImage } from "@/components/counterparty-icon-image";
import { buildCategoryPaths } from "@/components/category-selector";
import { MobileSearchField } from "@/components/mobile-search-field";
import { ACTIVE_TEXT_DARK, GREEN, RED, SIDEBAR_TEXT_INACTIVE } from "@/lib/colors";
import { formatRubInput, normalizeRubOnBlur } from "@/lib/format-rub";
import { buildCounterpartyDisplayName } from "@/lib/counterparty-utils";
import { buildCategoryLookup, type CategoryNode } from "@/lib/categories";
import type { CounterpartyOut, GoalPeriod } from "@/lib/api";
import { GOAL_PERIOD_LABELS } from "@/lib/goal-period";
import { CreatorFilterSection } from "@/components/creator-filter-section";

export type BudgetDirectionFilter = "INCOME" | "EXPENSE";

function toggleIdInArray(ids: number[], id: number) {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}

export type GoalsMobileFiltersFormProps = {
  filterName: string;
  setFilterName: (next: string) => void;
  filterDirection: Set<BudgetDirectionFilter>;
  setFilterDirection: (next: Set<BudgetDirectionFilter>) => void;
  filterAmountFrom: string;
  setFilterAmountFrom: (next: string | ((prev: string) => string)) => void;
  filterAmountTo: string;
  setFilterAmountTo: (next: string | ((prev: string) => string)) => void;
  filterPeriod: Set<GoalPeriod>;
  setFilterPeriod: (next: Set<GoalPeriod>) => void;
  categoryNodes: CategoryNode[];
  filterCategoryIds: number[];
  setFilterCategoryIds: (next: number[]) => void;
  counterparties: CounterpartyOut[];
  filterCounterpartyIds: number[];
  setFilterCounterpartyIds: (next: number[]) => void;
  filterComment: string;
  setFilterComment: (next: string) => void;
  filterStatus: Set<string>;
  setFilterStatus: (next: Set<string>) => void;
  apiBase: string;
  creatorFilter: Set<string>;
  setCreatorFilter: (next: Set<string>) => void;
};

export function GoalsMobileFiltersForm(props: GoalsMobileFiltersFormProps) {
  const categoryLookup = useMemo(
    () => buildCategoryLookup(props.categoryNodes),
    [props.categoryNodes]
  );

  const categoryOptions = useMemo(() => {
    return buildCategoryPaths(props.categoryNodes)
      .filter((path) => path.categoryId != null)
      .map((path) => ({
        id: path.categoryId as number,
        label: path.label,
        leafLabel: path.l3 || path.l2 || path.l1 || path.label,
        l1: path.l1,
      }))
      .sort((a, b) =>
        a.leafLabel.localeCompare(b.leafLabel, "ru", { sensitivity: "base" })
      );
  }, [props.categoryNodes]);

  const selectedCategoryKeys = useMemo(
    () => new Set<string | number>(props.filterCategoryIds),
    [props.filterCategoryIds]
  );
  const selectedCounterpartyKeys = useMemo(
    () => new Set<string | number>(props.filterCounterpartyIds),
    [props.filterCounterpartyIds]
  );

  const statusIsDefault =
    props.filterStatus.size === 1 && props.filterStatus.has("active");

  return (
    <div className="space-y-7 pb-4">
      <FilterSectionTitle
        title="Название"
        iconSrc="/images/ui/search.png"
        showReset={Boolean(props.filterName)}
        onReset={() => props.setFilterName("")}
      >
        <MobileSearchField
          value={props.filterName}
          onChange={props.setFilterName}
          placeholder="Начните вводить текст"
          aria-label="Название"
          showSearchIcon={false}
          noTapScale
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Вид"
        iconSrc="/images/dashboard-widgets/cashflow.png"
        showReset={props.filterDirection.size > 0}
        onReset={() => props.setFilterDirection(new Set())}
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
          value={props.filterDirection}
          onChange={(next) =>
            props.setFilterDirection(
              next instanceof Set
                ? (next as Set<BudgetDirectionFilter>)
                : new Set(next as BudgetDirectionFilter[])
            )
          }
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Частота"
        iconSrc="/images/assistant-prompts/scheduled.png"
        showReset={props.filterPeriod.size > 0}
        onReset={() => props.setFilterPeriod(new Set())}
      >
        <MobileFilterChips
          multiple
          options={(Object.keys(GOAL_PERIOD_LABELS) as GoalPeriod[]).map((value) => ({
            value,
            label: GOAL_PERIOD_LABELS[value],
          }))}
          value={props.filterPeriod}
          defaultIconSrc={FILTER_CHIP_ICON_SRC.period}
          onChange={(next) =>
            props.setFilterPeriod(
              next instanceof Set
                ? (next as Set<GoalPeriod>)
                : new Set(next as GoalPeriod[])
            )
          }
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Сумма бюджета"
        iconSrc="/images/assets/deposit.png"
        showReset={Boolean(props.filterAmountFrom || props.filterAmountTo)}
        onReset={() => {
          props.setFilterAmountFrom("");
          props.setFilterAmountTo("");
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <div className="min-w-0 flex-1 basis-0">
            <MobileSearchField
              value={props.filterAmountFrom}
              onChange={(next) => props.setFilterAmountFrom(formatRubInput(next))}
              onBlur={() => props.setFilterAmountFrom((prev) => normalizeRubOnBlur(prev))}
              placeholder="От"
              aria-label="Сумма от"
              inputMode="decimal"
              showSearchIcon={false}
              noTapScale
            />
          </div>
          <span className="shrink-0" style={{ color: SIDEBAR_TEXT_INACTIVE }}>
            —
          </span>
          <div className="min-w-0 flex-1 basis-0">
            <MobileSearchField
              value={props.filterAmountTo}
              onChange={(next) => props.setFilterAmountTo(formatRubInput(next))}
              onBlur={() => props.setFilterAmountTo((prev) => normalizeRubOnBlur(prev))}
              placeholder="До"
              aria-label="Сумма до"
              inputMode="decimal"
              showSearchIcon={false}
              noTapScale
            />
          </div>
        </div>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Категории"
        iconSrc="/images/navigation/categories.png"
        showReset={props.filterCategoryIds.length > 0}
        onReset={() => props.setFilterCategoryIds([])}
      >
        <PopularFilterChips
          options={categoryOptions}
          getOptionKey={(opt) => opt.id}
          getOptionLabel={(opt) => opt.label}
          getChipLabel={(opt) => opt.leafLabel}
          selectedKeys={selectedCategoryKeys}
          onToggleKey={(key) =>
            props.setFilterCategoryIds(toggleIdInArray(props.filterCategoryIds, Number(key)))
          }
          otherLabel="Другие категории"
          otherIconSrc={FILTER_CHIP_ICON_SRC.categories}
          searchPlaceholder="Категория"
          emptyMessage="Нет категорий"
          renderChipIcon={(opt) => (
            <CategoryIconImage
              categoryId={opt.id}
              categoryLookup={categoryLookup}
              apiBase={props.apiBase}
              size={16}
              fallbackIconColor={ACTIVE_TEXT_DARK}
            />
          )}
          renderSearchOption={(opt) => (
            <>
              <CategoryIconImage
                categoryId={opt.id}
                categoryLookup={categoryLookup}
                apiBase={props.apiBase}
                size={32}
                fallbackIconColor={ACTIVE_TEXT_DARK}
              />
              <span className="min-w-0 flex-1 break-words text-base">{opt.label}</span>
            </>
          )}
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Контрагенты"
        iconSrc="/images/navigation/contacts.png"
        showReset={props.filterCounterpartyIds.length > 0}
        onReset={() => props.setFilterCounterpartyIds([])}
      >
        <PopularFilterChips
          options={props.counterparties}
          getOptionKey={(cp) => cp.id}
          getOptionLabel={(cp) => buildCounterpartyDisplayName(cp)}
          selectedKeys={selectedCounterpartyKeys}
          onToggleKey={(key) =>
            props.setFilterCounterpartyIds(
              toggleIdInArray(props.filterCounterpartyIds, Number(key))
            )
          }
          otherLabel="Другие контрагенты"
          otherIconSrc={FILTER_CHIP_ICON_SRC.contacts}
          searchPlaceholder="Контрагент"
          emptyMessage="Нет контрагентов"
          renderChipIcon={(cp) => (
            <CounterpartyIconImage
              counterparty={cp}
              apiBase={props.apiBase}
              size={16}
              fallbackIconColor={ACTIVE_TEXT_DARK}
            />
          )}
          renderSearchOption={(cp) => (
            <>
              <CounterpartyIconImage
                counterparty={cp}
                apiBase={props.apiBase}
                size={32}
                fallbackIconColor={ACTIVE_TEXT_DARK}
              />
              <span className="min-w-0 flex-1 break-words text-base">
                {buildCounterpartyDisplayName(cp)}
              </span>
            </>
          )}
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Комментарий"
        iconSrc="/images/ui/comment.png"
        showReset={Boolean(props.filterComment)}
        onReset={() => props.setFilterComment("")}
      >
        <MobileSearchField
          value={props.filterComment}
          onChange={props.setFilterComment}
          placeholder="Начните вводить текст"
          aria-label="Комментарий"
          showSearchIcon={false}
          noTapScale
        />
      </FilterSectionTitle>

      <CreatorFilterSection
        value={props.creatorFilter}
        onChange={props.setCreatorFilter}
      />

      <FilterSectionTitle
        title="Статус"
        iconSrc="/images/transaction-status/confirmed.png"
        showReset={!statusIsDefault}
        onReset={() => props.setFilterStatus(new Set(["active"]))}
      >
        <MobileFilterChips
          multiple
          options={[
            { value: "active", label: "Активный", activeColor: GREEN, iconSrc: FILTER_CHIP_ICON_SRC.statusActive },
            { value: "deleted", label: "Удалено", activeColor: RED, iconSrc: FILTER_CHIP_ICON_SRC.deleted },
          ]}
          value={props.filterStatus}
          onChange={(next) =>
            props.setFilterStatus(
              next instanceof Set ? next : new Set(next as string[])
            )
          }
        />
      </FilterSectionTitle>
    </div>
  );
}
