"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

import { CurrencyChip } from "@/components/currency-chip";
import {
  ACTIVE_TEXT_DARK,
  GREEN,
  MODAL_BG,
  PLACEHOLDER_COLOR_DARK,
} from "@/lib/colors";
import { cn } from "@/lib/utils";

export type AiChatChartPoint = {
  date: string;
  value: number;
  label?: string;
};

export type AiChatChartSpec = {
  title?: string;
  currency?: string;
  points: AiChatChartPoint[];
};

type PlotPoint = { x: number; y: number; value: number; date: string; label?: string };

function buildLinePath(points: PlotPoint[]) {
  if (points.length === 0) return "";
  const parts = [`M ${points[0].x} ${points[0].y}`];
  for (let i = 1; i < points.length; i += 1) {
    parts.push(`L ${points[i].x} ${points[i].y}`);
  }
  return parts.join(" ");
}

function buildAreaPath(points: PlotPoint[], baselineY: number) {
  const line = buildLinePath(points);
  if (!line || points.length === 0) return "";
  return `${line} L ${points[points.length - 1].x} ${baselineY} L ${points[0].x} ${baselineY} Z`;
}

function niceStep(range: number, targetTicks: number) {
  const rough = range / Math.max(targetTicks, 1);
  const power = Math.pow(10, Math.floor(Math.log10(Math.max(rough, 1e-9))));
  const fraction = rough / power;
  let niceFraction = 1;
  if (fraction <= 1) niceFraction = 1;
  else if (fraction <= 2) niceFraction = 2;
  else if (fraction <= 5) niceFraction = 5;
  else niceFraction = 10;
  return niceFraction * power;
}

function buildTicks(minValue: number, maxValue: number) {
  const safeRange = Math.max(maxValue - minValue, 1);
  const step = niceStep(safeRange, 4);
  const minTick = Math.floor(minValue / step) * step;
  const maxTick = Math.ceil(maxValue / step) * step;
  const ticks: number[] = [];
  for (let value = minTick; value <= maxTick + step / 2; value += step) {
    ticks.push(value);
  }
  return ticks.length ? ticks : [minValue, maxValue];
}

function formatAxisValue(value: number) {
  return new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 0,
    maximumFractionDigits: Math.abs(value) >= 1000 ? 0 : 2,
  }).format(value);
}

function formatTooltipValue(value: number) {
  return new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatDateLabel(raw: string) {
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[3]}.${iso[2]}`;
  const dmy = raw.match(/^(\d{2})\.(\d{2})\.(\d{4})/);
  if (dmy) return `${dmy[1]}.${dmy[2]}`;
  return raw;
}

function asNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const cleaned = v
      .replace(/\s/g, "")
      .replace(/[^\d,.\-+]/g, "")
      .replace(",", ".");
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Parse ```finatic-chart JSON from the model. */
export function parseAiChatChartSpec(raw: string): AiChatChartSpec | null {
  const text = (raw || "").trim();
  if (!text) return null;
  try {
    const data = JSON.parse(text) as Record<string, unknown>;
    const pointsRaw = Array.isArray(data.points)
      ? data.points
      : Array.isArray(data.series)
        ? ((data.series[0] as { points?: unknown })?.points ?? [])
        : [];
    if (!Array.isArray(pointsRaw) || pointsRaw.length === 0) return null;

    const points: AiChatChartPoint[] = [];
    for (const item of pointsRaw) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const date = String(row.date ?? row.x ?? row.label ?? "").trim();
      const value = asNumber(row.value ?? row.y ?? row.amount);
      if (!date || value == null) continue;
      points.push({
        date,
        value,
        label: typeof row.label === "string" ? row.label : undefined,
      });
    }
    if (points.length < 2) return null;

    return {
      title: typeof data.title === "string" ? data.title : undefined,
      currency:
        typeof data.currency === "string"
          ? data.currency
          : typeof data.unit === "string"
            ? data.unit
            : "RUB",
      points,
    };
  } catch {
    return null;
  }
}

