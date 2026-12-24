"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useCategoryImage } from "@/hooks/use-category-icon";
import {
  CASHFLOW_CENTER_COLOR,
  formatSankeyShare,
  type CashflowSankeyModel,
  type CashflowSankeyNode,
} from "@/lib/cashflow-sankey";
import type { CategoryLookup } from "@/lib/categories";
import { ACTIVE_TEXT_DARK } from "@/lib/colors";
import { formatAmount } from "@/lib/item-utils";

const CENTER_GRADIENT_START = "#4F7CFF";

function formatCompactRub(valueInCents: number) {
  const rub = Math.max(0, valueInCents) / 100;
  const compact = (value: number, maximumFractionDigits: number) =>
    new Intl.NumberFormat("ru-RU", {
      minimumFractionDigits: 0,
      maximumFractionDigits,
    }).format(value);
  if (rub >= 1_000_000_000) return `${compact(rub / 1_000_000_000, 1)} млрд`;
  if (rub >= 1_000_000) return `${compact(rub / 1_000_000, 1)} млн`;
  if (rub >= 100_000) return `${compact(rub / 1_000, 0)} тыс`;
  return `${compact(rub, 0)}`;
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
  iconX: number | null;
  iconY: number | null;
  iconSize: number;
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
    ? Math.max(58, Math.min(112, width * 0.295))
    : Math.max(110, Math.min(220, width * 0.24));
  const centerWidth = isMobile
    ? Math.max(46, Math.min(64, width * 0.16))
    : Math.min(112, Math.max(84, width * 0.12));
  const nodeGap = isMobile ? 16 : 22;
  const fontSize = isMobile ? 10 : 13;
  const iconSize = isMobile ? 14 : 19;
  const iconTextGap = isMobile ? 3 : 6;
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
    const hasIcon = node.categoryId != null;
    const textWidth = Math.max(
      36,
      labelWidth - (hasIcon ? iconSize + iconTextGap : 0)
    );
    const iconX = hasIcon
      ? leftNodeX - labelGap - iconSize
      : null;
    leftNodes.push({
      node,
      x: leftNodeX,
      y,
      width: nodeWidth,
      height: nodeHeight,
      label: truncateSvgLabel(node.name, textWidth, fontSize),
      labelX:
        iconX != null
          ? iconX - iconTextGap
          : leftNodeX - labelGap,
      labelY: centerY,
      labelAnchor: "end",
      iconX,
      iconY: iconX != null ? centerY - iconSize / 2 : null,
      iconSize,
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
    const hasIcon = node.categoryId != null;
    const textWidth = Math.max(
      36,
      labelWidth - (hasIcon ? iconSize + iconTextGap : 0)
    );
    const iconX = hasIcon
      ? rightNodeX + nodeWidth + labelGap
      : null;
    rightNodes.push({
      node,
      x: rightNodeX,
      y,
      width: nodeWidth,
      height: nodeHeight,
      label: truncateSvgLabel(node.name, textWidth, fontSize),
      labelX:
        iconX != null
          ? iconX + iconSize + iconTextGap
          : rightNodeX + nodeWidth + labelGap,
      labelY: centerY,
      labelAnchor: "start",
      iconX,
      iconY: iconX != null ? centerY - iconSize / 2 : null,
      iconSize,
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

function SankeyCategoryIcon({
  categoryId,
  categoryLookup,
  apiBase,
  x,
  y,
  size,
  opacity,
  fallbackColor,
}: {
  categoryId: number;
  categoryLookup: CategoryLookup;
  apiBase: string;
  x: number;
  y: number;
  size: number;
  opacity: number;
  fallbackColor: string;
}) {
  const { imageSrc, onError, showFallbackIcon } = useCategoryImage(
    categoryId,
    categoryLookup,
    apiBase
  );
  if (!imageSrc || showFallbackIcon) {
    return (
      <g opacity={opacity} pointerEvents="none">
        <rect
          x={x}
          y={y}
          width={size}
          height={size}
          rx={size * 0.28}
          fill={fallbackColor}
          opacity={0.9}
        />
        <circle
          cx={x + size / 2}
          cy={y + size / 2}
          r={size * 0.2}
          fill="rgba(255,255,255,0.85)"
        />
      </g>
    );
  }
  return (
    <image
      href={imageSrc}
      x={x}
      y={y}
      width={size}
      height={size}
      preserveAspectRatio="xMidYMid meet"
      opacity={opacity}
      pointerEvents="none"
      onError={onError}
    />
  );
}

export function CashflowSankeyChart({
  model,
  selectedNodeId,
  hoveredNodeId,
  onSelectNode,
  onHoverNode,
  isDesktop,
  categoryLookup,
  apiBase,
}: {
  model: CashflowSankeyModel;
  selectedNodeId: string | null;
  hoveredNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  onHoverNode: (nodeId: string | null) => void;
  isDesktop: boolean;
  categoryLookup: CategoryLookup;
  apiBase: string;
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
        {layoutNode.iconX != null && layoutNode.iconY != null && node.categoryId != null ? (
          <SankeyCategoryIcon
            categoryId={node.categoryId}
            categoryLookup={categoryLookup}
            apiBase={apiBase}
            x={layoutNode.iconX}
            y={layoutNode.iconY}
            size={layoutNode.iconSize}
            opacity={nodeOpacity(node.id)}
            fallbackColor={node.color}
          />
        ) : null}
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
  const centerCx = center.x + center.width / 2;
  const centerMiddleY = center.y + center.height / 2;
  const centerFontSize = isCompact ? 10 : 12;
  const centerAmountFontSize = isCompact ? 10.5 : 13;
  const centerAmountY = centerMiddleY + (isCompact ? 13 : 16);
  const currencyChipWidth = isCompact ? 26 : 34;
  const currencyChipHeight = isCompact ? 11 : 14;
  const currencyChipY = centerAmountY + (isCompact ? 10 : 12);
  const currencyChipRadius = isCompact ? 3 : 4;
  const currencyChipFontSize = isCompact ? 6.5 : 8;

  return (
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
            fill={`url(#cashflow-center-${uid})`}
            stroke="rgba(255,255,255,0.22)"
            strokeWidth={1}
          />
          <text
            x={centerCx}
            y={centerMiddleY - (isCompact ? 16 : 19)}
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
            x={centerCx}
            y={centerMiddleY - 5}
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
            x={centerCx}
            y={centerAmountY}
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
          <g pointerEvents="none">
            <rect
              x={centerCx - currencyChipWidth / 2}
              y={currencyChipY}
              width={currencyChipWidth}
              height={currencyChipHeight}
              rx={currencyChipRadius}
              fill="#5544D1"
              stroke="rgba(255,255,255,0.22)"
              strokeWidth={0.6}
            />
            <text
              x={centerCx}
              y={currencyChipY + currencyChipHeight / 2}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={currencyChipFontSize}
              fontWeight={600}
              fill="#FFFFFF"
              className="select-none"
            >
              RUB
            </text>
          </g>
        </g>
      </svg>
    </div>
  );
}
