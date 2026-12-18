"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";

import { EmptyState } from "@/components/empty-state";
import { MobilePlanSnapshotLabelEditor } from "@/components/mobile-plan-snapshot-label-editor";
import { MobileProfileHeader } from "@/components/mobile-profile-header";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { MobileTapScale } from "@/components/mobile-tap-scale";
import {
  PlanSnapshotCard,
  PlanSnapshotCardSkeleton,
} from "@/components/plan-snapshot-card";
import { Button } from "@/components/ui/button";
import {
  createPlanSnapshot,
  fetchPlanSnapshots,
  type PlanSnapshotListItem,
} from "@/lib/api";
import {
  ACCENT,
  MODAL_BG,
  PLACEHOLDER_COLOR_DARK,
  RED,
} from "@/lib/colors";
import { CONTENT_WIDTH_CLASS } from "@/lib/content-width";
import { compareIconPath } from "@/lib/image-paths";
import {
  MOBILE_SHEET_BUTTON_CLASS,
  MOBILE_SHEET_GLASS_BUTTON_STYLE,
  MOBILE_SHEET_PRIMARY_BUTTON_STYLE,
} from "@/lib/mobile-sheet-button-styles";
import {
  formatSnapshotAsOf,
  formatSnapshotCardTitle,
} from "@/lib/plan-snapshot-labels";
import { cn } from "@/lib/utils";

