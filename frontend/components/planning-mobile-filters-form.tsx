"use client";

import { useMemo } from "react";
import {
  DIRECTION_CHIP_ACTIVE_COLORS,
  MobileFilterChips,
} from "@/components/mobile-filter-chips";
import { PopularFilterChips } from "@/components/popular-filter-chips";
import { FilterSectionTitle } from "@/components/filter-section-title";
import { FILTER_CHIP_ICON_SRC } from "@/components/quick-filter-chip";
import { AssetItemIcon } from "@/components/asset-item-icon";
import { CategoryIconImage } from "@/components/category-icon-image";
import { CounterpartyIconImage } from "@/components/counterparty-icon-image";
import { MobileAssetSearchOption } from "@/components/mobile-search-option-card";
import { buildCategoryPaths } from "@/components/category-selector";
import { MobileSearchField } from "@/components/mobile-search-field";
import { Switch } from "@/components/ui/switch";
import { ACTIVE_TEXT_DARK, GREEN, RED, SIDEBAR_TEXT_INACTIVE } from "@/lib/colors";
import { formatRubInput, normalizeRubOnBlur } from "@/lib/format-rub";
import { buildCounterpartyDisplayName } from "@/lib/counterparty-utils";
import {
  buildCategoryLookup,
  makeCategoryPathKey,
  type CategoryNode,
} from "@/lib/categories";
import type {
  CounterpartyOut,
  ItemOut,
  TransactionDirection,
} from "@/lib/api";
import { CreatorFilterSection } from "@/components/creator-filter-section";

function countFromMap(
  map: Map<number, number> | Record<number, number> | undefined,
  id: number
) {
  if (!map) return 0;
  if (map instanceof Map) return map.get(id) ?? 0;
  return map[id] ?? 0;
}

