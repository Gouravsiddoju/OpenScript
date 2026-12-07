import { isNonCharacterCue } from '@openscript/screenplay-schema';
import React, { useState } from 'react';
import { Users, MapPin, Film, Clock, BarChart3, Calendar, PieChart, Download, Layers, X } from 'lucide-react';

interface ProductionReportsProps {
  contentHtml: string;
  onNavigateToScene?: (sceneNumber: number) => void;
}

export interface SceneHeadingReportItem {
  id: number;
  text: string;
  setting: string;
  location: string;
  characters: Set<string>;
  previewLines?: string[];
}

export interface ProductionReportData {
  sceneHeadings: SceneHeadingReportItem[];
  sortedCharacters: Array<[string, { lines: number; words: number; scenes: Set<number> }]>;
  sortedLocations: Array<[string, SceneHeadingReportItem[]]>;
  totalWords: number;
  actionWords: number;
  dialogueWords: number;
  dialogueRatio: number;
  actionRatio: number;
}

export type DoodGroupingMode = 'scenes' | 'shoot-days';
export type DoodCellStatus = 'SWF' | 'SW' | 'FW' | 'W' | 'H' | '-';

export interface DoodColumn {
  key: string;
  label: string;
  subLabel?: string;
  location: string;
  sceneIds: number[];
  characters: Set<string>;
  scenes: SceneHeadingReportItem[];
}

export interface DoodMatrixRow {
  character: string;
  statuses: DoodCellStatus[];
  workingCount: number;
  sceneCount: number;
}

export interface DoodMatrixResult {
  columns: DoodColumn[];
  rows: DoodMatrixRow[];
  dailyCastTotals: number[];
}

/**
 * Groups parsed scenes into DOOD schedule columns: either 1 column per scene
 * or stripboard Shoot Days grouped by shared location.
 */
export function buildDoodColumns(
  sceneHeadings: SceneHeadingReportItem[],
  mode: DoodGroupingMode
): DoodColumn[] {
  if (mode === 'scenes') {
    return sceneHeadings.map((scene) => ({
      key: `scene-${scene.id}`,
      label: `#${scene.id}`,
      subLabel: scene.location,
      location: scene.location,
      sceneIds: [scene.id],
      characters: new Set(scene.characters),
      scenes: [scene],
    }));
  }

  const dayGroups: Map<string, SceneHeadingReportItem[]> = new Map();
  for (const scene of sceneHeadings) {
    const groupKey = scene.location || `SCENE-${scene.id}`;
    const existing = dayGroups.get(groupKey);
    if (existing) {
      existing.push(scene);
    } else {
      dayGroups.set(groupKey, [scene]);
    }
  }

  let dayNumber = 1;
  const columns: DoodColumn[] = [];
  for (const [location, groupScenes] of dayGroups.entries()) {
    const characters = new Set<string>();
    const sceneIds: number[] = [];
    for (const s of groupScenes) {
      sceneIds.push(s.id);
      s.characters.forEach((c) => characters.add(c));
    }
    columns.push({
      key: `day-${dayNumber}`,
      label: `Day ${dayNumber}`,
      subLabel: `${location} (${sceneIds.map((id) => `#${id}`).join(', ')})`,
      location,
      sceneIds,
      characters,
      scenes: groupScenes,
    });
    dayNumber++;
  }
  return columns;
}

/**
 * Computes standard DOOD statuses (SW, W, FW, SWF, H, -) per character across
 * the active columns along with per-column active working cast totals.
 */
