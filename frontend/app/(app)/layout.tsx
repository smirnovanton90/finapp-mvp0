"use client";

import { AppLoadingScreen } from "@/components/app-loading-screen";
import { Sidebar } from "@/components/ui/sidebar";
import { useSidebar } from "@/components/ui/sidebar-context";
import { AppHeader } from "@/components/app-header";
import { MobileFiltersDrawer } from "@/components/mobile-filters-drawer";
import { cn } from "@/lib/utils";
import { AccountingStartGate } from "@/components/accounting-start-gate";
import { signOut, useSession } from "next-auth/react";
import { useRouter, usePathname } from "next/navigation";
import { Fragment, useEffect, useRef, type CSSProperties } from "react";
import { useTheme } from "@/components/theme-provider";
import { APP_BG_GRADIENT, AUTH_BG_GRADIENT_LIGHT } from "@/lib/gradients";
import { PwaInstallPrompt } from "@/components/pwa-install-prompt";
import { MobileFloatingBar } from "@/components/mobile-floating-bar";
import { MobileSectionsTray } from "@/components/mobile-sections-tray";
import {
  MobilePullToRefreshProvider,
  MobilePullToRefreshScroll,
} from "@/components/mobile-pull-to-refresh";
import { MobileWizardOpenProvider, useMobileWizardOpen } from "@/components/mobile-wizard-open-context";
import { MobileSectionsTrayProvider } from "@/components/mobile-sections-tray-context";
import { CONTENT_WIDTH_CLASS } from "@/lib/content-width";
import { useVisualViewportFrame } from "@/hooks/use-visual-viewport-frame";

// Таймаут неактивности: только когда вкладка в фокусе (visible).
// При переключении на другое приложение/вкладку таймер не идёт — разлогин не происходит.
const IDLE_TIMEOUT_MS = 30 * 60 * 1000;

