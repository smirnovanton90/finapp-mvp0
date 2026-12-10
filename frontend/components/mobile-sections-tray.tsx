"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useSidebar } from "@/components/ui/sidebar-context";
import { useMobileWizardOpen } from "@/components/mobile-wizard-open-context";
import { useMobileKeyboardOpen } from "@/hooks/use-mobile-keyboard-open";
import { APP_NAV } from "@/lib/app-nav";
import { requestAssistantHome } from "@/lib/assistant-home";
import { ACCENT, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { cn } from "@/lib/utils";
import { MobileTapScale } from "@/components/mobile-tap-scale";
import { triggerHaptic } from "@/lib/haptic";

/**
 * Верхняя шторка со всеми разделами: раскрывается на весь экран,
 * иконки без подложек, сетка по центру по вертикали.
 */
export function MobileSectionsTray() {
  const pathname = usePathname();
  const { isDesktop } = useSidebar();
  const mobileWizardOpen = useMobileWizardOpen()?.mobileWizardOpen ?? false;
  const keyboardOpen = useMobileKeyboardOpen();
  const [open, setOpen] = useState(false);
  const panelId = useId();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (isDesktop || keyboardOpen || mobileWizardOpen) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-40 md:hidden">
      {/* Полноэкранная шторка */}
      <div
        id={panelId}
        role="navigation"
        aria-label="Все разделы"
        aria-hidden={!open}
        className={cn(
          "fixed inset-0 flex flex-col bg-black",
          "transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none",
          open
            ? "pointer-events-auto translate-y-0 opacity-100"
            : "pointer-events-none -translate-y-full opacity-0"
        )}
      >
        <div
          className="flex shrink-0 justify-center"
          style={{ paddingTop: "max(0.35rem, env(safe-area-inset-top, 0px))" }}
        >
          <MobileTapScale>
            <button
              type="button"
              aria-label="Свернуть меню разделов"
              aria-expanded={open}
              aria-controls={panelId}
              onPointerDown={() => triggerHaptic()}
              onClick={() => setOpen(false)}
              className={cn(
                "inline-flex h-6 min-w-[3.25rem] items-center justify-center rounded-full",
                "border border-white/12 bg-white/5 px-2.5 text-white/75",
                "active:scale-95"
              )}
            >
              <ChevronDown className="size-3.5 rotate-180" strokeWidth={2.25} />
            </button>
          </MobileTapScale>
        </div>

        <div className="flex min-h-0 flex-1 items-center justify-center px-4 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
          <div className="grid w-full max-w-sm grid-cols-3 gap-x-3 gap-y-6">
            {APP_NAV.map((item) => {
              const active =
                pathname === item.href ||
                (pathname?.startsWith(item.href + "/") ?? false);
              return (
                <MobileTapScale key={item.href} className="min-w-0">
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
                      setOpen(false);
                    }}
                    className="flex flex-col items-center gap-2 px-1 py-1"
                  >
                    <span className="relative flex size-14 items-center justify-center">
                      {active ? (
                        <span
                          aria-hidden
                          className="pointer-events-none absolute inset-0 rounded-xl"
                          style={{
                            background:
                              "radial-gradient(ellipse 70% 65% at 50% 40%, rgba(127, 92, 255, 0.45) 0%, transparent 72%)",
                            filter: "blur(5px)",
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
                          width={40}
                          height={40}
                          alt=""
                          unoptimized
                          className="size-10 object-contain"
                        />
                      </picture>
                    </span>
                    <span
                      className="w-full truncate text-center text-[12px] font-medium leading-tight"
                      style={{ color: active ? ACCENT : PLACEHOLDER_COLOR_DARK }}
                    >
                      {item.shortLabel}
                    </span>
                  </Link>
                </MobileTapScale>
              );
            })}
          </div>
        </div>
      </div>

      {/* Карточка, чуть выглядывающая сверху экрана */}
      {!open ? (
        <div className="pointer-events-auto flex justify-center">
          <MobileTapScale>
            <button
              type="button"
              aria-label="Открыть меню разделов"
              aria-expanded={false}
              aria-controls={panelId}
              onPointerDown={() => triggerHaptic()}
              onClick={() => setOpen(true)}
              className={cn(
                "relative flex w-[7.5rem] flex-col items-center justify-end",
                "rounded-b-[14px] border border-t-0 border-white/12",
                "bg-[#1A1A1A] text-white/70 shadow-[0_8px_20px_rgba(0,0,0,0.45)]",
                "active:scale-[0.98]"
              )}
              style={{
                // Уходит под верхний край + safe-area, снизу чуть выглядывает.
                height: "calc(env(safe-area-inset-top, 0px) + 1.35rem)",
                marginTop: 0,
                paddingBottom: "0.35rem",
              }}
            >
              <span
                aria-hidden
                className="mb-1 h-1 w-8 rounded-full bg-white/25"
              />
              <ChevronDown className="size-3.5 opacity-80" strokeWidth={2.25} />
            </button>
          </MobileTapScale>
        </div>
      ) : null}
    </div>
  );
}
