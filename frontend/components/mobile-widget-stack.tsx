"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";

export const DASHBOARD_WIDGET_IDS = ["advisor", "payments", "assets", "cashflow", "budgets"] as const;
export type DashboardWidgetId = (typeof DASHBOARD_WIDGET_IDS)[number];

/** Старый id виджета целей → бюджеты (порядок в localStorage). */
const WIDGET_ID_ALIASES: Record<string, DashboardWidgetId> = {
  goals: "budgets",
};

const GAP_PX = 32;

type ColumnKey = "left" | "right";

type ColumnsState = {
  left: DashboardWidgetId[];
  right: DashboardWidgetId[];
};

type DragState1D = {
  mode: "single";
  id: DashboardWidgetId;
  pointerId: number;
  startY: number;
  from: number;
  to: number;
  dy: number;
  height: number;
  centers: number[];
};

type DragState2D = {
  mode: "columns";
  id: DashboardWidgetId;
  pointerId: number;
  offsetX: number;
  offsetY: number;
  x: number;
  y: number;
  width: number;
  height: number;
  origin: ColumnsState;
  toCol: ColumnKey;
  toIndex: number;
};

type DragState = DragState1D | DragState2D;

type HandleProps = {
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  onContextMenu: (event: ReactMouseEvent<HTMLDivElement>) => void;
};

const WidgetDragContext = createContext<{
  getHandleProps: (id: DashboardWidgetId) => HandleProps;
  dragEnabled: boolean;
} | null>(null);

function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) {
    return list;
  }
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function cloneColumns(columns: ColumnsState): ColumnsState {
  return { left: [...columns.left], right: [...columns.right] };
}

function columnsToFlat(columns: ColumnsState): DashboardWidgetId[] {
  return [...columns.left, ...columns.right];
}

/** Legacy flat order → две колонки как раньше (чётные слева, нечётные справа). */
function flatToColumnsEvenOdd(flat: DashboardWidgetId[]): ColumnsState {
  const left: DashboardWidgetId[] = [];
  const right: DashboardWidgetId[] = [];
  flat.forEach((id, index) => {
    if (index % 2 === 0) left.push(id);
    else right.push(id);
  });
  return { left, right };
}

function normalizeIdList(
  rawList: unknown,
  allowed: Set<string>,
  seen: Set<string>
): DashboardWidgetId[] {
  if (!Array.isArray(rawList)) return [];
  const next: DashboardWidgetId[] = [];
  for (const rawId of rawList) {
    if (typeof rawId !== "string") continue;
    const id = (WIDGET_ID_ALIASES[rawId] ?? rawId) as string;
    if (!allowed.has(id) || seen.has(id)) continue;
    seen.add(id);
    next.push(id as DashboardWidgetId);
  }
  return next;
}

function ensureAllWidgets(
  columns: ColumnsState,
  fallback: DashboardWidgetId[]
): ColumnsState {
  const present = new Set([...columns.left, ...columns.right]);
  const left = [...columns.left];
  const right = [...columns.right];
  for (const id of fallback) {
    if (present.has(id)) continue;
    left.push(id);
    present.add(id);
  }
  return { left, right };
}

function readStoredColumns(
  storageKey: string,
  fallback: DashboardWidgetId[]
): ColumnsState {
  const fallbackColumns = flatToColumnsEvenOdd(fallback);
  if (typeof window === "undefined") return fallbackColumns;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return fallbackColumns;
    const parsed: unknown = JSON.parse(raw);
    const allowed = new Set<string>(fallback);
    const seen = new Set<string>();

    if (Array.isArray(parsed)) {
      const flat = normalizeIdList(parsed, allowed, seen);
      for (const id of fallback) {
        if (seen.has(id)) continue;
        flat.push(id);
        seen.add(id);
      }
      return flatToColumnsEvenOdd(flat);
    }

    if (parsed && typeof parsed === "object") {
      const record = parsed as { left?: unknown; right?: unknown };
      const left = normalizeIdList(record.left, allowed, seen);
      const right = normalizeIdList(record.right, allowed, seen);
      return ensureAllWidgets({ left, right }, fallback);
    }

    return fallbackColumns;
  } catch {
    return fallbackColumns;
  }
}

function placeInColumns(
  columns: ColumnsState,
  id: DashboardWidgetId,
  toCol: ColumnKey,
  toIndex: number
): ColumnsState {
  const left = columns.left.filter((item) => item !== id);
  const right = columns.right.filter((item) => item !== id);
  const target = toCol === "left" ? left : right;
  const index = Math.max(0, Math.min(toIndex, target.length));
  target.splice(index, 0, id);
  return { left, right };
}

