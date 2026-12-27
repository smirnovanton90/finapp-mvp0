/** DOM id for the sidebar filters portal target. Pages with filters render into this element (desktop). */
export const SIDEBAR_FILTERS_SLOT_ID = "sidebar-filters-slot";
/** DOM id for the mobile filters drawer portal target. Used when isDesktop is false. */
export const MOBILE_FILTERS_SLOT_ID = "mobile-filters-slot";

/** List pages that can show the desktop filter panel. */
export const FILTER_PAGES = [
  "/assets",
  "/transactions",
  "/financial-planning",
  "/budgets",
  "/goals",
  "/categories",
  "/counterparties",
  "/reports/plan-fact",
  "/reports/category-plan-fact",
  "/reports/income-expense-by-period",
  "/reports/income-expense-structure",
  "/reports/cashflow-sankey",
  "/reports/assets-dynamics",
  "/reports/capital-structure",
  "/reports/capital-change-factors",
  "/reports/counterparty-settlements",
] as const;

/**
 * Базы маршрутов с full-bleed шапкой деталей (градиент на всю ширину области контента).
 * Включает filter-list сущности + срезы планов.
 */
export const ENTITY_DETAIL_HEADER_PAGES = [
  ...FILTER_PAGES,
  "/plan-snapshots",
] as const;

function detailBasePath(pathname: string): string | null {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length !== 2) return null;
  return `/${segments[0]}`;
}

/**
 * Любая страница деталей с градиентной шапкой: без CONTENT_WIDTH-обёртки,
 * safe-area на шапке, без вертикального центрирования короткого контента.
 */
export function isEntityDetailPage(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const base = detailBasePath(pathname);
  if (!base) return false;
  return (ENTITY_DETAIL_HEADER_PAGES as readonly string[]).includes(base);
}

/**
 * Detail route under a filter list page: /assets/[id], /transactions/[id], etc.
 * On these routes the filter panel must be hidden (no filters content), and restored
 * when returning to the list via preserved isFilterPanelCollapsed.
 */
export function isFilterEntityDetailPage(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const base = detailBasePath(pathname);
  if (!base) return false;
  return (FILTER_PAGES as readonly string[]).includes(base);
}

/** Whether the desktop filter panel slot / strip should be shown for this route. */
export function pageHasFilterPanel(pathname: string | null | undefined): boolean {
  if (!pathname || isFilterEntityDetailPage(pathname)) return false;
  return FILTER_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
