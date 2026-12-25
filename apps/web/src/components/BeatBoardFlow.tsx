import React, { useState, useRef, useEffect } from 'react';
import { BeatGraphEdge, BeatGraphPosition } from '@openscript/screenplay-schema';
import { ArrowUpRight, GitCommitHorizontal, X, Trash2, RotateCcw, Maximize2 } from 'lucide-react';
import { SceneFolder, SceneItem } from './SceneNavigator';

export const FLOW_NODE_WIDTH = 228;
export const FLOW_NODE_HEIGHT = 128;
export const FLOW_SPINE_Y = 190;
export const FLOW_GAP_X = 276;

export interface FlowSceneEntry {
  scene: SceneItem;
  originalIndex: number;
  sceneKey: string;
  beatSummary: string;
  actName?: string;
}

export function getDefaultSpinePosition(index: number): BeatGraphPosition {
  return {
    x: 40 + index * FLOW_GAP_X,
    y: FLOW_SPINE_Y,
  };
}

export function getDefaultSpinePositions(sceneKeys: string[]): Record<string, BeatGraphPosition> {
  const positions: Record<string, BeatGraphPosition> = {};
  sceneKeys.forEach((key, idx) => {
    positions[key] = getDefaultSpinePosition(idx);
  });
  return positions;
}

export function resolveSceneNodePosition(
  sceneKey: string,
  index: number,
  savedPositions?: Record<string, BeatGraphPosition>
): BeatGraphPosition {
  const saved = savedPositions?.[sceneKey];
  if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    return saved;
  }
  return getDefaultSpinePosition(index);
}

export function buildSpineArrowPath(from: BeatGraphPosition, to: BeatGraphPosition): string {
  const x1 = from.x + FLOW_NODE_WIDTH;
  const y1 = from.y + FLOW_NODE_HEIGHT / 2;
  const x2 = to.x;
  const y2 = to.y + FLOW_NODE_HEIGHT / 2;
  const cx = Math.max(36, Math.abs(x2 - x1) * 0.45);
  return `M ${x1} ${y1} C ${x1 + cx} ${y1}, ${x2 - cx} ${y2}, ${x2} ${y2}`;
}

export function buildCausalArcPath(
  from: BeatGraphPosition,
  to: BeatGraphPosition,
  lane: 'top' | 'bottom' = 'top',
  laneIndex = 0
): { d: string; midX: number; midY: number } {
  const isTop = lane !== 'bottom';
  const depth = 68 + laneIndex * 42;
  const sx = from.x + FLOW_NODE_WIDTH * 0.65;
  const sy = isTop ? from.y : from.y + FLOW_NODE_HEIGHT;
  const tx = to.x + FLOW_NODE_WIDTH * 0.35;
  const ty = isTop ? to.y : to.y + FLOW_NODE_HEIGHT;
  const apexY = isTop ? Math.min(sy, ty) - depth : Math.max(sy, ty) + depth;

  const midX = (sx + tx) / 2;
  const midY = 0.125 * sy + 0.375 * apexY + 0.375 * apexY + 0.125 * ty;

  return {
    d: `M ${sx} ${sy} C ${sx} ${apexY}, ${tx} ${apexY}, ${tx} ${ty}`,
    midX,
    midY,
  };
}

export function resolveDefaultLinkMeta(
  fromIndex: number,
  toIndex: number
): { label: string; lane: 'top' | 'bottom' } {
  if (toIndex >= 0 && fromIndex >= 0 && toIndex < fromIndex) {
    return { label: 'Flashback', lane: 'bottom' };
  }
  return { label: 'Setup → Payoff', lane: 'top' };
}

