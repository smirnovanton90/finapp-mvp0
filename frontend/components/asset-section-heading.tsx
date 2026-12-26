"use client";

import Image from "next/image";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useState, type ReactNode } from "react";

import { IconButton } from "@/components/ui/icon-button";
import {
  ASSET_SECTION_GRADIENT,
  LIABILITY_SECTION_GRADIENT,
} from "@/lib/gradients";
import { assetSectionIconPath } from "@/lib/image-paths";
import { cn } from "@/lib/utils";

type AssetSectionHeadingProps = {
  sectionId: string;
  title: string;
  amountContent: ReactNode;
  variant: "desktop" | "mobile";
  /** ASSET — синий градиент; LIABILITY — бордовый. */
  kind: "ASSET" | "LIABILITY";
  collapsed: boolean;
  onToggle: () => void;
  /** Карточки раздела под заголовком. */
  children?: ReactNode;
};

export function AssetSectionHeading({
  sectionId,
  title,
  amountContent,
  variant,
  kind,
  collapsed,
  onToggle,
  children,
}: AssetSectionHeadingProps) {
  const [iconFailed, setIconFailed] = useState(false);
  const iconSrc = assetSectionIconPath(sectionId);
  const showIcon = !iconFailed;
  const headerBackground =
    kind === "LIABILITY" ? LIABILITY_SECTION_GRADIENT : ASSET_SECTION_GRADIENT;
  const isMobile = variant === "mobile";
  const showBody = !collapsed && children != null;

  return (
    <div className="relative overflow-visible">
      <div
        className={cn(
          "relative z-0 overflow-visible rounded-lg",
          isMobile
            ? "flex cursor-pointer touch-manipulation select-none flex-col items-stretch gap-1.5 px-3 py-2 active:opacity-90"
            : "flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5"
        )}
        style={{ background: headerBackground }}
        role={isMobile ? "button" : undefined}
        tabIndex={isMobile ? 0 : undefined}
        aria-expanded={!collapsed}
        aria-label={
          isMobile
            ? collapsed
              ? `Развернуть раздел «${title}»`
              : `Свернуть раздел «${title}»`
            : undefined
        }
        onClick={isMobile ? onToggle : undefined}
        onKeyDown={
          isMobile
            ? (event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onToggle();
                }
              }
            : undefined
        }
      >
        {isMobile ? (
          <div className="relative z-[1] flex min-w-0 items-center gap-3">
            {showIcon ? (
              <Image
                src={iconSrc}
                alt=""
                width={48}
                height={48}
                unoptimized
                className="size-12 shrink-0 object-contain select-none"
                onError={() => setIconFailed(true)}
              />
            ) : null}
            <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
              <h2
                className="min-w-0 flex-1 truncate text-xl font-semibold"
                style={{ color: "rgba(255,255,255,0.95)" }}
              >
                {title}
              </h2>
              <div className="inline-flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                {amountContent}
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="relative z-[1] flex min-w-0 max-w-full flex-1 flex-wrap items-center gap-3">
              {showIcon ? (
                <Image
                  src={iconSrc}
                  alt=""
                  width={72}
                  height={72}
                  unoptimized
                  className="size-[4.5rem] shrink-0 object-contain select-none"
                  onError={() => setIconFailed(true)}
                />
              ) : null}
              <h2
                className="min-w-0 max-w-full shrink text-2xl font-medium"
                style={{ color: "rgba(255,255,255,0.95)" }}
              >
                {title}
              </h2>
            </div>
            <div className="relative z-[1] inline-flex flex-wrap items-center justify-end gap-1.5">
              {amountContent}
              <IconButton
                type="button"
                aria-expanded={!collapsed}
                aria-label={collapsed ? "Развернуть раздел" : "Свернуть раздел"}
                onClick={(event) => {
                  event.stopPropagation();
                  onToggle();
                }}
              >
                {collapsed ? <ChevronDown /> : <ChevronUp />}
              </IconButton>
            </div>
          </>
        )}
      </div>

      {showBody ? (
        <div className={cn(isMobile ? "pt-3" : "pt-4")}>{children}</div>
      ) : null}
    </div>
  );
}
