"use client";

import { useId, useMemo, useState } from "react";
import type { CapitalChangeFactorsOut } from "@/lib/api";
import {
  CAPITAL_CHANGE_FACTOR_COLORS,
  CAPITAL_CHANGE_FACTOR_SHORT_LINES,
  getNonZeroFactors,
} from "@/lib/capital-change-factors";
import { formatAmount } from "@/lib/item-utils";
import { useBaseCurrency } from "@/components/base-currency-context";
import {
  ACCENT_FILL_LIGHT_SOLID,
  PLACEHOLDER_COLOR_DARK,
} from "@/lib/colors";

type WaterfallNode = {
  key: string;
  factorKey: string | null;
  label: string;
  shortLines: [string] | [string, string];
  amountRubCents: number;
  fromRubCents: number;
  toRubCents: number;
  color: string;
  kind: "opening" | "closing" | "factor";
};

const VIEW_WIDTH = 860;
const VIEW_HEIGHT = 372;
const PAD_LEFT = 18;
const PAD_RIGHT = 18;
const PAD_TOP = 52;
const PAD_BOTTOM = 70;
const MIN_DESKTOP_SLOT_WIDTH = 96;
const SVG_FONT_STYLE = {
  fontFamily: "var(--font-sans)",
  fontFeatureSettings: "normal",
  fontVariantNumeric: "normal" as const,
};

const MOBILE_WIDTH = 330;
const MOBILE_TOP = 18;
const MOBILE_BOTTOM = 16;
const MOBILE_ROW_HEIGHT = 50;
const MOBILE_BAR_HEIGHT = 22;
const MOBILE_CHART_LEFT = 108;
const MOBILE_CHART_RIGHT = 318;
const MOBILE_LABEL_X = 6;

function buildNodes(report: CapitalChangeFactorsOut): WaterfallNode[] {
  const nodes: WaterfallNode[] = [
    {
      key: "opening",
      factorKey: null,
      label: "Капитал на начало",
      shortLines: CAPITAL_CHANGE_FACTOR_SHORT_LINES.opening,
      amountRubCents: report.opening_rub_cents,
      fromRubCents: 0,
      toRubCents: report.opening_rub_cents,
      color: CAPITAL_CHANGE_FACTOR_COLORS.opening!,
      kind: "opening",
    },
  ];
  let running = report.opening_rub_cents;
  for (const factor of getNonZeroFactors(report)) {
    const from = running;
    const to = running + factor.amount_rub_cents;
    nodes.push({
      key: factor.key,
      factorKey: factor.key,
      label: factor.label,
      shortLines:
        CAPITAL_CHANGE_FACTOR_SHORT_LINES[factor.key] ?? [factor.label],
      amountRubCents: factor.amount_rub_cents,
      fromRubCents: from,
      toRubCents: to,
      color:
        CAPITAL_CHANGE_FACTOR_COLORS[factor.key] ??
        CAPITAL_CHANGE_FACTOR_COLORS.adjustments!,
      kind: "factor",
    });
    running = to;
  }
  nodes.push({
    key: "closing",
    factorKey: null,
    label: "Капитал на конец",
    shortLines: CAPITAL_CHANGE_FACTOR_SHORT_LINES.closing,
    amountRubCents: report.closing_rub_cents,
    fromRubCents: 0,
    toRubCents: report.closing_rub_cents,
    color: CAPITAL_CHANGE_FACTOR_COLORS.closing!,
    kind: "closing",
  });
  return nodes;
}

