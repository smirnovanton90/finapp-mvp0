"use client";

/**
 * Изолированный canvas графика стоимости: hover / resize / geometry живут здесь,
 * чтобы setState не перерисовывал всю страницу детали актива (~5k строк).
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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

function formatChartDate(d: Date) {
  return d.toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric" });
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
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 720, height: height ?? 280 });
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [tooltipLeft, setTooltipLeft] = useState<number | null>(null);
  const [checkpointHoverDate, setCheckpointHoverDate] = useState<string | null>(null);
  const rafHoverRef = useRef<number | null>(null);

  const padding = useMemo(
    () =>
      isMobileOverlay
        ? { top: 24, right: 0, bottom: 44, left: 0 }
        : { top: 24, right: 120, bottom: 44, left: 0 },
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

  useEffect(() => {
    setHoverIndex(null);
    setTooltipLeft(null);
    setCheckpointHoverDate(null);
  }, [rowKey, displaySeries]);

  const geometry = useMemo(() => {
    if (displaySeries.length === 0) return null;
    const width = size.width;
    const h = size.height;
    const innerWidth = width - padding.left - padding.right;
    const innerHeight = h - padding.top - padding.bottom;
    const values = displaySeries.map((p) => p.valueRub);
    const minVal = values.length ? Math.min(...values) : 0;
    const maxVal = values.length ? Math.max(...values) : 0;
    const rangePadding = Math.max(Math.max(maxVal, Math.abs(minVal)) * 0.12, 1);
    const paddedMin = minVal < 0 ? minVal - rangePadding : 0;
    const paddedMax = maxVal + rangePadding;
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
    const baselineY =
      padding.top + innerHeight - ((0 - paddedMin) / span) * innerHeight;
    const avg =
      values.reduce((s, v) => s + v, 0) / Math.max(values.length, 1);
    const averageLineY =
      padding.top + innerHeight - ((avg - paddedMin) / span) * innerHeight;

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
    const step = Math.max(1, Math.ceil(displaySeries.length / 7));
    for (let i = 0; i < displaySeries.length; i += step) {
      const p = displaySeries[i]!;
      const progress = displaySeries.length <= 1 ? 0 : i / (displaySeries.length - 1);
      dayMarks.push({
        x: padding.left + progress * innerWidth,
        label: formatChartDate(new Date(p.date)),
      });
    }

    const dividers: { x: number; type: "month" | "year" }[] = [];
    for (let i = 1; i < displaySeries.length; i += 1) {
      const prev = displaySeries[i - 1]!.date.slice(0, 7);
      const cur = displaySeries[i]!.date.slice(0, 7);
      if (prev === cur) continue;
      const progress = i / (displaySeries.length - 1);
      const x = padding.left + progress * innerWidth;
      dividers.push({
        x,
        type: prev.slice(0, 4) !== cur.slice(0, 4) ? "year" : "month",
      });
    }

    return {
      width,
      height: h,
      padding,
      innerWidth,
      innerHeight,
      points,
      baselineY,
      averageLineY,
      averageValue: avg,
      dayMarks,
      dividers,
      linePathPositiveSegments: linePos,
      linePathNegativeSegments: lineNeg,
      areaPathPositiveSegments: areaFrom(linePos, baselineY),
      areaPathNegativeSegments: areaFrom(lineNeg, baselineY),
    };
  }, [displaySeries, size, padding]);

  const hoverPoint =
    hoverIndex != null && geometry ? geometry.points[hoverIndex] ?? null : null;

  useEffect(() => {
    if (!hoverPoint || !containerRef.current || !tooltipRef.current || !geometry) {
      setTooltipLeft(null);
      return;
    }
    const containerWidth = containerRef.current.clientWidth;
    const tooltipWidth = tooltipRef.current.offsetWidth;
    const paddingEdge = 12;
    const scaleX = containerWidth / geometry.width;
    const xPixel = hoverPoint.x * scaleX;
    const clamped = Math.min(
      Math.max(xPixel, tooltipWidth / 2 + paddingEdge),
      containerWidth - tooltipWidth / 2 - paddingEdge
    );
    setTooltipLeft(clamped);
  }, [hoverPoint?.x, hoverIndex, geometry?.width]);

  const onPointerMove = useCallback(
    (event: React.MouseEvent<SVGSVGElement>) => {
      if (!svgRef.current || displaySeries.length === 0 || !geometry) return;
      const ctm = svgRef.current.getScreenCTM();
      if (!ctm) return;
      let svgX = 0;
      if (typeof DOMPoint !== "undefined") {
        svgX = new DOMPoint(event.clientX, event.clientY).matrixTransform(
          ctm.inverse()
        ).x;
      } else {
        const point = svgRef.current.createSVGPoint();
        point.x = event.clientX;
        point.y = event.clientY;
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
      const next = Math.min(Math.max(index, 0), displaySeries.length - 1);
      if (rafHoverRef.current != null) cancelAnimationFrame(rafHoverRef.current);
      rafHoverRef.current = requestAnimationFrame(() => {
        setHoverIndex((prev) => (prev === next ? prev : next));
      });
    },
    [displaySeries.length, geometry, padding.left, padding.right]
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

  return (
    <div
      ref={containerRef}
      className="relative w-full min-w-0"
      style={
        height != null
          ? { height }
          : isMobileOverlay
            ? { height: 260 }
            : rowKey === "balance"
              ? { height: 400 }
              : { aspectRatio: `${size.width}/${size.height}` }
      }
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

      {hoverPoint != null && hoverIndex != null && displaySeries[hoverIndex] && (
        <div
          ref={tooltipRef}
          className="pointer-events-none absolute z-20 whitespace-nowrap rounded-[9px] px-4 py-3 text-right text-[14px] font-normal"
          style={{
            left:
              tooltipLeft != null ? `${tooltipLeft}px` : `${hoverPoint.x}px`,
            top: 0,
            transform: "translate(-50%, 0)",
            backgroundColor: MODAL_BG,
          }}
        >
          <div className="whitespace-nowrap" style={{ color: PLACEHOLDER_COLOR_DARK }}>
            {formatChartDate(new Date(displaySeries[hoverIndex]!.date))}
          </div>
          {rowKey === "market" ? (
            (() => {
              const pt = series[hoverIndex!] as AssetCostChartPoint;
              const isCurrencyAsset = currencyCode !== "RUB";
              const valueCurrencyCents = Math.round(pt.valueRub * 100);
              const rate = isCurrencyAsset
                ? getRateForDateKey?.(pt.date) ?? null
                : null;
              const valueRubCents =
                isCurrencyAsset && rate != null && rate > 0
                  ? Math.round(pt.valueRub * rate * 100)
                  : valueCurrencyCents;
              return (
                <>
                  {pt.marketQuantityUnits != null && (
                    <div
                      className="mt-2 flex items-center justify-between gap-3"
                      style={{ color: ACTIVE_TEXT_DARK }}
                    >
                      <span>Количество</span>
                      <span className="tabular-nums">
                        {pt.marketQuantityUnits.toLocaleString("ru-RU")}
                      </span>
                    </div>
                  )}
                  <div
                    className="mt-2 flex items-center justify-between gap-3"
                    style={{ color: ACTIVE_TEXT_DARK }}
                  >
                    <span>Рыночная стоимость</span>
                    <div className="flex flex-col items-end gap-0.5">
                      <AmountWithCurrency
                        valueCents={valueRubCents}
                        currencyCode="RUB"
                        className="justify-end"
                      />
                      {isCurrencyAsset && (
                        <AmountWithCurrency
                          valueCents={valueCurrencyCents}
                          currencyCode={currencyCode}
                          className="justify-end"
                        />
                      )}
                    </div>
                  </div>
                </>
              );
            })()
          ) : (
            <div
              className="mt-2 flex items-center justify-between gap-3"
              style={{ color: ACTIVE_TEXT_DARK }}
            >
              <span>
                {rowKey === "balance" && "Балансовая стоимость"}
                {rowKey === "acquisition" && "Стоимость приобретения"}
                {rowKey === "invested" && "Стоимость вложенных средств"}
              </span>
              <AmountWithCurrency
                valueCents={Math.round(displaySeries[hoverIndex]!.valueRub * 100)}
                currencyCode={currencyMode === "RUB" ? "RUB" : currencyCode}
                className="justify-end"
              />
            </div>
          )}
        </div>
      )}

      <svg
        ref={svgRef}
        viewBox={`0 0 ${geometry.width} ${geometry.height}`}
        className="h-full w-full cursor-pointer"
        style={{ overflow: "visible" }}
        onMouseMove={onPointerMove}
        onMouseLeave={() => {
          setHoverIndex(null);
          setCheckpointHoverDate(null);
        }}
      >
        <defs>
          <linearGradient id="asset-cost-chart-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={chartColor} stopOpacity={0.35} />
            <stop offset="100%" stopColor={chartColor} stopOpacity={0} />
          </linearGradient>
          <linearGradient
            id="asset-cost-chart-area-negative"
            x1="0"
            y1="0"
            x2="0"
            y2="1"
          >
            <stop offset="0%" stopColor={RED} stopOpacity={0.35} />
            <stop offset="100%" stopColor={RED} stopOpacity={0} />
          </linearGradient>
        </defs>
        {geometry.areaPathNegativeSegments.map((d, idx) => (
          <path key={`neg-area-${idx}`} d={d} fill="url(#asset-cost-chart-area-negative)" />
        ))}
        {geometry.areaPathPositiveSegments.map((d, idx) => (
          <path key={`pos-area-${idx}`} d={d} fill="url(#asset-cost-chart-area)" />
        ))}
        {geometry.linePathNegativeSegments.map((d, idx) => (
          <path
            key={`neg-line-${idx}`}
            d={d}
            fill="none"
            stroke={RED}
            strokeWidth={isMobileOverlay ? 1.5 : 3}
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
            strokeWidth={isMobileOverlay ? 1.5 : 3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
        {geometry.dividers.map((div, idx) => (
          <line
            key={`div-${idx}-${div.x}`}
            x1={div.x}
            x2={div.x}
            y1={geometry.padding.top}
            y2={geometry.padding.top + geometry.innerHeight}
            stroke={PLACEHOLDER_COLOR_DARK}
            strokeWidth={
              isMobileOverlay
                ? div.type === "year"
                  ? 1
                  : 0.5
                : div.type === "year"
                  ? 1.5
                  : 1
            }
            strokeOpacity={div.type === "year" ? 0.9 : 0.5}
          />
        ))}
        <line
          x1={geometry.padding.left}
          x2={geometry.width - geometry.padding.right}
          y1={geometry.baselineY}
          y2={geometry.baselineY}
          stroke={PLACEHOLDER_COLOR_DARK}
          strokeWidth={isMobileOverlay ? 0.5 : 1}
          strokeDasharray="4 4"
          strokeOpacity={0.7}
        />
        {!isMobileOverlay && (
          <line
            x1={geometry.padding.left}
            x2={geometry.width - geometry.padding.right}
            y1={geometry.averageLineY}
            y2={geometry.averageLineY}
            stroke={PLACEHOLDER_COLOR_DARK}
            strokeWidth={1.5}
            strokeDasharray="6 4"
            strokeOpacity={0.9}
          />
        )}
        {rowKey === "balance" &&
          checkpointLines.map(({ dateKey, x, checkpoints: cps }) => {
            const hasMismatch = cps.some((c) => c.status === "MISMATCH");
            const strokeColor = hasMismatch ? RED : GREEN;
            const iconSize = 24;
            const iconY = Math.max(0, geometry.padding.top - iconSize);
            return (
              <g
                key={dateKey}
                onMouseEnter={() => setCheckpointHoverDate(dateKey)}
                onMouseLeave={() => setCheckpointHoverDate(null)}
              >
                <line
                  x1={x}
                  x2={x}
                  y1={geometry.padding.top}
                  y2={geometry.padding.top + geometry.innerHeight}
                  stroke={strokeColor}
                  strokeWidth={1.5}
                  strokeOpacity={0.85}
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
        {hoverPoint && (
          <>
            <line
              x1={hoverPoint.x}
              x2={hoverPoint.x}
              y1={geometry.padding.top}
              y2={geometry.padding.top + geometry.innerHeight}
              stroke={PLACEHOLDER_COLOR_DARK}
              strokeWidth={1}
              strokeDasharray="3 3"
            />
            <circle
              cx={hoverPoint.x}
              cy={hoverPoint.y}
              r={isMobileOverlay ? 3.5 : 5}
              fill={hoverPoint.value >= 0 ? chartColor : RED}
            />
          </>
        )}
        {geometry.dayMarks.map((m, idx) => (
          <text
            key={`mark-${idx}`}
            x={m.x}
            y={geometry.height - 12}
            textAnchor="middle"
            fill={PLACEHOLDER_COLOR_DARK}
            fontSize={isMobileOverlay ? 10 : 12}
          >
            {m.label}
          </text>
        ))}
      </svg>
      {!isMobileOverlay && (
        <div
          className="pointer-events-none absolute right-0 flex shrink-0 items-center gap-2 rounded-md px-2 py-1 text-sm tabular-nums"
          style={{
            top: `${(geometry.averageLineY / geometry.height) * 100}%`,
            transform: "translateY(-50%)",
            backgroundColor: MODAL_BG,
            color: ACTIVE_TEXT_DARK,
          }}
          aria-label="Средняя величина по дням"
        >
          <AmountWithCurrency
            valueCents={Math.round(geometry.averageValue * 100)}
            currencyCode={currencyMode === "RUB" ? "RUB" : currencyCode}
          />
        </div>
      )}
    </div>
  );
});