/** ASCII / «текстовые» графики, которые модель рисует полосками. */
export function looksLikeAsciiChart(text: string): boolean {
  const body = (text || "").trim();
  if (!body) return false;
  const lines = body.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return false;

  const pipeHeavy = lines.filter((l) => (l.match(/\|/g) || []).length >= 2).length;
  const hasDates =
    /\d{4}-\d{2}-\d{2}/.test(body) ||
    /\d{2}\.\d{2}\.\d{4}/.test(body) ||
    /[а-я]{3}'\d{2}/i.test(body);
  const hasBars =
    /[│┃─━─●○•·]/.test(body) ||
    /(^|\n)\s*\d+[.,]?\d*\s*[Mм]/.test(body) ||
    /\|\s*\|/.test(body) ||
    /_{3,}|\-{5,}/.test(body);

  if (pipeHeavy >= 3 && hasDates) return true;
  if (hasBars && hasDates && lines.length >= 3) return true;
  if (hasBars && pipeHeavy >= 2) return true;
  return false;
}

/** Попытаться вытащить точки из ASCII/псевдографика. */
export function recoverChartFromAscii(text: string): AiChatChartSpec | null {
  const lines = text.split(/\r?\n/);
  const points: AiChatChartPoint[] = [];
  for (const line of lines) {
    const iso = line.match(/(\d{4}-\d{2}-\d{2})/);
    const dmy = line.match(/(\d{2}\.\d{2}\.\d{4})/);
    const date = iso?.[1] || dmy?.[1];
    if (!date) continue;
    const nums = [...line.matchAll(/([-+]?\d[\d\s]{0,18}(?:[.,]\d+)?)/g)]
      .map((m) => asNumber(m[1]))
      .filter((n): n is number => n != null && Math.abs(n) >= 1);
    if (!nums.length) continue;
    // Берём самое «крупное» число как остаток (не год/день).
    const value = nums.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), nums[0]);
    if (value >= 1900 && value <= 2100) continue;
    points.push({ date, value });
  }
  if (points.length < 2) return null;
  return { title: "Динамика", currency: "RUB", points };
}

/**
 * Из markdown-таблицы с датой и остатком/суммой собираем chart-блок.
 * Также вычищаем ASCII code fences.
 */
export function prepareAiChatChartContent(content: string): string {
  if (!content) return content;
  let text = content;

  // Убрать/заменить ASCII-графики в code fences
  text = text.replace(/```([^\n`]*)\n([\s\S]*?)```/g, (full, lang: string, body: string) => {
    const language = String(lang || "").trim().toLowerCase();
    if (
      language === "finatic-chart" ||
      language === "chart" ||
      language === "json-chart"
    ) {
      return full;
    }
    if (language === "json" || language === "") {
      const asChart = parseAiChatChartSpec(body);
      if (asChart) {
        return `\n\`\`\`finatic-chart\n${JSON.stringify(asChart)}\n\`\`\`\n`;
      }
    }
    if (looksLikeAsciiChart(body)) {
      const recovered = recoverChartFromAscii(body);
      if (recovered) {
        return `\n\`\`\`finatic-chart\n${JSON.stringify(recovered)}\n\`\`\`\n`;
      }
      return "\n";
    }
    return full;
  });

  // Если finatic-chart ещё нет — попробуем собрать из markdown-таблицы динамики
  if (!/```finatic-chart/i.test(text)) {
    const tableRe =
      /(?:^|\n)(\|[^\n]+\|\r?\n\|[-:\s|]+\|\r?\n(?:\|[^\n]+\|\r?\n?)+)/g;
    text = text.replace(tableRe, (full, table: string) => {
      const rows = table
        .trim()
        .split(/\r?\n/)
        .map((r) =>
          r
            .split("|")
            .map((c) => c.trim())
            .filter((_, i, arr) => i > 0 && i < arr.length - 1)
        )
        .filter((cells) => cells.length > 0);
      if (rows.length < 3) return full;
      const header = rows[0].map((h) => h.toLowerCase());
      const dateIdx = header.findIndex((h) => /дата|date|период/.test(h));
      const valueIdx = header.findIndex((h) =>
        /остаток|сумма|баланс|value|amount|итого/.test(h)
      );
      if (dateIdx < 0 || valueIdx < 0) return full;
      // Не превращаем таблицу операций (есть колонка «операция») в единственный график без явного запроса —
      // но если это «остаток после» / ключевые точки — ок.
      const points: AiChatChartPoint[] = [];
      for (const row of rows.slice(2)) {
        if (row.length <= Math.max(dateIdx, valueIdx)) continue;
        const date = row[dateIdx];
        const value = asNumber(row[valueIdx]);
        if (!date || value == null) continue;
        points.push({ date, value });
      }
      if (points.length < 2) return full;
      const chart = {
        title: "Динамика",
        currency: "RUB",
        points,
      };
      return `\n\`\`\`finatic-chart\n${JSON.stringify(chart)}\n\`\`\`\n${full}`;
    });
  }

  return text;
}

