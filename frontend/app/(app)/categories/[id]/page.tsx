"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { AppLoadingScreen } from "@/components/app-loading-screen";
import { CategoryCard } from "@/components/category-card";
import { CategoryIconImage } from "@/components/category-icon-image";
import { DetailActionsBar } from "@/components/detail-actions-bar";
import { MobileAddCategoryWizard } from "@/components/mobile-add-category-wizard";
import { MobileCategoryEditScreen } from "@/components/mobile-category-edit-screen";
import { MobileCategoryFieldEditor } from "@/components/mobile-category-field-editor";
import {
  type CategoryFieldId,
} from "@/components/mobile-category-fields";
import { TappableField } from "@/components/mobile-tappable-field";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { SynonymChipsRow } from "@/components/synonym-chip";
import { IconButton } from "@/components/ui/icon-button";
import { Switch } from "@/components/ui/switch";
import { useSidebar } from "@/components/ui/sidebar-context";
import {
  API_BASE,
  deleteCategory,
  fetchCategories,
  updateCategoryVisibility,
} from "@/lib/api";
import {
  CATEGORY_MAX_DEPTH,
  buildCategoryLookup,
  countCategoryDescendants,
  findCategoryNode,
  type CategoryNode,
} from "@/lib/categories";
import {
  ACCENT,
  ACTIVE_TEXT_DARK,
  PLACEHOLDER_COLOR_DARK,
  RED,
  TX_HEADER_EXPENSE_BG,
  TX_HEADER_INCOME_BG,
  TX_HEADER_TRANSFER_BG,
} from "@/lib/colors";
import { CONTENT_WIDTH_CLASS } from "@/lib/content-width";
import {
  detailBodyClass,
  detailHeaderContentClass,
  detailHeaderGradientClass,
  detailHeaderGradientStyle,
  detailHeaderPaddingTop,
  detailHeaderShellClass,
  detailPageMainClass,
} from "@/lib/detail-header-layout";
import {
  TX_DETAIL_HEADER_GRADIENT_EXPENSE,
  TX_DETAIL_HEADER_GRADIENT_INCOME,
  TX_DETAIL_HEADER_GRADIENT_TRANSFER,
  headerGradientWithoutBlackBase,
} from "@/lib/gradients";
import {
  addIconPath,
  deleteIconPath,
  editIconPath,
  transactionsNavIconPath,
} from "@/lib/image-paths";
import { cn } from "@/lib/utils";

const surfaceClass = "relative rounded-lg overflow-hidden border-0 outline-none w-full";

function scopeHeaderBg(scope: CategoryNode["scope"]) {
  if (scope === "INCOME") return TX_HEADER_INCOME_BG;
  if (scope === "EXPENSE") return TX_HEADER_EXPENSE_BG;
  return TX_HEADER_TRANSFER_BG;
}

function scopeHeroGradient(scope: CategoryNode["scope"]) {
  if (scope === "INCOME") return TX_DETAIL_HEADER_GRADIENT_INCOME;
  if (scope === "EXPENSE") return TX_DETAIL_HEADER_GRADIENT_EXPENSE;
  return TX_DETAIL_HEADER_GRADIENT_TRANSFER;
}

