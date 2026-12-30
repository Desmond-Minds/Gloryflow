import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronsDownUp, ChevronsUpDown, GripVertical, RotateCcw } from 'lucide-react';

const MASONRY_ROW_UNIT = 2;

const ORDER_STORAGE_PREFIX = 'gloryflow_tile_order_v1:';
const COLLAPSE_STORAGE_KEY = 'gloryflow_tile_collapsed_v1';

type CollapseMap = Record<string, boolean>;

function readCollapseMap(): CollapseMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(COLLAPSE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as CollapseMap) : {};
  } catch {
    return {};
  }
}

function writeCollapseMap(next: CollapseMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(COLLAPSE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

function readOrder(boardId: string): string[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${ORDER_STORAGE_PREFIX}${boardId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : null;
  } catch {
    return null;
  }
}

function writeOrder(boardId: string, order: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${ORDER_STORAGE_PREFIX}${boardId}`, JSON.stringify(order));
  } catch {
    // ignore storage quota errors
  }
}

function clearOrder(boardId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${ORDER_STORAGE_PREFIX}${boardId}`);
  } catch {
    // ignore
  }
}

function reconcileOrder(saved: string[] | null, defaultIds: string[]): string[] {
  if (!saved || saved.length === 0) return defaultIds;
  const validSet = new Set(defaultIds);
  const kept = saved.filter((id) => validSet.has(id));
  const seen = new Set(kept);
  for (let i = 0; i < defaultIds.length; i++) {
    const id = defaultIds[i];
    if (!seen.has(id)) {
      // Insert newly added tile immediately after its closest existing predecessor from defaultIds
      let insertAt = kept.length;
      for (let prev = i - 1; prev >= 0; prev--) {
        const prevIdx = kept.indexOf(defaultIds[prev]);
        if (prevIdx !== -1) {
          insertAt = prevIdx + 1;
          break;
        }
      }
      kept.splice(insertAt, 0, id);
      seen.add(id);
    }
  }
  return kept;
}

const collapseListeners = new Set<() => void>();

function notifyCollapseChange() {
  for (const listener of collapseListeners) {
    listener();
  }
}

export function setPanelsCollapsedBulk(panelIds: string[], collapsed: boolean): void {
  const map = readCollapseMap();
  for (const id of panelIds) {
    map[id] = collapsed;
  }
  writeCollapseMap(map);
  notifyCollapseChange();
}

export function clearPanelsCollapsedBulk(panelIds: string[]): void {
  const map = readCollapseMap();
  for (const id of panelIds) {
    delete map[id];
  }
  writeCollapseMap(map);
  notifyCollapseChange();
}

export function usePanelCollapse(
  panelId: string,
  defaultCollapsed = false
): [boolean, () => void, (next: boolean) => void] {
  const [collapsed, setCollapsedState] = useState<boolean>(() => {
    const map = readCollapseMap();
    return typeof map[panelId] === 'boolean' ? map[panelId] : defaultCollapsed;
  });

  useEffect(() => {
    const sync = () => {
      const map = readCollapseMap();
      setCollapsedState(typeof map[panelId] === 'boolean' ? map[panelId] : defaultCollapsed);
    };
    collapseListeners.add(sync);
    return () => {
      collapseListeners.delete(sync);
    };
  }, [panelId, defaultCollapsed]);

  const setCollapsed = useCallback(
    (next: boolean) => {
      const map = readCollapseMap();
      map[panelId] = next;
      writeCollapseMap(map);
      setCollapsedState(next);
      notifyCollapseChange();
    },
    [panelId]
  );

  const toggle = useCallback(() => {
    setCollapsed(!collapsed);
  }, [collapsed, setCollapsed]);

  return [collapsed, toggle, setCollapsed];
}

