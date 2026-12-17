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
] as const;

/**
 * Detail route under a filter list page: /assets/[id], /transactions/[id], etc.
 * On these routes the filter panel must be hidden (no filters content), and restored
 * when returning to the list via preserved isFilterPanelCollapsed.
 */
export function isFilterEntityDetailPage(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length !== 2) return false;
  const base = `/${segments[0]}`;
  return (FILTER_PAGES as readonly string[]).includes(base);
}

/** Whether the desktop filter panel slot / strip should be shown for this route. */
export function pageHasFilterPanel(pathname: string | null | undefined): boolean {
  if (!pathname || isFilterEntityDetailPage(pathname)) return false;
  return FILTER_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