function AppLayoutInner({ children }: { children: React.ReactNode }) {
  const { data: session, status } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const {
    isCollapsed,
    isFilterPanelCollapsed,
    isDesktop,
    mobileFiltersOpen,
  } = useSidebar();
  const mobileWizardOpen = useMobileWizardOpen()?.mobileWizardOpen ?? false;
  const sessionKey = (session?.user as { id?: string })?.id ?? "anon";
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const shellRef = useRef<HTMLDivElement>(null);
  useVisualViewportFrame(shellRef, !isDesktop);
  const isTransactionsPage = pathname === "/transactions" || pathname?.startsWith("/transactions/");
  const isTransactionDetailPage =
    pathname?.startsWith("/transactions/") && (pathname.split("/").filter(Boolean).length === 2);
  const isAssetsPage = pathname === "/assets" || pathname?.startsWith("/assets/");
  const isAssetDetailPage =
    pathname?.startsWith("/assets/") && (pathname.split("/").filter(Boolean).length === 2);
  const isDashboardPage = pathname === "/dashboard" || pathname?.startsWith("/dashboard/");
  const isAssetsPageWithFilters = isAssetsPage && !isAssetDetailPage;
  const isFinancialPlanningPage = pathname === "/financial-planning" || pathname?.startsWith("/financial-planning/");
  const isPlanDetailPage =
    pathname?.startsWith("/financial-planning/") &&
    (pathname.split("/").filter(Boolean).length === 2);
  const isFinancialPlanningListPage = isFinancialPlanningPage && !isPlanDetailPage;
  const isBudgetsPage =
    pathname === "/budgets" ||
    pathname?.startsWith("/budgets/") ||
    pathname === "/goals" ||
    pathname?.startsWith("/goals/");
  const isBudgetDetailPage =
    (pathname?.startsWith("/budgets/") || pathname?.startsWith("/goals/")) &&
    pathname.split("/").filter(Boolean).length === 2;
  const isBudgetsPageWithFilters = isBudgetsPage && !isBudgetDetailPage;
  const isCategoriesPage = pathname === "/categories" || pathname?.startsWith("/categories/");
  const isCounterpartiesPage = pathname === "/counterparties" || pathname?.startsWith("/counterparties/");
  const isAssistantPage = pathname === "/assistant" || pathname?.startsWith("/assistant/");
  const isCabinetPage = pathname === "/cabinet" || pathname?.startsWith("/cabinet/");
  const isSpecialPage = isTransactionsPage || isAssetsPageWithFilters || isFinancialPlanningListPage || isBudgetsPageWithFilters || isCategoriesPage || isCounterpartiesPage || isAssistantPage;
  const filtersOpen = isSpecialPage && !isFilterPanelCollapsed;
  const showFiltersStrip = isSpecialPage && !isCollapsed;
  const asidePadding = 20;
  const collapsedNavWidth = 100;
  const filterPanelWidth = 400;
  const contentMarginLeftDesktop = isCollapsed
    ? asidePadding + collapsedNavWidth + (isSpecialPage && !isFilterPanelCollapsed ? filterPanelWidth : 0)
    : filtersOpen
      ? asidePadding + 300 + filterPanelWidth
      : showFiltersStrip
        ? asidePadding + 300
        : asidePadding + 300;
  const contentMarginLeft = isDesktop ? contentMarginLeftDesktop : 0;

  useEffect(() => {
    // Редирект только при явном unauthenticated, чтобы не выкидывать при кратковременном refetch сессии.
    if (status === "unauthenticated") {
      router.replace("/login");
    }
  }, [status, router]);

  useEffect(() => {
    const err = (session as { error?: string } | null)?.error;
    if (err === "RefreshAccessTokenError") {
      signOut({ callbackUrl: "/login" });
    }
  }, [session]);
  useEffect(() => {
    if (status !== "authenticated") {
      return;
    }

    let timeoutId: number | undefined;
    // Включаем input/change/keyup, чтобы при заполнении полей (ввод, вставка, выбор) таймер сбрасывался.
    const events = [
      "mousemove", "mousedown", "keydown", "keyup",
      "input", "change",
      "scroll", "touchstart",
    ];

    const scheduleSignOut = () => {
      if (timeoutId) window.clearTimeout(timeoutId);
      timeoutId = window.setTimeout(() => {
        signOut({ callbackUrl: "/login" });
      }, IDLE_TIMEOUT_MS);
    };

    const resetTimer = () => {
      if (typeof document === "undefined" || document.visibilityState !== "visible") return;
      scheduleSignOut();
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        scheduleSignOut();
      } else {
        if (timeoutId) {
          window.clearTimeout(timeoutId);
          timeoutId = undefined;
        }
      }
    };

    events.forEach((event) => window.addEventListener(event, resetTimer, { passive: true }));
    document.addEventListener("visibilitychange", onVisibilityChange);
    scheduleSignOut();

    return () => {
      if (timeoutId) window.clearTimeout(timeoutId);
      events.forEach((event) => window.removeEventListener(event, resetTimer));
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [status]);

  if (!session && status !== "loading") {
    return null;
  }

  const mobileCanvasBg = "#000000";

  const loadingContent = (
    <div
      key="app-loading-shell"
      className="relative flex min-h-screen items-center justify-center overflow-hidden"
    >
      {/* Мобилка: сплошной чёрный, как основной canvas — без десктопного градиента. */}
      <div
        key="loading-bg-mobile"
        className="pointer-events-none fixed inset-0 z-0 bg-black md:hidden"
        aria-hidden
      />
      <div
        key="loading-bg-dark"
        className="pointer-events-none fixed inset-0 z-0 hidden transition-opacity duration-700 ease-in-out md:block"
        style={{
          background: APP_BG_GRADIENT,
          opacity: isDark ? 1 : 0,
        }}
        aria-hidden
      />
      <div
        key="loading-bg-light"
        className="pointer-events-none fixed inset-0 z-0 hidden transition-opacity duration-700 ease-in-out md:block"
        style={{
          background: AUTH_BG_GRADIENT_LIGHT,
          opacity: isDark ? 0 : 1,
        }}
        aria-hidden
      />
      <AppLoadingScreen key="loading-screen" compact className="relative z-10" />
    </div>
  );

  return (
    <AccountingStartGate>
      {status === "loading" ? (
        loadingContent
      ) : (
      <div
        ref={shellRef}
        {...(!isDesktop ? { "data-mobile-app-shell": "" } : {})}
        className={cn(
          "overflow-hidden",
          // Десктоп: скролл внутри контента (не у html) — иначе справа классическая дорожка.
          // Мобилка: как .mobile-nav-root в ПОРАКУПИТЬ — fixed inset:0.
          // Клавиатура: interactive-widget=overlays-content — оболочку не сжимаем.
          isDesktop
            ? "relative flex h-dvh max-h-dvh flex-col"
            : "z-[1] flex flex-col overscroll-none"
        )}
        style={
          !isDesktop
            ? ({
                "--app-bg": mobileCanvasBg,
                // На карточке актива / бюджета / транзакции отступ safe-area задаёт сама шапка.
                // Дэшборд / AI теперь используют MobileProfileHeader — safe-area на оболочке.
                paddingTop:
                  isAssetDetailPage ||
                  isBudgetDetailPage ||
                  isTransactionDetailPage ||
                  isPlanDetailPage
                    ? 0
                    : "env(safe-area-inset-top, 0px)",
                paddingLeft: "env(safe-area-inset-left, 0px)",
                paddingRight: "env(safe-area-inset-right, 0px)",
                backgroundColor: mobileCanvasBg,
              } as CSSProperties & Record<"--app-bg", string>)
            : undefined
        }
        key={sessionKey}
      >
        {/* Фон: на мобильной — сплошной, на десктопе — градиент */}
        <div
          key="app-bg-dark"
          className="pointer-events-none fixed inset-0 z-0 transition-opacity duration-700 ease-in-out"
          style={{
            background: !isDesktop ? mobileCanvasBg : APP_BG_GRADIENT,
            opacity: isDark ? 1 : 0,
          }}
        />
        <div
          key="app-bg-light"
          className="pointer-events-none fixed inset-0 z-0 transition-opacity duration-700 ease-in-out"
          style={{
            background: !isDesktop ? mobileCanvasBg : AUTH_BG_GRADIENT_LIGHT,
            opacity: isDark ? 0 : 1,
          }}
        />

        <AppHeader key="app-header" />
        <MobileFiltersDrawer key="mobile-filters-drawer" />
        {!mobileWizardOpen ? (
          <MobileSectionsTray key="mobile-sections-tray" />
        ) : null}
        {!mobileWizardOpen ? (
          <MobileFloatingBar key="mobile-floating-bar" />
        ) : null}
        <PwaInstallPrompt key="pwa-install-prompt" />
        <MobilePullToRefreshProvider
          key="mobile-pull-to-refresh"
          enabled={!isDesktop && !mobileWizardOpen && !mobileFiltersOpen && !isAssistantPage}
        >
        <div
          key="app-main-row"
          className={cn(
            "relative z-10 flex min-h-0 flex-1",
            !isDesktop && "overflow-hidden"
          )}
        >
          <Sidebar key="app-sidebar" />
          <MobilePullToRefreshScroll
            key="app-scroll"
            className={cn(
              // Только margin — иначе при гидрации/скроллбаре анимируется ширина («сужение» экрана).
              "min-h-0 flex-1 transition-[margin-left] duration-300 @container",
              // Десктоп: скролл здесь. AI — свой внутренний скролл.
              isDesktop &&
                (isAssistantPage
                  ? "overflow-hidden"
                  : "scrollbar-app overflow-y-auto overscroll-y-none"),
              // Вертикальное центрирование только на десктопе — на мобиле оно обрезает верхние заголовки.
              // Длинный контент (карточка актива, кабинет) иначе уезжает за верх экрана.
              // Колонка, а не ряд: иначе блок контента сжимается по ширине и прилипает к левому краю.
              isDesktop &&
                !isSpecialPage &&
                !isAssetDetailPage &&
                !isCabinetPage &&
                !isDashboardPage &&
                "flex min-h-full flex-col justify-center",
              !isDesktop && isAssistantPage && "flex min-h-0 flex-col overflow-hidden px-4",
              !isDesktop &&
                !isAssistantPage &&
                "scrollbar-app min-h-0 overflow-y-auto overscroll-y-none px-4"
            )}
            style={
              !isDesktop
                ? {
                    marginLeft: contentMarginLeft,
                    WebkitOverflowScrolling: "touch",
                    overflowAnchor: "none",
                  }
                : {
                    marginLeft: contentMarginLeft,
                    // Тот же градиент, что у fixed-фона, с attachment:fixed —
                    // иначе Windows рисует в gutter чёрный/серый body вместо «прозрачности».
                    background: isDark ? APP_BG_GRADIENT : AUTH_BG_GRADIENT_LIGHT,
                    backgroundAttachment: "fixed",
                  }
            }
            {...((isDesktop || (!isDesktop && !isAssistantPage)) && {
              "data-app-scroll-container": true,
            })}
          >
            {/* Высота панели: 0.75rem от низа + 4rem сама панель. Запас сверху, чтобы последний блок целиком выезжал над ней. */}
            <div
              className={cn("w-full min-w-0", !isDesktop && isAssistantPage && "flex min-h-0 flex-1 flex-col")}
              style={
                // Бар у низа экрана (paddingBottom = safe-area на самой панели).
                !isDesktop && !isAssistantPage
                  ? {
                      paddingBottom:
                        "calc(7.25rem + env(safe-area-inset-bottom, 0px))",
                    }
                  : undefined
              }
            >
            {isSpecialPage ||
            isAssetDetailPage ||
            isBudgetDetailPage ||
            isPlanDetailPage ? (
              <div className={cn("w-full min-w-0", !isDesktop && isAssistantPage && "flex min-h-0 flex-1 flex-col")}>
                {/* Next.js App Router slot может приходить с key=null — keyed Fragment убирает warning. */}
                <Fragment key="app-route-children">{children}</Fragment>
              </div>
            ) : (
              <div className="w-full">
                <div className={CONTENT_WIDTH_CLASS}>
                  <Fragment key="app-route-children">{children}</Fragment>
                </div>
              </div>
            )}
            </div>
          </MobilePullToRefreshScroll>
        </div>
        </MobilePullToRefreshProvider>
      </div>
      )}
    </AccountingStartGate>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <MobileWizardOpenProvider>
      <MobileSectionsTrayProvider>
        <AppLayoutInner>{children}</AppLayoutInner>
      </MobileSectionsTrayProvider>
    </MobileWizardOpenProvider>
  );
}