export interface WorkspaceTileConfig {
  id: string;
  title: React.ReactNode;
  icon?: React.ReactNode;
  subtitle?: React.ReactNode;
  headerActions?: React.ReactNode;
  className?: string;
  /** Optional grid column placement class (e.g. "xl:col-start-1") applied only when using default layout order. */
  defaultPlacementClassName?: string;
  tileClassName?: string;
  headerClassName?: string;
  bodyClassName?: string;
  defaultCollapsed?: boolean;
  /** Keep children mounted using CSS `hidden` when collapsed (essential for live audio/mic panels). */
  keepMountedWhenCollapsed?: boolean;
  /** Optional custom border/accent styling class on the tile card. */
  accentBorderClass?: string;
  /** Hide the tile completely without changing saved order. */
  hidden?: boolean;
  content: React.ReactNode;
}

interface WorkspaceTileBoardProps {
  boardId: string;
  tiles: WorkspaceTileConfig[];
  /** Grid / layout container classes (e.g. "grid grid-cols-1 xl:grid-cols-12 gap-4 items-start"). */
  gridClassName?: string;
  /** Show compact Expand All / Collapse All / Reset Layout controls above the board. */
  showBoardControls?: boolean;
  boardLabel?: string;
  /** Compact visual styling for nested sub-boards. */
  compact?: boolean;
}