export function computeDoodMatrix(
  sortedCharacters: ProductionReportData['sortedCharacters'],
  columns: DoodColumn[]
): DoodMatrixResult {
  const dailyCastTotals = columns.map(() => 0);
  const rows: DoodMatrixRow[] = sortedCharacters.map(([character]) => {
    const workingIndices: number[] = [];
    columns.forEach((col, colIdx) => {
      if (col.characters.has(character)) {
        workingIndices.push(colIdx);
      }
    });

    const firstCol = workingIndices[0] ?? -1;
    const lastCol = workingIndices[workingIndices.length - 1] ?? -1;
    let workingCount = 0;

    const statuses: DoodCellStatus[] = columns.map((col, colIdx) => {
      const works = col.characters.has(character);
      if (works) {
        workingCount++;
        dailyCastTotals[colIdx]++;
        if (colIdx === firstCol && colIdx === lastCol) return 'SWF';
        if (colIdx === firstCol) return 'SW';
        if (colIdx === lastCol) return 'FW';
        return 'W';
      }
      if (firstCol !== -1 && colIdx > firstCol && colIdx < lastCol) {
        return 'H';
      }
      return '-';
    });

    const workedScenes = new Set<number>();
    columns.forEach((col) => {
      if (col.characters.has(character)) {
        col.scenes.forEach((s) => {
          if (s.characters.has(character)) workedScenes.add(s.id);
        });
      }
    });

    return {
      character,
      statuses,
      workingCount,
      sceneCount: workedScenes.size,
    };
  });

  return { columns, rows, dailyCastTotals };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports the computed DOOD matrix as RFC-4180 CSV suitable for Movie Magic Scheduling / Excel.
 */
export function exportDoodCsv(matrix: DoodMatrixResult, mode: DoodGroupingMode): string {
  const unitLabel = mode === 'shoot-days' ? 'day(s)' : 'sc';
  const header = [
    'CHARACTER',
    ...matrix.columns.map((c) => (c.subLabel ? `${c.label} (${c.subLabel})` : c.label)),
    `TOTAL (${unitLabel})`,
  ];

  const dataRows = matrix.rows.map((row) => [
    row.character,
    ...row.statuses,
    row.workingCount,
  ]);

  const totalRow = [
    'DAILY CAST TOTAL',
    ...matrix.dailyCastTotals,
    matrix.dailyCastTotals.reduce((acc, n) => acc + n, 0),
  ];

  return [header, ...dataRows, totalRow]
    .map((line) => line.map(escapeCsvCell).join(','))
    .join('\n');
}

export function computeProductionReportData(contentHtml: string): ProductionReportData {
  const characterStats: Record<string, { lines: number; words: number; scenes: Set<number> }> = {};
  let currentCharacter = '';
  let totalWords = 0;
  let actionWords = 0;
  let dialogueWords = 0;

  const sceneHeadings: SceneHeadingReportItem[] = [];
  let currentSceneIdx = 0;

  const appendPreviewLine = (line: string) => {
    if (currentSceneIdx > 0 && line) {
      const target = sceneHeadings[currentSceneIdx - 1];
      if (target) {
        if (!target.previewLines) target.previewLines = [];
        if (target.previewLines.length < 8) {
          target.previewLines.push(line);
        }
      }
    }
  };

  const handleElement = (classNames: string, text: string) => {
    if (!text) return;

    if (classNames.includes('script-scene-heading') || classNames.includes('scene-heading')) {
      currentSceneIdx++;
      const upper = text.toUpperCase();
      const isIntExt = /^(INT\/EXT|INT\.\/EXT\.|I\/E)(\.|\s|$)/i.test(upper);
      const isInt = !isIntExt && /^INT(\.|\s|$)/i.test(upper);
      const isExt = !isIntExt && /^EXT(\.|\s|$)/i.test(upper);
      const setting = isIntExt ? 'INT/EXT' : isInt ? 'INT' : isExt ? 'EXT' : 'INT';
      const location = upper
        .replace(/^(INT\.|EXT\.|INT\/EXT\.|I\/E\.|EST\.|SUPER\s*TITLE:\s*|SUPER:\s*|TITLE\s*CARD:\s*|TITLE:\s*)\s*/i, '')
        .replace(/["']/g, '')
        .replace(/\s*-\s*.*$/, '')
        .trim();
      sceneHeadings.push({
        id: currentSceneIdx,
        text: upper,
        setting,
        location: location || upper,
        characters: new Set(),
        previewLines: [],
      });
    } else if (classNames.includes('script-action') || classNames.includes('action')) {
      const words = text.split(/\s+/).filter(Boolean).length;
      actionWords += words;
      totalWords += words;
      currentCharacter = '';
      appendPreviewLine(text);
    } else if (classNames.includes('script-shot') || classNames.includes('shot')) {
      const words = text.split(/\s+/).filter(Boolean).length;
      actionWords += words;
      totalWords += words;
      currentCharacter = '';
      appendPreviewLine(text);
    } else if (classNames.includes('script-character') || classNames.includes('character')) {
      const candidate = text.replace(/\s*\(.*\)$/, '').trim().toUpperCase();
      if (!candidate || isNonCharacterCue(candidate)) {
        currentCharacter = '';
        return;
      }
      currentCharacter = candidate;
      if (!characterStats[currentCharacter]) {
        characterStats[currentCharacter] = { lines: 0, words: 0, scenes: new Set() };
      }
      if (currentSceneIdx > 0) {
        characterStats[currentCharacter].scenes.add(currentSceneIdx);
        sceneHeadings[currentSceneIdx - 1]?.characters.add(currentCharacter);
      }
      appendPreviewLine(candidate);
    } else if (classNames.includes('script-parenthetical') || classNames.includes('parenthetical')) {
      if (currentCharacter) {
        const words = text.replace(/[\(\)]/g, '').split(/\s+/).filter(Boolean).length;
        if (characterStats[currentCharacter]) {
          characterStats[currentCharacter].words += words;
          if (characterStats[currentCharacter].lines === 0) {
            characterStats[currentCharacter].lines = 1;
          }
          dialogueWords += words;
          totalWords += words;
        }
        appendPreviewLine(text);
      }
    } else if (classNames.includes('script-dialogue') || classNames.includes('dialogue')) {
      if (currentCharacter) {
        const words = text.split(/\s+/).filter(Boolean).length;
        characterStats[currentCharacter].lines += 1;
        characterStats[currentCharacter].words += words;
        dialogueWords += words;
        totalWords += words;
        appendPreviewLine(text);
      }
    }
  };

  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    const doc = parser.parseFromString(contentHtml, 'text/html');
    Array.from(doc.body.children).forEach((el) => {
      handleElement(el.className || '', el.textContent?.trim() || '');
    });
  } else {
    const tagRegex = /<([a-z0-9]+)\s+class="([^"]*)"[^>]*>([\s\S]*?)<\/\1>/gi;
    let match;
    while ((match = tagRegex.exec(contentHtml)) !== null) {
      const classNames = match[2];
      const rawContent = match[3];
      const text = rawContent.replace(/<[^>]+>/g, '').trim();
      handleElement(classNames, text);
    }
  }

  const sortedCharacters = Object.entries(characterStats)
    .filter(([name, stats]) => stats.words > 0 && stats.scenes.size > 0 && !isNonCharacterCue(name))
    .sort((a, b) => b[1].words - a[1].words);

  const locationGroups: Record<string, typeof sceneHeadings> = {};
  sceneHeadings.forEach((s) => {
    if (!locationGroups[s.location]) locationGroups[s.location] = [];
    locationGroups[s.location].push(s);
  });
  const sortedLocations = Object.entries(locationGroups).sort((a, b) => b[1].length - a[1].length);

  const dialogueRatio = totalWords > 0 ? Math.round((dialogueWords / totalWords) * 100) : 50;
  const actionRatio = totalWords > 0 ? 100 - dialogueRatio : 50;

  return {
    sceneHeadings,
    sortedCharacters,
    sortedLocations,
    totalWords,
    actionWords,
    dialogueWords,
    dialogueRatio,
    actionRatio,
  };
}