interface BeatBoardFlowProps {
  entries: FlowSceneEntry[];
  positions: Record<string, BeatGraphPosition>;
  edges: BeatGraphEdge[];
  canManage: boolean;
  zoom: number;
  pan: BeatGraphPosition;
  onZoomChange: (nextZoom: number) => void;
  onPanChange: (nextPan: BeatGraphPosition) => void;
  onPositionsChange: (nextPositions: Record<string, BeatGraphPosition>) => void;
  onEdgesChange: (nextEdges: BeatGraphEdge[]) => void;
  onOpenScene: (sceneIndex: number) => void;
  onUpdateBeatSummary: (sceneKey: string, summary: string) => void;
  onResetFlow?: () => void;
  onFitFlow?: () => void;
  folders?: SceneFolder[];
  sceneFolderMap?: Record<number, string>;
}

export const BeatBoardFlow: React.FC<BeatBoardFlowProps> = ({
  entries,
  positions,
  edges,
  canManage,
  zoom,
  pan,
  onZoomChange,
  onPanChange,
  onPositionsChange,
  onEdgesChange,
  onOpenScene,
  onUpdateBeatSummary,
  onResetFlow,
  onFitFlow,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [linkingFromKey, setLinkingFromKey] = useState<string | null>(null);
  const [cursorCanvasPos, setCursorCanvasPos] = useState<BeatGraphPosition | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [edgeLabelDraft, setEdgeLabelDraft] = useState('');
  const [editingNodeKey, setEditingNodeKey] = useState<string | null>(null);
  const [nodeSummaryDraft, setNodeSummaryDraft] = useState('');
  const [liveDragPos, setLiveDragPos] = useState<{ key: string; pos: BeatGraphPosition } | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLinkingFromKey(null);
        setCursorCanvasPos(null);
        setSelectedEdgeId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const toCanvasCoords = (clientX: number, clientY: number): BeatGraphPosition => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  };

  const getNodePos = (entry: FlowSceneEntry): BeatGraphPosition => {
    if (liveDragPos && liveDragPos.key === entry.sceneKey) {
      return liveDragPos.pos;
    }
    return resolveSceneNodePosition(entry.sceneKey, entry.originalIndex, positions);
  };

  const posByKey = new Map<string, BeatGraphPosition>();
  entries.forEach((entry) => {
    posByKey.set(entry.sceneKey, getNodePos(entry));
  });

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('[data-flow-node], [data-flow-edge], [data-flow-popover]')) {
      return;
    }
    setSelectedEdgeId(null);
    if (linkingFromKey) {
      setLinkingFromKey(null);
      setCursorCanvasPos(null);
      return;
    }

    const startX = e.clientX - pan.x;
    const startY = e.clientY - pan.y;

    const onMove = (ev: MouseEvent) => {
      onPanChange({
        x: Math.round(ev.clientX - startX),
        y: Math.round(ev.clientY - startY),
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleNodeMouseDown = (e: React.MouseEvent<HTMLDivElement>, entry: FlowSceneEntry) => {
    const target = e.target as HTMLElement;
    if (target.closest('button, textarea')) return;
    e.stopPropagation();
    setSelectedEdgeId(null);

    if (linkingFromKey && linkingFromKey !== entry.sceneKey && canManage) {
      const fromEntry = entries.find((x) => x.sceneKey === linkingFromKey);
      const { label, lane } = resolveDefaultLinkMeta(fromEntry?.originalIndex ?? 0, entry.originalIndex);
      const nextEdge: BeatGraphEdge = {
        id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `edge-${Date.now()}`,
        source: linkingFromKey,
        target: entry.sceneKey,
        label,
        lane,
      };
      onEdgesChange([...edges, nextEdge]);
      setLinkingFromKey(null);
      setCursorCanvasPos(null);
      return;
    }

    if (!canManage) return;

    const currentPos = getNodePos(entry);
    const startMouseX = e.clientX;
    const startMouseY = e.clientY;
    let latestPos = currentPos;

    const onMove = (ev: MouseEvent) => {
      latestPos = {
        x: Math.round((currentPos.x + (ev.clientX - startMouseX) / zoom) / 10) * 10,
        y: Math.round((currentPos.y + (ev.clientY - startMouseY) / zoom) / 10) * 10,
      };
      setLiveDragPos({ key: entry.sceneKey, pos: latestPos });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setLiveDragPos(null);
      if (latestPos.x !== currentPos.x || latestPos.y !== currentPos.y) {
        onPositionsChange({
          ...positions,
          [entry.sceneKey]: latestPos,
        });
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.08 : -0.08;
    const nextZoom = Math.max(0.45, Math.min(1.4, +(zoom + delta).toFixed(2)));
    onZoomChange(nextZoom);
  };

  const openEdgeInspector = (edge: BeatGraphEdge, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedEdgeId(edge.id);
    setEdgeLabelDraft(edge.label || 'Setup → Payoff');
  };

  const selectedEdge = edges.find((edge) => edge.id === selectedEdgeId) || null;
  const linkingEntry = linkingFromKey ? entries.find((e) => e.sceneKey === linkingFromKey) : null;

  let topLaneIdx = 0;
  let bottomLaneIdx = 0;

  return (
    <div
      ref={containerRef}
      data-testid="beat-board-flow-canvas"
      onMouseDown={handleCanvasMouseDown}
      onMouseMove={(e) => {
        if (linkingFromKey) {
          setCursorCanvasPos(toCanvasCoords(e.clientX, e.clientY));
        }
      }}
      onWheel={handleWheel}
      className="relative h-[calc(100vh-14.5rem)] min-h-[540px] w-full rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant dot-grid-canvas overflow-hidden select-none cursor-grab active:cursor-grabbing"
    >
      <div
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: '0 0',
        }}
        className="absolute inset-0"
      >
        {/* Directed Story Spine & Causal Arcs */}
        <svg className="overflow-visible pointer-events-auto text-light-primary dark:text-dark-primary" style={{ position: 'absolute', left: 0, top: 0, width: 1, height: 1 }}>
          <defs>
            <marker id="bb-arrow-spine" markerWidth="8" markerHeight="8" refX="7" refY="3.5" orient="auto">
              <polygon points="0 0.5, 7.5 3.5, 0 6.5" fill="#94a3b8" />
            </marker>
            <marker id="bb-arrow-arc" markerWidth="8" markerHeight="8" refX="7" refY="3.5" orient="auto">
              <polygon points="0 0.5, 7.5 3.5, 0 6.5" fill="currentColor" />
            </marker>
          </defs>

          {/* 1. Sequential Reading Order Arrows */}
          {entries.slice(0, -1).map((entry, idx) => {
            const next = entries[idx + 1];
            const fromPos = posByKey.get(entry.sceneKey);
            const toPos = posByKey.get(next.sceneKey);
            if (!fromPos || !toPos) return null;
            return (
              <path
                key={`spine-${entry.sceneKey}-${next.sceneKey}`}
                d={buildSpineArrowPath(fromPos, toPos)}
                fill="none"
                stroke="#94a3b8"
                strokeOpacity={0.55}
                strokeWidth={1.8}
                markerEnd="url(#bb-arrow-spine)"
              />
            );
          })}

          {/* 2. Custom Overhead / Underneath Causal Arcs */}
          {edges.map((edge) => {
            const fromPos = posByKey.get(edge.source);
            const toPos = posByKey.get(edge.target);
            if (!fromPos || !toPos) return null;
            const lane = edge.lane === 'bottom' ? 'bottom' : 'top';
            const laneOffset = lane === 'top' ? topLaneIdx++ : bottomLaneIdx++;
            const { d, midX, midY } = buildCausalArcPath(fromPos, toPos, lane, laneOffset);
            const label = edge.label || 'Link';
            const pillW = Math.max(76, label.length * 6.8 + 18);
            const isSelected = selectedEdgeId === edge.id;

            return (
              <g
                key={edge.id}
                data-flow-edge={edge.id}
                className="cursor-pointer"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => openEdgeInspector(edge, e)}
              >
                <path d={d} fill="none" stroke="transparent" strokeWidth={14} />
                <path
                  d={d}
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity={isSelected ? 1 : 0.8}
                  strokeWidth={isSelected ? 2.6 : 1.9}
                  strokeDasharray="5 4"
                  markerEnd="url(#bb-arrow-arc)"
                />
                <rect
                  x={midX - pillW / 2}
                  y={midY - 11}
                  width={pillW}
                  height={22}
                  rx={11}
                  className="fill-light-surface-container-lowest dark:fill-dark-surface-container-high stroke-light-primary/60 dark:stroke-dark-primary/60"
                  strokeWidth={isSelected ? 1.8 : 1.2}
                />
                <text
                  x={midX}
                  y={midY + 3.5}
                  textAnchor="middle"
                  fontSize={11}
                  fontFamily="ui-monospace, monospace"
                  className="fill-light-on-surface dark:fill-dark-on-surface font-medium"
                >
                  {label}
                </text>
              </g>
            );
          })}

          {/* 3. Live Wiring Preview */}
          {linkingFromKey && cursorCanvasPos && posByKey.get(linkingFromKey) && (
            <path
              d={`M ${posByKey.get(linkingFromKey)!.x + FLOW_NODE_WIDTH} ${
                posByKey.get(linkingFromKey)!.y + FLOW_NODE_HEIGHT / 2
              } C ${posByKey.get(linkingFromKey)!.x + FLOW_NODE_WIDTH + 50} ${
                posByKey.get(linkingFromKey)!.y + FLOW_NODE_HEIGHT / 2 - 40
              }, ${cursorCanvasPos.x - 50} ${cursorCanvasPos.y - 40}, ${cursorCanvasPos.x} ${cursorCanvasPos.y}`}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeDasharray="5 4"
              markerEnd="url(#bb-arrow-arc)"
              style={{ pointerEvents: 'none' }}
            />
          )}
        </svg>

        {/* Scene Cards */}
        <div style={{ position: 'absolute', left: 0, top: 0 }}>
          {entries.map((entry) => {
            const pos = posByKey.get(entry.sceneKey) || getDefaultSpinePosition(entry.originalIndex);
            const isSource = linkingFromKey === entry.sceneKey;
            const isTargetCandidate = Boolean(linkingFromKey && linkingFromKey !== entry.sceneKey);
            const isEditing = editingNodeKey === entry.sceneKey;

            return (
              <div
                key={entry.sceneKey}
                data-flow-node={entry.sceneKey}
                onMouseDown={(e) => handleNodeMouseDown(e, entry)}
                style={{
                  position: 'absolute',
                  left: pos.x,
                  top: pos.y,
                  width: FLOW_NODE_WIDTH,
                  minHeight: FLOW_NODE_HEIGHT,
                }}
                className={`group rounded-xl border p-3 bg-light-surface-container-lowest dark:bg-dark-surface-container studio-card-shadow flex flex-col justify-between transition-all ${
                  isSource
                    ? 'border-light-primary dark:border-dark-primary ring-2 ring-light-primary/30 dark:ring-dark-primary/30'
                    : isTargetCandidate
                    ? 'border-light-primary/70 dark:border-dark-primary/70 cursor-crosshair hover:ring-2 hover:ring-light-primary/30 dark:hover:ring-dark-primary/30'
                    : 'border-light-outline-variant dark:border-dark-outline-variant hover:border-light-outline dark:hover:border-dark-outline cursor-move'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1.5 mb-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-mono font-bold text-light-primary dark:text-dark-primary bg-light-secondary-container dark:bg-dark-secondary-container px-1.5 py-0.5 rounded">
                        {String(entry.scene.id).padStart(2, '0')}
                      </span>
                      <span className="text-[10px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {entry.scene.setting}
                      </span>
                    </div>
                    {entry.actName && (
                      <span className="text-[10px] font-mono text-light-secondary dark:text-dark-secondary uppercase truncate max-w-[95px]">
                        {entry.actName.split(' —')[0]}
                      </span>
                    )}
                  </div>

                  <div
                    className="font-screenplay font-bold text-xs text-light-on-surface dark:text-dark-on-surface uppercase truncate mb-1"
                    title={entry.scene.slugline}
                  >
                    {entry.scene.slugline}
                  </div>

                  {isEditing ? (
                    <textarea
                      rows={2}
                      autoFocus
                      value={nodeSummaryDraft}
                      onMouseDown={(e) => e.stopPropagation()}
                      onChange={(e) => setNodeSummaryDraft(e.target.value)}
                      onBlur={() => {
                        onUpdateBeatSummary(entry.sceneKey, nodeSummaryDraft.trim());
                        setEditingNodeKey(null);
                      }}
                      className="w-full text-xs p-1.5 rounded border border-light-primary dark:border-dark-primary bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface resize-none focus:outline-none"
                    />
                  ) : (
                    <p
                      onDoubleClick={(e) => {
                        if (!canManage) return;
                        e.stopPropagation();
                        setEditingNodeKey(entry.sceneKey);
                        setNodeSummaryDraft(entry.beatSummary || '');
                      }}
                      title={canManage ? 'Double-click to edit beat summary' : undefined}
                      className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-snug line-clamp-2 cursor-text"
                    >
                      {entry.beatSummary || (canManage ? 'Double-click to add beat note...' : 'No beat note.')}
                    </p>
                  )}
                </div>

                {/* Subtle Hover Actions */}
                <div
                  className={`flex items-center justify-between pt-2 mt-2 border-t border-light-outline-variant dark:border-dark-outline-variant transition-opacity ${
                    isSource ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  }`}
                >
                  <button
                    type="button"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={() => onOpenScene(entry.originalIndex)}
                    className="inline-flex items-center gap-0.5 text-[11px] font-medium text-light-primary dark:text-dark-primary hover:underline cursor-pointer"
                  >
                    <span>Open</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </button>
                  {canManage && (
                    <button
                      type="button"
                      data-testid={`flow-link-${entry.scene.id}`}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setSelectedEdgeId(null);
                        setLinkingFromKey(isSource ? null : entry.sceneKey);
                        setCursorCanvasPos(isSource ? null : toCanvasCoords(e.clientX, e.clientY));
                      }}
                      className="text-[11px] font-mono text-light-secondary dark:text-dark-secondary hover:underline cursor-pointer font-semibold"
                    >
                      {isSource ? 'Cancel' : '+ Link'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Quiet Linking Prompt Banner */}
      {linkingFromKey && (
        <div
          data-flow-popover="true"
          className="absolute top-3 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-full bg-light-surface-container-lowest/95 dark:bg-dark-surface-container-high/95 backdrop-blur-md border border-light-primary/50 dark:border-dark-primary/50 text-xs font-mono text-light-on-surface dark:text-dark-on-surface studio-card-shadow flex items-center gap-2.5 z-20"
        >
          <span>Connecting from Scene {linkingEntry?.scene.id} — click target scene</span>
          <button
            type="button"
            onClick={() => {
              setLinkingFromKey(null);
              setCursorCanvasPos(null);
            }}
            className="text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface font-semibold cursor-pointer"
          >
            Esc
          </button>
        </div>
      )}

      {/* Minimal Arc Inspector Popover */}
      {selectedEdge && canManage && (
        <div
          data-flow-popover="true"
          data-testid="flow-edge-inspector"
          onMouseDown={(e) => e.stopPropagation()}
          className="absolute top-3 right-3 bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-3.5 studio-dialog-shadow z-30 w-64 space-y-2.5"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-light-on-surface dark:text-dark-on-surface">
            <span className="flex items-center gap-1.5">
              <GitCommitHorizontal className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary" />
              <span>Edit Causal Link</span>
            </span>
            <button
              type="button"
              onClick={() => setSelectedEdgeId(null)}
              className="text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <input
            type="text"
            value={edgeLabelDraft}
            onChange={(e) => setEdgeLabelDraft(e.target.value)}
            placeholder="Connection label..."
            className="w-full px-2.5 py-1.5 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container text-xs font-mono text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
          />
          <div className="flex items-center justify-between text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <span>Arc Position</span>
            <div className="inline-flex rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container p-0.5">
              {(['top', 'bottom'] as const).map((lane) => (
                <button
                  key={lane}
                  type="button"
                  onClick={() => {
                    onEdgesChange(
                      edges.map((ed) => (ed.id === selectedEdge.id ? { ...ed, lane } : ed))
                    );
                  }}
                  className={`px-2 py-0.5 rounded capitalize cursor-pointer transition-colors ${
                    (selectedEdge.lane || 'top') === lane
                      ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                  }`}
                >
                  {lane}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => {
                onEdgesChange(edges.filter((ed) => ed.id !== selectedEdge.id));
                setSelectedEdgeId(null);
              }}
              className="inline-flex items-center gap-1 text-xs font-mono text-red-500 hover:underline cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Remove</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onEdgesChange(
                  edges.map((ed) =>
                    ed.id === selectedEdge.id
                      ? { ...ed, label: edgeLabelDraft.trim() || 'Link' }
                      : ed
                  )
                );
                setSelectedEdgeId(null);
              }}
              className="px-3 py-1 rounded-lg bg-light-primary dark:bg-dark-primary hover:opacity-90 text-light-on-primary dark:text-dark-on-primary text-xs font-medium cursor-pointer"
            >
              Save
            </button>
          </div>
        </div>
      )}

      {/* Minimal Bottom Hint */}
      <div className="absolute bottom-3 left-4 text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant pointer-events-none hidden sm:block">
        Drag background to pan · Drag cards to move · Hover card edge{' '}
        <span className="text-light-secondary dark:text-dark-secondary font-semibold">+ Link</span> to draw causal arcs
      </div>

      {/* Bottom-Right Floating Zoom & Reset Pill */}
      <div
        data-flow-popover="true"
        onMouseDown={(e) => e.stopPropagation()}
        className="absolute bottom-3 right-3 inline-flex items-center gap-1 px-1.5 py-1 rounded-full bg-light-surface-container-lowest/95 dark:bg-dark-surface-container-high/95 backdrop-blur-md border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow text-xs font-mono text-light-on-surface dark:text-dark-on-surface z-20"
      >
        <button
          type="button"
          onClick={() => onZoomChange(Math.max(0.45, +(zoom - 0.1).toFixed(2)))}
          className="w-6 h-6 rounded-full hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container flex items-center justify-center cursor-pointer"
          title="Zoom out"
        >
          −
        </button>
        <button
          type="button"
          onClick={() => onFitFlow?.()}
          className="px-1.5 py-0.5 rounded hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container tabular-nums flex items-center gap-1 cursor-pointer"
          title="Fit story flow to view"
        >
          <Maximize2 className="w-3 h-3 opacity-60" />
          <span>{Math.round(zoom * 100)}%</span>
        </button>
        <button
          type="button"
          onClick={() => onZoomChange(Math.min(1.4, +(zoom + 0.1).toFixed(2)))}
          className="w-6 h-6 rounded-full hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container flex items-center justify-center cursor-pointer"
          title="Zoom in"
        >
          +
        </button>
        {onResetFlow && (
          <>
            <span className="h-3.5 w-[1px] bg-light-outline-variant dark:bg-dark-outline-variant mx-0.5" />
            <button
              type="button"
              onClick={onResetFlow}
              className="px-2 py-0.5 rounded-full hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container text-[11px] flex items-center gap-1 cursor-pointer"
              title="Reset cards back to horizontal story spine"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
};