function buildValueScale(nodes: WaterfallNode[]) {
  const focusedValues = nodes.flatMap((node) =>
    node.kind === "factor"
      ? [node.fromRubCents, node.toRubCents]
      : [node.toRubCents]
  );
  const focusMin = Math.min(...focusedValues);
  const focusMax = Math.max(...focusedValues);
  const focusSpan = focusMax - focusMin;
  const fullMin = Math.min(0, focusMin);
  const fullMax = Math.max(0, focusMax);
  const fullSpan = Math.max(1, fullMax - fullMin);
  const zeroOutside = focusMin > 0 || focusMax < 0;
  const broken =
    focusSpan > 0 && zeroOutside && fullSpan > focusSpan * 1.8;
  let plotMin: number;
  let plotMax: number;
  if (broken) {
    const padding = Math.max(1, focusSpan * 0.18);
    plotMin = focusMin - padding;
    plotMax = focusMax + padding;
  } else {
    const padding = Math.max(1, fullSpan * 0.12);
    plotMin = fullMin - (fullMin < 0 ? padding : 0);
    plotMax = fullMax + (fullMax > 0 ? padding : 0);
  }
  const anchorValue = broken
    ? focusMin > 0
      ? plotMin
      : plotMax
    : 0;
  return { plotMin, plotMax, broken, anchorValue, focusMin, focusMax };
}

