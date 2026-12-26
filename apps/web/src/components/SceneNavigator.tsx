import { HoldButton } from './HoldButton';
import React, { useState, useMemo } from 'react';
import { CollaboratorRole, canExportScript, canReorderScenes } from '@openscript/screenplay-schema';
import {
  Film,
  Plus,
  CheckSquare,
  Square,
  Download,
  Trash2,
} from 'lucide-react';

export interface SceneItem {
  id: number;
  slugline: string;
  setting: 'INT' | 'EXT' | 'INT/EXT';
  location: string;
  timeOfDay: string;
  fountainText: string;
  sceneHtml?: string;
  characters: string[];
  actionSnippet?: string;
  eighths?: string;
  hasRevisions?: boolean;
  revisedLines?: string[];
}

export interface SceneFolder {
  id: string;
  name: string;
  color: string;
}

interface SceneTakeSummary {
  id?: string;
  sceneId: number;
}

interface SceneNavigatorProps {
  scenes: SceneItem[];
  sceneTakes?: SceneTakeSummary[];
  onSelectScene: (sceneIndex: number) => void;
  onAddScene: (insertAfterSceneIndex?: number) => void;
  onDeleteScene: (sceneIndex: number) => void;
  onExportSelectedScenes: (selectedScenes: SceneItem[]) => void;
  onCloseDrawer?: () => void;
  currentUserRole?: CollaboratorRole;
  onOpenTakes?: (scene: SceneItem) => void;
  selectedActId?: string | null;
  onSelectAct?: (actId: string | null) => void;
  folders?: SceneFolder[];
  onFoldersChange?: (folders: SceneFolder[]) => void;
  sceneFolderMap?: Record<number, string>;
  onFolderMapChange?: (map: Record<number, string>) => void;
}

function formatSceneMetric(eighths?: string): string {
  if (!eighths) return '';
  const trimmed = eighths.trim();
  const mixed = trimmed.match(/^(\d+)\s+(\d+)\/8$/);
  if (mixed) return `${mixed[1]}.${mixed[2]}`;
  const frac = trimmed.match(/^(\d+)\/8$/);
  if (frac) return `0.${frac[1]}`;
  const whole = trimmed.match(/^(\d+)$/);
  if (whole) return `${whole[1]}.0`;
  return trimmed;
}

const DEFAULT_FOLDERS: SceneFolder[] = [];

