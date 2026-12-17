"use client";

import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  MoreVertical,
  Pencil,
  Plus,
  Trash2,
  User,
} from "lucide-react";
import { CategoryIconImage } from "@/components/category-icon-image";
import { SynonymChipsRow } from "@/components/synonym-chip";
import { UserAddedPortrait } from "@/components/user-added-portrait";
import { IconButton } from "@/components/ui/icon-button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  CATEGORY_MAX_DEPTH,
  countCategoryDescendants,
  type CategoryLookup,
  type CategoryNode,
} from "@/lib/categories";
import {
  ACCENT,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  BACKGROUND_DT,
  GREEN_TRANSACTION,
  MODAL_BG,
  PLACEHOLDER_COLOR_DARK,
  RED,
  TX_HEADER_EXPENSE_BG,
  TX_HEADER_INCOME_BG,
  TX_HEADER_TRANSFER_BG,
} from "@/lib/colors";
import { cn } from "@/lib/utils";

const ICON_SIZE_PX = 64;
const INDENT_PX = 32;
const MUTED = "rgba(255,255,255,0.55)";

function scopeStripeColor(scope: CategoryNode["scope"]) {
  if (scope === "INCOME") return GREEN_TRANSACTION;
  if (scope === "EXPENSE") return RED;
  return ACCENT;
}

function scopeHeaderBg(scope: CategoryNode["scope"]) {
  if (scope === "INCOME") return TX_HEADER_INCOME_BG;
  if (scope === "EXPENSE") return TX_HEADER_EXPENSE_BG;
  return TX_HEADER_TRANSFER_BG;
}

function isCategoryDeleted(node: CategoryNode) {
  return node.enabled === false || Boolean(node.archived_at);
}

export type CategoryCardProps = {
  node: CategoryNode;
  depth: number;
  parentName: string | null;
  categoryLookup: CategoryLookup;
  apiBase: string;
  onAddChild?: (node: CategoryNode, depth: number) => void;
  onEdit?: (node: CategoryNode) => void;
  onDelete?: (node: CategoryNode) => void;
  /** Тап по шапке мобильной карточки (открыть детали). */
  onOpen?: (node: CategoryNode) => void;
  hasChildren?: boolean;
  isExpanded?: boolean;
  onToggleExpand?: (id: number) => void;
  /** Для рекурсивных вложенных мобильных карточек. */
  expandedIds?: Set<number>;
  isFilterActive?: boolean;
  variant?: "desktop" | "mobile";
};