export function CapitalChangeWaterfallChart({
  report,
  activeFactorKey,
  onSelectFactor,
}: {
  report: CapitalChangeFactorsOut;
  activeFactorKey: string | null;
  onSelectFactor: (factorKey: string | null) => void;
}) {
  const { baseCurrency } = useBaseCurrency();
  const uid = useId().replace(/:/g, "");
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const nodes = useMemo(() => buildNodes(report), [report]);
  const scale = useMemo(() => buildValueScale(nodes), [nodes]);
  const desktopWidth = Math.max(
    VIEW_WIDTH,
    nodes.length * MIN_DESKTOP_SLOT_WIDTH + PAD_LEFT + PAD_RIGHT
  );

  const desktopGeometry = useMemo(() => {
    const range = scale.plotMax - scale.plotMin || 1;
    const plotTop = PAD_TOP;
    const plotBottom = VIEW_HEIGHT - PAD_BOTTOM;
    const yAt = (value: number) =>
      plotTop + ((scale.plotMax - value) / range) * (plotBottom - plotTop);
    const slot =
      (desktopWidth - PAD_LEFT - PAD_RIGHT) / Math.max(1, nodes.length);
    const barWidth = Math.max(28, Math.min(58, slot * 0.5));
    const positioned = nodes.map((node, index) => {
      const centerX = PAD_LEFT + slot * (index + 0.5);
      const displayFrom =
        node.kind === "factor" ? node.fromRubCents : scale.anchorValue;
      const yFrom = yAt(displayFrom);
      const yTo = yAt(node.toRubCents);
      const top = Math.min(yFrom, yTo);
      const height = Math.max(3, Math.abs(yTo - yFrom));
      return {
        ...node,
        index,
        centerX,
        slot,
        barWidth,
        top,
        height,
        yFrom,
        yTo,
      };
    });
    return {
      positioned,
      yAt,
      zeroY: yAt(0),
      plotTop,
      plotBottom,
      breakY:
        scale.broken
          ? scale.focusMin > 0
            ? plotBottom - 14
            : plotTop + 14
          : null,
      zeroInRange: scale.plotMin <= 0 && scale.plotMax >= 0,
    };
  }, [desktopWidth, nodes, scale]);

  const mobileGeometry = useMemo(() => {
    const height =
      MOBILE_TOP + nodes.length * MOBILE_ROW_HEIGHT + MOBILE_BOTTOM;
    const range = scale.plotMax - scale.plotMin || 1;
    const xAt = (value: number) =>
      MOBILE_CHART_LEFT +
      ((value - scale.plotMin) / range) *
        (MOBILE_CHART_RIGHT - MOBILE_CHART_LEFT);
    const positioned = nodes.map((node, index) => {
      const displayFrom =
        node.kind === "factor" ? node.fromRubCents : scale.anchorValue;
      const xFrom = xAt(displayFrom);
      const xTo = xAt(node.toRubCents);
      const left = Math.min(xFrom, xTo);
      const width = Math.max(3, Math.abs(xTo - xFrom));
      const centerY = MOBILE_TOP + MOBILE_ROW_HEIGHT * (index + 0.5);
      return {
        ...node,
        index,
        left,
        width,
        centerY,
        xFrom,
        xTo,
      };
    });
    return {
      height,
      positioned,
      xAt,
      breakX:
        scale.broken
          ? scale.focusMin > 0
            ? MOBILE_CHART_LEFT + 14
            : MOBILE_CHART_RIGHT - 14
          : null,
      zeroInRange: scale.plotMin <= 0 && scale.plotMax >= 0,
    };
  }, [nodes, scale]);

  const denseChart = nodes.length >= 10;
  const valueFontSize = denseChart ? 13 : 14.5;
  const axisFontSize = denseChart ? 11 : 12.5;
  const axisLineHeight = axisFontSize + 4;

  const nodeLabel = (node: WaterfallNode) => {
    const isFactor = node.kind === "factor";
    if (isFactor) {
      const sign =
        node.amountRubCents > 0 ? "+" : node.amountRubCents < 0 ? "−" : "";
      return `${sign}${formatAmount(Math.abs(node.amountRubCents))}`;
    }
    return formatAmount(node.amountRubCents);
  };
  const nodeLabelColor = (node: WaterfallNode) => {
    if (node.kind !== "factor") return "rgba(255,255,255,0.9)";
    if (node.amountRubCents > 0) return "#7EE7BE";
    if (node.amountRubCents < 0) return "#FF8B8D";
    return "rgba(255,255,255,0.9)";
  };

  return (
    <div className="min-w-0">
      {/* Мобильная версия: тот же Waterfall, повёрнутый на 90° — шаги сверху вниз, столбцы горизонтальные. */}
      <div className="min-w-0 lg:hidden">
        <svg
          viewBox={`0 0 ${MOBILE_WIDTH} ${mobileGeometry.height}`}
          className="block h-auto w-full"
          style={SVG_FONT_STYLE}
          role="img"
          aria-label="Каскадная диаграмма изменения капитала"
        >
          <defs>
            {mobileGeometry.positioned.map((node) => (
              <linearGradient
                key={`mobile-${node.key}`}
                id={`waterfall-mobile-${node.key}-${uid}`}
                x1="0"
                y1="0"
                x2="1"
                y2="0"
              >
                <stop offset="0%" stopColor={node.color} stopOpacity="0.98" />
                <stop offset="100%" stopColor={node.color} stopOpacity="0.62" />
              </linearGradient>
            ))}
          </defs>

          {mobileGeometry.zeroInRange ? (
            <line
              x1={mobileGeometry.xAt(0)}
              x2={mobileGeometry.xAt(0)}
              y1={MOBILE_TOP}
              y2={mobileGeometry.height - MOBILE_BOTTOM}
              stroke="rgba(255,255,255,0.14)"
              strokeWidth="1"
            />
          ) : null}

          {mobileGeometry.positioned.map((node, index) => {
            if (index === 0) return null;
            const prev = mobileGeometry.positioned[index - 1]!;
            const prevX = mobileGeometry.xAt(prev.toRubCents);
            const fromY = prev.centerY + MOBILE_BAR_HEIGHT / 2;
            const toY = node.centerY - MOBILE_BAR_HEIGHT / 2;
            if (toY <= fromY) return null;
            return (
              <line
                key={`mobile-connector-${node.key}`}
                x1={prevX}
                x2={prevX}
                y1={fromY}
                y2={toY}
                stroke="rgba(255,255,255,0.3)"
                strokeWidth="1"
                strokeDasharray="4 4"
              />
            );
          })}

          {mobileGeometry.positioned.map((node) => {
            const isFactor = node.kind === "factor";
            const isSelected =
              isFactor && activeFactorKey === node.factorKey;
            const isHovered = isFactor && hoveredKey === node.factorKey;
            const showStroke = isSelected || isHovered;
            const valueLabel = nodeLabel(node);
            const mobileValueFontSize = 14;
            const estimatedLabelWidth =
              valueLabel.length * mobileValueFontSize * 0.58;
            const barTop = node.centerY - MOBILE_BAR_HEIGHT / 2;
            const barRight = node.left + node.width;
            const labelGap = 5;
            const canFitInside =
              node.width >= estimatedLabelWidth + 12;
            const canFitRight =
              MOBILE_CHART_RIGHT - barRight >=
              estimatedLabelWidth + labelGap;
            const canFitLeft =
              node.left - MOBILE_CHART_LEFT >=
              estimatedLabelWidth + labelGap;
            let labelX: number;
            let labelAnchor: "start" | "middle" | "end";
            let labelInside = false;
            if (canFitInside) {
              labelX = node.left + node.width / 2;
              labelAnchor = "middle";
              labelInside = true;
            } else if (canFitRight) {
              labelX = barRight + labelGap;
              labelAnchor = "start";
            } else if (canFitLeft) {
              labelX = node.left - labelGap;
              labelAnchor = "end";
            } else {
              labelX = Math.min(
                MOBILE_CHART_RIGHT,
                node.left + node.width / 2 + estimatedLabelWidth / 2
              );
              labelAnchor = "end";
              labelInside = true;
            }
            return (
              <g
                key={`mobile-${node.key}`}
                role={isFactor ? "button" : undefined}
                tabIndex={isFactor ? 0 : undefined}
                aria-label={`${node.label}: ${valueLabel} ${baseCurrency}`}
                className={
                  isFactor
                    ? "cursor-pointer outline-none focus-visible:opacity-90"
                    : undefined
                }
                onMouseEnter={() => setHoveredKey(node.key)}
                onMouseLeave={() =>
                  setHoveredKey((prev) => (prev === node.key ? null : prev))
                }
                onFocus={() => setHoveredKey(node.key)}
                onBlur={() =>
                  setHoveredKey((prev) => (prev === node.key ? null : prev))
                }
                onClick={() => {
                  if (isFactor) onSelectFactor(node.factorKey);
                }}
                onKeyDown={(event) => {
                  if (!isFactor) return;
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelectFactor(node.factorKey);
                  }
                }}
              >
                <rect
                  x={0}
                  y={node.centerY - MOBILE_ROW_HEIGHT / 2}
                  width={MOBILE_WIDTH}
                  height={MOBILE_ROW_HEIGHT}
                  fill="transparent"
                />
                {node.shortLines.map((line, lineIndex) => (
                  <text
                    key={line}
                    x={MOBILE_LABEL_X}
                    y={
                      node.centerY +
                      (node.shortLines.length === 1 ? 4 : -3 + lineIndex * 15)
                    }
                    fontSize={13}
                    fontWeight={isSelected ? 600 : 500}
                    fill={
                      isSelected || isHovered
                        ? "rgba(255,255,255,0.95)"
                        : PLACEHOLDER_COLOR_DARK
                    }
                    style={SVG_FONT_STYLE}
                  >
                    {line}
                  </text>
                ))}
                <rect
                  x={node.left}
                  y={barTop}
                  width={node.width}
                  height={MOBILE_BAR_HEIGHT}
                  rx={5}
                  fill={`url(#waterfall-mobile-${node.key}-${uid})`}
                  stroke={
                    showStroke ? "rgba(255,255,255,0.72)" : "transparent"
                  }
                  strokeWidth={showStroke ? 1.5 : 0}
                />
                {mobileGeometry.breakX != null && !isFactor ? (
                  <g>
                    <line
                      x1={mobileGeometry.breakX - 4}
                      x2={mobileGeometry.breakX + 4}
                      y1={barTop + 1}
                      y2={barTop + MOBILE_BAR_HEIGHT - 1}
                      stroke={ACCENT_FILL_LIGHT_SOLID}
                      strokeWidth={4}
                    />
                    <line
                      x1={mobileGeometry.breakX + 4}
                      x2={mobileGeometry.breakX + 12}
                      y1={barTop + 1}
                      y2={barTop + MOBILE_BAR_HEIGHT - 1}
                      stroke={ACCENT_FILL_LIGHT_SOLID}
                      strokeWidth={4}
                    />
                    <line
                      x1={mobileGeometry.breakX - 4}
                      x2={mobileGeometry.breakX + 4}
                      y1={barTop + 1}
                      y2={barTop + MOBILE_BAR_HEIGHT - 1}
                      stroke="rgba(255,255,255,0.78)"
                      strokeWidth={1.5}
                    />
                    <line
                      x1={mobileGeometry.breakX + 4}
                      x2={mobileGeometry.breakX + 12}
                      y1={barTop + 1}
                      y2={barTop + MOBILE_BAR_HEIGHT - 1}
                      stroke="rgba(255,255,255,0.78)"
                      strokeWidth={1.5}
                    />
                  </g>
                ) : null}
                <text
                  x={labelX}
                  y={node.centerY}
                  textAnchor={labelAnchor}
                  dominantBaseline="central"
                  fontSize={mobileValueFontSize}
                  fontWeight={600}
                  fill={labelInside ? "#FFFFFF" : nodeLabelColor(node)}
                  style={SVG_FONT_STYLE}
                >
                  {valueLabel}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Десктопная версия: классический горизонтальный Waterfall. */}
      <div className="hidden lg:block">
        <div className="scrollbar-dropdown min-w-0 overflow-x-auto pb-1">
          <div
            className="min-w-0"
            style={
              desktopWidth > VIEW_WIDTH
                ? { minWidth: `${desktopWidth}px` }
                : undefined
            }
          >
            <svg
              viewBox={`0 0 ${desktopWidth} ${VIEW_HEIGHT}`}
              className="h-auto w-full"
              style={SVG_FONT_STYLE}
              role="img"
              aria-label="Каскадная диаграмма изменения капитала"
            >
              <defs>
                {desktopGeometry.positioned.map((node) => (
                  <linearGradient
                    key={node.key}
                    id={`waterfall-${node.key}-${uid}`}
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="0%" stopColor={node.color} stopOpacity="0.98" />
                    <stop
                      offset="100%"
                      stopColor={node.color}
                      stopOpacity="0.62"
                    />
                  </linearGradient>
                ))}
              </defs>

              {desktopGeometry.zeroInRange ? (
                <line
                  x1={PAD_LEFT}
                  x2={desktopWidth - PAD_RIGHT}
                  y1={desktopGeometry.zeroY}
                  y2={desktopGeometry.zeroY}
                  stroke="rgba(255,255,255,0.14)"
                  strokeWidth="1"
                />
              ) : null}

              {desktopGeometry.positioned.map((node, index) => {
                if (index === 0) return null;
                const prev = desktopGeometry.positioned[index - 1]!;
                const leftX = prev.centerX + prev.barWidth / 2;
                const rightX = node.centerX - node.barWidth / 2;
                if (rightX <= leftX) return null;
                const level = desktopGeometry.yAt(prev.toRubCents);
                return (
                  <line
                    key={`connector-${node.key}`}
                    x1={leftX}
                    x2={rightX}
                    y1={level}
                    y2={level}
                    stroke="rgba(255,255,255,0.3)"
                    strokeWidth="1"
                    strokeDasharray="4 4"
                  />
                );
              })}

              {desktopGeometry.positioned.map((node) => {
                const isFactor = node.kind === "factor";
                const isSelected =
                  isFactor && activeFactorKey === node.factorKey;
                const isHovered =
                  isFactor && hoveredKey === node.factorKey;
                const showStroke = isSelected || isHovered;
                const valueLabel = nodeLabel(node);
                const labelY = node.top - 9;
                return (
                  <g
                    key={node.key}
                    role={isFactor ? "button" : undefined}
                    tabIndex={isFactor ? 0 : undefined}
                    aria-label={`${node.label}: ${valueLabel} ${baseCurrency}`}
                    className={
                      isFactor
                        ? "cursor-pointer outline-none focus-visible:opacity-90"
                        : undefined
                    }
                    onMouseEnter={() => setHoveredKey(node.key)}
                    onMouseLeave={() =>
                      setHoveredKey((prev) =>
                        prev === node.key ? null : prev
                      )
                    }
                    onFocus={() => setHoveredKey(node.key)}
                    onBlur={() =>
                      setHoveredKey((prev) =>
                        prev === node.key ? null : prev
                      )
                    }
                    onClick={() => {
                      if (isFactor) onSelectFactor(node.factorKey);
                    }}
                    onKeyDown={(event) => {
                      if (!isFactor) return;
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onSelectFactor(node.factorKey);
                      }
                    }}
                  >
                    <rect
                      x={node.centerX - node.slot / 2}
                      y={PAD_TOP}
                      width={node.slot}
                      height={VIEW_HEIGHT - PAD_TOP - PAD_BOTTOM}
                      fill="transparent"
                    />
                    <rect
                      x={node.centerX - node.barWidth / 2}
                      y={node.top}
                      width={node.barWidth}
                      height={node.height}
                      rx={5}
                      fill={`url(#waterfall-${node.key}-${uid})`}
                      stroke={
                        showStroke ? "rgba(255,255,255,0.72)" : "transparent"
                      }
                      strokeWidth={showStroke ? 1.5 : 0}
                    />
                    {desktopGeometry.breakY != null && !isFactor ? (
                      <g>
                        <line
                          x1={node.centerX - node.barWidth / 2}
                          x2={node.centerX + node.barWidth / 2}
                          y1={desktopGeometry.breakY + 2}
                          y2={desktopGeometry.breakY - 5}
                          stroke={ACCENT_FILL_LIGHT_SOLID}
                          strokeWidth={4}
                        />
                        <line
                          x1={node.centerX - node.barWidth / 2}
                          x2={node.centerX + node.barWidth / 2}
                          y1={desktopGeometry.breakY + 9}
                          y2={desktopGeometry.breakY + 2}
                          stroke={ACCENT_FILL_LIGHT_SOLID}
                          strokeWidth={4}
                        />
                        <line
                          x1={node.centerX - node.barWidth / 2}
                          x2={node.centerX + node.barWidth / 2}
                          y1={desktopGeometry.breakY + 2}
                          y2={desktopGeometry.breakY - 5}
                          stroke="rgba(255,255,255,0.78)"
                          strokeWidth={1.5}
                        />
                        <line
                          x1={node.centerX - node.barWidth / 2}
                          x2={node.centerX + node.barWidth / 2}
                          y1={desktopGeometry.breakY + 9}
                          y2={desktopGeometry.breakY + 2}
                          stroke="rgba(255,255,255,0.78)"
                          strokeWidth={1.5}
                        />
                      </g>
                    ) : null}
                    <text
                      x={node.centerX}
                      y={labelY}
                      textAnchor="middle"
                      fontSize={valueFontSize}
                      fontWeight={600}
                      fill={nodeLabelColor(node)}
                      style={SVG_FONT_STYLE}
                    >
                      {valueLabel}
                    </text>
                    {node.shortLines.map((line, lineIndex) => (
                      <text
                        key={line}
                        x={node.centerX}
                        y={
                          VIEW_HEIGHT -
                          PAD_BOTTOM +
                          22 +
                          lineIndex * axisLineHeight
                        }
                        textAnchor="middle"
                        fontSize={axisFontSize}
                        fontWeight={isSelected ? 600 : 500}
                        fill={
                          isSelected || isHovered
                            ? "rgba(255,255,255,0.95)"
                            : PLACEHOLDER_COLOR_DARK
                        }
                        style={SVG_FONT_STYLE}
                      >
                        {line}
                      </text>
                    ))}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
}