type AiChatChartProps = {
  spec: AiChatChartSpec;
  className?: string;
};

/** Линейный график в формате отчёта «Доходы/расходы по периодам». */
export function AiChatChart({ spec, className }: AiChatChartProps) {
  const reactId = useId().replace(/:/g, "");
  const gradId = `ai-chat-area-${reactId}`;
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 720, height: 280 });
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [tooltipLeft, setTooltipLeft] = useState<number | null>(null);

  const width = size.width;
  const height = size.height;
  const padding = { top: 28, right: 12, bottom: 44, left: 8 };
  const innerWidth = Math.max(1, width - padding.left - padding.right);
  const innerHeight = Math.max(1, height - padding.top - padding.bottom);
  const currency = (spec.currency || "RUB").toUpperCase();

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const nextWidth = Math.max(280, Math.round(rect.width));
      const nextHeight = Math.max(220, Math.round(nextWidth * 0.42));
      setSize((prev) =>
        prev.width === nextWidth && prev.height === nextHeight
          ? prev
          : { width: nextWidth, height: nextHeight }
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const { plotPoints, ticks, linePath, areaPath, yAxisMaxWidth } = useMemo(() => {
    const values = spec.points.map((p) => p.value);
    const minV = Math.min(0, ...values);
    const maxV = Math.max(...values, 0);
    const pad = Math.max((maxV - minV) * 0.12, Math.abs(maxV) * 0.04, 1);
    const chartMin = minV - (minV < 0 ? pad : 0);
    const chartMax = maxV + pad;
    const range = chartMax - chartMin || 1;
    const tickValues = buildTicks(chartMin, chartMax);
    const labelWidth = Math.max(
      ...tickValues.map((v) => formatAxisValue(v).length * 7.2),
      36
    );
    const left = Math.min(88, Math.max(44, Math.ceil(labelWidth)));
    const usableWidth = Math.max(1, width - left - padding.right);

    const pts: PlotPoint[] = spec.points.map((p, index) => {
      const progress =
        spec.points.length <= 1 ? 0 : index / (spec.points.length - 1);
      const x = left + usableWidth * progress;
      const y = padding.top + innerHeight - ((p.value - chartMin) / range) * innerHeight;
      return { x, y, value: p.value, date: p.date, label: p.label };
    });

    const baselineY =
      padding.top + innerHeight - ((0 - chartMin) / range) * innerHeight;

    return {
      plotPoints: pts,
      ticks: tickValues.map((value) => ({
        value,
        y: padding.top + innerHeight - ((value - chartMin) / range) * innerHeight,
      })),
      linePath: buildLinePath(pts),
      areaPath: buildAreaPath(pts, Math.min(baselineY, padding.top + innerHeight)),
      yAxisMaxWidth: left,
    };
  }, [spec, width, innerHeight, padding.right, padding.top]);

  const hoverPoint = hoverIndex != null ? plotPoints[hoverIndex] : null;
  const hoverData = hoverIndex != null ? spec.points[hoverIndex] : null;

  useEffect(() => {
    if (!hoverPoint || !wrapRef.current || !tooltipRef.current) {
      setTooltipLeft(null);
      return;
    }
    const containerWidth = wrapRef.current.clientWidth;
    const tooltipWidth = tooltipRef.current.offsetWidth;
    const pad = 12;
    const clamped = Math.min(
      Math.max(hoverPoint.x, tooltipWidth / 2 + pad),
      containerWidth - tooltipWidth / 2 - pad
    );
    setTooltipLeft(clamped);
  }, [hoverPoint?.x, hoverIndex, size.width]);

  const handlePointerMove = useCallback(
    (event: React.MouseEvent<SVGSVGElement>) => {
      if (!svgRef.current || plotPoints.length === 0) return;
      if (plotPoints.length === 1) {
        setHoverIndex(0);
        return;
      }
      const ctm = svgRef.current.getScreenCTM();
      if (!ctm) return;
      let svgX = 0;
      if (typeof DOMPoint !== "undefined") {
        const pt = new DOMPoint(event.clientX, event.clientY);
        svgX = pt.matrixTransform(ctm.inverse()).x;
      } else {
        const pt = svgRef.current.createSVGPoint();
        pt.x = event.clientX;
        pt.y = event.clientY;
        svgX = pt.matrixTransform(ctm.inverse()).x;
      }
      const left = yAxisMaxWidth;
      const usable = Math.max(1, width - left - padding.right);
      const clampedX = Math.min(Math.max(svgX, left), width - padding.right);
      const progress = (clampedX - left) / usable;
      const index = Math.round(progress * (plotPoints.length - 1));
      setHoverIndex(Math.min(Math.max(index, 0), plotPoints.length - 1));
    },
    [plotPoints.length, width, yAxisMaxWidth, padding.right]
  );

  const xLabels = plotPoints.filter(
    (_, i) =>
      i === 0 ||
      i === plotPoints.length - 1 ||
      (plotPoints.length > 2 && i === Math.floor((plotPoints.length - 1) / 2))
  );

  return (
    <div
      className={cn("mb-4 overflow-hidden rounded-[9px] last:mb-0", className)}
      style={{ backgroundColor: MODAL_BG }}
    >
      <div className="flex items-center justify-between gap-2 px-3 pt-3 md:px-4">
        <p className="text-sm font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
          {spec.title || "График"}
        </p>
        <CurrencyChip code={currency} />
      </div>

      <div ref={wrapRef} className="relative min-w-0 px-2 pb-3 pt-1" style={{ width: "100%" }}>
        {hoverPoint && hoverData ? (
          <div
            ref={tooltipRef}
            className="pointer-events-none absolute z-20 rounded-[9px] px-4 py-3 text-right text-sm font-normal"
            style={{
              left: tooltipLeft != null ? `${tooltipLeft}px` : `${hoverPoint.x}px`,
              top: 0,
              transform: "translate(-50%, 0)",
              backgroundColor: MODAL_BG,
              boxShadow: "0 8px 24px rgba(0,0,0,0.35)",
            }}
          >
            <div style={{ color: PLACEHOLDER_COLOR_DARK }}>
              {formatDateLabel(hoverData.date)}
            </div>
            <div className="mt-1" style={{ color: GREEN }}>
              {formatTooltipValue(hoverData.value)} {currency}
            </div>
          </div>
        ) : null}

        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={spec.title || "График"}
          className="cursor-crosshair"
          style={{ display: "block", width: "100%", height: "auto" }}
          onMouseMove={handlePointerMove}
          onMouseLeave={() => setHoverIndex(null)}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={GREEN} stopOpacity="0.35" />
              <stop offset="100%" stopColor={GREEN} stopOpacity="0" />
            </linearGradient>
          </defs>

          {ticks.map((tick) => (
            <g key={`tick-${tick.value}`}>
              <line
                x1={yAxisMaxWidth}
                x2={width - padding.right}
                y1={tick.y}
                y2={tick.y}
                stroke="rgba(181, 174, 230, 0.16)"
                strokeWidth={1}
              />
              <text
                x={yAxisMaxWidth - 8}
                y={tick.y + 4}
                textAnchor="end"
                fill={PLACEHOLDER_COLOR_DARK}
                fontSize={12}
                fontWeight={400}
                fontFamily="inherit"
              >
                {formatAxisValue(tick.value)}
              </text>
            </g>
          ))}

          {areaPath ? <path d={areaPath} fill={`url(#${gradId})`} /> : null}
          {linePath ? (
            <path
              d={linePath}
              fill="none"
              stroke={GREEN}
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}

          {hoverPoint ? (
            <>
              <line
                x1={hoverPoint.x}
                x2={hoverPoint.x}
                y1={padding.top}
                y2={padding.top + innerHeight}
                stroke="#CFC5FF"
                strokeDasharray="4 6"
              />
              <circle
                cx={hoverPoint.x}
                cy={hoverPoint.y}
                r={6}
                fill={GREEN}
                stroke="#fff"
                strokeWidth={2}
              />
            </>
          ) : null}

          {xLabels.map((p, idx) => (
            <text
              key={`x-${p.date}-${p.x}`}
              x={p.x}
              y={height - 14}
              textAnchor={
                idx === 0 ? "start" : idx === xLabels.length - 1 ? "end" : "middle"
              }
              fill={ACTIVE_TEXT_DARK}
              fontSize={14}
              fontWeight={400}
              fontFamily="inherit"
            >
              {formatDateLabel(p.date)}
            </text>
          ))}
        </svg>
      </div>
    </div>
  );
}