function removeFromColumns(
  columns: ColumnsState,
  id: DashboardWidgetId
): ColumnsState {
  return {
    left: columns.left.filter((item) => item !== id),
    right: columns.right.filter((item) => item !== id),
  };
}

function findColumnOf(
  columns: ColumnsState,
  id: DashboardWidgetId
): { col: ColumnKey; index: number } | null {
  const leftIndex = columns.left.indexOf(id);
  if (leftIndex >= 0) return { col: "left", index: leftIndex };
  const rightIndex = columns.right.indexOf(id);
  if (rightIndex >= 0) return { col: "right", index: rightIndex };
  return null;
}

/** После перестановки в одном списке мобилки — сохранить принадлежность колонкам. */
function columnsFromFlatMembership(
  flat: DashboardWidgetId[],
  previous: ColumnsState
): ColumnsState {
  const leftSet = new Set(previous.left);
  const rightSet = new Set(previous.right);
  const left: DashboardWidgetId[] = [];
  const right: DashboardWidgetId[] = [];
  for (const id of flat) {
    if (rightSet.has(id) && !leftSet.has(id)) right.push(id);
    else if (leftSet.has(id)) left.push(id);
    else left.push(id);
  }
  return ensureAllWidgets({ left, right }, [...DASHBOARD_WIDGET_IDS]);
}

function shiftForIndex(index: number, drag: DragState1D | null): number {
  if (!drag) return 0;
  if (index === drag.from) return drag.dy;
  if (drag.from < drag.to && index > drag.from && index <= drag.to) {
    return -(drag.height + GAP_PX);
  }
  if (drag.to < drag.from && index >= drag.to && index < drag.from) {
    return drag.height + GAP_PX;
  }
  return 0;
}

export function WidgetDragHandle({
  id,
  className,
  children,
}: {
  id: DashboardWidgetId;
  className?: string;
  children: ReactNode;
}) {
  const ctx = useContext(WidgetDragContext);
  if (!ctx) return <div className={className}>{children}</div>;
  if (!ctx.dragEnabled) {
    return <div className={className}>{children}</div>;
  }
  return (
    <div
      tabIndex={0}
      aria-label="Перетащить виджет"
      className={`min-w-0 cursor-grab touch-none active:cursor-grabbing ${className ?? ""}`}
      {...ctx.getHandleProps(id)}
    >
      {children}
    </div>
  );
}

