"use client";

/**
 * Изолированный canvas графика стоимости: hover / resize / geometry живут здесь,
 * чтобы setState не перерисовывал всю страницу детали актива (~5k строк).
 */

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { ACCENT, ACTIVE_TEXT_DARK, GREEN, MODAL_BG, PLACEHOLDER_COLOR_DARK, RED } from "@/lib/colors";
import Image from "next/image";
import { CurrencyChip, getCurrencyChartColor } from "@/components/currency-chip";
import { checkpointIconPath } from "@/lib/image-paths";
import { formatAmount } from "@/lib/item-utils";

function AmountWithCurrency({
  valueCents,
  currencyCode,
  className = "",
}: {
  valueCents: number;
  currencyCode: string;
  className?: string;
}) {
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <span className="tabular-nums">{formatAmount(valueCents)}</span>
      <CurrencyChip code={currencyCode} className="shrink-0" />
    </div>
  );
}

export type AssetCostChartPoint = {
  date: string;
  valueRub: number;
  hasValue?: boolean;
  marketQuantityUnits?: number;
  marketPriceRub?: number;
};

export type AssetCostChartCheckpoint = {
  id: number;
  checkpoint_at: string;
  status: "OK" | "MISMATCH";
  stated_balance_cents: number;
  computed_balance_cents: number;
};

type ChartPoint = { x: number; y: number; value: number; date: string };

function formatChartDate(d: Date, compact = false) {
  return d.toLocaleDateString(
    "ru-RU",
    compact
      ? { day: "numeric", month: "short" }
      : { day: "numeric", month: "short", year: "numeric" }
  );
}

type Props = {
  series: AssetCostChartPoint[];
  /** Ряд в выбранной валюте отображения (после FX). */
  displaySeries: AssetCostChartPoint[];
  rowKey: "balance" | "acquisition" | "invested" | "market";
  currencyMode: "RUB" | "CURRENCY";
  currencyCode: string;
  isMobileOverlay?: boolean;
  height?: number;
  /** Контрольные точки для balance-графика: dateKey → cps */
  checkpointsByDate?: Map<string, AssetCostChartCheckpoint[]>;
  getRateForDateKey?: (date: string) => number | null;
  timeLabel?: (iso: string) => string;
};

