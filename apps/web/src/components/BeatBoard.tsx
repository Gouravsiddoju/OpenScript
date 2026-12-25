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
  Users, 
  Search, 
  Layers,
  ArrowRight,
  GripVertical,
  Trash2,
  LayoutGrid,
  GitBranch,
  Link2,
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
  const [selectedActFilter, setSelectedActFilter] = useState<string>('ALL');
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
  const filteredByHeading = filterBeatScenes(scenes, search, filterSetting);
  const filtered =
    selectedActFilter === 'ALL'
      ? filteredByHeading
      : filteredByHeading.filter((scene) => sceneFolderMap[scene.id] === selectedActFilter);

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
    <section className="w-full max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 animate-fadeIn">
      {/* 1. Single-Row Header Toolbar (Stitch Beat Board) */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-5 pb-4 border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-headline-lg font-semibold tracking-tight text-light-on-surface dark:text-dark-on-surface flex items-center gap-2.5">
            <span>Beat Board</span>
            <span className="text-xs font-mono font-medium px-2.5 py-0.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
              {scenes.length} {scenes.length === 1 ? 'Scene' : 'Scenes'}
              {(viewMode === 'flow' || activeGraphEdges.length > 0) ? ` · ${activeGraphEdges.length} Links` : ''}
            </span>
          </h2>

          {/* Act Filter Pills */}
          {folders.length > 0 && (
            <div className="flex items-center gap-1 overflow-x-auto scrollbar-none">
              <button
                type="button"
                onClick={() => setSelectedActFilter('ALL')}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  selectedActFilter === 'ALL'
                    ? 'bg-light-on-surface dark:bg-dark-on-surface text-light-surface-container-lowest dark:text-dark-surface'
                    : 'bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                All Acts
              </button>
              {folders.map((folder) => (
                <button
                  key={folder.id}
                  type="button"
                  onClick={() => setSelectedActFilter(selectedActFilter === folder.id ? 'ALL' : folder.id)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    selectedActFilter === folder.id
                      ? 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-secondary dark:text-dark-secondary font-semibold'
                      : 'bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                  }`}
                >
                  {folder.name.split(' —')[0]}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Search bar */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-light-on-surface-variant dark:text-dark-on-surface-variant" />
            <input
              type="text"
              placeholder="Search scene headings..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 pr-3 py-1.5 bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary w-44 sm:w-52"
            />
          </div>

          {/* Setting filter */}
          <div className="flex items-center gap-0.5 bg-light-surface-container-low dark:bg-dark-surface-container p-0.5 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant">
            {(['ALL', 'INT', 'EXT'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setFilterSetting(s)}
                className={`px-2 py-1 rounded-md text-[11px] font-mono transition-colors cursor-pointer ${
                  filterSetting === s
                    ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface font-semibold shadow-sm'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                {s}
              </button>
            ))}
          </div>

          {/* Grid | Flow Switcher */}
          <div
            role="tablist"
            aria-label="Beat Board View Mode"
            className="inline-flex items-center p-0.5 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container"
          >
            <button
              type="button"
              data-testid="beatboard-view-grid"
              onClick={() => setViewMode('grid')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary shadow-sm'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              <LayoutGrid className="w-3 h-3" />
              <span>Grid</span>
            </button>
            <button
              type="button"
              data-testid="beatboard-view-flow"
              onClick={() => setViewMode('flow')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                viewMode === 'flow'
                  ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary shadow-sm'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              <GitBranch className="w-3 h-3" />
              <span>Flow</span>
            </button>
          </div>

          {/* Add Scene Card */}
          {canManage && (
            <button
              type="button"
              onClick={onAddScene}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-light-primary dark:bg-dark-primary hover:opacity-90 text-light-on-primary dark:text-dark-on-primary font-semibold text-xs transition-opacity shadow-sm cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>New Beat</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Grid or Story Flow View */}
      {filtered.length === 0 ? (
        <div className="text-center py-16 border border-dashed border-light-outline-variant dark:border-dark-outline-variant rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container">
          <Layers className="w-8 h-8 text-light-on-surface-variant/50 dark:text-dark-on-surface-variant/50 mx-auto mb-2" />
          <h3 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">No scene cards found</h3>
          <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1 max-w-sm mx-auto">
            {search || selectedActFilter !== 'ALL' ? 'Try clearing your search query or filters.' : 'Click "New Beat" or add a Scene Heading to create your first story card.'}
          </p>
          {canManage && (
            <button
              type="button"
              onClick={onAddScene}
              className="mt-4 px-3.5 py-1.5 bg-light-secondary-container dark:bg-dark-secondary-container text-light-primary dark:text-dark-primary border border-light-outline-variant dark:border-dark-outline-variant rounded-lg text-xs font-semibold transition-opacity hover:opacity-90 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add First Scene</span>
            </button>
          )}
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
          onResetFlow={handleResetFlow}
          onFitFlow={handleFitFlow}
          folders={folders}
          sceneFolderMap={sceneFolderMap}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filtered.map((scene) => {
            const originalIndex = scenes.findIndex((s) => s.id === scene.id);
            const sceneKey = sceneKeys[originalIndex] || `${scene.slugline.trim().toUpperCase()}#1`;
            const beatSummaryValue = activeBeatSummaries[sceneKey] ?? '';
            const folderId = sceneFolderMap[scene.id];
            const actName = folderId ? folders.find((f) => f.id === folderId)?.name.split(' —')[0] : undefined;
            const linkCount = activeGraphEdges.filter(
              (edge) => edge.source === sceneKey || edge.target === sceneKey
            ).length;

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
                ? 'bg-collab-1/10 text-collab-1'
                : scene.setting === 'EXT'
                ? 'bg-success/10 text-success'
                : 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-secondary dark:text-dark-secondary';

            const isDragging = draggedIndex === originalIndex;
            const isEditingSummary = editingSummaryId === scene.id;

            return (
              <div
                key={scene.id}
                draggable={canManage && !isEditingSummary}
                onDragStart={(e) => canManage && !isEditingSummary && handleDragStart(e, originalIndex)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => handleDrop(e, originalIndex)}
                className={`group relative flex flex-col justify-between min-h-[14rem] p-4 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border transition-all studio-card-shadow ${
                  canManage ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
                } ${
                  isDragging
                    ? 'opacity-40 border-light-primary dark:border-dark-primary border-dashed'
                    : 'border-light-outline-variant dark:border-dark-outline-variant hover:border-light-primary/60 dark:hover:border-dark-primary/60'
                }`}
              >
                {/* Card Top: Scene Number, Drag Grip, Act & Setting */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {canManage && (
                        <GripVertical className="w-3.5 h-3.5 text-light-on-surface-variant/50 dark:text-dark-on-surface-variant/50 group-hover:text-light-primary dark:group-hover:text-dark-primary transition-colors" />
                      )}
                      <span className="font-mono text-[11px] font-bold text-light-primary dark:text-dark-primary bg-light-secondary-container dark:bg-dark-secondary-container px-2 py-0.5 rounded">
                        SCENE #{scene.id}
                      </span>
                      {actName && (
                        <span className="font-mono text-[10px] font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-1.5 py-0.5 rounded truncate max-w-[80px]">
                          {actName}
                        </span>
                      )}
                      {scene.hasRevisions && (
                        <span className="font-mono text-[9px] font-bold text-revision-pink bg-revision-pink/10 border border-revision-pink/30 px-1.5 py-0.5 rounded flex items-center gap-0.5" title="Scene contains revised lines (*)">
                          <span>*</span>
                          <span>REV</span>
                        </span>
                      )}
                      {linkCount > 0 && (
                        <span className="font-mono text-[10px] text-light-secondary dark:text-dark-secondary flex items-center gap-0.5" title={`${linkCount} causal link(s) in Flow view`}>
                          <Link2 className="w-3 h-3" />
                          <span>{linkCount}</span>
                        </span>
                      )}
                    </div>

                    {confirmDeleteId === scene.id ? (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center gap-1 bg-red-500/10 border border-red-500/40 rounded px-1.5 py-0.5 z-10 shrink-0"
                      >
                        <span className="text-[10px] text-red-500 font-mono">Delete?</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteScene?.(originalIndex);
                            setConfirmDeleteId(null);
                          }}
                          className="px-1.5 py-0.5 bg-red-600 hover:bg-red-500 text-white rounded text-[9px] font-bold cursor-pointer"
                        >
                          Yes
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeleteId(null);
                          }}
                          className="px-1 py-0.5 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface text-[9px] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1 shrink-0">
                        {onOpenTakes && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenTakes(scene);
                            }}
                            className="p-1 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors cursor-pointer"
                            title="View & manage alternate takes for this scene"
                          >
                            <Film className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <span className={`text-[10px] font-mono uppercase font-semibold px-1.5 py-0.5 rounded ${settingBadge}`}>
                          {scene.setting}
                        </span>
                        {canManage && onDeleteScene && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDeleteId(scene.id);
                            }}
                            className="opacity-0 group-hover:opacity-100 transition-opacity p-0.5 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-red-500 hover:bg-red-500/10 rounded cursor-pointer"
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
                    className="font-screenplay font-bold text-sm text-light-on-surface dark:text-dark-on-surface group-hover:text-light-primary dark:group-hover:text-dark-primary transition-colors line-clamp-2 uppercase cursor-pointer"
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
                      className={`w-full rounded-lg bg-light-surface-container-low/60 dark:bg-dark-surface-container-low/70 border border-transparent focus:border-light-primary/50 dark:focus:border-dark-primary/50 px-2.5 py-1.5 text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 leading-relaxed focus:outline-none transition-colors ${
                        !canManage ? 'cursor-default opacity-80' : ''
                      }`}
                    />
                  </div>
                </div>

                {/* Card Bottom: Cast & Jump Action */}
                <div className="pt-2.5 mt-2 border-t border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  <div className="flex items-center gap-1.5 truncate mr-2">
                    {scene.characters.length > 0 ? (
                      <>
                        <Users className="w-3 h-3 flex-shrink-0 text-light-primary/70 dark:text-dark-primary/70" />
                        <span className="truncate font-screenplay text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase">
                          {scene.characters.join(' · ')}
                        </span>
                      </>
                    ) : (
                      <span className="text-[10px] italic opacity-60">No characters</span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenScene(originalIndex)}
                    className="flex items-center gap-1 text-light-primary dark:text-dark-primary font-mono text-[10px] font-semibold hover:underline cursor-pointer shrink-0"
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
