"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef } from "react";
import Image from "next/image";
import { useSidebar } from "@/components/ui/sidebar-context";
import { useMobileWizardOpen } from "@/components/mobile-wizard-open-context";
import { useMobileKeyboardOpen } from "@/hooks/use-mobile-keyboard-open";
import { useStableSafeAreaBottom } from "@/hooks/use-stable-safe-area-bottom";
import { cn } from "@/lib/utils";
import { ACCENT, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { MobileTapScale } from "@/components/mobile-tap-scale";
import { triggerHaptic } from "@/lib/haptic";

const ASSETS_HREF = "/assets";
const TRANSACTIONS_HREF = "/transactions";
const DASHBOARD_HREF = "/dashboard";
const ASSISTANT_HREF = "/assistant";
const ADD_ASSET_HREF = "/assets?openCreate=1";
const ADD_TRANSACTION_HREF = "/transactions?openCreate=1";

function NavButton({
  href,
  icon,
  label,
  active,
  className,
}: {
  href: string;
  icon: string;
  label: string;
  active: boolean;
  className?: string;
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
        </span>
      </Link>
    </MobileTapScale>
  );
}

/**
 * Нижняя навигация как в ПОРАКУПИТЬ (gap + safe-area).
 * absolute внутри fixed-оболочки; safe-area — стабильный кэш (не живой env после клавиатуры).
 * При клавиатуре скрывается.
 */
export function MobileFloatingBar() {
  const pathname = usePathname();
  const { isDesktop } = useSidebar();
  const mobileWizard = useMobileWizardOpen();
  const keyboardOpen = useMobileKeyboardOpen();
  const safeBottom = useStableSafeAreaBottom();
  const addButtonRef = useRef<HTMLAnchorElement | HTMLButtonElement>(null);
  const bottomInset = `calc(0.875rem + ${safeBottom}px)`;
  // Поиск в шапке (MobileSearchField) не должен прятать нижнюю навигацию.
  const keepBarForSearch =
    typeof document !== "undefined" &&
    document.activeElement instanceof HTMLElement &&
    Boolean(document.activeElement.closest("[data-keep-mobile-bar]"));

  if (isDesktop || (keyboardOpen && !keepBarForSearch)) return null;

  const isAssets =
    pathname === ASSETS_HREF || (pathname?.startsWith(ASSETS_HREF + "/") ?? false);
  const isDashboard =
    pathname === DASHBOARD_HREF || (pathname?.startsWith(DASHBOARD_HREF + "/") ?? false);
  const isAssistant =
    pathname === ASSISTANT_HREF || (pathname?.startsWith(ASSISTANT_HREF + "/") ?? false);
  const isTransactions =
    pathname === TRANSACTIONS_HREF ||
    (pathname?.startsWith(TRANSACTIONS_HREF + "/") ?? false);
  /** На экране Активы "+" добавляет актив, иначе — транзакцию. На экране Транзакции — анимация расширения кнопки. */
  const addHref = pathname === ASSETS_HREF ? ADD_ASSET_HREF : ADD_TRANSACTION_HREF;
  const addLabel = pathname === ASSETS_HREF ? "Добавить актив" : "Добавить транзакцию";
  const useExpandAnimation = isTransactions && mobileWizard?.setExpandOrigin;

  const handleAddClick = (e: React.MouseEvent) => {
    if (!useExpandAnimation || !mobileWizard?.setExpandOrigin) return;
    e.preventDefault();
    const target = addButtonRef.current;
    if (!target) return;
    const rect = target.getBoundingClientRect();
    mobileWizard.setExpandOrigin({
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
    });
  };

  const addButtonClass = cn(
    "flex h-14 w-14 shrink-0 items-center justify-center rounded-full mx-1",
    "border border-white/20 bg-[#7F5CFF]/70 text-white/90 shadow-[0_6px_18px_rgba(127,92,255,0.4),inset_0_1px_0_rgba(255,255,255,0.2)] backdrop-blur-xl",
    "transition-[transform,background-color,box-shadow] duration-150 ease-out hover:bg-[#7F5CFF]/85 hover:shadow-[0_8px_22px_rgba(127,92,255,0.52),inset_0_1px_0_rgba(255,255,255,0.28)] active:scale-90 motion-reduce:transition-none"
  );

  return (
    <>
      {/* Градиент под меню — не на ИИ: там свой fade только над полем ввода */}
      {!isAssistant ? (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 z-20"
          style={{
            height: `calc(8.5rem + ${safeBottom}px)`,
            background:
              "linear-gradient(to top, #000000 0%, #000000 42%, rgba(0, 0, 0, 0.88) 58%, rgba(0, 0, 0, 0.45) 78%, transparent 100%)",
          }}
          aria-hidden
        />
      ) : null}
      <nav
        className={cn(
          "absolute z-30 flex min-h-16 flex-col justify-center px-3 pb-1",
          "left-[calc(0.75rem+env(safe-area-inset-left,0px))]",
          "right-[calc(0.75rem+env(safe-area-inset-right,0px))]",
          "rounded-[12px] border-0 shadow-none outline-none"
        )}
        style={{ backgroundColor: "transparent", bottom: bottomInset }}
        aria-label="Основная навигация"
      >
        <div className="relative grid grid-cols-5 items-stretch rounded-xl">
          <NavButton
            href={DASHBOARD_HREF}
            icon="/images/navigation/dashboard.png"
            label="Дэшборд"
            active={!!isDashboard}
          />
          <NavButton
            href={ASSETS_HREF}
            icon="/images/navigation/assets.png"
            label="Активы"
            active={!!isAssets}
          />
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
            <MobileTapScale>
              {useExpandAnimation ? (
                <button
                  ref={addButtonRef as React.RefObject<HTMLButtonElement>}
                  type="button"
                  aria-label={addLabel}
                  className={addButtonClass}
                  onPointerDown={() => triggerHaptic()}
                  onClick={handleAddClick}
                >
                  <Image src="/images/navigation/add.png" width={30} height={30} alt="" unoptimized className="size-[30px]" />
                </button>
              ) : (
                <Link
                  ref={addButtonRef as React.RefObject<HTMLAnchorElement>}
                  href={addHref}
                  aria-label={addLabel}
                  className={addButtonClass}
                  onPointerDown={() => triggerHaptic()}
                >
                  <Image src="/images/navigation/add.png" width={30} height={30} alt="" unoptimized className="size-[30px]" />
                </Link>
              )}
            </MobileTapScale>
          </div>
          <NavButton
            href={TRANSACTIONS_HREF}
            icon="/images/navigation/transactions.png"
            label="Транзакции"
            active={!!isTransactions}
            className="col-start-4"
          />
          <NavButton
            href={ASSISTANT_HREF}
            icon="/images/navigation/assistant.png"
            label="ИИ"
            active={!!isAssistant}
          />
        </div>
      </nav>
    </>
  );
}
