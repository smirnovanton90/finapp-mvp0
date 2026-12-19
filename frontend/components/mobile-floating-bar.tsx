"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import Image from "next/image";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useSidebar } from "@/components/ui/sidebar-context";
import { useMobileSectionsTray } from "@/components/mobile-sections-tray-context";
import { useMobileKeyboardOpen } from "@/hooks/use-mobile-keyboard-open";
import { useStableSafeAreaBottom } from "@/hooks/use-stable-safe-area-bottom";
import { lockMobileShellFullHeight, resetDocumentScroll } from "@/lib/ios-viewport";
import { cn } from "@/lib/utils";
import { ACCENT, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { APP_NAV_BY_HREF } from "@/lib/app-nav";
import { requestAssistantHome } from "@/lib/assistant-home";
import { menuIconPath } from "@/lib/image-paths";
import { MobileTapScale } from "@/components/mobile-tap-scale";
import { ChatUnreadBadge } from "@/components/chat-unread-context";
import { triggerHaptic } from "@/lib/haptic";

const DASHBOARD = APP_NAV_BY_HREF["/dashboard"];
const ASSETS = APP_NAV_BY_HREF["/assets"];
const TRANSACTIONS = APP_NAV_BY_HREF["/transactions"];
const ASSISTANT = APP_NAV_BY_HREF["/assistant"];

function isPathActive(pathname: string | null, href: string) {
  return pathname === href || (pathname?.startsWith(href + "/") ?? false);
}

function NavButton({
  href,
  icon,
  label,
  active,
  className,
  onClick,
  badge,
}: {
  href: string;
  icon: string;
  label: string;
  active: boolean;
  className?: string;
  onClick?: (e: MouseEvent<HTMLAnchorElement>) => void;
  badge?: boolean;
}) {
  const color = active ? ACCENT : PLACEHOLDER_COLOR_DARK;
  return (
    <MobileTapScale className={cn("flex h-full min-w-0", className)}>
      <Link
        href={href}
        aria-label={label}
        aria-current={active ? "page" : undefined}
        className={cn(
          "relative flex h-full min-w-0 flex-1 items-center justify-center rounded-xl px-0.5 py-2 transition-colors",
          "hover:bg-white/8"
        )}
        style={{ color }}
        onPointerDown={() => triggerHaptic()}
        onClick={onClick}
      >
        {active ? (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-1 rounded-xl"
            style={{
              background:
                "radial-gradient(ellipse 70% 65% at 50% 40%, rgba(127, 92, 255, 0.55) 0%, rgba(127, 92, 255, 0.18) 55%, transparent 75%)",
              filter: "blur(6px)",
            }}
          />
        ) : null}
        <span className="relative z-[1] flex size-8 shrink-0 items-center justify-center">
          <Image
            src={icon}
            width={32}
            height={32}
            alt=""
            unoptimized
            className="size-8 object-contain object-center"
          />
          {badge ? <ChatUnreadBadge /> : null}
        </span>
      </Link>
    </MobileTapScale>
  );
}

/**
 * Нижняя навигация: absolute в fixed-оболочке.
 * При клавиатуре (кроме поиска в шапке) скрываем — на iOS fixed/absolute
 * иначе «всплывает» над клавиатурой и залипает. После blur — remount.
 *
 * Порядок: Дэшборд · Активы · Меню разделов (центр, крупнее) · Транзакции · ИИ
 */
export function MobileFloatingBar() {
  const pathname = usePathname();
  const { isDesktop } = useSidebar();
  const sectionsTray = useMobileSectionsTray();
  const keyboardOpen = useMobileKeyboardOpen();
  const safeBottom = useStableSafeAreaBottom();
  const safeBottomCss =
    safeBottom == null ? "env(safe-area-inset-bottom, 0px)" : `${safeBottom}px`;
  const [mountKey, setMountKey] = useState(0);
  const wasKeyboardOpen = useRef(false);

  const keepBarForSearch =
    typeof document !== "undefined" &&
    document.activeElement instanceof HTMLElement &&
    Boolean(document.activeElement.closest("[data-keep-mobile-bar]"));

  useEffect(() => {
    if (wasKeyboardOpen.current && !keyboardOpen) {
      wasKeyboardOpen.current = false;
      const shell = document.querySelector<HTMLElement>("[data-mobile-app-shell]");
      const relock = () => {
        resetDocumentScroll();
        lockMobileShellFullHeight(shell);
      };
      relock();
      // Remount панели после того, как iOS успеет вернуть полный viewport.
      const remountTimer = window.setTimeout(() => {
        relock();
        setMountKey((k) => k + 1);
      }, 400);
      const timers = [50, 150, 350, 600, 1000].map((ms) =>
        window.setTimeout(relock, ms)
      );
      return () => {
        window.clearTimeout(remountTimer);
        timers.forEach(clearTimeout);
      };
    }
    wasKeyboardOpen.current = keyboardOpen;
  }, [keyboardOpen]);

  if (isDesktop) return null;
  if (keyboardOpen && !keepBarForSearch) return null;

  const isAssets = isPathActive(pathname, ASSETS.href);
  const isDashboard = isPathActive(pathname, DASHBOARD.href);
  const isAssistant = isPathActive(pathname, ASSISTANT.href);
  const isTransactions = isPathActive(pathname, TRANSACTIONS.href);
  const trayOpen = sectionsTray?.open ?? false;

  const centerButtonClass = cn(
    "relative flex h-14 w-14 shrink-0 items-center justify-center mx-1 rounded-xl",
    "transition-transform duration-150 ease-out active:scale-90 motion-reduce:transition-none"
  );

  return (
    <div key={mountKey}>
      {/* Градиент под меню — не на ИИ: там свой fade только над полем ввода */}
      {!isAssistant ? (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 z-20"
          style={{
            height: `calc(7.5rem + ${safeBottomCss})`,
            background:
              "linear-gradient(to top, #000000 0%, #000000 42%, rgba(0, 0, 0, 0.88) 58%, rgba(0, 0, 0, 0.45) 78%, transparent 100%)",
          }}
          aria-hidden
        />
      ) : null}
      <nav
        data-mobile-bottom-nav=""
        className={cn(
          "absolute bottom-0 z-30 flex min-h-16 flex-col justify-center px-3 pt-1",
          "left-[calc(0.75rem+env(safe-area-inset-left,0px))]",
          "right-[calc(0.75rem+env(safe-area-inset-right,0px))]",
          "rounded-[12px] border-0 shadow-none outline-none"
        )}
        style={{
          backgroundColor: "transparent",
          paddingBottom: safeBottomCss,
        }}
        aria-label="Основная навигация"
      >
        <div className="relative grid grid-cols-5 items-stretch rounded-xl">
          <NavButton
            href={DASHBOARD.href}
            icon={DASHBOARD.iconSrc}
            label={DASHBOARD.shortLabel}
            active={!!isDashboard}
          />
          <NavButton
            href={ASSETS.href}
            icon={ASSETS.iconSrc}
            label={ASSETS.shortLabel}
            active={!!isAssets}
          />
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
            <MobileTapScale>
              <button
                type="button"
                aria-label="Открыть меню разделов"
                aria-expanded={trayOpen}
                aria-haspopup="dialog"
                className={centerButtonClass}
                onPointerDown={() => triggerHaptic()}
                onClick={() => sectionsTray?.openTray()}
              >
                {trayOpen ? (
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-1 rounded-xl"
                    style={{
                      background:
                        "radial-gradient(ellipse 70% 65% at 50% 40%, rgba(127, 92, 255, 0.55) 0%, rgba(127, 92, 255, 0.18) 55%, transparent 75%)",
                      filter: "blur(6px)",
                    }}
                  />
                ) : null}
                <Image
                  src={menuIconPath()}
                  width={44}
                  height={44}
                  alt=""
                  unoptimized
                  className="relative z-[1] size-11 object-contain"
                />
              </button>
            </MobileTapScale>
          </div>
          <NavButton
            href={TRANSACTIONS.href}
            icon={TRANSACTIONS.iconSrc}
            label={TRANSACTIONS.shortLabel}
            active={!!isTransactions}
            className="col-start-4"
          />
          <NavButton
            href={ASSISTANT.href}
            icon={ASSISTANT.iconSrc}
            label={ASSISTANT.shortLabel}
            active={!!isAssistant}
            badge
            onClick={(e) => {
              if (!isAssistant) return;
              e.preventDefault();
              requestAssistantHome();
            }}
          />
        </div>
      </nav>
    </div>
  );
}