export function WorkspaceTileBoard({
  boardId,
  tiles,
  gridClassName = 'grid grid-cols-1 xl:grid-cols-12 gap-4 items-start',
  showBoardControls = true,
  boardLabel,
  compact = false,
}: WorkspaceTileBoardProps) {
  const defaultIds = useMemo(() => tiles.map((t) => t.id), [tiles]);
  const defaultKey = defaultIds.join('|');

  const [order, setOrder] = useState<string[]>(() =>
    reconcileOrder(readOrder(boardId), defaultIds)
  );
  const [armedTileId, setArmedTileId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const draggingRef = useRef<string | null>(null);

  useEffect(() => {
    setOrder((prev) => {
      const saved = readOrder(boardId);
      const next = reconcileOrder(saved ?? prev, defaultIds);
      if (next.length === prev.length && next.every((v, i) => v === prev[i])) {
        return prev;
      }
      return next;
    });
  }, [boardId, defaultKey]);

  const tileMap = useMemo(() => {
    const map = new Map<string, WorkspaceTileConfig>();
    for (const t of tiles) {
      map.set(t.id, t);
    }
    return map;
  }, [tiles]);

  const orderedTiles = useMemo(() => {
    const list: WorkspaceTileConfig[] = [];
    for (const id of order) {
      const tile = tileMap.get(id);
      if (tile && !tile.hidden) list.push(tile);
    }
    return list;
  }, [order, tileMap]);

  const isOrderCustomized = useMemo(() => {
    if (order.length !== defaultIds.length) return true;
    return order.some((id, idx) => id !== defaultIds[idx]);
  }, [order, defaultIds]);

  const moveTile = useCallback(
    (sourceId: string, targetId: string) => {
      if (!sourceId || !targetId || sourceId === targetId) return;
      setOrder((prev) => {
        const fromIdx = prev.indexOf(sourceId);
        const toIdx = prev.indexOf(targetId);
        if (fromIdx === -1 || toIdx === -1) return prev;
        const next = [...prev];
        const [moved] = next.splice(fromIdx, 1);
        next.splice(toIdx, 0, moved);
        writeOrder(boardId, next);
        return next;
      });
    },
    [boardId]
  );

  const panelKeys = useMemo(
    () => tiles.map((t) => `${boardId}:${t.id}`),
    [boardId, tiles]
  );

  const handleResetLayout = useCallback(() => {
    clearOrder(boardId);
    setOrder(defaultIds);
    clearPanelsCollapsedBulk(panelKeys);
  }, [boardId, defaultIds, panelKeys]);

  const handleDragStart = useCallback(
    (tileId: string, e: React.DragEvent<HTMLElement>) => {
      draggingRef.current = tileId;
      setDraggingId(tileId);
      e.dataTransfer.effectAllowed = 'move';
      try {
        e.dataTransfer.setData('text/plain', `${boardId}::${tileId}`);
      } catch {
        // some embedded contexts restrict setData
      }
    },
    [boardId]
  );

  const handleDragOver = useCallback(
    (tileId: string, e: React.DragEvent<HTMLElement>) => {
      if (!draggingRef.current || draggingRef.current === tileId) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (dropTargetId !== tileId) {
        setDropTargetId(tileId);
      }
    },
    [dropTargetId]
  );

  const handleDrop = useCallback(
    (targetId: string, e: React.DragEvent<HTMLElement>) => {
      e.preventDefault();
      const sourceId = draggingRef.current;
      if (sourceId && sourceId !== targetId) {
        moveTile(sourceId, targetId);
      }
      draggingRef.current = null;
      setDraggingId(null);
      setDropTargetId(null);
      setArmedTileId(null);
    },
    [moveTile]
  );

  const handleDragEnd = useCallback(() => {
    draggingRef.current = null;
    setDraggingId(null);
    setDropTargetId(null);
    setArmedTileId(null);
  }, []);

  return (
    <div className={compact ? 'space-y-2' : 'space-y-2.5'}>
      {showBoardControls && orderedTiles.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[11px] text-neutral-400">
          <span className="inline-flex items-center gap-1.5 text-neutral-400">
            <GripVertical className="w-3.5 h-3.5 text-[#D4A853]/80" />
            <span>
              {boardLabel ? `${boardLabel} · ` : ''}Drag handle to rearrange · Click chevron to collapse
            </span>
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPanelsCollapsedBulk(panelKeys, false)}
              className="px-2 py-0.5 rounded bg-[#12151D] hover:bg-white/10 border border-white/10 text-[10px] font-medium text-neutral-300 hover:text-white inline-flex items-center gap-1 whitespace-nowrap transition-colors"
              title="Expand all sections in this view"
            >
              <ChevronsUpDown className="w-3 h-3" />
              Expand All
            </button>
            <button
              type="button"
              onClick={() => setPanelsCollapsedBulk(panelKeys, true)}
              className="px-2 py-0.5 rounded bg-[#12151D] hover:bg-white/10 border border-white/10 text-[10px] font-medium text-neutral-300 hover:text-white inline-flex items-center gap-1 whitespace-nowrap transition-colors"
              title="Collapse all sections in this view"
            >
              <ChevronsDownUp className="w-3 h-3" />
              Collapse All
            </button>
            {isOrderCustomized && (
              <button
                type="button"
                onClick={handleResetLayout}
                className="px-2 py-0.5 rounded bg-[#D4A853]/15 hover:bg-[#D4A853]/25 border border-[#D4A853]/40 text-[10px] font-semibold text-[#F0C76E] inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                title="Restore default tile positions and open all sections"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Layout
              </button>
            )}
          </div>
        </div>
      )}

      <div
        className={`${gridClassName} grid-flow-row-dense items-start ${compact ? '-mb-3' : '-mb-4'}`}
        style={{ gridAutoRows: `${MASONRY_ROW_UNIT}px`, rowGap: 0 }}
      >
        {orderedTiles.map((tile) => (
          <SortableCollapsibleTile
            key={tile.id}
            boardId={boardId}
            tile={tile}
            compact={compact}
            useDefaultPlacement={!isOrderCustomized}
            isArmed={armedTileId === tile.id}
            isDragging={draggingId === tile.id}
            isDropTarget={dropTargetId === tile.id && draggingId !== null && draggingId !== tile.id}
            onArmDrag={() => setArmedTileId(tile.id)}
            onDisarmDrag={() => {
              if (!draggingRef.current) setArmedTileId(null);
            }}
            onDragStart={(e) => handleDragStart(tile.id, e)}
            onDragOver={(e) => handleDragOver(tile.id, e)}
            onDragLeave={() => {
              if (dropTargetId === tile.id) setDropTargetId(null);
            }}
            onDrop={(e) => handleDrop(tile.id, e)}
            onDragEnd={handleDragEnd}
          />
        ))}
      </div>
    </div>
  );
}