export const AssetCostChartCanvas = React.memo(function AssetCostChartCanvas({
  series,
  displaySeries,
  rowKey,
  currencyMode,
  currencyCode,
  isMobileOverlay = false,
  height,
  checkpointsByDate,
  getRateForDateKey,
  timeLabel,
}: Props) {
  const reactId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [size, setSize] = useState({ width: 720, height: height ?? 280 });
  const seriesKey = `${rowKey}:${displaySeries[0]?.date ?? ""}:${displaySeries[displaySeries.length - 1]?.date ?? ""}:${displaySeries.length}`;
  const [inspectState, setInspectState] = useState<{ key: string; index: number | null }>({
    key: seriesKey,
    index: null,
  });
  const [checkpointHoverDate, setCheckpointHoverDate] = useState<string | null>(null);
  const rafHoverRef = useRef<number | null>(null);
  const inspectingRef = useRef(false);
  const inspectIndex = inspectState.key === seriesKey ? inspectState.index : null;
  const setInspectIndex = useCallback(
    (value: number | null | ((prev: number | null) => number | null)) => {
      setInspectState((prev) => {
        const current = prev.key === seriesKey ? prev.index : null;
        const next = typeof value === "function" ? value(current) : value;
        return { key: seriesKey, index: next };
      });
    },
    [seriesKey]
  );

  const padding = useMemo(
    () =>
      isMobileOverlay
        ? { top: 18, right: 10, bottom: 36, left: 10 }
        : { top: 18, right: 12, bottom: 36, left: 12 },
    [isMobileOverlay]
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const nextWidth = Math.max(1, Math.round(rect.width));
      const nextHeight = height ?? Math.max(1, Math.round(rect.height));
      setSize((prev) =>
        prev.width === nextWidth && prev.height === nextHeight
          ? prev
          : { width: nextWidth, height: nextHeight }
      );
    };
    update();
    const obs = new ResizeObserver(update);
    obs.observe(el);
    return () => obs.disconnect();
  }, [height, displaySeries.length]);

  const geometry = useMemo(() => {
    if (displaySeries.length === 0) return null;
    const width = size.width;
    const h = size.height;
    const innerWidth = width - padding.left - padding.right;
    const innerHeight = h - padding.top - padding.bottom;
    const values = displaySeries.map((p) => p.valueRub);
    const minVal = values.length ? Math.min(...values) : 0;
    const maxVal = values.length ? Math.max(...values) : 0;
    const rawSpan = Math.max(maxVal - minVal, Math.max(Math.abs(maxVal), Math.abs(minVal), 1) * 0.08);
    const rangePadding = rawSpan * 0.18;
    let paddedMin = minVal - rangePadding;
    let paddedMax = maxVal + rangePadding;
    if (maxVal === minVal) {
      const flatPad = Math.max(Math.abs(maxVal) * 0.08, 1);
      paddedMin = maxVal - flatPad;
      paddedMax = maxVal + flatPad;
    }
    if (minVal < 0 && maxVal > 0) {
      paddedMin = Math.min(paddedMin, minVal - rangePadding);
      paddedMax = Math.max(paddedMax, maxVal + rangePadding);
    }
    const span = Math.max(paddedMax - paddedMin, 1);
    const points: ChartPoint[] = displaySeries.map((p, i) => {
      const progress = displaySeries.length <= 1 ? 0 : i / (displaySeries.length - 1);
      return {
        x: padding.left + progress * innerWidth,
        y: padding.top + innerHeight - ((p.valueRub - paddedMin) / span) * innerHeight,
        value: p.valueRub,
        date: p.date,
      };
    });
    const yFor = (value: number) =>
      padding.top + innerHeight - ((value - paddedMin) / span) * innerHeight;
    const baselineY = padding.top + innerHeight;
    const zeroInRange = paddedMin < 0 && paddedMax > 0;
    const zeroY = yFor(0);

    const buildSeg = (filter: (v: number) => boolean) => {
      const segs: string[] = [];
      let cur: ChartPoint[] = [];
      const flush = () => {
        if (cur.length < 2) {
          cur = [];
          return;
        }
        segs.push(
          cur
            .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
            .join(" ")
        );
        cur = [];
      };
      points.forEach((p) => {
        if (filter(p.value)) cur.push(p);
        else flush();
      });
      flush();
      return segs;
    };

    const linePos = buildSeg((v) => v >= 0);
    const lineNeg = buildSeg((v) => v < 0);
    const areaFrom = (lineSegs: string[], toY: number) =>
      lineSegs.map((d) => {
        const m = d.match(/M([\d.]+) ([\d.]+)/);
        const last = [...d.matchAll(/L([\d.]+) ([\d.]+)/g)].pop();
        if (!m) return d;
        const x0 = m[1];
        const x1 = last?.[1] ?? m[1];
        return `${d} L${x1} ${toY} L${x0} ${toY} Z`;
      });

    const dayMarks: { x: number; label: string }[] = [];
    const maxMarks = isMobileOverlay ? 3 : 4;
    const lastIndex = Math.max(0, displaySeries.length - 1);
    const markIndexes = new Set<number>([0, lastIndex]);
    const innerSlots = Math.max(0, Math.min(maxMarks, displaySeries.length) - 2);
    for (let slot = 1; slot <= innerSlots; slot += 1) {
      markIndexes.add(Math.round((slot * lastIndex) / (innerSlots + 1)));
    }
    [...markIndexes]
      .sort((a, b) => a - b)
      .forEach((i) => {
        const p = displaySeries[i];
        if (!p) return;
        const progress = lastIndex === 0 ? 0 : i / lastIndex;
        dayMarks.push({
          x: padding.left + progress * innerWidth,
          label: formatChartDate(new Date(p.date), isMobileOverlay),
        });
      });

    return {
      width,
      height: h,
      padding,
      innerWidth,
      innerHeight,
      points,
      baselineY,
      zeroInRange,
      zeroY,
      dayMarks,
      linePathPositiveSegments: linePos,
      linePathNegativeSegments: lineNeg,
      areaPathPositiveSegments: areaFrom(linePos, zeroInRange ? zeroY : baselineY),
      areaPathNegativeSegments: areaFrom(lineNeg, zeroInRange ? zeroY : baselineY),
    };
  }, [displaySeries, size, padding, isMobileOverlay]);

  const lastIndex = Math.max(0, displaySeries.length - 1);
  const selectedIndex =
    inspectIndex != null
      ? Math.min(Math.max(inspectIndex, 0), lastIndex)
      : lastIndex;
  const selectedPoint =
    geometry && displaySeries[selectedIndex]
      ? geometry.points[selectedIndex] ?? null
      : null;
  const selectedDisplay = displaySeries[selectedIndex] ?? null;
  const selectedSource = series[selectedIndex] ?? selectedDisplay;

  const indexFromClientX = useCallback(
    (clientX: number, clientY: number) => {
      if (!svgRef.current || displaySeries.length === 0 || !geometry) return null;
      const ctm = svgRef.current.getScreenCTM();
      if (!ctm) return null;
      let svgX = 0;
      if (typeof DOMPoint !== "undefined") {
        svgX = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse()).x;
      } else {
        const point = svgRef.current.createSVGPoint();
        point.x = clientX;
        point.y = clientY;
        svgX = point.matrixTransform(ctm.inverse()).x;
      }
      const innerWidth = geometry.width - padding.left - padding.right;
      const clampedX = Math.min(
        Math.max(svgX, padding.left),
        geometry.width - padding.right
      );
      const progress =
        displaySeries.length <= 1
          ? 0
          : (clampedX - padding.left) / Math.max(innerWidth, 1);
      const index = Math.round(progress * (displaySeries.length - 1));
      return Math.min(Math.max(index, 0), displaySeries.length - 1);
    },
    [displaySeries.length, geometry, padding.left, padding.right]
  );

  const inspectAtClient = useCallback(
    (clientX: number, clientY: number) => {
      const next = indexFromClientX(clientX, clientY);
      if (next == null) return;
      if (rafHoverRef.current != null) cancelAnimationFrame(rafHoverRef.current);
      rafHoverRef.current = requestAnimationFrame(() => {
        setInspectIndex((prev) => (prev === next ? prev : next));
      });
    },
    [indexFromClientX, setInspectIndex]
  );

  const onPointerDown = useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      inspectingRef.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      inspectAtClient(event.clientX, event.clientY);
    },
    [inspectAtClient]
  );

  const onPointerMove = useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      if (event.pointerType === "mouse" || inspectingRef.current) {
        inspectAtClient(event.clientX, event.clientY);
      }
    },
    [inspectAtClient]
  );

  const onPointerUp = useCallback((event: React.PointerEvent<SVGSVGElement>) => {
    inspectingRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (event.pointerType === "mouse") return;
    setInspectIndex(null);
  }, [setInspectIndex]);

  const onPointerLeave = useCallback((event: React.PointerEvent<SVGSVGElement>) => {
    if (event.pointerType !== "mouse") return;
    inspectingRef.current = false;
    setInspectIndex(null);
    setCheckpointHoverDate(null);
  }, [setInspectIndex]);

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<SVGSVGElement>) => {
      if (displaySeries.length === 0) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        const current = inspectIndex ?? lastIndex;
        const delta = event.key === "ArrowLeft" ? -1 : 1;
        setInspectIndex(Math.min(Math.max(current + delta, 0), lastIndex));
      }
      if (event.key === "Home") {
        event.preventDefault();
        setInspectIndex(0);
      }
      if (event.key === "End" || event.key === "Escape") {
        event.preventDefault();
        setInspectIndex(null);
      }
    },
    [displaySeries.length, inspectIndex, lastIndex, setInspectIndex]
  );

  const checkpointLines = useMemo(() => {
    if (!geometry || !checkpointsByDate || rowKey !== "balance") return [];
    const out: { dateKey: string; x: number; checkpoints: AssetCostChartCheckpoint[] }[] =
      [];
    const firstDate = displaySeries[0]?.date;
    const lastDate = displaySeries[displaySeries.length - 1]?.date;
    if (!firstDate || !lastDate) return out;
    checkpointsByDate.forEach((cps, dateKey) => {
      if (dateKey < firstDate || dateKey > lastDate) return;
      let bestIdx = 0;
      let bestDist = Infinity;
      displaySeries.forEach((p, i) => {
        const dist = Math.abs(
          new Date(p.date).getTime() - new Date(dateKey).getTime()
        );
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      });
      const pt = geometry.points[bestIdx];
      if (pt) out.push({ dateKey, x: pt.x, checkpoints: cps });
    });
    return out;
  }, [geometry, checkpointsByDate, rowKey, displaySeries]);

  if (!geometry || displaySeries.length === 0) {
    return (
      <div
        className="flex h-[200px] items-center justify-center text-sm"
        style={{ color: PLACEHOLDER_COLOR_DARK }}
      >
        Нет данных для графика
      </div>
    );
  }

  const chartColor =
    currencyMode === "CURRENCY"
      ? getCurrencyChartColor(currencyCode) ?? ACCENT
      : ACCENT;
  const areaId = `asset-cost-chart-area-${reactId}`;
  const areaNegId = `asset-cost-chart-area-negative-${reactId}`;
  const displayCurrency = currencyMode === "RUB" ? "RUB" : currencyCode;
  const plotHeight = isMobileOverlay ? 248 : rowKey === "balance" ? 372 : 292;

  const marketReadout = (() => {
    if (rowKey !== "market" || !selectedSource || !selectedDisplay) return null;
    const isCurrencyAsset = currencyCode !== "RUB";
    const valueCurrencyCents = Math.round(selectedSource.valueRub * 100);
    const rate = isCurrencyAsset
      ? getRateForDateKey?.(selectedSource.date) ?? null
      : null;
    const valueRubCents =
      isCurrencyAsset && rate != null && rate > 0
        ? Math.round(selectedSource.valueRub * rate * 100)
        : Math.round(selectedDisplay.valueRub * 100);
    return { isCurrencyAsset, valueCurrencyCents, valueRubCents };
  })();

  return (
    <div className="relative w-full min-w-0">
      <div
        className="mb-2 flex min-h-8 items-center justify-between gap-3"
        aria-live="polite"
      >
        <div className="min-w-0">
          <div
            className="truncate text-sm"
            style={{ color: PLACEHOLDER_COLOR_DARK }}
          >
            {selectedDisplay
              ? formatChartDate(new Date(selectedDisplay.date), isMobileOverlay)
              : ""}
          </div>
          {rowKey === "market" && selectedSource?.marketQuantityUnits != null ? (
            <div
              className="mt-0.5 text-xs tabular-nums"
              style={{ color: PLACEHOLDER_COLOR_DARK }}
            >
              Количество {selectedSource.marketQuantityUnits.toLocaleString("ru-RU")}
            </div>
          ) : null}
        </div>
        <div className="shrink-0 text-right text-sm" style={{ color: ACTIVE_TEXT_DARK }}>
          {rowKey === "market" && marketReadout ? (
            <div className="flex flex-col items-end gap-0.5">
              <AmountWithCurrency
                valueCents={marketReadout.valueRubCents}
                currencyCode="RUB"
                className="justify-end"
              />
              {marketReadout.isCurrencyAsset ? (
                <AmountWithCurrency
                  valueCents={marketReadout.valueCurrencyCents}
                  currencyCode={currencyCode}
                  className="justify-end"
                />
              ) : null}
            </div>
          ) : selectedDisplay ? (
            <AmountWithCurrency
              valueCents={Math.round(selectedDisplay.valueRub * 100)}
              currencyCode={displayCurrency}
              className="justify-end"
            />
          ) : null}
        </div>
      </div>

      <div
        ref={containerRef}
        className="relative w-full min-w-0"
        style={{ height: height ?? plotHeight }}
      >
        {rowKey === "balance" && checkpointHoverDate != null && (() => {
          const lineData = checkpointLines.find((l) => l.dateKey === checkpointHoverDate);
          if (!lineData) return null;
          const scaleX = size.width / geometry.width;
          const leftPx = lineData.x * scaleX;
          return (
            <div
              className="pointer-events-none absolute z-20 max-w-[280px] rounded-[9px] px-4 py-3 text-[14px] font-normal"
              style={{
                left: `${leftPx}px`,
                top: 0,
                transform: "translate(-50%, 0)",
                backgroundColor: MODAL_BG,
              }}
            >
              <div className="whitespace-nowrap" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                {formatChartDate(new Date(lineData.dateKey))}
              </div>
              {lineData.checkpoints.map((cp) => (
                <div key={cp.id} className="mt-2 space-y-1 border-t border-white/10 pt-2">
                  <div
                    className="flex items-center justify-between gap-2"
                    style={{ color: ACTIVE_TEXT_DARK }}
                  >
                    <span>
                      {timeLabel
                        ? timeLabel(cp.checkpoint_at)
                        : new Date(cp.checkpoint_at).toLocaleTimeString("ru-RU")}
                    </span>
                    <span
                      className="text-xs"
                      style={{ color: cp.status === "OK" ? GREEN : RED }}
                    >
                      {cp.status === "OK" ? "ОК" : "Расхождение"}
                    </span>
                  </div>
                  <div
                    className="flex justify-between gap-2 text-xs"
                    style={{ color: PLACEHOLDER_COLOR_DARK }}
                  >
                    <span>Расчётное:</span>
                    <AmountWithCurrency
                      valueCents={cp.computed_balance_cents}
                      currencyCode={currencyCode}
                      className="justify-end"
                    />
                  </div>
                  <div
                    className="flex justify-between gap-2 text-xs"
                    style={{ color: PLACEHOLDER_COLOR_DARK }}
                  >
                    <span>Указанное:</span>
                    <AmountWithCurrency
                      valueCents={cp.stated_balance_cents}
                      currencyCode={currencyCode}
                      className="justify-end"
                    />
                  </div>
                </div>
              ))}
            </div>
          );
        })()}

        <svg
          ref={svgRef}
          viewBox={`0 0 ${geometry.width} ${geometry.height}`}
          className="h-full w-full cursor-crosshair outline-none focus-visible:ring-2 focus-visible:ring-[#7F5CFF]/70"
          style={{ overflow: "visible", touchAction: "pan-y" }}
          role="img"
          tabIndex={0}
          aria-label="График динамики стоимости. Стрелки влево и вправо показывают значение на дату."
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={onPointerLeave}
          onKeyDown={onKeyDown}
        >
          <defs>
            <linearGradient id={areaId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={chartColor} stopOpacity={0.28} />
              <stop offset="100%" stopColor={chartColor} stopOpacity={0} />
            </linearGradient>
            <linearGradient id={areaNegId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={RED} stopOpacity={0} />
              <stop offset="100%" stopColor={RED} stopOpacity={0.28} />
            </linearGradient>
          </defs>
          {geometry.areaPathNegativeSegments.map((d, idx) => (
            <path key={`neg-area-${idx}`} d={d} fill={`url(#${areaNegId})`} />
          ))}
          {geometry.areaPathPositiveSegments.map((d, idx) => (
            <path key={`pos-area-${idx}`} d={d} fill={`url(#${areaId})`} />
          ))}
          {geometry.linePathNegativeSegments.map((d, idx) => (
            <path
              key={`neg-line-${idx}`}
              d={d}
              fill="none"
              stroke={RED}
              strokeWidth={isMobileOverlay ? 1.75 : 2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
          {geometry.linePathPositiveSegments.map((d, idx) => (
            <path
              key={`pos-line-${idx}`}
              d={d}
              fill="none"
              stroke={chartColor}
              strokeWidth={isMobileOverlay ? 1.75 : 2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
          {rowKey === "balance" &&
            checkpointLines.map(({ dateKey, x, checkpoints: cps }) => {
              const hasMismatch = cps.some((c) => c.status === "MISMATCH");
              const strokeColor = hasMismatch ? RED : GREEN;
              const iconSize = 24;
              const iconY = Math.max(0, geometry.padding.top - iconSize);
              const pointY =
                geometry.points[
                  displaySeries.findIndex((p) => p.date === dateKey)
                ]?.y ??
                geometry.points.reduce((best, p) =>
                  Math.abs(p.x - x) < Math.abs(best.x - x) ? p : best
                ).y;
              return (
                <g
                  key={dateKey}
                  onMouseEnter={() => setCheckpointHoverDate(dateKey)}
                  onMouseLeave={() => setCheckpointHoverDate(null)}
                >
                  <circle
                    cx={x}
                    cy={pointY}
                    r={3.5}
                    fill={strokeColor}
                  />
                  <foreignObject
                    x={x - iconSize / 2}
                    y={iconY}
                    width={iconSize}
                    height={iconSize}
                    style={{ overflow: "visible" }}
                  >
                    <div
                      {...({ xmlns: "http://www.w3.org/1999/xhtml" } as Record<
                        string,
                        unknown
                      >)}
                      className="flex items-center justify-center"
                      style={{ width: iconSize, height: iconSize }}
                    >
                      <Image
                        src={checkpointIconPath(hasMismatch ? "MISMATCH" : "OK")}
                        alt=""
                        width={iconSize}
                        height={iconSize}
                        unoptimized
                      />
                    </div>
                  </foreignObject>
                </g>
              );
            })}
          {selectedPoint && (
            <circle
              cx={selectedPoint.x}
              cy={selectedPoint.y}
              r={isMobileOverlay ? 3.5 : 5}
              fill={selectedPoint.value >= 0 ? chartColor : RED}
              stroke="#14152F"
              strokeWidth={1.5}
            />
          )}
          {geometry.dayMarks.map((m, idx) => (
            <text
              key={`mark-${idx}`}
              x={m.x}
              y={geometry.height - 10}
              textAnchor={
                idx === 0
                  ? "start"
                  : idx === geometry.dayMarks.length - 1
                    ? "end"
                    : "middle"
              }
              fill={PLACEHOLDER_COLOR_DARK}
              fontSize={isMobileOverlay ? 10 : 12}
            >
              {m.label}
            </text>
          ))}
        </svg>
      </div>
    </div>
  );
});
