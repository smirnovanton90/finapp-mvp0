"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { User } from "lucide-react";
import { fetchUserMe, fetchUserPhotoAsBlob } from "@/lib/api";
import { MobileSearchField } from "@/components/mobile-search-field";
import { useMobileSectionsTray } from "@/components/mobile-sections-tray-context";
import { SearchIcon } from "@/components/search-icon";
import { ACCENT, MODAL_BG } from "@/lib/colors";
import { addIconPath, menuIconPath } from "@/lib/image-paths";
import { triggerHaptic } from "@/lib/haptic";

export function MobileProfileHeader({
  searchOpen = false,
  onToggleSearch,
  searchValue = "",
  onSearchChange,
  searchAriaLabel = "Поиск",
  showSearch = true,
  onAdd,
  addAriaLabel = "Добавить",
  trailing,
}: {
  searchOpen?: boolean;
  onToggleSearch?: () => void;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchAriaLabel?: string;
  /** Показывать кнопку и поле поиска (по умолчанию да). */
  showSearch?: boolean;
  /** Кнопка добавления сущности справа (фиолетовая, 3D-плюс). */
  onAdd?: () => void;
  addAriaLabel?: string;
  /** Доп. действия справа от имени (например список чатов). */
  trailing?: ReactNode;
}) {
  const { data: session } = useSession();
  const [userPhotoUrl, setUserPhotoUrl] = useState<string | null>(null);
  const [firstName, setFirstName] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!session) return;
    let active = true;
    let blobUrl: string | null = null;

    const loadProfile = async () => {
      try {
        const profile = await fetchUserMe();
        if (!active) return;
        const name =
          profile.first_name?.trim() ||
          profile.name?.trim().split(/\s+/)[0] ||
          "";
        setFirstName(name);
        if (!profile.photo_url) return;
        if (profile.photo_url.includes("googleusercontent.com")) {
          setUserPhotoUrl(profile.photo_url);
          return;
        }
        blobUrl = await fetchUserPhotoAsBlob();
        if (active) setUserPhotoUrl(blobUrl);
      } catch {
        if (active) setUserPhotoUrl(null);
      }
    };

    loadProfile();
    return () => {
      active = false;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [session]);

  useEffect(() => {
    if (!showSearch || !searchOpen) return;
    const t = window.setTimeout(() => searchInputRef.current?.focus(), 50);
    return () => window.clearTimeout(t);
  }, [searchOpen, showSearch]);

  const sessionName =
    (session?.user as { name?: string } | undefined)?.name?.trim().split(/\s+/)[0] || "";
  const displayName = firstName || sessionName;
  const avatarLetter = displayName.slice(0, 1).toUpperCase();
  const searchActive = searchOpen || searchValue.trim().length > 0;
  const sectionsTray = useMobileSectionsTray();
  const trayOpen = sectionsTray?.open ?? false;

  return (
    <header data-screen-header className="sticky top-0 z-30 -mx-4 bg-black px-4 pb-2 pt-4">
      <div className="flex items-center gap-3">
        <Link
          href="/cabinet"
          aria-label="Открыть личный кабинет"
          className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-full bg-[rgba(93,95,215,0.22)] text-base font-semibold text-white"
        >
          {userPhotoUrl ? (
            <img src={userPhotoUrl} alt="" className="h-full w-full object-cover" />
          ) : avatarLetter ? (
            avatarLetter
          ) : (
            <User className="size-5" />
          )}
        </Link>
        <p className="min-w-0 flex-1 truncate text-[22px] font-semibold leading-[26px] tracking-[-0.4px] text-white">
          {displayName || "Профиль"}
        </p>
        {trailing}
        {sectionsTray ? (
          <button
            type="button"
            aria-label="Открыть меню разделов"
            aria-expanded={trayOpen}
            aria-haspopup="dialog"
            onPointerDown={() => triggerHaptic()}
            onClick={() => sectionsTray.openTray()}
            className="inline-flex size-9 shrink-0 items-center justify-center bg-transparent active:scale-95"
          >
            <Image
              src={menuIconPath()}
              width={36}
              height={36}
              alt=""
              unoptimized
              className="size-9 object-contain"
            />
          </button>
        ) : null}
        {showSearch && onToggleSearch && onSearchChange ? (
          <button
            type="button"
            aria-label={searchOpen ? "Скрыть поиск" : searchAriaLabel}
            aria-pressed={searchOpen}
            onClick={onToggleSearch}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-[9px] text-white/85 active:scale-95"
            style={{ backgroundColor: searchActive ? ACCENT : MODAL_BG }}
          >
            <SearchIcon size={20} />
          </button>
        ) : null}
        {onAdd ? (
          <button
            type="button"
            aria-label={addAriaLabel}
            onClick={onAdd}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-[9px] active:scale-95"
            style={{ backgroundColor: ACCENT }}
          >
            <Image
              src={addIconPath()}
              width={22}
              height={22}
              alt=""
              unoptimized
              className="size-[22px] object-contain"
            />
          </button>
        ) : null}
      </div>
      {showSearch && searchOpen ? (
        <div className="pt-3">
          <MobileSearchField
            ref={searchInputRef}
            value={searchValue}
            onChange={onSearchChange ?? (() => {})}
            placeholder="Поиск"
            aria-label={searchAriaLabel}
            className="w-full"
          />
        </div>
      ) : null}
    </header>
  );
}