export function CategoryCard({
  node,
  depth,
  parentName,
  categoryLookup,
  apiBase,
  onAddChild,
  onEdit,
  onDelete,
  onOpen,
  hasChildren = Boolean(node.children && node.children.length > 0),
  isExpanded = false,
  onToggleExpand,
  expandedIds,
  isFilterActive = false,
  variant = "desktop",
}: CategoryCardProps) {
  const isDeleted = isCategoryDeleted(node);
  const isUserAdded = node.owner_user_id != null;
  const synonymCount = (node.synonyms ?? []).length;
  const showNestedChildren =
    hasChildren && (isFilterActive || isExpanded) && Boolean(node.children?.length);
  const hasMobileBody = synonymCount > 0 || showNestedChildren;

  if (variant === "mobile") {
    return (
      <article
        className={cn(
          "flex w-full flex-col overflow-hidden rounded-[10px] text-left",
          isDeleted && "opacity-60"
        )}
      >
        <div
          role={onOpen ? "button" : undefined}
          tabIndex={onOpen ? 0 : undefined}
          onClick={onOpen ? () => onOpen(node) : undefined}
          onKeyDown={
            onOpen
              ? (event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onOpen(node);
                  }
                }
              : undefined
          }
          className={cn(
            "flex items-center gap-3 px-4 py-3",
            onOpen && "cursor-pointer active:scale-[0.99] transition-transform"
          )}
          style={{ backgroundColor: scopeHeaderBg(node.scope) }}
        >
          <CategoryIconImage
            categoryId={node.id}
            categoryLookup={categoryLookup}
            apiBase={apiBase}
            size={36}
            className="size-9 shrink-0 rounded-[8px] object-contain"
            fallbackIconColor={ACCENT}
          />
          <div className="min-w-0 flex-1">
            <p
              className="truncate text-base font-semibold leading-[18px]"
              style={{ color: ACTIVE_TEXT_DARK }}
            >
              {node.name}
            </p>
            {parentName ? (
              <p
                className="mt-0.5 truncate text-sm font-normal leading-4"
                style={{ color: MUTED }}
              >
                {parentName}
              </p>
            ) : null}
          </div>
          {isUserAdded ? <UserAddedPortrait size={28} /> : null}
          {hasChildren && !isFilterActive && onToggleExpand ? (
            <button
              type="button"
              aria-expanded={showNestedChildren}
              aria-label={
                showNestedChildren ? "Свернуть подкатегории" : "Развернуть подкатегории"
              }
              className="grid size-9 shrink-0 place-items-center rounded-[9px] active:opacity-80"
              onClick={(event) => {
                event.stopPropagation();
                onToggleExpand(node.id);
              }}
            >
              {showNestedChildren ? (
                <ChevronUp className="size-5" style={{ color: ACTIVE_TEXT_DARK }} />
              ) : (
                <ChevronDown className="size-5" style={{ color: ACTIVE_TEXT_DARK }} />
              )}
            </button>
          ) : null}
        </div>

        {hasMobileBody ? (
          <div
            className="flex flex-col gap-3 px-4 py-3"
            style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
          >
            {synonymCount > 0 ? (
              <SynonymChipsRow synonyms={node.synonyms ?? []} />
            ) : null}
            {showNestedChildren
              ? (node.children ?? []).map((child) => (
                  <CategoryCard
                    key={child.id}
                    node={child}
                    depth={depth + 1}
                    parentName={node.name}
                    categoryLookup={categoryLookup}
                    apiBase={apiBase}
                    onOpen={onOpen}
                    onToggleExpand={onToggleExpand}
                    expandedIds={expandedIds}
                    isExpanded={expandedIds?.has(child.id) ?? false}
                    isFilterActive={isFilterActive}
                    variant="mobile"
                  />
                ))
              : null}
          </div>
        ) : null}
      </article>
    );
  }

  const cardBg = isDeleted ? BACKGROUND_DT : MODAL_BG;
  const textColor = isDeleted ? PLACEHOLDER_COLOR_DARK : ACTIVE_TEXT_DARK;
  const indent = depth * INDENT_PX;

  return (
    <div
      className={cn(
        "relative mb-3 h-auto min-h-0 overflow-hidden rounded-lg",
        onOpen && "cursor-pointer"
      )}
      style={{
        marginLeft: indent,
        width: indent > 0 ? `calc(100% - ${indent}px)` : "100%",
        backgroundColor: cardBg,
      }}
      role={onOpen ? "button" : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen ? () => onOpen(node) : undefined}
      onKeyDown={
        onOpen
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onOpen(node);
              }
            }
          : undefined
      }
    >
      <div
        className="absolute bottom-0 left-0 top-0 w-[7px] rounded-l-md"
        style={{ backgroundColor: scopeStripeColor(node.scope) }}
      />
      <div className="flex min-h-0 items-center gap-4 pb-3 pl-4 pr-3 pt-3">
        {hasChildren && !isFilterActive && onToggleExpand ? (
          <IconButton
            aria-label={isExpanded ? "Свернуть" : "Развернуть"}
            onClick={(event) => {
              event.stopPropagation();
              onToggleExpand(node.id);
            }}
            className="shrink-0"
          >
            {isExpanded ? (
              <ChevronDown className="h-5 w-5" />
            ) : (
              <ChevronRight className="h-5 w-5" />
            )}
          </IconButton>
        ) : (
          <span className="w-8 shrink-0" aria-hidden="true" />
        )}
        <div
          className="flex flex-shrink-0 items-center justify-center"
          style={{
            width: ICON_SIZE_PX,
            height: ICON_SIZE_PX,
            filter: "drop-shadow(0 8px 16px rgba(0,0,0,0.2))",
          }}
        >
          <CategoryIconImage
            categoryId={node.id}
            categoryLookup={categoryLookup}
            apiBase={apiBase}
            size={ICON_SIZE_PX}
            className="h-[64px] w-[64px] object-contain"
            fallbackIconColor={ACCENT}
          />
        </div>
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div className="min-w-0">
            <div
              className={cn("break-words text-lg font-medium", isDeleted && "opacity-70")}
              style={{ color: textColor }}
            >
              {node.name}
            </div>
            {parentName ? (
              <div className="mt-0.5 text-sm">
                <span style={{ color: PLACEHOLDER_COLOR_DARK }}>Родитель </span>
                <span style={{ color: ACTIVE_TEXT_DARK }}>{parentName}</span>
              </div>
            ) : null}
          </div>
          {(node.synonyms ?? []).length > 0 ? (
            <SynonymChipsRow
              synonyms={node.synonyms ?? []}
              className="shrink-0 justify-end"
            />
          ) : null}
        </div>
        <div
          className="flex shrink-0 items-center gap-1"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          {node.owner_user_id != null ? (
            <IconButton
              appearance="inactive"
              aria-label="Добавлено пользователем"
              disabled
            >
              <User className="h-4 w-4" />
            </IconButton>
          ) : null}
          {depth < CATEGORY_MAX_DEPTH - 1 && !isDeleted && onAddChild ? (
            <IconButton
              aria-label="Добавить подкатегорию"
              onClick={() => onAddChild(node, depth)}
            >
              <Plus />
            </IconButton>
          ) : null}
          {!isDeleted && (onEdit || onDelete) ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton aria-label="Открыть меню действий">
                  <MoreVertical />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                {onEdit ? (
                  <DropdownMenuItem onClick={() => onEdit(node)}>
                    <Pencil className="mr-2 h-4 w-4" />
                    Редактировать
                  </DropdownMenuItem>
                ) : null}
                {onDelete ? (
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={() => onDelete(node)}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Удалить
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function CategoryCardList({
  nodes,
  depth,
  parentName,
  categoryLookup,
  apiBase,
  onAddChild,
  onEdit,
  onDelete,
  onOpen,
  expandedIds,
  onToggleExpand,
  isFilterActive,
}: {
  nodes: CategoryNode[];
  depth: number;
  parentName: string | null;
  categoryLookup: CategoryLookup;
  apiBase: string;
  onAddChild: (node: CategoryNode, depth: number) => void;
  onEdit: (node: CategoryNode) => void;
  onDelete: (node: CategoryNode) => void;
  onOpen?: (node: CategoryNode) => void;
  expandedIds: Set<number>;
  onToggleExpand: (id: number) => void;
  isFilterActive: boolean;
}) {
  if (nodes.length === 0) return null;
  return (
    <>
      {nodes.map((node) => {
        const hasChildren = Boolean(node.children && node.children.length > 0);
        const showChildren =
          isFilterActive || (hasChildren && expandedIds.has(node.id));
        return (
          <div key={node.id}>
            <CategoryCard
              node={node}
              depth={depth}
              parentName={parentName}
              categoryLookup={categoryLookup}
              apiBase={apiBase}
              onAddChild={onAddChild}
              onEdit={onEdit}
              onDelete={onDelete}
              onOpen={onOpen}
              hasChildren={hasChildren}
              isExpanded={expandedIds.has(node.id)}
              onToggleExpand={onToggleExpand}
              isFilterActive={isFilterActive}
              variant="desktop"
            />
            {hasChildren && showChildren ? (
              <CategoryCardList
                nodes={node.children!}
                depth={depth + 1}
                parentName={node.name}
                categoryLookup={categoryLookup}
                apiBase={apiBase}
                onAddChild={onAddChild}
                onEdit={onEdit}
                onDelete={onDelete}
                onOpen={onOpen}
                expandedIds={expandedIds}
                onToggleExpand={onToggleExpand}
                isFilterActive={isFilterActive}
              />
            ) : null}
          </div>
        );
      })}
    </>
  );
}

/** Плейсхолдер мобильной карточки категории. */
export function CategoryMobileCardSkeleton() {
  return (
    <div className="flex w-full flex-col overflow-hidden rounded-[10px]" aria-hidden>
      <div className="flex items-center gap-3 px-4 py-3" style={{ backgroundColor: MODAL_BG }}>
        <Skeleton className="size-9 shrink-0 rounded-[8px]" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Skeleton className="h-4 w-2/3 rounded-[4px]" />
          <Skeleton className="h-3 w-2/5 rounded-[4px]" />
        </div>
      </div>
      <div className="flex flex-col gap-2 px-4 py-3" style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}>
        <div
          className="flex w-full flex-col gap-2 rounded-[10px] px-4 py-3"
          style={{ backgroundColor: MODAL_BG }}
        >
          <div className="flex w-full items-center justify-between gap-3">
            <Skeleton className="h-3.5 w-12 rounded-[4px]" />
            <Skeleton className="h-4 w-20 rounded-[4px]" />
          </div>
          <div className="flex w-full items-center justify-between gap-3">
            <Skeleton className="h-3.5 w-24 rounded-[4px]" />
            <Skeleton className="h-4 w-8 rounded-[4px]" />
          </div>
          <div className="flex w-full items-center justify-between gap-3">
            <Skeleton className="h-3.5 w-16 rounded-[4px]" />
            <Skeleton className="h-4 w-28 rounded-[4px]" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Плейсхолдер десктопной карточки категории. */
export function CategoryDesktopCardSkeleton({ depth = 0 }: { depth?: number }) {
  const indent = depth * INDENT_PX;
  return (
    <div
      className="relative mb-3 overflow-hidden rounded-lg"
      style={{
        marginLeft: indent,
        width: indent > 0 ? `calc(100% - ${indent}px)` : "100%",
        backgroundColor: MODAL_BG,
      }}
      aria-hidden
    >
      <div className="absolute bottom-0 left-0 top-0 w-[7px] rounded-l-md bg-white/10" />
      <div className="flex items-center gap-4 pb-3 pl-4 pr-3 pt-3">
        <Skeleton className="size-8 shrink-0 rounded-[9px]" />
        <Skeleton className="size-16 shrink-0 rounded-lg" />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <Skeleton className="h-5 w-2/5 rounded-[4px]" />
          <Skeleton className="h-3.5 w-1/4 rounded-[4px]" />
        </div>
        <Skeleton className="size-9 shrink-0 rounded-[9px]" />
      </div>
    </div>
  );
}

export { countCategoryDescendants };