export default function CategoryDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { isDesktop: viewportIsDesktop } = useSidebar();
  /** Карточка категории: на desktop тот же UI, что на mobile. */
  const isDesktop = false;
  const categoryId = Number(params?.id);

  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteCascade, setDeleteCascade] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [editScreenOpen, setEditScreenOpen] = useState(false);
  const [editingField, setEditingField] = useState<CategoryFieldId | null>(null);
  const [addChildOpen, setAddChildOpen] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<number>>(() => new Set());

  const categoryLookup = useMemo(
    () => buildCategoryLookup(categories),
    [categories]
  );

  const category = useMemo(
    () => (Number.isFinite(categoryId) ? findCategoryNode(categories, categoryId) : null),
    [categories, categoryId]
  );

  const load = useCallback(async (silent = false) => {
    if (!Number.isFinite(categoryId)) {
      setError("Категория не найдена");
      setLoading(false);
      return;
    }
    if (!silent) setLoading(true);
    setError(null);
    try {
      const data = await fetchCategories({
        includeArchived: true,
        noCache: true,
      });
      setCategories(data);
      if (!findCategoryNode(data, categoryId)) {
        setError("Категория не найдена");
      }
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Не удалось загрузить категорию"
      );
    } finally {
      if (!silent) setLoading(false);
    }
  }, [categoryId]);

  useEffect(() => {
    void load();
  }, [load]);

  usePullToRefresh(() => load(true));

  const path = category ? categoryLookup.idToPath.get(category.id) ?? [] : [];
  const depth = Math.max(0, path.length - 1);
  const parentId = category?.parent_id ?? null;
  const parentNode =
    parentId != null ? findCategoryNode(categories, parentId) : null;
  const parentPath = parentNode
    ? categoryLookup.idToPath.get(parentNode.id) ?? []
    : [];
  const grandparentName =
    parentPath.length > 1 ? parentPath[parentPath.length - 2] : null;
  const isDeleted =
    category != null && (category.enabled === false || Boolean(category.archived_at));
  const isGlobal = category?.owner_user_id == null;
  const childCount = category?.children?.length ?? 0;
  const descendantCount = category ? countCategoryDescendants(category) : 0;
  const canAddChild = !isDeleted && depth < CATEGORY_MAX_DEPTH - 1;
  const canEditFields = !isDeleted;
  const headerBg = category ? scopeHeaderBg(category.scope) : TX_HEADER_TRANSFER_BG;
  const heroGradientRaw = category
    ? scopeHeroGradient(category.scope)
    : TX_DETAIL_HEADER_GRADIENT_TRANSFER;
  const heroGradient = viewportIsDesktop
    ? headerGradientWithoutBlackBase(heroGradientRaw)
    : heroGradientRaw;
  const sourceLabel = isGlobal ? "Системная" : "Добавлена вами";

  const backButton = (
    <IconButton variant="ghost" size="icon" asChild aria-label="К категориям">
      <Link href="/categories" className="text-white/90 hover:text-white active:scale-90">
        <Image
          src="/images/navigation/expand.png"
          width={20}
          height={20}
          alt=""
          unoptimized
          className="size-5 rotate-90"
        />
      </Link>
    </IconButton>
  );

  const openFieldEdit = (field: CategoryFieldId) => {
    if (isDeleted) return;
    if (field === "name") return;
    if (field === "scope" && isGlobal) return;
    setEditScreenOpen(false);
    setEditingField(field);
  };

  const toggleExpand = useCallback((id: number) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const confirmDelete = async () => {
    if (!category || actionBusy) return;
    setActionBusy(true);
    try {
      if (isGlobal) {
        await updateCategoryVisibility(category.id, false, {
          cascade: deleteCascade,
        });
      } else {
        await deleteCategory(category.id, { cascade: deleteCascade });
      }
      setDeleteOpen(false);
      router.push("/categories");
    } finally {
      setActionBusy(false);
    }
  };

  const deleteConfirmMessage = (
    <span className="flex flex-col items-center gap-3">
      <span>
        {descendantCount > 0
          ? `Удалить категорию «${category?.name}»?`
          : isGlobal
            ? "Категория будет скрыта"
            : "Действие нельзя отменить."}
      </span>
      {descendantCount > 0 ? (
        <label
          htmlFor="detail-delete-cascade"
          className="flex w-full max-w-xs items-center justify-between gap-3 text-left text-sm"
          style={{ color: ACTIVE_TEXT_DARK }}
        >
          <span>Удалить также все дочерние категории</span>
          <Switch
            id="detail-delete-cascade"
            checked={deleteCascade}
            onCheckedChange={setDeleteCascade}
          />
        </label>
      ) : null}
    </span>
  );

  const actionsBar =
    category && !isDeleted ? (
      <DetailActionsBar
        actions={[
          {
            key: "edit",
            label: "Изменить",
            ariaLabel: "Редактировать",
            iconSrc: editIconPath(),
            iconPx: 30,
            disabled: actionBusy,
            onClick: () => {
              setEditingField(null);
              setEditScreenOpen(true);
            },
          },
          ...(canAddChild
            ? [
                {
                  key: "add-child",
                  label: "Подкатегория",
                  ariaLabel: "Добавить подкатегорию",
                  iconSrc: addIconPath(),
                  iconPx: 28,
                  disabled: actionBusy,
                  onClick: () => {
                    setAddChildOpen(true);
                  },
                },
              ]
            : []),
          {
            key: "delete",
            label: "Удалить",
            ariaLabel: deleteOpen ? "Скрыть подтверждение удаления" : "Удалить",
            iconSrc: deleteIconPath(),
            disabled: actionBusy,
            onClick: () => {
              setDeleteCascade(true);
              setDeleteOpen((open) => !open);
            },
          },
        ]}
        confirmOpen={deleteOpen}
        onConfirmOpenChange={setDeleteOpen}
        confirmMessage={deleteConfirmMessage}
        onConfirm={() => void confirmDelete()}
        confirmBusy={actionBusy}
      />
    ) : null;

  if (error && !category) {
    return (
      <main className={`${CONTENT_WIDTH_CLASS} py-12 text-center`} style={{ color: RED }}>
        {error}
        <div className="mt-4 flex justify-center">{backButton}</div>
      </main>
    );
  }

  if (loading || !category) {
    return <AppLoadingScreen />;
  }

  const parentCard = parentNode ? (
    <section className="flex flex-col gap-3">
      <h2
        className="text-lg font-medium"
        style={{ color: ACTIVE_TEXT_DARK }}
      >
        Родительская категория
      </h2>
      <CategoryCard
        node={parentNode}
        depth={Math.max(0, parentPath.length - 1)}
        parentName={grandparentName}
        categoryLookup={categoryLookup}
        apiBase={API_BASE}
        variant="mobile"
        onOpen={(node) => router.push(`/categories/${node.id}`)}
      />
    </section>
  ) : null;

  const synonymsCard = (
    <section
      className={cn(surfaceClass, "flex flex-col gap-3 px-4 py-4")}
      style={{ backgroundColor: headerBg }}
    >
      <div className="flex items-center justify-between gap-2">
        <h2
          className="min-w-0 truncate text-lg font-medium"
          style={{ color: ACTIVE_TEXT_DARK }}
        >
          Синонимы
        </h2>
        {canEditFields ? (
          <button
            type="button"
            aria-label="Добавить синоним"
            className="grid size-9 shrink-0 place-items-center rounded-[4px] transition-transform active:scale-90"
            style={{ backgroundColor: ACCENT }}
            onClick={() => openFieldEdit("synonyms")}
          >
            <Image
              src={addIconPath()}
              alt=""
              width={22}
              height={22}
              unoptimized
              className="size-[22px] object-contain"
              draggable={false}
            />
          </button>
        ) : null}
      </div>
      <TappableField
        ariaLabel="Изменить синонимы"
        disabled={!canEditFields}
        onClick={canEditFields ? () => openFieldEdit("synonyms") : undefined}
        className="w-full"
      >
        {(category.synonyms ?? []).length > 0 ? (
          <SynonymChipsRow synonyms={category.synonyms ?? []} />
        ) : (
          <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
            Нет синонимов
          </p>
        )}
      </TappableField>
    </section>
  );

  const transactionsNav = (
    <Link
      href={`/transactions?category_id=${category.id}&openFilters=1`}
      className={cn(
        surfaceClass,
        "asset-tx-nav-shimmer",
        "flex w-full items-center gap-3 px-4 py-4 active:opacity-90"
      )}
    >
      <Image
        src={transactionsNavIconPath()}
        alt=""
        width={28}
        height={28}
        unoptimized
        className="size-7 shrink-0 object-contain"
        aria-hidden
      />
      <h3
        className="min-w-0 flex-1 truncate text-lg font-medium"
        style={{ color: ACTIVE_TEXT_DARK }}
      >
        Транзакции
      </h3>
      <ChevronRight
        className="size-5 shrink-0"
        strokeWidth={2}
        style={{ color: PLACEHOLDER_COLOR_DARK }}
        aria-hidden
      />
    </Link>
  );

  const openAddChild = () => {
    if (!canAddChild) return;
    setAddChildOpen(true);
  };

  const childrenCard =
    childCount > 0 || canAddChild ? (
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2
            className="min-w-0 truncate text-lg font-medium"
            style={{ color: ACTIVE_TEXT_DARK }}
          >
            Дочерние категории
          </h2>
          {canAddChild ? (
            <button
              type="button"
              aria-label="Добавить дочернюю категорию"
              className="grid size-9 shrink-0 place-items-center rounded-[4px] transition-transform active:scale-90"
              style={{ backgroundColor: ACCENT }}
              onClick={openAddChild}
            >
              <Image
                src={addIconPath()}
                alt=""
                width={22}
                height={22}
                unoptimized
                className="size-[22px] object-contain"
                draggable={false}
              />
            </button>
          ) : null}
        </div>
        {childCount > 0 ? (
          <div className="flex flex-col gap-3">
            {(category.children ?? []).map((child) => (
              <CategoryCard
                key={child.id}
                node={child}
                depth={depth + 1}
                parentName={category.name}
                categoryLookup={categoryLookup}
                apiBase={API_BASE}
                variant="mobile"
                onOpen={(node) => router.push(`/categories/${node.id}`)}
                isExpanded={expandedIds.has(child.id)}
                onToggleExpand={toggleExpand}
                expandedIds={expandedIds}
                onAddChild={
                  isDesktop
                    ? (node, childDepth) =>
                        router.push(
                          `/categories?addParent=${node.id}&depth=${childDepth}`
                        )
                    : undefined
                }
                onEdit={
                  isDesktop
                    ? (node) => router.push(`/categories?edit=${node.id}`)
                    : undefined
                }
                onDelete={undefined}
              />
            ))}
          </div>
        ) : (
          <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
            Нет дочерних категорий
          </p>
        )}
      </section>
    ) : null;

  const heroIcon = (
    <TappableField
      ariaLabel="Изменить иконку"
      disabled={!canEditFields}
      onClick={canEditFields ? () => openFieldEdit("icon") : undefined}
    >
      <div
        className={cn(
          "grid place-items-center overflow-hidden",
          isDesktop ? "h-24 w-24" : "h-20 w-20"
        )}
      >
        <CategoryIconImage
          categoryId={category.id}
          categoryLookup={categoryLookup}
          apiBase={API_BASE}
          size={isDesktop ? 88 : 72}
          className={cn(
            "object-contain",
            isDesktop ? "size-[88px]" : "size-[72px]"
          )}
          fallbackIconColor={ACCENT}
        />
      </div>
    </TappableField>
  );

  const metaFooter = (
    <div
      className="flex flex-col gap-1.5 text-center text-sm"
      style={{ color: PLACEHOLDER_COLOR_DARK }}
    >
      {path.length > 1 ? <div>{path.join(" / ")}</div> : null}
      <div>Источник: {sourceLabel.toLocaleLowerCase("ru")}</div>
      {isDeleted ? <div>Категория скрыта или удалена</div> : null}
    </div>
  );

  if (!isDesktop) {
    return (
      <main className={detailPageMainClass(viewportIsDesktop)}>
        <div className="relative mx-auto flex w-full flex-col">
          <div
            data-screen-header
            className={detailHeaderShellClass(viewportIsDesktop)}
            style={{ paddingTop: detailHeaderPaddingTop(viewportIsDesktop) }}
          >
            <div
              aria-hidden
              className={detailHeaderGradientClass(false)}
              style={{
                ...detailHeaderGradientStyle(viewportIsDesktop, false),
                background: heroGradient,
              }}
            />
            <div className={detailHeaderContentClass(viewportIsDesktop)}>
              <div className="pointer-events-auto relative z-10 flex min-h-9 items-center justify-center">
                <div className="absolute left-0 top-1/2 -translate-y-1/2">{backButton}</div>
              </div>
              <div className="pointer-events-auto relative z-10 flex flex-col items-center px-2 text-center">
                {heroIcon}
                <h1
                  className="mt-3 max-w-full break-words text-[22px] font-semibold leading-[26px] tracking-[-0.4px]"
                  style={{ color: ACTIVE_TEXT_DARK }}
                >
                  {category.name}
                </h1>
              </div>
            </div>
          </div>

          <div className={detailBodyClass(viewportIsDesktop, "gap-4")}>
            {actionsBar}
            {transactionsNav}
            {synonymsCard}
            {parentCard}
            {childrenCard}
            {metaFooter}
          </div>
        </div>

        <MobileCategoryEditScreen
          open={editScreenOpen}
          category={category}
          categoryNodes={categories}
          onClose={() => setEditScreenOpen(false)}
          onSaved={async () => {
            await load(true);
          }}
        />
        <MobileCategoryFieldEditor
          open={editingField != null}
          field={editingField}
          category={category}
          categoryNodes={categories}
          onClose={() => setEditingField(null)}
          onSaved={async () => {
            await load(true);
          }}
        />
        <MobileAddCategoryWizard
          open={addChildOpen}
          onClose={() => setAddChildOpen(false)}
          parentId={category.id}
          parentName={category.name}
          parentDepth={depth}
          parentScope={category.scope}
          onSuccess={async (created) => {
            await load(true);
            router.push(`/categories/${created.id}`);
          }}
        />
      </main>
    );
  }

  return (
    <main className={cn("min-h-screen py-8", CONTENT_WIDTH_CLASS)}>
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center justify-between">{backButton}</div>

        <div className="flex flex-col items-center text-center">
          {heroIcon}
          <h1 className="mt-4 text-2xl font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
            {category.name}
          </h1>
        </div>

        {actionsBar}
        {transactionsNav}
        {synonymsCard}
        {parentCard}
        {childrenCard}
        {metaFooter}
      </div>

      <MobileCategoryEditScreen
        open={editScreenOpen}
        category={category}
        categoryNodes={categories}
        onClose={() => setEditScreenOpen(false)}
        onSaved={async () => {
          await load(true);
        }}
      />
      <MobileCategoryFieldEditor
        open={editingField != null}
        field={editingField}
        category={category}
        categoryNodes={categories}
        onClose={() => setEditingField(null)}
        onSaved={async () => {
          await load(true);
        }}
      />
      <MobileAddCategoryWizard
        open={addChildOpen}
        onClose={() => setAddChildOpen(false)}
        parentId={category.id}
        parentName={category.name}
        parentDepth={depth}
        parentScope={category.scope}
        onSuccess={async (created) => {
          await load(true);
          router.push(`/categories/${created.id}`);
        }}
      />
    </main>
  );
}