function toggleIdInSet(set: Set<number>, id: number) {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export type PlanningMobileFiltersFormProps = {
  selectedDirections: Set<TransactionDirection>;
  setSelectedDirections: (next: Set<TransactionDirection>) => void;
  filterAmountFrom: string;
  setFilterAmountFrom: (next: string | ((prev: string) => string)) => void;
  filterAmountTo: string;
  setFilterAmountTo: (next: string | ((prev: string) => string)) => void;
  items: ItemOut[];
  selectedItemFilterIds: Set<number>;
  setSelectedItemFilterIds: (next: Set<number>) => void;
  itemTxCounts?: Map<number, number> | Record<number, number>;
  getCounterpartyForItemId: (id: number) => CounterpartyOut | null;
  apiBase: string;
  categoryNodes: CategoryNode[];
  selectedCategoryFilterKeys: Set<string>;
  setSelectedCategoryFilterKeys: (next: Set<string>) => void;
  normalizeCategoryValue: (value: string) => string;
  counterparties: CounterpartyOut[];
  selectedCounterpartyFilterIds: Set<number>;
  setSelectedCounterpartyFilterIds: (next: Set<number>) => void;
  counterpartyTxCounts?: Map<number, number> | Record<number, number>;
  commentFilter: string;
  setCommentFilter: (next: string) => void;
  onlyWithOverdue: boolean;
  setOnlyWithOverdue: (next: boolean) => void;
  showActivePlans: boolean;
  setShowActivePlans: (next: boolean) => void;
  showDeletedPlans: boolean;
  setShowDeletedPlans: (next: boolean) => void;
  creatorFilter: Set<string>;
  setCreatorFilter: (next: Set<string>) => void;
};

export function PlanningMobileFiltersForm(props: PlanningMobileFiltersFormProps) {
  const categoryLookup = useMemo(
    () => buildCategoryLookup(props.categoryNodes),
    [props.categoryNodes]
  );

  const itemOptions = useMemo(() => {
    return props.items
      .filter((item) => {
        const count = countFromMap(props.itemTxCounts, item.id);
        return count > 0 || props.selectedItemFilterIds.has(item.id);
      })
      .sort((a, b) => {
        const diff =
          countFromMap(props.itemTxCounts, b.id) - countFromMap(props.itemTxCounts, a.id);
        if (diff !== 0) return diff;
        return a.name.localeCompare(b.name, "ru", { sensitivity: "base" });
      });
  }, [props.items, props.itemTxCounts, props.selectedItemFilterIds]);

  const categoryOptions = useMemo(() => {
    return buildCategoryPaths(props.categoryNodes)
      .map((path) => {
        const key = makeCategoryPathKey(
          props.normalizeCategoryValue(path.l1),
          props.normalizeCategoryValue(path.l2),
          props.normalizeCategoryValue(path.l3)
        );
        return {
          key,
          id: path.categoryId,
          label: path.label,
          leafLabel: path.l3 || path.l2 || path.l1 || path.label,
          l1: path.l1,
        };
      })
      .filter(
        (opt) =>
          props.selectedCategoryFilterKeys.has(opt.key) || Boolean(opt.id)
      )
      .sort((a, b) =>
        a.leafLabel.localeCompare(b.leafLabel, "ru", { sensitivity: "base" })
      );
  }, [
    props.categoryNodes,
    props.normalizeCategoryValue,
    props.selectedCategoryFilterKeys,
  ]);

  const counterpartyOptions = useMemo(() => {
    return props.counterparties
      .filter((cp) => {
        const count = countFromMap(props.counterpartyTxCounts, cp.id);
        return count > 0 || props.selectedCounterpartyFilterIds.has(cp.id);
      })
      .sort((a, b) => {
        const diff =
          countFromMap(props.counterpartyTxCounts, b.id) -
          countFromMap(props.counterpartyTxCounts, a.id);
        if (diff !== 0) return diff;
        return buildCounterpartyDisplayName(a).localeCompare(
          buildCounterpartyDisplayName(b),
          "ru",
          { sensitivity: "base" }
        );
      });
  }, [
    props.counterparties,
    props.counterpartyTxCounts,
    props.selectedCounterpartyFilterIds,
  ]);

  const statusValue = useMemo(() => {
    const values: string[] = [];
    if (props.showActivePlans) values.push("active");
    if (props.showDeletedPlans) values.push("deleted");
    return new Set(values);
  }, [props.showActivePlans, props.showDeletedPlans]);

  return (
    <div className="space-y-7 pb-4">
      <FilterSectionTitle
        title="Вид"
        iconSrc="/images/dashboard-widgets/cashflow.png"
        showReset={props.selectedDirections.size > 0}
        onReset={() => props.setSelectedDirections(new Set())}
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
            {
              value: "TRANSFER",
              label: "Перевод",
              activeColor: DIRECTION_CHIP_ACTIVE_COLORS.TRANSFER,
              iconSrc: FILTER_CHIP_ICON_SRC.transfer,
            },
          ]}
          value={props.selectedDirections}
          onChange={(next) =>
            props.setSelectedDirections(
              next instanceof Set
                ? (next as Set<TransactionDirection>)
                : new Set(next as TransactionDirection[])
            )
          }
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Сумма"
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
        title="Актив / пассив"
        iconSrc="/images/dashboard-widgets/net-worth.png"
        showReset={props.selectedItemFilterIds.size > 0}
        onReset={() => props.setSelectedItemFilterIds(new Set())}
      >
        <PopularFilterChips
          options={itemOptions}
          getOptionKey={(item) => item.id}
          getOptionLabel={(item) => item.name}
          getOptionCount={(item) => countFromMap(props.itemTxCounts, item.id)}
          selectedKeys={props.selectedItemFilterIds}
          onToggleKey={(key) =>
            props.setSelectedItemFilterIds(
              toggleIdInSet(props.selectedItemFilterIds, Number(key))
            )
          }
          otherLabel="Другие"
          otherIconSrc={FILTER_CHIP_ICON_SRC.netWorth}
          searchPlaceholder="Актив / пассив"
          emptyMessage="Нет активов или обязательств"
          renderChipIcon={(item) => (
            <AssetItemIcon
              item={item}
              counterparty={props.getCounterpartyForItemId(item.id)}
              apiBase={props.apiBase}
              size={16}
              fallbackIconColor={ACTIVE_TEXT_DARK}
            />
          )}
          renderSearchOption={(item) => (
            <MobileAssetSearchOption
              item={item}
              counterparty={props.getCounterpartyForItemId(item.id)}
              apiBase={props.apiBase}
            />
          )}
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Категории"
        iconSrc="/images/navigation/categories.png"
        showReset={props.selectedCategoryFilterKeys.size > 0}
        onReset={() => props.setSelectedCategoryFilterKeys(new Set())}
      >
        <PopularFilterChips
          options={categoryOptions}
          getOptionKey={(opt) => opt.key}
          getOptionLabel={(opt) => opt.label}
          getChipLabel={(opt) => opt.leafLabel}
          selectedKeys={props.selectedCategoryFilterKeys}
          onToggleKey={(key) => {
            const next = new Set(props.selectedCategoryFilterKeys);
            const k = String(key);
            if (next.has(k)) next.delete(k);
            else next.add(k);
            props.setSelectedCategoryFilterKeys(next);
          }}
          otherLabel="Другие категории"
          otherIconSrc={FILTER_CHIP_ICON_SRC.categories}
          searchPlaceholder="Категория"
          emptyMessage="Нет категорий"
          renderChipIcon={(opt) =>
            opt.id != null ? (
              <CategoryIconImage
                categoryId={opt.id}
                categoryLookup={categoryLookup}
                apiBase={props.apiBase}
                size={16}
                fallbackIconColor={ACTIVE_TEXT_DARK}
              />
            ) : null
          }
          renderSearchOption={(opt) => (
            <>
              {opt.id != null ? (
                <CategoryIconImage
                  categoryId={opt.id}
                  categoryLookup={categoryLookup}
                  apiBase={props.apiBase}
                  size={32}
                  fallbackIconColor={ACTIVE_TEXT_DARK}
                />
              ) : null}
              <span className="min-w-0 flex-1 break-words text-base">{opt.label}</span>
            </>
          )}
        />
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Контрагенты"
        iconSrc="/images/navigation/contacts.png"
        showReset={props.selectedCounterpartyFilterIds.size > 0}
        onReset={() => props.setSelectedCounterpartyFilterIds(new Set())}
      >
        <PopularFilterChips
          options={counterpartyOptions}
          getOptionKey={(cp) => cp.id}
          getOptionLabel={(cp) => buildCounterpartyDisplayName(cp)}
          getOptionCount={(cp) => countFromMap(props.counterpartyTxCounts, cp.id)}
          selectedKeys={props.selectedCounterpartyFilterIds}
          onToggleKey={(key) =>
            props.setSelectedCounterpartyFilterIds(
              toggleIdInSet(props.selectedCounterpartyFilterIds, Number(key))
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
        showReset={Boolean(props.commentFilter)}
        onReset={() => props.setCommentFilter("")}
      >
        <MobileSearchField
          value={props.commentFilter}
          onChange={props.setCommentFilter}
          placeholder="Начните вводить текст"
          aria-label="Комментарий"
          showSearchIcon={false}
          noTapScale
        />
      </FilterSectionTitle>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-[17px] font-semibold leading-5 text-white">
            Только с просроченными
          </h3>
          <Switch
            checked={props.onlyWithOverdue}
            onCheckedChange={props.setOnlyWithOverdue}
          />
        </div>
      </section>

      <CreatorFilterSection
        value={props.creatorFilter}
        onChange={props.setCreatorFilter}
      />

      <FilterSectionTitle
        title="Статус"
        iconSrc="/images/transaction-status/confirmed.png"
        showReset={!props.showActivePlans || props.showDeletedPlans}
        onReset={() => {
          props.setShowActivePlans(true);
          props.setShowDeletedPlans(false);
        }}
      >
        <MobileFilterChips
          multiple
          options={[
            { value: "active", label: "Активный", activeColor: GREEN, iconSrc: FILTER_CHIP_ICON_SRC.statusActive },
            { value: "deleted", label: "Удалено", activeColor: RED, iconSrc: FILTER_CHIP_ICON_SRC.deleted },
          ]}
          value={statusValue}
          onChange={(next) => {
            const set = next instanceof Set ? next : new Set(next as string[]);
            props.setShowActivePlans(set.has("active"));
            props.setShowDeletedPlans(set.has("deleted"));
          }}
        />
      </FilterSectionTitle>
    </div>
  );
}
