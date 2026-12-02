import React, { useState } from 'react';
import {
  BeatGraphEdge,
  BeatGraphPosition,
  CollaboratorRole,
  canReorderScenes,
} from '@openscript/screenplay-schema';
import { 
  Film,
  Plus, 
  MapPin, 
  Users, 
  Clock, 
  Search, 
  Sparkles,
  Layers,
  ArrowRight,
  GripVertical,
  Trash2,
  LayoutGrid,
  GitBranch,
  RotateCcw,
} from 'lucide-react';
import { SceneFolder, SceneItem } from './SceneNavigator';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import {
  BeatBoardFlow,
  FLOW_NODE_HEIGHT,
  FLOW_NODE_WIDTH,
  FLOW_SPINE_Y,
  FlowSceneEntry,
  getDefaultSpinePositions,
  resolveSceneNodePosition,
} from './BeatBoardFlow';

interface BeatBoardProps {
  scenes: SceneItem[];
  onOpenScene: (sceneIndex: number) => void;
  onAddScene: () => void;
  onDeleteScene?: (sceneIndex: number) => void;
  onReorderScenes?: (fromIndex: number, toIndex: number) => void;
  currentUserRole?: CollaboratorRole;
  onOpenTakes?: (scene: SceneItem) => void;
  beatSummaries?: Record<string, string>;
  onUpdateBeatSummary?: (sceneKey: string, summary: string) => void;
  beatGraphPositions?: Record<string, BeatGraphPosition>;
  onUpdateBeatGraphPositions?: (positions: Record<string, BeatGraphPosition>) => void;
  beatGraphEdges?: BeatGraphEdge[];
  onUpdateBeatGraphEdges?: (edges: BeatGraphEdge[]) => void;
  folders?: SceneFolder[];
  sceneFolderMap?: Record<number, string>;
}

/**
 * Generates deterministic per-scene keys based on normalized slugline and occurrence index
 * so user-written beat summaries stay attached to their scene even across reorders.
 */
export function getBeatSceneKeys(scenes: Array<Pick<SceneItem, 'slugline'>>): string[] {
  const counts: Record<string, number> = {};
  return scenes.map((scene) => {
    const normalized = scene.slugline.trim().toUpperCase() || 'UNTITLED SCENE';
    counts[normalized] = (counts[normalized] || 0) + 1;
    return `${normalized}#${counts[normalized]}`;
  });
}

/**
 * Filters Beat Board scenes strictly by scene heading (slugline) and setting,
 * intentionally ignoring body action prose and character dialogue cues.
 */
export function filterBeatScenes(
  scenes: SceneItem[],
  search: string,
  filterSetting: 'ALL' | 'INT' | 'EXT' | 'INT/EXT' = 'ALL'
): SceneItem[] {
  const normalizedQuery = search.trim().toLowerCase();
  return scenes.filter((scene) => {
    const matchesSearch = !normalizedQuery || scene.slugline.toLowerCase().includes(normalizedQuery);
    const matchesSetting = filterSetting === 'ALL' || scene.setting === filterSetting;
    return matchesSearch && matchesSetting;
  });
}

export function updateBeatSummaryMap(
  current: Record<string, string>,
  sceneKey: string,
  summary: string
): Record<string, string> {
  if (!sceneKey) return current;
  if (summary.length === 0) {
    if (!(sceneKey in current)) return current;
    const next = { ...current };
    delete next[sceneKey];
    return next;
  }
  return { ...current, [sceneKey]: summary };
}