export const SceneNavigator: React.FC<SceneNavigatorProps> = ({
  scenes,
  sceneTakes = [],
  onSelectScene,
  onAddScene,
  onDeleteScene,
  onExportSelectedScenes,
  onCloseDrawer,
  currentUserRole = 'owner',
  onOpenTakes,
  selectedActId = null,
  onSelectAct,
  folders: propFolders,
  onFoldersChange,
  sceneFolderMap: propSceneFolderMap,
  onFolderMapChange,
}) => {
  const canManageScenes = canReorderScenes(currentUserRole);
  // Navigation display mode preference: 'flat' (scenes only) or 'acts' (folders & acts)
  const [viewMode, setViewMode] = useState<'flat' | 'acts'>(() => {
    const saved = localStorage.getItem('openscript_outliner_view_mode');
    return saved === 'acts' ? 'acts' : 'flat';
  });

  const handleSetViewMode = (mode: 'flat' | 'acts') => {
    setViewMode(mode);
    localStorage.setItem('openscript_outliner_view_mode', mode);
  };

  const [internalFolders, setInternalFolders] = useState<SceneFolder[]>(() => {
    const saved = localStorage.getItem('openscript_scene_folders');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (
          Array.isArray(parsed) &&
          parsed.length === 3 &&
          parsed.some((p: any) => p.id === 'act-1' && p.name && p.name.includes('Act I')) &&
          parsed.some((p: any) => p.id === 'act-2' && p.name && p.name.includes('Act II')) &&
          parsed.some((p: any) => p.id === 'act-3' && p.name && p.name.includes('Act III'))
        ) {
          return [];
        }
        return parsed;
      } catch {}
    }
    return DEFAULT_FOLDERS;
  });

  const [internalSceneFolderMap, setInternalSceneFolderMap] = useState<Record<number, string>>(() => {
    const saved = localStorage.getItem('openscript_scene_folder_map');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed['1'] === 'act-1' && parsed['2'] === 'act-2' && Object.keys(parsed).length <= 2) {
          return {};
        }
        return parsed;
      } catch {}
    }
    return {};
  });

  const folders = propFolders ?? internalFolders;
  const setFolders = (f: SceneFolder[] | ((prev: SceneFolder[]) => SceneFolder[])) => {
    const resolved = typeof f === 'function' ? f(folders) : f;
    setInternalFolders(resolved);
    if (onFoldersChange) onFoldersChange(resolved);
  };

  const sceneFolderMap = propSceneFolderMap ?? internalSceneFolderMap;
  const setSceneFolderMap = (m: Record<number, string> | ((prev: Record<number, string>) => Record<number, string>)) => {
    const resolved = typeof m === 'function' ? m(sceneFolderMap) : m;
    setInternalSceneFolderMap(resolved);
    if (onFolderMapChange) onFolderMapChange(resolved);
  };

  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [selectedSceneIds, setSelectedSceneIds] = useState<number[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterSetting, setFilterSetting] = useState<'ALL' | 'INT' | 'EXT' | 'INT/EXT'>('ALL');
  const [isAddingFolder, setIsAddingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [activeSceneId, setActiveSceneId] = useState<number | null>(1);
  const [confirmingDeleteSceneId, setConfirmingDeleteSceneId] = useState<number | null>(null);
  const [confirmingDeleteFolderId, setConfirmingDeleteFolderId] = useState<string | null>(null);

  // Smooth Drag & Drop State between Acts & Folders
  const [draggedSceneId, setDraggedSceneId] = useState<number | null>(null);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);

  const saveFolders = (newFolders: SceneFolder[]) => {
    setFolders(newFolders);
    localStorage.setItem('openscript_scene_folders', JSON.stringify(newFolders));
  };

  const saveFolderMap = (newMap: Record<number, string>) => {
    setSceneFolderMap(newMap);
    localStorage.setItem('openscript_scene_folder_map', JSON.stringify(newMap));
  };

  const toggleFolderCollapse = (folderId: string) => {
    setCollapsedFolders((prev) => ({ ...prev, [folderId]: !prev[folderId] }));
  };

  const handleAddFolder = () => {
    if (!newFolderName.trim()) return;
    const newFolder: SceneFolder = {
      id: `folder-${Date.now()}`,
      name: newFolderName.trim(),
      color: 'border-purple-500/40 text-purple-400',
    };
    saveFolders([...folders, newFolder]);
    setNewFolderName('');
    setIsAddingFolder(false);
  };

  const handleDeleteFolder = (folderId: string) => {
    const nextFolders = folders.filter((f) => f.id !== folderId);
    saveFolders(nextFolders);
    const nextMap = { ...sceneFolderMap };
    Object.entries(nextMap).forEach(([k, fId]) => {
      if (fId === folderId) {
        delete nextMap[Number(k)];
      }
    });
    saveFolderMap(nextMap);
    setConfirmingDeleteFolderId(null);
  };

  const handleDeleteSceneConfirmed = (sceneId: number) => {
    const sceneIndex = sceneId - 1;
    const nextMap: Record<number, string> = {};
    Object.entries(sceneFolderMap).forEach(([k, fId]) => {
      const num = Number(k);
      if (num < sceneId) {
        nextMap[num] = fId;
      } else if (num > sceneId) {
        nextMap[num - 1] = fId;
      }
    });
    saveFolderMap(nextMap);

    setSelectedSceneIds((prev) =>
      prev.filter((id) => id !== sceneId).map((id) => (id > sceneId ? id - 1 : id))
    );

    if (activeSceneId === sceneId) {
      setActiveSceneId(Math.max(1, sceneId - 1));
    } else if (activeSceneId && activeSceneId > sceneId) {
      setActiveSceneId(activeSceneId - 1);
    }

    setConfirmingDeleteSceneId(null);
    onDeleteScene(sceneIndex);
  };

  const handleMoveSceneToFolder = (sceneId: number, targetFolderId: string) => {
    const nextMap = { ...sceneFolderMap };
    if (targetFolderId === 'unassigned') {
      delete nextMap[sceneId];
    } else {
      nextMap[sceneId] = targetFolderId;
    }
    saveFolderMap(nextMap);
  };

  const handleCreateSceneInFolder = (folderId: string) => {
    const folderScenes = scenesByFolder[folderId] || [];
    let insertAfterIndex: number | undefined = undefined;
    if (folderScenes.length > 0) {
      const lastScene = folderScenes[folderScenes.length - 1];
      const foundIdx = scenes.findIndex((s) => s.id === lastScene.id);
      if (foundIdx !== -1) {
        insertAfterIndex = foundIdx;
      }
    }

    const targetId = insertAfterIndex !== undefined ? insertAfterIndex + 2 : scenes.length + 1;
    const nextMap: Record<number, string> = {};
    Object.entries(sceneFolderMap).forEach(([k, fId]) => {
      const num = Number(k);
      if (insertAfterIndex !== undefined && num >= targetId) {
        nextMap[num + 1] = fId;
      } else {
        nextMap[num] = fId;
      }
    });
    nextMap[targetId] = folderId;
    saveFolderMap(nextMap);

    onAddScene(insertAfterIndex);
  };

  const toggleSelectScene = (sceneId: number) => {
    setSelectedSceneIds((prev) =>
      prev.includes(sceneId) ? prev.filter((id) => id !== sceneId) : [...prev, sceneId]
    );
  };

  const handleExportSelected = () => {
    const selected = scenes.filter((s) => selectedSceneIds.includes(s.id));
    if (selected.length > 0) {
      onExportSelectedScenes(selected);
    }
  };

  const filteredScenes = useMemo(() => {
    return scenes.filter((scene) => {
      const matchesSearch =
        scene.slugline.toLowerCase().includes(searchQuery.toLowerCase()) ||
        scene.characters.some((c) => c.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (scene.actionSnippet && scene.actionSnippet.toLowerCase().includes(searchQuery.toLowerCase()));
      const matchesSetting =
        filterSetting === 'ALL' || scene.setting === filterSetting;
      return matchesSearch && matchesSetting;
    });
  }, [scenes, searchQuery, filterSetting]);

  const scenesByFolder = useMemo(() => {
    const grouped: Record<string, SceneItem[]> = {};
    folders.forEach((f) => {
      grouped[f.id] = [];
    });
    grouped['unassigned'] = [];

    filteredScenes.forEach((scene) => {
      const folderId = sceneFolderMap[scene.id] || 'unassigned';
      if (!grouped[folderId]) {
        grouped[folderId] = [];
      }
      grouped[folderId].push(scene);
    });

    return grouped;
  }, [filteredScenes, folders, sceneFolderMap]);

  return (
    <div className="flex flex-col h-full overflow-hidden gap-3 bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface">
      {/* 1. Minimal Stitch Header: Story Outline + + Scene */}
      <div className="flex items-center justify-between px-1 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <h2 className="font-title text-title-sm text-light-on-surface dark:text-dark-on-surface truncate">
            Story Outline
          </h2>
          {selectedActId && onSelectAct && (
            <button
              type="button"
              onClick={() => onSelectAct(null)}
              className="px-1.5 py-0.5 rounded bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-[10px] hover:opacity-80 cursor-pointer shrink-0"
              title="Clear act filter and show all scenes"
            >
              All
            </button>
          )}
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          {canManageScenes && (
            <button
              type="button"
              onClick={() => {
                handleSetViewMode('acts');
                setIsAddingFolder((prev) => !prev);
              }}
              className="p-1 rounded text-light-on-surface-variant/70 dark:text-dark-on-surface-variant/70 hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors cursor-pointer"
              title="Add Act / Folder"
              aria-label="Add Act folder"
            >
              <span className="material-symbols-outlined" style={{ fontSize: 15 }} aria-hidden="true">
                create_new_folder
              </span>
            </button>
          )}
          {canManageScenes && (
            <button
              id="add-scene-btn"
              type="button"
              onClick={() => onAddScene()}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high font-label text-label-sm text-light-primary dark:text-dark-primary cursor-pointer"
              title="Add a new scene to script"
            >
              <span>+ Scene</span>
            </button>
          )}
          {onCloseDrawer && (
            <button
              type="button"
              onClick={onCloseDrawer}
              aria-label="Close Story Outline"
              className="sm:hidden inline-flex items-center justify-center w-7 h-7 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high"
            >
              <span className="material-symbols-outlined" style={{ fontSize: 16 }} aria-hidden="true">
                close
              </span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Search Scenes */}
      <label className="flex flex-col gap-1 shrink-0">
        <span className="sr-only font-label text-label-sm">Search scenes</span>
        <div className="relative flex items-center">
          <span
            className="material-symbols-outlined text-light-on-surface-variant dark:text-dark-on-surface-variant absolute left-2.5 pointer-events-none"
            style={{ fontSize: 16 }}
            aria-hidden="true"
          >
            search
          </span>
          <input
            type="search"
            placeholder="Search scenes..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-8 pr-2.5 py-1.5 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant font-body text-body-sm focus:border-light-primary dark:focus:border-dark-primary focus:ring-1 focus:ring-light-primary dark:focus:ring-dark-primary focus:outline-none"
          />
        </div>
      </label>

      {/* 3. Selective Export Floating Bar (owner only, when scenes are checked) */}
      {canExportScript(currentUserRole) && selectedSceneIds.length > 0 && (
        <div className="px-2 py-1.5 rounded bg-light-secondary-container dark:bg-dark-secondary-container border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between shrink-0">
          <span className="font-label text-label-sm text-light-on-secondary-container dark:text-dark-on-secondary-container">
            {selectedSceneIds.length} selected
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleExportSelected}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm cursor-pointer"
              title="Download only the selected scenes as Fountain"
            >
              <Download className="w-3 h-3" />
              <span>Export</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedSceneIds([])}
              className="px-1.5 py-0.5 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* 4. New Folder Input Form */}
      {isAddingFolder && (
        <div className="p-2 rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container flex items-center gap-1.5 shrink-0">
          <input
            type="text"
            placeholder="Act / Folder Name"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleAddFolder()}
            autoFocus
            className="flex-1 min-w-0 px-2 py-1 bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded text-light-on-surface dark:text-dark-on-surface font-body text-body-sm focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
          />
          <button
            type="button"
            onClick={handleAddFolder}
            className="px-2 py-1 bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary rounded font-label text-label-sm cursor-pointer"
          >
            Add
          </button>
          <button
            type="button"
            onClick={() => setIsAddingFolder(false)}
            className="px-1.5 py-1 text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* 5. Quiet Editorial Scene List (grouped by Acts when folders exist) */}
      <nav className="flex-1 flex flex-col gap-1 overflow-y-auto pr-0.5">
        {filteredScenes.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-4 text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <Film className="w-7 h-7 opacity-40 mb-2 stroke-1" />
            <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">No scenes in outline</p>
            <button
              type="button"
              onClick={() => onAddScene()}
              className="mt-2.5 px-2.5 py-1 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-primary dark:text-dark-primary hover:bg-light-surface-container-high cursor-pointer"
            >
              + Create First Scene
            </button>
          </div>
        ) : folders.length === 0 ? (
          <div className="flex flex-col gap-1">
            {filteredScenes.map((scene) => {
              const takesCount = sceneTakes.filter((t) => t.sceneId === scene.id).length;
              return (
                <SceneCardItem
                  key={scene.id}
                  scene={scene}
                  takesCount={takesCount}
                  isActive={activeSceneId === scene.id}
                  isSelected={selectedSceneIds.includes(scene.id)}
                  isDraggable={false}
                  isDragging={false}
                  confirmingDelete={confirmingDeleteSceneId === scene.id}
                  onRequestDelete={() => setConfirmingDeleteSceneId(scene.id)}
                  onCancelDelete={() => setConfirmingDeleteSceneId(null)}
                  onConfirmDelete={() => handleDeleteSceneConfirmed(scene.id)}
                  canDelete={canManageScenes}
                  onOpenTakes={onOpenTakes ? () => onOpenTakes(scene) : undefined}
                  onToggleSelect={() => toggleSelectScene(scene.id)}
                  onSelect={() => {
                    setActiveSceneId(scene.id);
                    onSelectScene(scene.id - 1);
                  }}
                />
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {folders.map((folder, folderIndex) => {
              const folderScenes = scenesByFolder[folder.id] || [];
              const isCollapsed = collapsedFolders[folder.id];
              const isDropTarget = dragOverFolderId === folder.id;

              return (
                <div
                  key={folder.id}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverFolderId !== folder.id) {
                      setDragOverFolderId(folder.id);
                    }
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node) && dragOverFolderId === folder.id) {
                      setDragOverFolderId(null);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const sceneIdStr = e.dataTransfer.getData('text/plain');
                    const targetId = Number(sceneIdStr || draggedSceneId);
                    if (!isNaN(targetId) && targetId > 0) {
                      handleMoveSceneToFolder(targetId, folder.id);
                    }
                    setDragOverFolderId(null);
                    setDraggedSceneId(null);
                  }}
                  className={`flex flex-col gap-1 rounded transition-colors ${
                    isDropTarget ? 'bg-light-primary-container/25 dark:bg-dark-primary-container/25' : ''
                  }`}
                >
                  {/* Clean Stitch Act / Folder Header */}
                  <div className={`group px-2 ${folderIndex > 0 ? 'pt-3 pb-1' : 'py-1'} flex items-center justify-between gap-1`}>
                    <button
                      type="button"
                      onClick={() => {
                        if (onSelectAct) {
                          onSelectAct(selectedActId === folder.id ? null : folder.id);
                        }
                      }}
                      className={`font-label text-label-sm truncate text-left cursor-pointer transition-colors ${
                        selectedActId === folder.id
                          ? 'text-light-primary dark:text-dark-primary font-semibold'
                          : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                      }`}
                      title={selectedActId === folder.id ? `Show all acts` : `Focus only ${folder.name}`}
                    >
                      {folder.name}
                    </button>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {canManageScenes && (
                        <button
                          type="button"
                          onClick={() => handleCreateSceneInFolder(folder.id)}
                          className="hidden group-hover:inline-flex p-0.5 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary cursor-pointer"
                          title={`Add scene into ${folder.name}`}
                          aria-label={`Add scene into ${folder.name}`}
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      )}
                      {canManageScenes && (
                        confirmingDeleteFolderId === folder.id ? (
                          <button
                            type="button"
                            onClick={() => handleDeleteFolder(folder.id)}
                            className="px-1 bg-light-error text-white rounded text-[9px] font-bold cursor-pointer"
                            title="Confirm delete folder"
                          >
                            Del
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmingDeleteFolderId(folder.id)}
                            className="hidden group-hover:inline-flex p-0.5 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error cursor-pointer"
                            title="Delete folder"
                            aria-label={`Delete ${folder.name}`}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )
                      )}
                      <button
                        type="button"
                        onClick={() => toggleFolderCollapse(folder.id)}
                        className="inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface cursor-pointer"
                        title={isCollapsed ? 'Expand folder' : 'Collapse folder'}
                        aria-label={isCollapsed ? `Expand ${folder.name}` : `Collapse ${folder.name}`}
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: 14 }} aria-hidden="true">
                          {isCollapsed ? 'folder' : 'folder_open'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {!isCollapsed && (
                    <div className="flex flex-col gap-1">
                      {folderScenes.length === 0 ? (
                        <button
                          type="button"
                          onClick={() => handleCreateSceneInFolder(folder.id)}
                          className="px-2 py-1.5 rounded border border-dashed border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary text-left cursor-pointer"
                        >
                          + Add scene to {folder.name}
                        </button>
                      ) : (
                        folderScenes.map((scene) => {
                          const takesCount = sceneTakes.filter((t) => t.sceneId === scene.id).length;
                          return (
                            <SceneCardItem
                              key={scene.id}
                              scene={scene}
                              takesCount={takesCount}
                              isActive={activeSceneId === scene.id}
                              isSelected={selectedSceneIds.includes(scene.id)}
                              isDraggable={canManageScenes}
                              canDelete={canManageScenes}
                              onOpenTakes={onOpenTakes ? () => onOpenTakes(scene) : undefined}
                              isDragging={draggedSceneId === scene.id}
                              onDragStart={(e) => {
                                e.dataTransfer.setData('text/plain', String(scene.id));
                                e.dataTransfer.effectAllowed = 'move';
                                setDraggedSceneId(scene.id);
                              }}
                              onDragEnd={() => {
                                setDraggedSceneId(null);
                                setDragOverFolderId(null);
                              }}
                              confirmingDelete={confirmingDeleteSceneId === scene.id}
                              onRequestDelete={() => setConfirmingDeleteSceneId(scene.id)}
                              onCancelDelete={() => setConfirmingDeleteSceneId(null)}
                              onConfirmDelete={() => handleDeleteSceneConfirmed(scene.id)}
                              onToggleSelect={() => toggleSelectScene(scene.id)}
                              onSelect={() => {
                                setActiveSceneId(scene.id);
                                onSelectScene(scene.id - 1);
                              }}
                            />
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Unassigned Scenes (if any remain outside custom folders) */}
            {(scenesByFolder['unassigned']?.length || 0) > 0 && (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverFolderId !== 'unassigned') setDragOverFolderId('unassigned');
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node) && dragOverFolderId === 'unassigned') {
                    setDragOverFolderId(null);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const sceneIdStr = e.dataTransfer.getData('text/plain');
                  const targetId = Number(sceneIdStr || draggedSceneId);
                  if (!isNaN(targetId) && targetId > 0) {
                    handleMoveSceneToFolder(targetId, 'unassigned');
                  }
                  setDragOverFolderId(null);
                  setDraggedSceneId(null);
                }}
                className="flex flex-col gap-1 pt-2"
              >
                <div className="px-2 py-1 flex items-center justify-between">
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Other Scenes
                  </span>
                  <span className="material-symbols-outlined text-light-on-surface-variant dark:text-dark-on-surface-variant" style={{ fontSize: 14 }} aria-hidden="true">
                    folder
                  </span>
                </div>
                {(scenesByFolder['unassigned'] || []).map((scene) => {
                  const takesCount = sceneTakes.filter((t) => t.sceneId === scene.id).length;
                  return (
                    <SceneCardItem
                      key={scene.id}
                      scene={scene}
                      takesCount={takesCount}
                      isActive={activeSceneId === scene.id}
                      isSelected={selectedSceneIds.includes(scene.id)}
                      isDraggable={canManageScenes}
                      canDelete={canManageScenes}
                      onOpenTakes={onOpenTakes ? () => onOpenTakes(scene) : undefined}
                      isDragging={draggedSceneId === scene.id}
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', String(scene.id));
                        e.dataTransfer.effectAllowed = 'move';
                        setDraggedSceneId(scene.id);
                      }}
                      onDragEnd={() => {
                        setDraggedSceneId(null);
                        setDragOverFolderId(null);
                      }}
                      confirmingDelete={confirmingDeleteSceneId === scene.id}
                      onRequestDelete={() => setConfirmingDeleteSceneId(scene.id)}
                      onCancelDelete={() => setConfirmingDeleteSceneId(null)}
                      onConfirmDelete={() => handleDeleteSceneConfirmed(scene.id)}
                      onToggleSelect={() => toggleSelectScene(scene.id)}
                      onSelect={() => {
                        setActiveSceneId(scene.id);
                        onSelectScene(scene.id - 1);
                      }}
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}
      </nav>
    </div>
  );
};

interface SceneCardItemProps {
  scene: SceneItem;
  takesCount?: number;
  canDelete?: boolean;
  onOpenTakes?: () => void;
  isActive: boolean;
  isSelected: boolean;
  isDraggable?: boolean;
  isDragging?: boolean;
  onDragStart?: (e: React.DragEvent) => void;
  onDragEnd?: () => void;
  confirmingDelete: boolean;
  onRequestDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
  onToggleSelect: () => void;
  onSelect: () => void;
}

const SceneCardItem: React.FC<SceneCardItemProps> = ({
  scene,
  takesCount = 0,
  isActive,
  isSelected,
  isDraggable = false,
  isDragging = false,
  onDragStart,
  onDragEnd,
  onConfirmDelete,
  onToggleSelect,
  onSelect,
  canDelete = true,
  onOpenTakes,
}) => {
  const rightMetric =
    takesCount > 0
      ? `${takesCount} ${takesCount === 1 ? 'take' : 'takes'}`
      : formatSceneMetric(scene.eighths);

  return (
    <div
      onClick={onSelect}
      draggable={isDraggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      role="button"
      tabIndex={0}
      aria-current={isActive ? 'page' : undefined}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className={`group flex items-center justify-between gap-2 px-2 py-1.5 rounded transition-colors ${
        isDraggable ? 'cursor-grab active:cursor-grabbing select-none' : 'cursor-pointer'
      } ${
        isDragging
          ? 'opacity-40 border border-dashed border-light-primary dark:border-dark-primary'
          : isActive
          ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant'
          : 'border border-transparent hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high'
      }`}
      title={scene.slugline}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        {(isActive || scene.hasRevisions) && (
          <span className="w-1.5 h-1.5 rounded-full bg-revision-blue shrink-0" aria-hidden="true" />
        )}
        <span
          className={`truncate ${
            isActive
              ? 'font-title text-title-sm text-light-on-surface dark:text-dark-on-surface'
              : 'font-body text-body-sm text-light-on-surface dark:text-dark-on-surface'
          }`}
        >
          {scene.id} · {scene.slugline}
        </span>
      </div>

      {/* Default metric (e.g., 0.6 or "2 takes"), swapping quietly for quick actions on hover */}
      <div className="flex items-center shrink-0" onClick={(e) => e.stopPropagation()}>
        {rightMetric && (
          <span
            className="group-hover:hidden font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums"
            title={scene.eighths ? `Scene Length: ${scene.eighths} page(s)` : undefined}
          >
            {rightMetric}
          </span>
        )}
        <div className={`${rightMetric ? 'hidden group-hover:flex' : 'opacity-0 group-hover:opacity-100 flex'} items-center gap-0.5`}>
          {canDelete && (
          <button
            type="button"
            onClick={onToggleSelect}
            className="p-0.5 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary cursor-pointer"
            title={isSelected ? 'Deselect scene' : 'Select scene for export'}
          >
            {isSelected ? (
              <CheckSquare className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary" />
            ) : (
              <Square className="w-3.5 h-3.5" />
            )}
          </button>
          )}
          {onOpenTakes && (
            <button
              type="button"
              onClick={onOpenTakes}
              className="p-0.5 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary cursor-pointer"
              title="View & add scene takes"
            >
              <Film className="w-3.5 h-3.5" />
            </button>
          )}
          {canDelete && (
            <HoldButton
              onHold={onConfirmDelete}
              holdTime={1000}
              title="Hold to Delete Scene"
              className="p-0.5 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </HoldButton>
          )}
        </div>
      </div>
    </div>
  );
};