interface SortableCollapsibleTileProps {
  boardId: string;
  tile: WorkspaceTileConfig;
  compact: boolean;
  useDefaultPlacement: boolean;
  isArmed: boolean;
  isDragging: boolean;
  isDropTarget: boolean;
  onArmDrag: () => void;
  onDisarmDrag: () => void;
  onDragStart: (e: React.DragEvent<HTMLElement>) => void;
  onDragOver: (e: React.DragEvent<HTMLElement>) => void;
  onDragLeave: () => void;
  onDrop: (e: React.DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
}

function SortableCollapsibleTile({
  boardId,
  tile,
  compact,
  useDefaultPlacement,
  isArmed,
  isDragging,
  isDropTarget,
  onArmDrag,
  onDisarmDrag,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
}: SortableCollapsibleTileProps) {
  const [collapsed, toggleCollapsed] = usePanelCollapse(
    `${boardId}:${tile.id}`,
    Boolean(tile.defaultCollapsed)
  );

  const outerRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLElement | null>(null);

  const syncRowSpan = useCallback(() => {
    const outer = outerRef.current;
    const card = cardRef.current;
    if (!outer || !card) return;
    const height = card.getBoundingClientRect().height;
    if (height <= 0) return;
    const gapBottom = compact ? 12 : 16;
    const span = Math.max(1, Math.ceil((height + gapBottom) / MASONRY_ROW_UNIT));
    const nextValue = `span ${span}`;
    if (outer.style.gridRowEnd !== nextValue) {
      outer.style.gridRowEnd = nextValue;
    }
  }, [compact]);

  useLayoutEffect(() => {
    syncRowSpan();
    const card = cardRef.current;
    if (!card || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      syncRowSpan();
    });
    ro.observe(card);
    return () => ro.disconnect();
  }, [syncRowSpan]);

  useEffect(() => {
    syncRowSpan();
    const t = window.setTimeout(syncRowSpan, 220);
    return () => window.clearTimeout(t);
  }, [collapsed, syncRowSpan]);

  const surfaceBg = compact ? 'bg-[#0B0D11]' : 'bg-[#12151D]';
  const borderClass = isDropTarget
    ? 'border-[#D4A853] ring-2 ring-[#D4A853]/60'
    : tile.accentBorderClass || 'border-white/10';

