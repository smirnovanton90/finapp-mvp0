"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";

import { AppLoadingScreen } from "@/components/app-loading-screen";
import { PlanSnapshotCard } from "@/components/plan-snapshot-card";
import { PlanSnapshotDiffView } from "@/components/plan-snapshot-diff-view";
import { PlanSnapshotPeriodFilter } from "@/components/plan-snapshot-period-filter";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { IconButton } from "@/components/ui/icon-button";
import { useSidebar } from "@/components/ui/sidebar-context";
import {
  API_BASE,
  diffPlanSnapshots,
  fetchCategories,
  type PlanSnapshotDiffOut,
  type PlanSnapshotPeriodType,
} from "@/lib/api";
import { buildCategoryLookup, type CategoryNode } from "@/lib/categories";
import {
  ACTIVE_TEXT_DARK,
  PLACEHOLDER_COLOR_DARK,
  RED,
} from "@/lib/colors";
import { CONTENT_WIDTH_CLASS } from "@/lib/content-width";
import {
  detailBodyClass,
  detailHeaderContentClass,
  detailHeaderGradientClass,
  detailHeaderGradientStyle,
  detailHeaderPaddingTop,
  detailHeaderShellClass,
  detailPageMainClass,
} from "@/lib/detail-header-layout";
import {
  headerGradientWithoutBlackBase,
  TX_DETAIL_HEADER_GRADIENT_PLANNED,
} from "@/lib/gradients";
import { compareIconPath } from "@/lib/image-paths";
import { periodKeyFromDate } from "@/lib/plan-snapshot-summary";

function PlanSnapshotsComparePageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isDesktop: viewportIsDesktop } = useSidebar();
  const fromId = Number(searchParams.get("from"));
  const toId = Number(searchParams.get("to"));

  const [diff, setDiff] = useState<PlanSnapshotDiffOut | null>(null);
  const [categoryNodes, setCategoryNodes] = useState<CategoryNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [periodType, setPeriodType] =
    useState<PlanSnapshotPeriodType>("MONTHLY");
  const [periodKey, setPeriodKey] = useState(() =>
    periodKeyFromDate(new Date(), "MONTHLY")
  );

  const idsValid =
    Number.isFinite(fromId) &&
    Number.isFinite(toId) &&
    fromId > 0 &&
    toId > 0 &&
    fromId !== toId;

  const load = useCallback(
    async (silent = false) => {
      if (!idsValid) {
        setError("Выберите два разных среза для сравнения");
        setLoading(false);
        return;
      }
      if (!silent) setLoading(true);
      setError(null);
      try {
        const [nextDiff, categories] = await Promise.all([
          diffPlanSnapshots(fromId, toId),
          fetchCategories().catch(() => [] as CategoryNode[]),
        ]);
        setDiff(nextDiff);
        setCategoryNodes(categories);
      } catch (e) {
        setDiff(null);
        setError(
          e instanceof Error ? e.message : "Не удалось сравнить срезы"
        );
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [fromId, toId, idsValid]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const toAsOf = diff?.to_snapshot.as_of;
  const toSnapshotId = diff?.to_snapshot.id;
  useEffect(() => {
    if (toSnapshotId == null || !toAsOf) return;
    const raw = toAsOf.slice(0, 10);
    const parsed = new Date(`${raw}T12:00:00`);
    const seed = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
    setPeriodType("MONTHLY");
    setPeriodKey(periodKeyFromDate(seed, "MONTHLY"));
  }, [toSnapshotId, toAsOf]);

  usePullToRefresh(() => load(true));

  const categoryLookup = useMemo(
    () => buildCategoryLookup(categoryNodes),
    [categoryNodes]
  );

  const backButton = (
    <IconButton variant="ghost" size="icon" asChild aria-label="К срезам плана">
      <Link
        href="/plan-snapshots"
        className="text-white/90 hover:text-white active:scale-90"
      >
        <Image
          src="/images/navigation/expand.png"
          width={20}
          height={20}
          alt=""
          unoptimized
          className="size-5 rotate-90"
        />
      </Link>
    </IconButton>
  );

  if (error && !diff) {
    return (
      <main
        className={`${CONTENT_WIDTH_CLASS} py-12 text-center`}
        style={{ color: RED }}
      >
        {error}
        <div className="mt-4 flex justify-center">{backButton}</div>
      </main>
    );
  }

  if (loading || !diff) {
    return <AppLoadingScreen />;
  }

  const heroGradient = viewportIsDesktop
    ? headerGradientWithoutBlackBase(TX_DETAIL_HEADER_GRADIENT_PLANNED)
    : TX_DETAIL_HEADER_GRADIENT_PLANNED;

  return (
    <main className={detailPageMainClass(viewportIsDesktop)}>
      <div className="relative mx-auto flex w-full flex-col">
        <div
          data-screen-header
          className={detailHeaderShellClass(viewportIsDesktop)}
          style={{ paddingTop: detailHeaderPaddingTop(viewportIsDesktop) }}
        >
          <div
            aria-hidden
            className={detailHeaderGradientClass(false)}
            style={{
              ...detailHeaderGradientStyle(viewportIsDesktop, false),
              background: heroGradient,
            }}
          />
          <div className={detailHeaderContentClass(viewportIsDesktop)}>
            <div className="pointer-events-auto relative z-10 flex items-center justify-center">
              <div className="absolute left-0 top-1/2 -translate-y-1/2">
                {backButton}
              </div>
              <div
                className="px-12 text-center text-sm"
                style={{ color: PLACEHOLDER_COLOR_DARK }}
              >
                Сравнение
              </div>
            </div>
            <div className="pointer-events-auto relative z-10 flex flex-col items-center px-2 text-center">
              <div className="grid h-20 w-20 place-items-center overflow-hidden">
                <Image
                  src={compareIconPath()}
                  width={80}
                  height={80}
                  alt=""
                  unoptimized
                  className="size-20 object-contain"
                />
              </div>
              <h1
                className="mt-3 max-w-full break-words text-[22px] font-semibold leading-[26px] tracking-[-0.4px]"
                style={{ color: ACTIVE_TEXT_DARK }}
              >
                Сравнение срезов
              </h1>
            </div>
          </div>
        </div>

        <div className={detailBodyClass(viewportIsDesktop, "gap-4")}>
          <div className="flex flex-col items-stretch gap-2">
            <PlanSnapshotCard
              snapshot={diff.from_snapshot}
              onOpen={(item) => router.push(`/plan-snapshots/${item.id}`)}
            />
            <div className="flex items-center justify-center py-0.5" aria-hidden>
              <Image
                src={compareIconPath()}
                width={28}
                height={28}
                alt=""
                unoptimized
                className="size-7 object-contain"
              />
            </div>
            <PlanSnapshotCard
              snapshot={diff.to_snapshot}
              onOpen={(item) => router.push(`/plan-snapshots/${item.id}`)}
            />
          </div>

          <PlanSnapshotPeriodFilter
            periodType={periodType}
            periodKey={periodKey}
            onPeriodTypeChange={setPeriodType}
            onPeriodKeyChange={setPeriodKey}
          />

          <PlanSnapshotDiffView
            diff={diff}
            categoryLookup={categoryLookup}
            apiBase={API_BASE}
            periodType={periodType}
            periodKey={periodKey}
          />
        </div>
      </div>
    </main>
  );
}

export default function PlanSnapshotsComparePage() {
  return (
    <Suspense fallback={<AppLoadingScreen />}>
      <PlanSnapshotsComparePageInner />
    </Suspense>
  );
}
