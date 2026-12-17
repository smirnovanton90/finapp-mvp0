"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";

import { EmptyState } from "@/components/empty-state";
import { MobilePlanSnapshotLabelEditor } from "@/components/mobile-plan-snapshot-label-editor";
import { MobileProfileHeader } from "@/components/mobile-profile-header";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import {
  PlanSnapshotCard,
  PlanSnapshotCardSkeleton,
} from "@/components/plan-snapshot-card";
import {
  createPlanSnapshot,
  fetchPlanSnapshots,
  type PlanSnapshotListItem,
} from "@/lib/api";
import { CONTENT_WIDTH_CLASS } from "@/lib/content-width";
import { RED } from "@/lib/colors";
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

  return (
    <div className="min-h-screen">
      <div className={cn(CONTENT_WIDTH_CLASS, "pt-0")}>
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
          onAdd={() => setCreateOpen(true)}
          addAriaLabel="Зафиксировать срез плана"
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
            {visible.map((snap) => (
              <PlanSnapshotCard
                key={snap.id}
                snapshot={snap}
                onOpen={(item) => router.push(`/plan-snapshots/${item.id}`)}
              />
            ))}
          </div>
        )}
      </div>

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
