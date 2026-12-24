"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ReportChartReadout } from "@/components/reports/report-ui";
import {
  CASHFLOW_CENTER_COLOR,
  formatSankeyShare,
  getCashflowNodeKindLabel,
  type CashflowSankeyModel,
  type CashflowSankeyNode,
} from "@/lib/cashflow-sankey";
import { ACTIVE_TEXT_DARK, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { formatAmount } from "@/lib/item-utils";

const CENTER_GRADIENT_START = "#4F7CFF";

function formatCompactRub(valueInCents: number) {
  const rub = Math.max(0, valueInCents) / 100;
  const compact = (value: number, maximumFractionDigits: number) =>
    new Intl.NumberFormat("ru-RU", {
      minimumFractionDigits: 0,
      maximumFractionDigits,
    }).format(value);
  if (rub >= 1_000_000_000) return `${compact(rub / 1_000_000_000, 1)} млрд ₽`;
  if (rub >= 1_000_000) return `${compact(rub / 1_000_000, 1)} млн ₽`;
  if (rub >= 100_000) return `${compact(rub / 1_000, 0)} тыс ₽`;
  return `${compact(rub, 0)} ₽`;
}

function truncateSvgLabel(label: string, maxWidth: number, fontSize: number) {
  const normalized = label.trim();
  if (!normalized) return "";
  const maxChars = Math.max(4, Math.floor(maxWidth / (fontSize * 0.56)));
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

function ribbonPath(
  startX: number,
  startTop: number,
  startBottom: number,
  endX: number,
  endTop: number,
  endBottom: number
) {
  const midX = (startX + endX) / 2;
  return [
    `M ${startX} ${startTop}`,
    `C ${midX} ${startTop} ${midX} ${endTop} ${endX} ${endTop}`,
    `L ${endX} ${endBottom}`,
    `C ${midX} ${endBottom} ${midX} ${startBottom} ${startX} ${startBottom}`,
    "Z",
  ].join(" ");
}

type LayoutNode = {
  node: CashflowSankeyNode;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  labelX: number;
  labelY: number;
  labelAnchor: "start" | "end";
  hitX: number;
  hitY: number;
  hitWidth: number;
  hitHeight: number;
  ribbonPath: string;
};

type SankeyLayout = {
  width: number;
  height: number;
  leftNodes: LayoutNode[];
  rightNodes: LayoutNode[];
  center: { x: number; y: number; width: number; height: number };
  nodeWidth: number;
  gap: number;
  fontSize: number;
};

function computeNodeHeights(
  nodes: CashflowSankeyNode[],
  totalFlowRubCents: number,
  flowHeight: number
) {
  let used = 0;
  return nodes.map((node, index) => {
    if (index === nodes.length - 1) {
      return Math.max(0, flowHeight - used);
    }
    const height = (node.totalRubCents / totalFlowRubCents) * flowHeight;
    used += height;
    return height;
  });
}

function buildSankeyLayout(
  containerWidth: number,
  isMobile: boolean,
  model: CashflowSankeyModel
): SankeyLayout {
  const width = Math.max(260, containerWidth);
  const padX = isMobile ? 4 : 8;
  const padY = isMobile ? 14 : 20;
  const labelGap = isMobile ? 4 : 8;
  const nodeWidth = isMobile ? 6 : 12;
  const labelWidth = isMobile
    ? Math.max(58, Math.min(104, width * 0.28))
    : Math.max(110, Math.min(210, width * 0.235));
  const centerWidth = isMobile
    ? Math.max(46, Math.min(64, width * 0.16))
    : Math.min(112, Math.max(84, width * 0.12));
  const nodeGap = isMobile ? 16 : 22;
  const fontSize = isMobile ? 10 : 13;
  const maxNodes = Math.max(model.leftNodes.length, model.rightNodes.length, 1);
  const minFlowHeight = isMobile ? 210 : 260;
  const perNodeFlow = isMobile ? 24 : 30;
  const flowHeight = Math.max(minFlowHeight, maxNodes * perNodeFlow);

  const leftColumnHeight =
    flowHeight + nodeGap * Math.max(0, model.leftNodes.length - 1);
  const rightColumnHeight =
    flowHeight + nodeGap * Math.max(0, model.rightNodes.length - 1);
  const contentHeight = Math.max(
    flowHeight,
    leftColumnHeight,
    rightColumnHeight
  );
  const height = padY * 2 + contentHeight;

  const leftColumnTop = padY + (contentHeight - leftColumnHeight) / 2;
  const rightColumnTop = padY + (contentHeight - rightColumnHeight) / 2;
  const centerTop = padY + (contentHeight - flowHeight) / 2;

  const leftNodeX = padX + labelWidth + labelGap;
  const centerX = width / 2 - centerWidth / 2;
  const rightNodeX = width - padX - labelWidth - labelGap - nodeWidth;
  const leftRibbonStartX = leftNodeX + nodeWidth;
  const rightRibbonStartX = centerX + centerWidth;

  const leftHeights = computeNodeHeights(
    model.leftNodes,
    model.totalFlowRubCents,
    flowHeight
  );
  const rightHeights = computeNodeHeights(
    model.rightNodes,
    model.totalFlowRubCents,
    flowHeight
  );

  const leftNodes: LayoutNode[] = [];
  let leftCursorY = leftColumnTop;
  let leftFlowCursor = 0;
  model.leftNodes.forEach((node, index) => {
    const nodeHeight = leftHeights[index] ?? 0;
    const y = leftCursorY;
    const centerSliceTop = centerTop + leftFlowCursor;
    const centerSliceBottom = centerSliceTop + nodeHeight;
    const hitHeight = Math.max(nodeHeight, isMobile ? 16 : 18);
    const centerY = y + nodeHeight / 2;
    leftNodes.push({
      node,
      x: leftNodeX,
      y,
      width: nodeWidth,
      height: nodeHeight,
      label: truncateSvgLabel(node.name, labelWidth, fontSize),
      labelX: leftNodeX - labelGap,
      labelY: centerY,
      labelAnchor: "end",
      hitX: padX,
      hitY: centerY - hitHeight / 2,
      hitWidth: leftNodeX + nodeWidth - padX,
      hitHeight,
      ribbonPath: ribbonPath(
        leftRibbonStartX,
        y,
        y + nodeHeight,
        centerX,
        centerSliceTop,
        centerSliceBottom
      ),
    });
    leftCursorY += nodeHeight + nodeGap;
    leftFlowCursor += nodeHeight;
  });

  const rightNodes: LayoutNode[] = [];
  let rightCursorY = rightColumnTop;
  let rightFlowCursor = 0;
  model.rightNodes.forEach((node, index) => {
    const nodeHeight = rightHeights[index] ?? 0;
    const y = rightCursorY;
    const centerSliceTop = centerTop + rightFlowCursor;
    const centerSliceBottom = centerSliceTop + nodeHeight;
    const hitHeight = Math.max(nodeHeight, isMobile ? 16 : 18);
    const centerY = y + nodeHeight / 2;
    rightNodes.push({
      node,
      x: rightNodeX,
      y,
      width: nodeWidth,
      height: nodeHeight,
      label: truncateSvgLabel(node.name, labelWidth, fontSize),
      labelX: rightNodeX + nodeWidth + labelGap,
      labelY: centerY,
      labelAnchor: "start",
      hitX: rightNodeX,
      hitY: centerY - hitHeight / 2,
      hitWidth: width - padX - rightNodeX,
      hitHeight,
      ribbonPath: ribbonPath(
        rightRibbonStartX,
        centerSliceTop,
        centerSliceBottom,
        rightNodeX,
        y,
        y + nodeHeight
      ),
    });
    rightCursorY += nodeHeight + nodeGap;
    rightFlowCursor += nodeHeight;
  });

  return {
    width,
    height,
    leftNodes,
    rightNodes,
    center: {
      x: centerX,
      y: centerTop,
      width: centerWidth,
      height: flowHeight,
    },
    nodeWidth,
    gap: nodeGap,
    fontSize,
  };
}

export function CashflowSankeyChart({
  model,
  selectedNodeId,
  hoveredNodeId,
  onSelectNode,
  onHoverNode,
  isDesktop,
}: {
  model: CashflowSankeyModel;
  selectedNodeId: string | null;
  hoveredNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  onHoverNode: (nodeId: string | null) => void;
  isDesktop: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(() =>
    isDesktop ? 820 : 340
  );
  const isCompact = !isDesktop || containerWidth < 560;

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const update = () => {
      const next = Math.round(element.getBoundingClientRect().width);
      if (next > 0) {
        setContainerWidth((prev) => (prev === next ? prev : next));
      }
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const layout = useMemo(
    () => buildSankeyLayout(containerWidth, isCompact, model),
    [containerWidth, isCompact, model]
  );

  const nodeById = useMemo(() => {
    const map = new Map<string, CashflowSankeyNode>();
    [...model.leftNodes, ...model.rightNodes].forEach((node) =>
      map.set(node.id, node)
    );
    return map;
  }, [model]);

  const selectedNode = selectedNodeId
    ? nodeById.get(selectedNodeId) ?? null
    : null;
  const hoveredNode = hoveredNodeId
    ? nodeById.get(hoveredNodeId) ?? null
    : null;
  const activeNode = hoveredNode ?? selectedNode;
  const activeShare = activeNode
    ? formatSankeyShare(activeNode.totalRubCents, model.totalFlowRubCents)
    : null;

  const linkOpacity = (nodeId: string) => {
    const isSelected = selectedNodeId === nodeId;
    const isHovered = hoveredNodeId === nodeId;
    if (isSelected) return 0.9;
    if (isHovered) return 0.72;
    return selectedNodeId ? 0.26 : 0.52;
  };

  const nodeOpacity = (nodeId: string) => {
    if (selectedNodeId === nodeId || hoveredNodeId === nodeId) return 1;
    return selectedNodeId ? 0.58 : 0.94;
  };

  const labelFill = (nodeId: string) => {
    if (selectedNodeId === nodeId || hoveredNodeId === nodeId) {
      return "rgba(255,255,255,0.98)";
    }
    return selectedNodeId ? "rgba(255,255,255,0.5)" : ACTIVE_TEXT_DARK;
  };

  const handlePointerEnter =
    (nodeId: string) => (event: ReactPointerEvent<SVGElement>) => {
      if (event.pointerType === "mouse") onHoverNode(nodeId);
    };
  const handlePointerLeave =
    (nodeId: string) => (event: ReactPointerEvent<SVGElement>) => {
      if (event.pointerType === "mouse" && hoveredNodeId === nodeId) {
        onHoverNode(null);
      }
    };

  const orderedLeftNodes = useMemo(() => {
    if (!selectedNodeId) return layout.leftNodes;
    return [...layout.leftNodes].sort(
      (a, b) =>
        Number(a.node.id === selectedNodeId) -
        Number(b.node.id === selectedNodeId)
    );
  }, [layout.leftNodes, selectedNodeId]);

  const orderedRightNodes = useMemo(() => {
    if (!selectedNodeId) return layout.rightNodes;
    return [...layout.rightNodes].sort(
      (a, b) =>
        Number(a.node.id === selectedNodeId) -
        Number(b.node.id === selectedNodeId)
    );
  }, [layout.rightNodes, selectedNodeId]);

  const renderLink = (layoutNode: LayoutNode) => {
    const { node } = layoutNode;
    const share = formatSankeyShare(
      node.totalRubCents,
      model.totalFlowRubCents
    );
    const isCategory = node.kind === "income" || node.kind === "expense";
    const operationsLabel = isCategory
      ? `, операций: ${node.operations.length}`
      : "";
    return (
      <path
        key={`link-${node.id}`}
        d={layoutNode.ribbonPath}
        fill={node.color}
        fillOpacity={linkOpacity(node.id)}
        stroke="transparent"
        strokeWidth={1}
        className="cursor-pointer outline-none transition-[fill-opacity] duration-200 focus-visible:stroke-white/70"
        style={{ transition: "fill-opacity 180ms ease" }}
        role="button"
        tabIndex={0}
        aria-pressed={selectedNodeId === node.id}
        aria-label={`${node.name}: ${formatAmount(node.totalRubCents)} рублей, ${share} от общего потока${operationsLabel}`}
        onClick={() => onSelectNode(node.id)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onSelectNode(node.id);
          }
        }}
        onPointerEnter={handlePointerEnter(node.id)}
        onPointerLeave={handlePointerLeave(node.id)}
        onFocus={() => onHoverNode(node.id)}
        onBlur={() => {
          if (hoveredNodeId === node.id) onHoverNode(null);
        }}
      >
        <title>{`${node.name}: ${formatAmount(node.totalRubCents)} ₽ (${share})`}</title>
      </path>
    );
  };

  const renderSideNode = (layoutNode: LayoutNode) => {
    const { node } = layoutNode;
    const isSelected = selectedNodeId === node.id;
    const isHovered = hoveredNodeId === node.id;
    const share = formatSankeyShare(
      node.totalRubCents,
      model.totalFlowRubCents
    );
    return (
      <g
        key={`node-${node.id}`}
        className="cursor-pointer"
        onClick={() => onSelectNode(node.id)}
        onPointerEnter={handlePointerEnter(node.id)}
        onPointerLeave={handlePointerLeave(node.id)}
        style={{ transition: "opacity 180ms ease" }}
      >
        <rect
          x={layoutNode.hitX}
          y={layoutNode.hitY}
          width={layoutNode.hitWidth}
          height={layoutNode.hitHeight}
          fill="transparent"
          pointerEvents="all"
        />
        <rect
          x={layoutNode.x}
          y={layoutNode.y}
          width={layoutNode.width}
          height={layoutNode.height}
          rx={layoutNode.width / 2}
          fill={node.color}
          opacity={nodeOpacity(node.id)}
          stroke={
            isSelected
              ? "rgba(255,255,255,0.65)"
              : isHovered
                ? "rgba(255,255,255,0.35)"
                : "transparent"
          }
          strokeWidth={1}
          style={{ transition: "opacity 180ms ease" }}
        />
        <text
          x={layoutNode.labelX}
          y={layoutNode.labelY}
          textAnchor={layoutNode.labelAnchor}
          dominantBaseline="central"
          fontSize={layout.fontSize}
          fontWeight={isSelected || isHovered ? 600 : 500}
          fill={labelFill(node.id)}
          pointerEvents="none"
          className="select-none"
          style={{ transition: "fill 180ms ease" }}
        >
          {layoutNode.label}
        </text>
        <title>{`${node.name}: ${formatAmount(node.totalRubCents)} ₽ (${share})`}</title>
      </g>
    );
  };

  const center = layout.center;
  const centerFontSize = isCompact ? 10 : 12;
  const centerAmountFontSize = isCompact ? 10.5 : 13;

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <ReportChartReadout
        dateLabel={
          activeNode
            ? activeNode.name
            : "Общий поток за выбранный период"
        }
        sublabel={
          activeNode
            ? getCashflowNodeKindLabel(activeNode.kind)
            : "Нажмите на ленту или категорию, чтобы увидеть сумму, долю и операции"
        }
        right={
          activeNode ? (
            <span className="inline-flex flex-wrap items-center justify-end gap-x-1.5 gap-y-0.5">
              <span className="font-semibold">
                {formatAmount(activeNode.totalRubCents)} ₽
              </span>
              <span style={{ color: PLACEHOLDER_COLOR_DARK }}>
                {activeShare}
              </span>
            </span>
          ) : (
            <span className="font-semibold">
              {formatAmount(model.totalFlowRubCents)} ₽
            </span>
          )
        }
      />

      <div ref={containerRef} className="w-full min-w-0">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="block h-auto w-full"
          role="group"
          aria-label="Диаграмма Санкей: структура денежных потоков за период"
        >
          <defs>
            <linearGradient
              id={`cashflow-center-${uid}`}
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              <stop offset="0%" stopColor={CENTER_GRADIENT_START} />
              <stop offset="100%" stopColor={CASHFLOW_CENTER_COLOR} />
            </linearGradient>
          </defs>

          {orderedLeftNodes.map(renderLink)}
          {orderedRightNodes.map(renderLink)}
          {layout.leftNodes.map(renderSideNode)}
          {layout.rightNodes.map(renderSideNode)}

          <g>
            <rect
              x={center.x}
              y={center.y}
              width={center.width}
              height={center.height}
              rx={isCompact ? 5 : 8}
              fill={`url(#cashflow-center-${uid})`}
              stroke="rgba(255,255,255,0.22)"
              strokeWidth={1}
            />
            <text
              x={center.x + center.width / 2}
              y={center.y + center.height / 2 - (isCompact ? 16 : 19)}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={centerFontSize}
              fontWeight={500}
              fill="rgba(255,255,255,0.82)"
              pointerEvents="none"
              className="select-none"
            >
              Общий
            </text>
            <text
              x={center.x + center.width / 2}
              y={center.y + center.height / 2 - 5}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={centerFontSize}
              fontWeight={500}
              fill="rgba(255,255,255,0.82)"
              pointerEvents="none"
              className="select-none"
            >
              поток
            </text>
            <text
              x={center.x + center.width / 2}
              y={center.y + center.height / 2 + (isCompact ? 13 : 16)}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={centerAmountFontSize}
              fontWeight={600}
              fill="rgba(255,255,255,0.98)"
              pointerEvents="none"
              className="select-none"
            >
              {formatCompactRub(model.totalFlowRubCents)}
            </text>
          </g>
        </svg>
      </div>

      <p
        className="mt-1 text-xs leading-4"
        style={{ color: PLACEHOLDER_COLOR_DARK }}
      >
        Ширина ленты пропорциональна сумме. Учитываются только фактические
        операции, переводы между своими счетами не входят.
      </p>
    </div>
  );
}