export const BeatBoard: React.FC<BeatBoardProps> = ({
  scenes,
  onOpenScene,
  onAddScene,
  onDeleteScene,
  onReorderScenes,
  currentUserRole = 'owner',
  onOpenTakes,
  beatSummaries,
  onUpdateBeatSummary,
  beatGraphPositions,
  onUpdateBeatGraphPositions,
  beatGraphEdges,
  onUpdateBeatGraphEdges,
  folders = [],
  sceneFolderMap = {},
}) => {
  const canManage = canReorderScenes(currentUserRole);
  const [viewMode, setViewMode] = useState<'grid' | 'flow'>('grid');
  const [search, setSearch] = useState('');
  const [filterSetting, setFilterSetting] = useState<'ALL' | 'INT' | 'EXT' | 'INT/EXT'>('ALL');
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [editingSummaryId, setEditingSummaryId] = useState<number | null>(null);
  const [localBeatSummaries, setLocalBeatSummaries] = useState<Record<string, string>>({});
  const [localGraphPositions, setLocalGraphPositions] = useState<Record<string, BeatGraphPosition>>({});
  const [localGraphEdges, setLocalGraphEdges] = useState<BeatGraphEdge[]>([]);
  const [flowZoom, setFlowZoom] = useState(0.88);
  const [flowPan, setFlowPan] = useState<BeatGraphPosition>({ x: 24, y: 12 });

  const activeBeatSummaries = beatSummaries ?? localBeatSummaries;
  const activeGraphPositions = beatGraphPositions ?? localGraphPositions;
  const activeGraphEdges = beatGraphEdges ?? localGraphEdges;
  const sceneKeys = getBeatSceneKeys(scenes);
  const filtered = filterBeatScenes(scenes, search, filterSetting);

  const handleGraphPositionsChange = (next: Record<string, BeatGraphPosition>) => {
    if (onUpdateBeatGraphPositions) {
      onUpdateBeatGraphPositions(next);
    } else {
      setLocalGraphPositions(next);
    }
  };

  const handleGraphEdgesChange = (next: BeatGraphEdge[]) => {
    if (onUpdateBeatGraphEdges) {
      onUpdateBeatGraphEdges(next);
    } else {
      setLocalGraphEdges(next);
    }
  };

  const handleSummaryUpdate = (sceneKey: string, nextValue: string) => {
    if (!canManage) return;
    if (onUpdateBeatSummary) {
      onUpdateBeatSummary(sceneKey, nextValue);
    } else {
      setLocalBeatSummaries((prev) => updateBeatSummaryMap(prev, sceneKey, nextValue));
    }
  };

  const flowEntries: FlowSceneEntry[] = filtered.map((scene) => {
    const originalIndex = scenes.findIndex((s) => s.id === scene.id);
    const sceneKey = sceneKeys[originalIndex] || `${scene.slugline.trim().toUpperCase()}#1`;
    const folderId = sceneFolderMap[scene.id];
    const actName = folderId ? folders.find((f) => f.id === folderId)?.name : undefined;
    return {
      scene,
      originalIndex,
      sceneKey,
      beatSummary: activeBeatSummaries[sceneKey] ?? '',
      actName,
    };
  });

  const handleResetFlow = () => {
    if (canManage) {
      handleGraphPositionsChange(getDefaultSpinePositions(sceneKeys));
    }
    setFlowPan({ x: 24, y: 12 });
    setFlowZoom(0.88);
  };

  const handleFitFlow = () => {
    if (flowEntries.length === 0) return;
    const coords = flowEntries.map((entry) =>
      resolveSceneNodePosition(entry.sceneKey, entry.originalIndex, activeGraphPositions)
    );
    const minX = Math.min(...coords.map((c) => c.x));
    const maxX = Math.max(...coords.map((c) => c.x + FLOW_NODE_WIDTH));
    const spanX = Math.max(1, maxX - minX);
    const viewportW = typeof window !== 'undefined' ? Math.min(1150, window.innerWidth - 120) : 960;
    const nextZoom = Math.max(0.45, Math.min(1.0, +((viewportW - 64) / spanX).toFixed(2)));
    setFlowZoom(nextZoom);
    setFlowPan({
      x: Math.round((viewportW - spanX * nextZoom) / 2 - minX * nextZoom),
      y: Math.round((540 - FLOW_NODE_HEIGHT * nextZoom) / 2 - FLOW_SPINE_Y * nextZoom),
    });
  };

  const handleDragStart = (e: React.DragEvent, index: number) => {
    e.dataTransfer.setData('text/plain', String(index));
    e.dataTransfer.effectAllowed = 'move';
    setDraggedIndex(index);
  };

  const handleDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    const sourceIndex = Number(e.dataTransfer.getData('text/plain'));
    if (!isNaN(sourceIndex) && sourceIndex !== targetIndex && onReorderScenes) {
      onReorderScenes(sourceIndex, targetIndex);
    }
    setDraggedIndex(null);
  };

  return (
    <section className="w-full max-w-7xl mx-auto p-4 sm:p-8 animate-fadeIn">
      {/* 1. Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-4 border-b border-[#23262e]">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
            <span>Visual Beat Board</span>
            <span className="text-xs font-mono font-normal px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20">
              {scenes.length} {scenes.length === 1 ? 'Scene' : 'Scenes'}
              {viewMode === 'flow' ? ` · ${activeGraphEdges.length} Links` : ''}
            </span>
          </h2>
          <p className="text-xs text-gray-400 mt-1">
            {viewMode === 'flow'
              ? 'Horizontal story spine with causal connections. Drag cards to organize flow or click + Link to connect scenes.'
              : 'Story outline index cards. Drag and drop cards to reorder scenes directly across the screenplay.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Search bar */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-gray-500" />
            <input
              type="text"
              placeholder="Search scene headings..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 pr-3 py-1.5 bg-[#14161a] border border-[#262933] rounded-lg text-xs text-gray-200 placeholder-gray-500 focus:outline-none focus:border-amber-500/50 w-44 sm:w-52"
            />
          </div>

          {/* Setting filter */}
          <div className="flex items-center gap-1 bg-[#14161a] p-0.5 rounded-lg border border-[#262933]">
            {(['ALL', 'INT', 'EXT'] as const).map((s) => (
              <button
                key={s}
                onClick={() => setFilterSetting(s)}
                className={`px-2 py-1 rounded text-[11px] font-mono transition-colors ${
                  filterSetting === s
                    ? 'bg-amber-500 text-black font-bold'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                {s}
              </button>
            ))}
          </div>

          {/* Minimal Flow Controls (only when Flow mode is active) */}
          {viewMode === 'flow' && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleResetFlow}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#262933] bg-[#14161a] hover:border-amber-500/50 text-xs font-mono text-gray-300 hover:text-white transition-colors cursor-pointer"
                title="Reset scenes back to horizontal story spine"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Flow</span>
              </button>
              <div className="inline-flex items-center rounded-lg border border-[#262933] bg-[#14161a] text-xs font-mono text-gray-300">
                <button
                  type="button"
                  onClick={() => setFlowZoom((z) => Math.max(0.45, +(z - 0.1).toFixed(2)))}
                  className="px-2 py-1.5 hover:text-amber-400 cursor-pointer"
                  title="Zoom out"
                >
                  -
                </button>
                <button
                  type="button"
                  onClick={handleFitFlow}
                  className="px-2 py-1.5 tabular-nums hover:text-amber-400 cursor-pointer"
                  title="Fit story flow to view"
                >
                  {Math.round(flowZoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setFlowZoom((z) => Math.min(1.4, +(z + 0.1).toFixed(2)))}
                  className="px-2 py-1.5 hover:text-amber-400 cursor-pointer"
                  title="Zoom in"
                >
                  +
                </button>
              </div>
            </div>
          )}

          {/* Grid | Flow Switcher */}
          <div
            role="tablist"
            aria-label="Beat Board View Mode"
            className="inline-flex items-center p-0.5 rounded-lg border border-[#262933] bg-[#14161a]"
          >
            <button
              type="button"
              data-testid="beatboard-view-grid"
              onClick={() => setViewMode('grid')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-mono transition-colors cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-amber-500 text-black font-bold'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3 h-3" />
              <span>Grid</span>
            </button>
            <button
              type="button"
              data-testid="beatboard-view-flow"
              onClick={() => setViewMode('flow')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-mono transition-colors cursor-pointer ${
                viewMode === 'flow'
                  ? 'bg-amber-500 text-black font-bold'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <GitBranch className="w-3 h-3" />
              <span>Flow</span>
            </button>
          </div>

          {/* Add Scene Card */}
          {canManage && (
          <button
            onClick={onAddScene}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-semibold text-xs transition-all shadow-md shadow-amber-500/10"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>New Beat</span>
          </button>
          )}
        </div>
      </div>

      {/* 2. Grid or Story Flow View */}
      {filtered.length === 0 ? (
        <div className="text-center py-16 border border-dashed border-[#23262e] rounded-xl bg-[#0f1115]">
          <Layers className="w-8 h-8 text-gray-600 mx-auto mb-2" />
          <h3 className="text-sm font-semibold text-gray-300">No scene cards found</h3>
          <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
            {search ? 'Try clearing your search query or filter.' : 'Click "New Beat" or add a Scene Heading to create your first story card.'}
          </p>
          <button
            onClick={onAddScene}
            className="mt-4 px-3 py-1.5 bg-[#1c1f26] hover:bg-[#252832] text-amber-400 border border-amber-500/30 rounded-lg text-xs font-mono font-medium transition-all inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add First Scene</span>
          </button>
        </div>
      ) : viewMode === 'flow' ? (
        <BeatBoardFlow
          entries={flowEntries}
          positions={activeGraphPositions}
          edges={activeGraphEdges}
          canManage={canManage}
          zoom={flowZoom}
          pan={flowPan}
          onZoomChange={setFlowZoom}
          onPanChange={setFlowPan}
          onPositionsChange={handleGraphPositionsChange}
          onEdgesChange={handleGraphEdgesChange}
          onOpenScene={onOpenScene}
          onUpdateBeatSummary={handleSummaryUpdate}
          folders={folders}
          sceneFolderMap={sceneFolderMap}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filtered.map((scene, idx) => {
            const originalIndex = scenes.findIndex((s) => s.id === scene.id);
            const sceneKey = sceneKeys[originalIndex] || `${scene.slugline.trim().toUpperCase()}#1`;
            const beatSummaryValue = activeBeatSummaries[sceneKey] ?? '';
            const handleSummaryChange = (nextValue: string) => {
              if (!canManage) return;
              if (onUpdateBeatSummary) {
                onUpdateBeatSummary(sceneKey, nextValue);
              } else {
                setLocalBeatSummaries((prev) => updateBeatSummaryMap(prev, sceneKey, nextValue));
              }
            };
            const settingBadge =
              scene.setting === 'INT'
                ? 'bg-blue-500/10 text-blue-400 border-blue-500/30'
                : scene.setting === 'EXT'
                ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                : 'bg-purple-500/10 text-purple-400 border-purple-500/30';

            const isDragging = draggedIndex === originalIndex;
            const isEditingSummary = editingSummaryId === scene.id;

            return (
              <div
                key={scene.id}
                draggable={canManage && !isEditingSummary}
                onDragStart={(e) => canManage && !isEditingSummary && handleDragStart(e, originalIndex)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => handleDrop(e, originalIndex)}
                className={`group relative flex flex-col justify-between min-h-[14rem] p-4 rounded-xl bg-[#131519] hover:bg-[#181b22] border transition-all cursor-grab active:cursor-grabbing shadow-sm hover:shadow-xl ${
                  isDragging ? 'opacity-40 border-amber-500 border-dashed' : 'border-[#23262f] hover:border-amber-500/50'
                }`}
              >
                {/* Card Top: Scene Number, Drag Grip & Setting */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-1.5">
                      {canManage && <GripVertical className="w-3.5 h-3.5 text-gray-600 group-hover:text-amber-500 transition-colors" />}
                      <span className="font-mono text-xs font-bold text-amber-500 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                        SCENE #{scene.id}
                      </span>
                      {scene.hasRevisions && (
                        <span className="font-mono text-[9px] font-bold text-red-400 bg-red-500/15 border border-red-500/30 px-1.5 py-0.5 rounded flex items-center gap-0.5" title="Scene contains revised lines (*)">
                          <span>*</span>
                          <span>REV</span>
                        </span>
                      )}
                      {onOpenTakes && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenTakes(scene);
                          }}
                          className="p-1 rounded text-gray-500 hover:text-amber-400 hover:bg-amber-500/10 transition-colors"
                          title="View & manage alternate takes for this scene"
                        >
                          <Film className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {confirmDeleteId === scene.id ? (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center gap-1 bg-red-950/90 border border-red-500/60 rounded px-1.5 py-0.5 z-10"
                      >
                        <span className="text-[10px] text-red-300 font-mono">Delete?</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteScene?.(originalIndex);
                            setConfirmDeleteId(null);
                          }}
                          className="px-1.5 py-0.5 bg-red-600 hover:bg-red-500 text-white rounded text-[9px] font-bold"
                        >
                          Yes
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeleteId(null);
                          }}
                          className="px-1 py-0.5 text-gray-400 hover:text-white text-[9px]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <span className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border ${settingBadge}`}>
                          {scene.setting}
                        </span>
                        {canManage && onDeleteScene && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDeleteId(scene.id);
                            }}
                            className="opacity-0 group-hover:opacity-100 transition-opacity p-0.5 text-gray-500 hover:text-red-400 hover:bg-red-500/10 rounded"
                            title="Delete scene"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Slugline */}
                  <h3 
                    onClick={() => onOpenScene(originalIndex)}
                    className="font-screenplay font-bold text-sm text-gray-100 group-hover:text-amber-300 transition-colors line-clamp-2 uppercase cursor-pointer"
                  >
                    {scene.slugline}
                  </h3>

                  {/* User-Authored Beat Summary */}
                  <div
                    className="mt-2"
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <AutoResizeTextarea
                      value={beatSummaryValue}
                      onChange={(e) => handleSummaryChange(e.target.value)}
                      onFocus={() => setEditingSummaryId(scene.id)}
                      onBlur={() => setEditingSummaryId((prev) => (prev === scene.id ? null : prev))}
                      readOnly={!canManage}
                      rows={3}
                      aria-label={`Beat summary for ${scene.slugline}`}
                      placeholder={canManage ? 'Describe what happens in this beat...' : 'No beat summary added yet.'}
                      className={`w-full rounded-lg bg-[#0d0e12]/80 border border-[#23262f] px-2.5 py-1.5 text-xs text-gray-300 placeholder-gray-600 leading-relaxed focus:outline-none focus:border-amber-500/50 ${
                        !canManage ? 'cursor-default opacity-80' : ''
                      }`}
                    />
                  </div>
                </div>

                {/* Card Bottom: Cast & Jump Action */}
                <div className="pt-2 border-t border-[#1e2129] flex items-center justify-between text-[11px] text-gray-500">
                  <div className="flex items-center gap-1.5 truncate mr-2">
                    {scene.characters.length > 0 ? (
                      <>
                        <Users className="w-3 h-3 flex-shrink-0 text-amber-500/70" />
                        <span className="truncate font-screenplay text-[10px] text-gray-300 uppercase">
                          {scene.characters.join(' · ')}
                        </span>
                      </>
                    ) : (
                      <span className="text-[10px] italic text-gray-600">No characters</span>
                    )}
                  </div>

                  <button
                    onClick={() => onOpenScene(originalIndex)}
                    className="flex items-center gap-1 text-amber-400 font-mono text-[10px] font-semibold hover:underline"
                  >
                    <span>Jump</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