export const ProductionReports: React.FC<ProductionReportsProps> = ({ contentHtml, onNavigateToScene }) => {
  const [activeReportTab, setActiveReportTab] = useState<'cast' | 'locations' | 'dood' | 'pacing'>('cast');
  const [doodGrouping, setDoodGrouping] = useState<DoodGroupingMode>('scenes');
  const [inspectedColumnKey, setInspectedColumnKey] = useState<string | null>(null);
  const [inspectedCharacter, setInspectedCharacter] = useState<string | null>(null);

  const {
    sceneHeadings,
    sortedCharacters,
    sortedLocations,
    totalWords,
    actionWords,
    dialogueWords,
    dialogueRatio,
    actionRatio,
  } = computeProductionReportData(contentHtml);

  const doodColumns = buildDoodColumns(sceneHeadings, doodGrouping);
  const doodMatrix = computeDoodMatrix(sortedCharacters, doodColumns);
  const inspectedColumn = doodMatrix.columns.find((c) => c.key === inspectedColumnKey) || null;

  const handleDownloadDoodCsv = () => {
    const csv = exportDoodCsv(doodMatrix, doodGrouping);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `dood-schedule-${doodGrouping}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="w-full max-w-5xl mx-auto p-6 space-y-6 font-sans">
      {/* Overview Stat Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-[#181a1f] p-4 rounded-xl border border-[#26282e]">
          <div className="flex items-center gap-2 text-gray-400 text-xs mb-1">
            <Film className="w-4 h-4 text-amber-500" />
            <span>Total Scenes</span>
          </div>
          <div className="text-2xl font-bold text-white">{sceneHeadings.length}</div>
        </div>

        <div className="bg-[#181a1f] p-4 rounded-xl border border-[#26282e]">
          <div className="flex items-center gap-2 text-gray-400 text-xs mb-1">
            <Users className="w-4 h-4 text-sky-400" />
            <span>Speaking Cast</span>
          </div>
          <div className="text-2xl font-bold text-white">{sortedCharacters.length}</div>
        </div>

        <div className="bg-[#181a1f] p-4 rounded-xl border border-[#26282e]">
          <div className="flex items-center gap-2 text-gray-400 text-xs mb-1">
            <BarChart3 className="w-4 h-4 text-emerald-400" />
            <span>Dialogue Words</span>
          </div>
          <div className="text-2xl font-bold text-white">{dialogueWords}</div>
        </div>

        <div className="bg-[#181a1f] p-4 rounded-xl border border-[#26282e]">
          <div className="flex items-center gap-2 text-gray-400 text-xs mb-1">
            <Clock className="w-4 h-4 text-purple-400" />
            <span>Est. Screen Time</span>
          </div>
          <div className="text-2xl font-bold text-white">~{Math.max(1, Math.ceil(totalWords / 220))} mins</div>
        </div>
      </div>

      {/* Report Tab Selector */}
      <div className="flex items-center gap-2 border-b border-[#26282e] pb-2 text-xs font-mono">
        {[
          { id: 'cast', label: 'Cast Breakdown', icon: Users },
          { id: 'locations', label: 'Locations & Sets', icon: MapPin },
          { id: 'dood', label: 'Day-Out-of-Days (DOOD)', icon: Calendar },
          { id: 'pacing', label: 'Pacing & Ratios', icon: PieChart },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setActiveReportTab(id as any)}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg transition-colors ${
              activeReportTab === id
                ? 'bg-amber-500/15 text-amber-400 font-bold border border-amber-500/30'
                : 'text-gray-400 hover:text-white hover:bg-[#181b22]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* Tab 1: Cast Breakdown Table */}
      {activeReportTab === 'cast' && (
        <div className="bg-[#181a1f] rounded-xl border border-[#26282e] p-6 animate-fadeIn">
          <h3 className="text-base font-semibold text-white mb-4 flex items-center gap-2">
            <Users className="w-4 h-4 text-amber-500" />
            Cast Speaking Breakdown Report
          </h3>

          {sortedCharacters.length === 0 ? (
            <p className="text-gray-500 text-sm">No speaking characters found in the screenplay yet.</p>
          ) : (
            <div className="space-y-4">
              {sortedCharacters.map(([name, stats]) => {
                const percentage = dialogueWords > 0 ? Math.round((stats.words / dialogueWords) * 100) : 0;
                return (
                  <div key={name} className="space-y-1.5">
                    <div className="flex justify-between text-xs font-mono">
                      <span className="font-bold text-gray-200">{name}</span>
                      <span className="text-gray-400">
                        {stats.scenes.size} scenes · {stats.lines} lines · {stats.words} words ({percentage}%)
                      </span>
                    </div>
                    <div className="w-full bg-[#242730] h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-amber-500 h-full rounded-full transition-all duration-500"
                        style={{ width: `${percentage}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Locations & Sets Breakdown */}
      {activeReportTab === 'locations' && (
        <div className="bg-[#181a1f] rounded-xl border border-[#26282e] p-6 animate-fadeIn">
          <h3 className="text-base font-semibold text-white mb-4 flex items-center gap-2">
            <MapPin className="w-4 h-4 text-emerald-400" />
            Location & Sets Breakdown ({sortedLocations.length} unique sets)
          </h3>

          {sortedLocations.length === 0 ? (
            <p className="text-gray-500 text-sm">No locations found in the screenplay yet.</p>
          ) : (
            <div className="space-y-3">
              {sortedLocations.map(([locName, scenes]) => (
                <div key={locName} className="p-3 bg-[#131417] rounded-lg border border-[#26282e]">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-sm font-bold text-gray-200 uppercase">{locName}</span>
                    <span className="text-xs font-mono text-amber-400 font-semibold bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                      {scenes.length} {scenes.length === 1 ? 'Scene' : 'Scenes'}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {scenes.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => onNavigateToScene?.(s.id)}
                        title={s.text}
                        aria-label={`Navigate to Scene ${s.id}: ${s.text}`}
                        className={`text-[10px] font-mono px-2 py-0.5 rounded border cursor-pointer transition-all hover:brightness-125 hover:scale-105 active:scale-95 ${
                          s.setting === 'INT'
                            ? 'bg-blue-500/10 text-blue-400 border-blue-500/20 hover:bg-blue-500/20 hover:border-blue-400/40'
                            : s.setting === 'EXT'
                            ? 'bg-amber-500/10 text-amber-400 border-amber-500/20 hover:bg-amber-500/20 hover:border-amber-400/40'
                            : 'bg-purple-500/10 text-purple-400 border-purple-500/20 hover:bg-purple-500/20 hover:border-purple-400/40'
                        }`}
                      >
                        #{s.id} {s.setting}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Day-Out-of-Days (DOOD) Matrix (Section 5.3) */}
      {activeReportTab === 'dood' && (
        <div className="bg-[#181a1f] rounded-xl border border-[#26282e] p-6 animate-fadeIn space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-white mb-1 flex items-center gap-2">
                <Calendar className="w-4 h-4 text-sky-400" />
                Day-Out-of-Days (DOOD) Cast Schedule Matrix
              </h3>
              <p className="text-xs text-gray-400 font-mono">
                Standard DOOD schedule: Work (W), Start-Work (SW), Finish-Work (FW), Start/Finish (SWF), Hold (H). Click any header or cell to inspect.
              </p>
            </div>

            {sortedCharacters.length > 0 && sceneHeadings.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center bg-[#131417] border border-[#26282e] rounded-lg p-0.5 text-xs font-mono">
                  <button
                    type="button"
                    onClick={() => {
                      setDoodGrouping('scenes');
                      setInspectedColumnKey(null);
                      setInspectedCharacter(null);
                    }}
                    className={`px-2.5 py-1 rounded transition-colors ${
                      doodGrouping === 'scenes'
                        ? 'bg-sky-500/20 text-sky-300 font-semibold'
                        : 'text-gray-400 hover:text-gray-200'
                    }`}
                  >
                    Scenes
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDoodGrouping('shoot-days');
                      setInspectedColumnKey(null);
                      setInspectedCharacter(null);
                    }}
                    className={`px-2.5 py-1 rounded transition-colors flex items-center gap-1 ${
                      doodGrouping === 'shoot-days'
                        ? 'bg-sky-500/20 text-sky-300 font-semibold'
                        : 'text-gray-400 hover:text-gray-200'
                    }`}
                  >
                    <Layers className="w-3 h-3" />
                    Shoot Days
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleDownloadDoodCsv}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-[#131417] hover:bg-[#1e2129] border border-[#26282e] rounded-lg text-xs font-mono text-amber-400 transition-colors"
                  title="Export DOOD Matrix to CSV"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
              </div>
            )}
          </div>

          {doodMatrix.rows.length === 0 || doodMatrix.columns.length === 0 ? (
            <p className="text-gray-500 text-sm">Add scenes and speaking characters to view the DOOD matrix.</p>
          ) : (
            <div className="overflow-x-auto border border-[#26282e] rounded-lg">
              <table className="w-full text-left text-xs font-mono border-collapse">
                <thead>
                  <tr className="bg-[#131417] text-gray-400 border-b border-[#26282e]">
                    <th className="p-2.5 sticky left-0 bg-[#131417] z-10 border-r border-[#26282e] min-w-[140px]">
                      CHARACTER
                    </th>
                    {doodMatrix.columns.map((col) => {
                      const isSelected = inspectedColumnKey === col.key;
                      return (
                        <th
                          key={col.key}
                          onClick={() => {
                            setInspectedColumnKey(isSelected ? null : col.key);
                            setInspectedCharacter(null);
                          }}
                          title={col.subLabel ? `${col.label}: ${col.subLabel}` : col.label}
                          className={`p-2 text-center border-r border-[#26282e] min-w-[44px] cursor-pointer transition-colors ${
                            isSelected ? 'bg-sky-500/20 text-sky-300' : 'hover:bg-[#1e2129] hover:text-white'
                          }`}
                        >
                          <div>{col.label}</div>
                          {doodGrouping === 'shoot-days' && (
                            <div className="text-[9px] font-normal text-gray-500 truncate max-w-[84px]">
                              {col.location}
                            </div>
                          )}
                        </th>
                      );
                    })}
                    <th className="p-2.5 text-center font-bold text-amber-400 min-w-[70px]">
                      TOTAL
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {doodMatrix.rows.map((row) => (
                    <tr key={row.character} className="border-b border-[#26282e] hover:bg-[#15171c]">
                      <td className="p-2.5 font-bold text-gray-200 sticky left-0 bg-[#181a1f] z-10 border-r border-[#26282e] truncate">
                        {row.character}
                      </td>
                      {doodMatrix.columns.map((col, colIdx) => {
                        const label = row.statuses[colIdx];
                        let badgeClass = 'text-gray-600';
                        if (label === 'SWF') {
                          badgeClass = 'bg-purple-500/20 text-purple-300 font-bold';
                        } else if (label === 'SW') {
                          badgeClass = 'bg-emerald-500/20 text-emerald-300 font-bold';
                        } else if (label === 'FW') {
                          badgeClass = 'bg-rose-500/20 text-rose-300 font-bold';
                        } else if (label === 'W') {
                          badgeClass = 'bg-amber-500/20 text-amber-300 font-bold';
                        } else if (label === 'H') {
                          badgeClass = 'text-gray-500 bg-gray-800/40';
                        }

                        const isCellSelected =
                          inspectedColumnKey === col.key && inspectedCharacter === row.character;

                        return (
                          <td
                            key={col.key}
                            onClick={() => {
                              setInspectedColumnKey(col.key);
                              setInspectedCharacter(row.character);
                            }}
                            className={`p-1.5 text-center border-r border-[#26282e] cursor-pointer transition-colors ${
                              isCellSelected ? 'bg-sky-500/15 ring-1 ring-inset ring-sky-400/50' : 'hover:bg-[#1e2129]'
                            }`}
                          >
                            <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] ${badgeClass}`}>
                              {label}
                            </span>
                          </td>
                        );
                      })}
                      <td className="p-2.5 text-center font-bold text-amber-400">
                        {row.workingCount} {doodGrouping === 'shoot-days' ? 'd' : 'sc'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-[#131417] border-t-2 border-[#2a2d36] font-bold text-gray-200">
                    <td className="p-2.5 sticky left-0 bg-[#131417] z-10 border-r border-[#26282e] text-sky-400">
                      DAILY CAST TOTAL
                    </td>
                    {doodMatrix.dailyCastTotals.map((count, idx) => (
                      <td key={doodMatrix.columns[idx].key} className="p-2 text-center border-r border-[#26282e] text-sky-300">
                        {count}
                      </td>
                    ))}
                    <td className="p-2.5 text-center text-amber-400">
                      {doodMatrix.dailyCastTotals.reduce((acc, n) => acc + n, 0)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* Interactive Scene / Shoot Day Inspection Drawer */}
          {inspectedColumn && (
            <div className="mt-4 bg-[#131417] border border-sky-500/30 rounded-xl p-4 space-y-3 animate-fadeIn">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-mono text-sky-400 uppercase tracking-wider">
                    {doodGrouping === 'shoot-days' ? 'Shoot Day Breakdown' : 'Scene Call Sheet Inspection'}
                    {inspectedCharacter ? ` · Focus: ${inspectedCharacter}` : ''}
                  </div>
                  <h4 className="text-sm font-bold text-white mt-0.5">
                    {inspectedColumn.label} — {inspectedColumn.location}
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setInspectedColumnKey(null);
                    setInspectedCharacter(null);
                  }}
                  className="p-1 rounded hover:bg-[#1e2129] text-gray-400 hover:text-white"
                  aria-label="Close scene inspection"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3">
                {inspectedColumn.scenes.map((scene) => {
                  const colIdx = doodMatrix.columns.findIndex((c) => c.key === inspectedColumn.key);
                  const castInColumn = Array.from(scene.characters).sort();
                  return (
                    <div key={scene.id} className="p-3 rounded-lg bg-[#181a1f] border border-[#26282e] space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-amber-400">
                          SCENE #{scene.id}: {scene.text}
                        </span>
                        <span className="text-[11px] font-mono text-gray-400">
                          {castInColumn.length} working cast
                        </span>
                      </div>
                      {castInColumn.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {castInColumn.map((charName) => {
                            const row = doodMatrix.rows.find((r) => r.character === charName);
                            const status = row && colIdx >= 0 ? row.statuses[colIdx] : 'W';
                            const isFocused = inspectedCharacter === charName;
                            return (
                              <span
                                key={charName}
                                className={`text-[11px] font-mono px-2 py-0.5 rounded border ${
                                  isFocused
                                    ? 'bg-sky-500/20 border-sky-400/50 text-sky-200 font-bold'
                                    : 'bg-[#131417] border-[#26282e] text-gray-300'
                                }`}
                              >
                                {charName} ({status})
                              </span>
                            );
                          })}
                        </div>
                      )}
                      {scene.previewLines && scene.previewLines.length > 0 && (
                        <div className="text-xs text-gray-400 font-mono space-y-1 border-t border-[#26282e] pt-2">
                          {scene.previewLines.map((line, i) => (
                            <div key={i} className="truncate">
                              {line}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Pacing & Ratio Statistics (Section 5.3) */}
      {activeReportTab === 'pacing' && (
        <div className="bg-[#181a1f] rounded-xl border border-[#26282e] p-6 animate-fadeIn space-y-6">
          <h3 className="text-base font-semibold text-white flex items-center gap-2">
            <PieChart className="w-4 h-4 text-emerald-400" />
            Pacing & Action/Dialogue Ratio Analysis
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 bg-[#131417] rounded-xl border border-[#26282e] space-y-3">
              <div className="text-xs font-mono text-gray-400 uppercase tracking-wider">
                Dialogue vs. Action Balance
              </div>
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-amber-400 font-bold">Dialogue: {dialogueRatio}% ({dialogueWords} words)</span>
                <span className="text-sky-400 font-bold">Action: {actionRatio}% ({actionWords} words)</span>
              </div>
              <div className="w-full bg-[#242730] h-3 rounded-full overflow-hidden flex">
                <div className="bg-amber-500 h-full" style={{ width: `${dialogueRatio}%` }} />
                <div className="bg-sky-500 h-full" style={{ width: `${actionRatio}%` }} />
              </div>
              <p className="text-[11px] text-gray-500 leading-relaxed font-sans">
                Industry standard features typically land between 45%–60% dialogue. Your script currently trends toward {dialogueRatio > 60 ? 'dialogue-heavy drama' : dialogueRatio < 40 ? 'visual action-driven pacing' : 'balanced dramatic pacing'}.
              </p>
            </div>

            <div className="p-4 bg-[#131417] rounded-xl border border-[#26282e] space-y-3">
              <div className="text-xs font-mono text-gray-400 uppercase tracking-wider">
                Average Scene Length
              </div>
              <div className="text-2xl font-bold font-mono text-white">
                {sceneHeadings.length > 0 ? (totalWords / sceneHeadings.length / 220).toFixed(1) : 0} pages
              </div>
              <p className="text-[11px] text-gray-500 leading-relaxed font-sans">
                Average scene duration is approximately {sceneHeadings.length > 0 ? (totalWords / sceneHeadings.length / 220 * 60).toFixed(0) : 0} seconds. Rapid scene transitions sustain higher audience engagement.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