  return (
    <div
      ref={outerRef}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={`${tile.className || 'col-span-1'} ${
        useDefaultPlacement && tile.defaultPlacementClassName ? tile.defaultPlacementClassName : ''
      } ${compact ? 'pb-3' : 'pb-4'} min-w-0`}
      style={{ gridRowEnd: 'span 24' }}
    >
      <section
        id={`tile-${boardId}-${tile.id}`}
        ref={cardRef}
        draggable={isArmed}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        className={`${surfaceBg} border ${borderClass} rounded-lg overflow-hidden transition-[border-color,opacity,box-shadow] duration-150 ${
          isDragging ? 'opacity-45' : 'opacity-100'
        } ${tile.tileClassName || ''}`}
      >
        {/* Tile Header: Drag Handle + Title + Custom Actions + Chevron Toggle */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 ${
            compact ? 'px-3 py-2' : 'px-3.5 py-2.5'
          } ${collapsed ? '' : 'border-b border-white/8'} bg-[#0E1117]/80 select-none ${
            tile.headerClassName || ''
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onMouseDown={onArmDrag}
              onMouseUp={onDisarmDrag}
              onMouseLeave={onDisarmDrag}
              onTouchStart={onArmDrag}
              aria-label={`Drag to move ${typeof tile.title === 'string' ? tile.title : 'section'}`}
              title="Drag to rearrange section"
              className="p-1 -ml-1 rounded text-neutral-500 hover:text-[#D4A853] hover:bg-white/5 cursor-grab active:cursor-grabbing shrink-0 transition-colors"
            >
              <GripVertical className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={toggleCollapsed}
              aria-expanded={!collapsed}
              className="flex items-center gap-1.5 min-w-0 text-left group focus:outline-none"
              title={collapsed ? 'Click to expand section' : 'Click to collapse section'}
            >
              {tile.icon && <span className="shrink-0 flex items-center">{tile.icon}</span>}
              <span
                className={`${
                  compact
                    ? 'text-xs font-semibold text-white'
                    : 'text-xs font-bold uppercase tracking-wider text-neutral-200 group-hover:text-white'
                } truncate transition-colors`}
              >
                {tile.title}
              </span>
              {tile.subtitle && (
                <span className="text-[11px] font-normal normal-case tracking-normal text-neutral-400 truncate max-w-[220px] hidden sm:inline">
                  · {tile.subtitle}
                </span>
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {tile.headerActions}
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-expanded={!collapsed}
              aria-label={collapsed ? 'Expand section' : 'Collapse section'}
              title={collapsed ? 'Expand section' : 'Collapse section'}
              className="p-1 rounded bg-white/5 hover:bg-white/12 border border-white/10 text-neutral-300 hover:text-white shrink-0 transition-colors"
            >
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ease-out ${
                  collapsed ? '-rotate-90' : 'rotate-0'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Smoothly Animated Collapsible Tile Body (keeps mounted for zero-interruption live audio & smooth reflow) */}
        <div
          className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
            collapsed
              ? 'grid-rows-[0fr] opacity-0 pointer-events-none'
              : 'grid-rows-[1fr] opacity-100'
          }`}
          aria-hidden={collapsed}
        >
          <div className="overflow-hidden min-h-0">
            <div className={tile.bodyClassName ?? (compact ? 'p-3' : 'p-3.5')}>
              {tile.content}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

/**
 * Standalone collapsible section wrapper for sub-cards (such as Inspector sub-sections)
 * that need an expand/collapse dropdown chevron with saved state.
 */
interface CollapsibleSubCardProps {
  panelId: string;
  title: React.ReactNode;
  icon?: React.ReactNode;
  headerActions?: React.ReactNode;
  defaultCollapsed?: boolean;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}

export function CollapsibleSubCard({
  panelId,
  title,
  icon,
  headerActions,
  defaultCollapsed = false,
  className = 'bg-[#0B0D11] border border-white/10 rounded',
  bodyClassName = 'p-3 space-y-2.5',
  children,
}: CollapsibleSubCardProps) {
  const [collapsed, toggleCollapsed] = usePanelCollapse(panelId, defaultCollapsed);

  return (
    <div className={`${className} overflow-hidden`}>
      <div
        className={`flex items-center justify-between gap-2 px-3 py-2 ${
          collapsed ? '' : 'border-b border-white/10'
        }`}
      >
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-expanded={!collapsed}
          className="flex items-center gap-1.5 min-w-0 text-left text-[11px] font-semibold text-[#D4A853] hover:text-[#F3D28B] transition-colors"
        >
          {icon}
          <span className="truncate">{title}</span>
        </button>
        <div className="flex items-center gap-1.5 shrink-0">
          {headerActions}
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expand section' : 'Collapse section'}
            title={collapsed ? 'Expand section' : 'Collapse section'}
            className="p-1 rounded bg-white/5 hover:bg-white/12 border border-white/10 text-neutral-300 hover:text-white transition-colors"
          >
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-200 ease-out ${
                collapsed ? '-rotate-90' : 'rotate-0'
              }`}
            />
          </button>
        </div>
      </div>
      <div
        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
          collapsed
            ? 'grid-rows-[0fr] opacity-0 pointer-events-none'
            : 'grid-rows-[1fr] opacity-100'
        }`}
        aria-hidden={collapsed}
      >
        <div className="overflow-hidden min-h-0">
          <div className={bodyClassName}>{children}</div>
        </div>
      </div>
    </div>
  );
}