export default function PlanSnapshotsPage() {
  const { data: session, status } = useSession();
  const router = useRouter();

  const [snapshots, setSnapshots] = useState<PlanSnapshotListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [compareMode, setCompareMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const load = useCallback(
    async (silent = false) => {
      if (status !== "authenticated" || !session) {
        setLoading(false);
        return;
      }
      if (!silent) setLoading(true);
      setError(null);
      try {
        const rows = await fetchPlanSnapshots({
          ensure_baselines: true,
          limit: 200,
        });
        setSnapshots(rows);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Не удалось загрузить срезы плана");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [session, status]
  );

  useEffect(() => {
    void load();
  }, [load]);

  usePullToRefresh(() => load(true));

  const visible = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("ru");
    if (!q) return snapshots;
    return snapshots.filter((snap) => {
      const title = formatSnapshotCardTitle(snap).toLocaleLowerCase("ru");
      const when = formatSnapshotAsOf(snap.as_of).toLocaleLowerCase("ru");
      const label = (snap.label ?? "").toLocaleLowerCase("ru");
      const comment = (snap.comment ?? "").toLocaleLowerCase("ru");
      return (
        title.includes(q) ||
        when.includes(q) ||
        label.includes(q) ||
        comment.includes(q)
      );
    });
  }, [search, snapshots]);

  const exitCompareMode = () => {
    setCompareMode(false);
    setSelectedIds([]);
  };

  const toggleSelect = (snap: PlanSnapshotListItem) => {
    setSelectedIds((prev) => {
      if (prev.includes(snap.id)) {
        return prev.filter((id) => id !== snap.id);
      }
      if (prev.length >= 2) return prev;
      return [...prev, snap.id];
    });
  };

  const openCompare = () => {
    if (selectedIds.length !== 2) return;
    const [firstId, secondId] = selectedIds;
    const first = snapshots.find((s) => s.id === firstId);
    const second = snapshots.find((s) => s.id === secondId);
    if (!first || !second) return;

    // По умолчанию: от более раннего среза к более позднему.
    const ordered =
      new Date(first.as_of).getTime() <= new Date(second.as_of).getTime()
        ? [first.id, second.id]
        : [second.id, first.id];
    router.push(`/plan-snapshots/compare?from=${ordered[0]}&to=${ordered[1]}`);
  };

  const canCompare = snapshots.length >= 2;

  return (
    <div className="min-h-screen">
      <div
        className={cn(
          CONTENT_WIDTH_CLASS,
          "pt-0",
          compareMode && "pb-20"
        )}
      >
        <MobileProfileHeader
          searchOpen={searchOpen}
          onToggleSearch={() => {
            setSearchOpen((open) => {
              if (open) setSearch("");
              return !open;
            });
          }}
          searchValue={search}
          onSearchChange={setSearch}
          searchAriaLabel="Поиск срезов плана"
          onAdd={compareMode ? undefined : () => setCreateOpen(true)}
          addAriaLabel="Зафиксировать срез плана"
          beforeAdd={
            canCompare ? (
              <button
                type="button"
                aria-label={compareMode ? "Выйти из сравнения" : "Сравнить срезы"}
                aria-pressed={compareMode}
                onClick={() => {
                  if (compareMode) {
                    exitCompareMode();
                    return;
                  }
                  setCompareMode(true);
                  setSelectedIds([]);
                }}
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-[9px] text-white/85 active:scale-95"
                style={{ backgroundColor: compareMode ? ACCENT : MODAL_BG }}
              >
                <Image
                  src={compareIconPath()}
                  width={22}
                  height={22}
                  alt=""
                  unoptimized
                  className="size-[22px] object-contain"
                />
              </button>
            ) : null
          }
          below={
            compareMode ? (
              <p
                className="mt-2 text-sm font-medium leading-5"
                style={{ color: PLACEHOLDER_COLOR_DARK }}
              >
                Выберите два среза — покажем только отличия.
              </p>
            ) : null
          }
        />

        {error ? (
          <p className="mb-3 text-sm" style={{ color: RED }}>
            {error}
          </p>
        ) : null}

        {loading ? (
          <div
            className="mt-8 flex flex-col gap-3"
            aria-busy
            aria-label="Загрузка срезов плана"
          >
            {[1, 2, 3].map((idx) => (
              <PlanSnapshotCardSkeleton key={idx} />
            ))}
          </div>
        ) : snapshots.length === 0 ? (
          <div className="mt-8">
            <EmptyState message="Пока нет срезов плана. Нажмите «+», чтобы зафиксировать текущую версию." />
          </div>
        ) : visible.length === 0 ? (
          <div className="mt-8">
            <EmptyState message="Нет срезов по поисковому запросу." />
          </div>
        ) : (
          <div className="mt-8 flex flex-col gap-3">
            {visible.map((snap) => {
              const selectedIndex = selectedIds.indexOf(snap.id);
              const selected = selectedIndex >= 0;
              return (
                <PlanSnapshotCard
                  key={snap.id}
                  snapshot={snap}
                  selectable={compareMode}
                  selected={selected}
                  selectionOrder={
                    selected ? ((selectedIndex + 1) as 1 | 2) : null
                  }
                  selectionDisabled={compareMode && selectedIds.length >= 2}
                  onToggleSelect={toggleSelect}
                  onOpen={
                    compareMode
                      ? undefined
                      : (item) => router.push(`/plan-snapshots/${item.id}`)
                  }
                />
              );
            })}
          </div>
        )}
      </div>

      {compareMode ? (
        <div className="fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] z-40 px-4 md:bottom-4">
          <div className={cn(CONTENT_WIDTH_CLASS, "flex gap-2 px-0")}>
            <MobileTapScale className="block w-[30%] shrink-0">
              <Button
                type="button"
                variant="glass"
                className={cn(MOBILE_SHEET_BUTTON_CLASS, "w-full px-3")}
                style={MOBILE_SHEET_GLASS_BUTTON_STYLE}
                onClick={exitCompareMode}
              >
                Отмена
              </Button>
            </MobileTapScale>
            <MobileTapScale className="block min-w-0 flex-1">
              <Button
                type="button"
                variant="authPrimary"
                className={cn(MOBILE_SHEET_BUTTON_CLASS, "w-full min-w-0")}
                style={MOBILE_SHEET_PRIMARY_BUTTON_STYLE}
                disabled={selectedIds.length !== 2}
                onClick={openCompare}
              >
                {selectedIds.length === 2
                  ? "Сравнить"
                  : `Сравнить (${selectedIds.length}/2)`}
              </Button>
            </MobileTapScale>
          </div>
        </div>
      ) : null}

      <MobilePlanSnapshotLabelEditor
        open={createOpen}
        mode="create"
        onClose={() => setCreateOpen(false)}
        onCreate={async ({ label, comment }) => {
          const created = await createPlanSnapshot({ label, comment });
          await load(true);
          router.push(`/plan-snapshots/${created.id}`);
        }}
      />
    </div>
  );
}