export function MobileWidgetStack({
  storageKey,
  items,
  columns = 1,
}: {
  storageKey: string;
  items: Record<DashboardWidgetId, ReactNode>;
  /** 1 — одна колонка (мобилка); 2 — две независимые колонки с DnD между ними. */
  columns?: 1 | 2;
}) {
  const [columnState, setColumnState] = useState<ColumnsState>(() =>
    flatToColumnsEvenOdd([...DASHBOARD_WIDGET_IDS])
  );
  const [drag, setDrag] = useState<DragState | null>(null);
  const columnRef = useRef(columnState);
  const dragRef = useRef<DragState | null>(null);
  const nodesRef = useRef(new Map<DashboardWidgetId, HTMLDivElement>());
  const leftColRef = useRef<HTMLDivElement | null>(null);
  const rightColRef = useRef<HTMLDivElement | null>(null);
  const dragEnabled = true;

  const flatOrder = columnsToFlat(columnState);

  // Во время DnD виджет уходит в floating-слой; в колонках — остальные + плейсхолдер.
  const flowColumns =
    drag?.mode === "columns"
      ? removeFromColumns(drag.origin, drag.id)
      : columnState;
  const leftIds = columns === 2 ? flowColumns.left : flatOrder;
  const rightIds = columns === 2 ? flowColumns.right : [];

  useEffect(() => {
    const stored = readStoredColumns(storageKey, [...DASHBOARD_WIDGET_IDS]);
    columnRef.current = stored;
    setColumnState(stored);
  }, [storageKey]);

  const commitColumns = useCallback(
    (next: ColumnsState) => {
      const normalized = ensureAllWidgets(next, [...DASHBOARD_WIDGET_IDS]);
      columnRef.current = normalized;
      setColumnState(normalized);
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(normalized));
      } catch {
        // Порядок останется в текущей сессии, если хранилище недоступно.
      }
    },
    [storageKey]
  );

  const hitTestColumns = useCallback(
    (clientX: number, clientY: number, excludeId: DashboardWidgetId) => {
      const leftEl = leftColRef.current;
      const rightEl = rightColRef.current;
      let toCol: ColumnKey = "left";
      if (leftEl && rightEl) {
        const leftRect = leftEl.getBoundingClientRect();
        const rightRect = rightEl.getBoundingClientRect();
        const mid = (leftRect.right + rightRect.left) / 2;
        toCol = clientX < mid ? "left" : "right";
      } else if (rightEl) {
        const rightRect = rightEl.getBoundingClientRect();
        toCol = clientX >= rightRect.left ? "right" : "left";
      }

      const origin =
        dragRef.current?.mode === "columns" ? dragRef.current.origin : columnRef.current;
      const without = removeFromColumns(origin, excludeId);
      const ids = toCol === "left" ? without.left : without.right;
      let toIndex = ids.length;
      for (let index = 0; index < ids.length; index += 1) {
        const rect = nodesRef.current.get(ids[index])?.getBoundingClientRect();
        if (!rect) continue;
        if (clientY < rect.top + rect.height / 2) {
          toIndex = index;
          break;
        }
      }
      return { toCol, toIndex };
    },
    []
  );

  const finishDrag = useCallback(
    (pointerId: number) => {
      const current = dragRef.current;
      if (!current || current.pointerId !== pointerId) return;
      dragRef.current = null;
      setDrag(null);
      if (current.mode === "single") {
        const flat = columnsToFlat(columnRef.current);
        const nextFlat = moveItem(flat, current.from, current.to);
        commitColumns(columnsFromFlatMembership(nextFlat, columnRef.current));
        return;
      }
      commitColumns(
        placeInColumns(current.origin, current.id, current.toCol, current.toIndex)
      );
    },
    [commitColumns]
  );

  // Слушатели на window на всю сессию drag (не пересоздаём на каждый move).
  const dragSessionKey = drag
    ? `${drag.mode}:${drag.id}:${drag.pointerId}`
    : null;
  useEffect(() => {
    if (!dragSessionKey) return;

    const onMove = (event: PointerEvent) => {
      const current = dragRef.current;
      if (!current || current.pointerId !== event.pointerId) return;

      if (current.mode === "columns") {
        const { toCol, toIndex } = hitTestColumns(
          event.clientX,
          event.clientY,
          current.id
        );
        const next: DragState2D = {
          ...current,
          x: event.clientX,
          y: event.clientY,
          toCol,
          toIndex,
        };
        dragRef.current = next;
        setDrag(next);
        return;
      }

      const dy = event.clientY - current.startY;
      const movedCenter = current.centers[current.from] + dy;
      let to = current.from;
      let best = Number.POSITIVE_INFINITY;
      current.centers.forEach((center, index) => {
        const distance = Math.abs(movedCenter - center);
        if (distance < best) {
          best = distance;
          to = index;
        }
      });
      const next: DragState1D = { ...current, dy, to };
      dragRef.current = next;
      setDrag(next);
    };

    const onUp = (event: PointerEvent) => {
      finishDrag(event.pointerId);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [dragSessionKey, finishDrag, hitTestColumns]);

  const getHandleProps = useCallback(
    (id: DashboardWidgetId): HandleProps => ({
      onContextMenu: (event) => event.preventDefault(),
      onPointerDown: (event) => {
        if (event.button !== 0) return;
        if (dragRef.current) return;
        const node = nodesRef.current.get(id);
        if (!node) return;
        event.preventDefault();
        const rect = node.getBoundingClientRect();

        if (columns === 2) {
          const located = findColumnOf(columnRef.current, id);
          if (!located) return;
          const next: DragState2D = {
            mode: "columns",
            id,
            pointerId: event.pointerId,
            offsetX: event.clientX - rect.left,
            offsetY: event.clientY - rect.top,
            x: event.clientX,
            y: event.clientY,
            width: rect.width,
            height: rect.height,
            origin: cloneColumns(columnRef.current),
            toCol: located.col,
            toIndex: located.index,
          };
          dragRef.current = next;
          setDrag(next);
          return;
        }

        const list = columnsToFlat(columnRef.current);
        const from = list.indexOf(id);
        if (from < 0) return;
        const centers = list.map((widgetId) => {
          const widgetRect = nodesRef.current.get(widgetId)?.getBoundingClientRect();
          return widgetRect ? widgetRect.top + widgetRect.height / 2 : 0;
        });
        const next: DragState1D = {
          mode: "single",
          id,
          pointerId: event.pointerId,
          startY: event.clientY,
          from,
          to: from,
          dy: 0,
          height: rect.height,
          centers,
        };
        dragRef.current = next;
        setDrag(next);
      },
      onKeyDown: (event) => {
        if (columns === 2) {
          const located = findColumnOf(columnRef.current, id);
          if (!located) return;
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            const delta = event.key === "ArrowUp" ? -1 : 1;
            const list = columnRef.current[located.col];
            const to = located.index + delta;
            if (to < 0 || to >= list.length) return;
            const nextList = moveItem(list, located.index, to);
            commitColumns({
              ...columnRef.current,
              [located.col]: nextList,
            });
            return;
          }
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            const toCol: ColumnKey = event.key === "ArrowLeft" ? "left" : "right";
            if (toCol === located.col) return;
            commitColumns(
              placeInColumns(
                columnRef.current,
                id,
                toCol,
                columnRef.current[toCol].length
              )
            );
          }
          return;
        }

        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        const list = columnsToFlat(columnRef.current);
        const index = list.indexOf(id);
        const to = event.key === "ArrowUp" ? index - 1 : index + 1;
        const nextFlat = moveItem(list, index, to);
        commitColumns(columnsFromFlatMembership(nextFlat, columnRef.current));
      },
    }),
    [columns, commitColumns]
  );

  const renderWidget = (id: DashboardWidgetId, index: number) => {
    const singleDrag = drag?.mode === "single" ? drag : null;
    const isDragged = singleDrag?.id === id;
    const shift = singleDrag ? shiftForIndex(index, singleDrag) : 0;

    return (
      <div
        key={id}
        ref={(node) => {
          if (node) nodesRef.current.set(id, node);
          else nodesRef.current.delete(id);
        }}
        className={isDragged ? "relative z-20 min-w-0" : "min-w-0"}
        style={{
          transform: shift !== 0 ? `translate3d(0, ${shift}px, 0)` : undefined,
          transition: singleDrag && !isDragged ? "transform 180ms ease" : undefined,
          opacity: isDragged ? 0.85 : undefined,
        }}
      >
        {items[id]}
      </div>
    );
  };

  const renderColumn = (
    ids: DashboardWidgetId[],
    colRef: RefObject<HTMLDivElement | null>,
    dropCol: ColumnKey
  ) => {
    const columnsDrag = drag?.mode === "columns" ? drag : null;
    const insertAt =
      columnsDrag && columnsDrag.toCol === dropCol ? columnsDrag.toIndex : -1;

    const children: ReactNode[] = [];
    ids.forEach((id, index) => {
      if (insertAt === index && columnsDrag) {
        children.push(
          <div
            key={`placeholder-${dropCol}`}
            aria-hidden
            className="min-w-0 shrink-0 rounded-lg border border-dashed border-white/20"
            style={{ height: columnsDrag.height }}
          />
        );
      }
      children.push(renderWidget(id, index));
    });
    if (insertAt === ids.length && columnsDrag) {
      children.push(
        <div
          key={`placeholder-end-${dropCol}`}
          aria-hidden
          className="min-w-0 shrink-0 rounded-lg border border-dashed border-white/20"
          style={{ height: columnsDrag.height }}
        />
      );
    }

    return (
      <div ref={colRef} className="flex min-w-0 flex-1 flex-col gap-8">
        {children}
      </div>
    );
  };

  const columnsDrag = drag?.mode === "columns" ? drag : null;

  return (
    <WidgetDragContext.Provider value={{ getHandleProps, dragEnabled }}>
      {columns === 2 ? (
        <div className="relative flex items-start gap-8">
          {renderColumn(leftIds, leftColRef, "left")}
          {renderColumn(rightIds, rightColRef, "right")}
          {columnsDrag ? (
            <div
              className="pointer-events-none z-50 min-w-0"
              style={{
                position: "fixed",
                left: columnsDrag.x - columnsDrag.offsetX,
                top: columnsDrag.y - columnsDrag.offsetY,
                width: columnsDrag.width,
                boxShadow: "0 12px 40px rgba(0,0,0,0.35)",
              }}
            >
              {items[columnsDrag.id]}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-8">
          {flatOrder.map((id, index) => renderWidget(id, index))}
        </div>
      )}
    </WidgetDragContext.Provider>
  );
}
