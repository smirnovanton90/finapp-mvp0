"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId } from "react";
import { useSidebar } from "@/components/ui/sidebar-context";
import { useMobileWizardOpen } from "@/components/mobile-wizard-open-context";
import { useMobileSectionsTray } from "@/components/mobile-sections-tray-context";
import { IconButton } from "@/components/ui/icon-button";
import { useMobileKeyboardOpen } from "@/hooks/use-mobile-keyboard-open";
import { useMobileOverlayScrollLock } from "@/hooks/use-mobile-overlay-scroll-lock";
import { useMobileSheetSlide } from "@/hooks/use-mobile-sheet-slide";
import { APP_NAV } from "@/lib/app-nav";
import { requestAssistantHome } from "@/lib/assistant-home";
import { ACCENT, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { cn } from "@/lib/utils";
import { MobileTapScale } from "@/components/mobile-tap-scale";
import { triggerHaptic } from "@/lib/haptic";

/**
 * Шторка со всеми разделами: выезжает снизу (кнопка в нижней панели).
 */
export function MobileSectionsTray() {
  const pathname = usePathname();
  const { isDesktop } = useSidebar();
  const mobileWizardOpen = useMobileWizardOpen()?.mobileWizardOpen ?? false;
  const keyboardOpen = useMobileKeyboardOpen();
  const tray = useMobileSectionsTray();
  const open = tray?.open ?? false;
  const setOpen = tray?.setOpen;
  const panelId = useId();
  const { shouldRender, panelClassName, durationMs } = useMobileSheetSlide(
    open,
    320,
    "bottom"
  );

  useMobileOverlayScrollLock(shouldRender);

  useEffect(() => {
    setOpen?.(false);
  }, [pathname, setOpen]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen?.(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  if (isDesktop || keyboardOpen || mobileWizardOpen || !setOpen || !shouldRender) {
    return null;
  }

  const assistantItem = APP_NAV.find((item) => item.href === "/assistant") ?? null;
  const gridItems = APP_NAV.filter((item) => item.href !== "/assistant");

  return (
    <div
      id={panelId}
      role="navigation"
      aria-label="Все разделы"
      aria-modal
      className={cn(
        "fixed inset-0 flex flex-col transition-transform ease-out motion-reduce:transition-none md:hidden",
        panelClassName
      )}
      style={{
        backgroundColor: "#000000",
        zIndex: 120,
        paddingTop: "env(safe-area-inset-top, 0px)",
        transitionDuration: `${durationMs}ms`,
      }}
    >
      <header className="relative flex shrink-0 items-start justify-end p-5 pb-2">
        <IconButton
          type="button"
          aria-label="Закрыть"
          aria-expanded={open}
          aria-controls={panelId}
          onPointerDown={() => triggerHaptic()}
          onClick={() => setOpen(false)}
          appearance="default"
        >
          <Image
            src="/images/chat-controls/close.png"
            alt=""
            width={20}
            height={20}
            unoptimized
            className="size-5 object-contain"
          />
        </IconButton>
      </header>

      <div className="flex min-h-0 flex-1 items-center justify-center px-5 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
        <div className="flex w-full max-w-md flex-col items-center gap-8">
          <div className="grid w-full grid-cols-3 gap-x-4 gap-y-8">
            {gridItems.map((item) => (
              <TrayNavItem
                key={item.href}
                item={item}
                pathname={pathname}
                onNavigate={() => setOpen(false)}
              />
            ))}
          </div>
          {assistantItem ? (
            <TrayNavItem
              item={assistantItem}
              pathname={pathname}
              onNavigate={() => setOpen(false)}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

function TrayNavItem({
  item,
  pathname,
  onNavigate,
}: {
  item: (typeof APP_NAV)[number];
  pathname: string | null;
  onNavigate: () => void;
}) {
  const active =
    pathname === item.href ||
    (pathname?.startsWith(item.href + "/") ?? false);

  return (
    <MobileTapScale className="min-w-0">
      <Link
        href={item.href}
        aria-label={item.label}
        aria-current={active ? "page" : undefined}
        onPointerDown={() => triggerHaptic()}
        onClick={(e) => {
          if (item.href === "/assistant" && active) {
            e.preventDefault();
            requestAssistantHome();
          }
          onNavigate();
        }}
        className="flex flex-col items-center gap-2.5 px-1 py-1"
      >
        <span className="relative flex size-[4.5rem] items-center justify-center">
          {active ? (
            <span
              aria-hidden
              className="pointer-events-none absolute inset-0 rounded-2xl"
              style={{
                background:
                  "radial-gradient(ellipse 70% 65% at 50% 40%, rgba(127, 92, 255, 0.45) 0%, transparent 72%)",
                filter: "blur(6px)",
              }}
            />
          ) : null}
          <picture className="relative z-[1] flex">
            {item.href === "/assistant" ? (
              <source
                media="(prefers-reduced-motion: no-preference)"
                srcSet="/images/navigation/assistant-blink.webp"
              />
            ) : null}
            <Image
              src={item.iconSrc}
              width={56}
              height={56}
              alt=""
              unoptimized
              className="size-14 object-contain"
            />
          </picture>
        </span>
        <span
          className="w-full text-center text-[15px] font-medium leading-tight whitespace-normal"
          style={{ color: active ? ACCENT : PLACEHOLDER_COLOR_DARK }}
        >
          {item.shortLabel}
        </span>
      </Link>
    </MobileTapScale>
  );
}
