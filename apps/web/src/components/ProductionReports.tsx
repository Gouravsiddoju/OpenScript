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
    <div className="w-full max-w-6xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6 font-sans animate-fadeIn">
      {/* Header Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-light-outline-variant dark:border-dark-outline-variant pb-4">
        <div>
          <h2 className="text-headline-lg font-semibold text-light-on-surface dark:text-dark-on-surface flex items-center gap-2.5">
            <BarChart3 className="w-5 h-5 text-light-primary dark:text-dark-primary" />
            <span>Production Reports</span>
          </h2>
          <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono mt-1">
            {sceneHeadings.length} scenes · {sortedCharacters.length} speaking cast · {sortedLocations.length} sets · ~{Math.max(1, Math.ceil(totalWords / 220))} pages est.
          </p>
        </div>
      </div>

      {/* Overview Stat Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container p-4 rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow">
          <div className="flex items-center gap-2 text-light-on-surface-variant dark:text-dark-on-surface-variant text-xs mb-1.5">
            <Film className="w-4 h-4 text-light-primary dark:text-dark-primary" />
            <span>Total Scenes</span>
          </div>
          <div className="text-2xl font-bold text-light-on-surface dark:text-dark-on-surface tabular-nums">
            {sceneHeadings.length}
          </div>
        </div>

        <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container p-4 rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow">
          <div className="flex items-center gap-2 text-light-on-surface-variant dark:text-dark-on-surface-variant text-xs mb-1.5">
            <Users className="w-4 h-4 text-collab-1" />
            <span>Speaking Cast</span>
          </div>
          <div className="text-2xl font-bold text-light-on-surface dark:text-dark-on-surface tabular-nums">
            {sortedCharacters.length}
          </div>
        </div>

        <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container p-4 rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow">
          <div className="flex items-center gap-2 text-light-on-surface-variant dark:text-dark-on-surface-variant text-xs mb-1.5">
            <BarChart3 className="w-4 h-4 text-success" />
            <span>Dialogue Words</span>
          </div>
          <div className="text-2xl font-bold text-light-on-surface dark:text-dark-on-surface tabular-nums">
            {dialogueWords}
          </div>
        </div>

        <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container p-4 rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow">
          <div className="flex items-center gap-2 text-light-on-surface-variant dark:text-dark-on-surface-variant text-xs mb-1.5">
            <Clock className="w-4 h-4 text-light-secondary dark:text-dark-secondary" />
            <span>Est. Screen Time</span>
          </div>
          <div className="text-2xl font-bold text-light-on-surface dark:text-dark-on-surface tabular-nums">
            ~{Math.max(1, Math.ceil(totalWords / 220))} mins
          </div>
        </div>
      </div>

      {/* Stitch Underline Report Tab Selector */}
      <div className="flex items-center gap-1 sm:gap-3 border-b border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium overflow-x-auto scrollbar-none">
        {[
          { id: 'cast', label: 'Cast Breakdown', icon: Users },
          { id: 'locations', label: 'Locations & Sets', icon: MapPin },
          { id: 'dood', label: 'Day-Out-of-Days (DOOD)', icon: Calendar },
          { id: 'pacing', label: 'Pacing & Ratios', icon: PieChart },
        ].map(({ id, label, icon: Icon }) => {
          const isActive = activeReportTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveReportTab(id as any)}
              className={`flex items-center gap-2 px-3 py-2.5 transition-colors whitespace-nowrap shrink-0 border-b-2 -mb-[1px] cursor-pointer ${
                isActive
                  ? 'border-light-primary dark:border-dark-primary text-light-primary dark:text-dark-primary font-semibold'
                  : 'border-transparent text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Cast Breakdown Table */}
      {activeReportTab === 'cast' && (
        <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow p-6 animate-fadeIn">
          <h3 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface mb-4 flex items-center gap-2">
            <Users className="w-4 h-4 text-light-primary dark:text-dark-primary" />
            <span>Cast Speaking Breakdown Report</span>
          </h3>

          {sortedCharacters.length === 0 ? (
            <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant text-sm">No speaking characters found in the screenplay yet.</p>
          ) : (
            <div className="space-y-4">
              {sortedCharacters.map(([name, stats]) => {
                const percentage = dialogueWords > 0 ? Math.round((stats.words / dialogueWords) * 100) : 0;
                return (
                  <div key={name} className="space-y-1.5">
                    <div className="flex justify-between text-xs font-mono">
                      <span className="font-bold text-light-on-surface dark:text-dark-on-surface">{name}</span>
                      <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {stats.scenes.size} scenes · {stats.lines} lines · {stats.words} words ({percentage}%)
                      </span>
                    </div>
                    <div className="w-full bg-light-surface-container-low dark:bg-dark-surface-container-high h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-light-primary dark:bg-dark-primary h-full rounded-full transition-all duration-500"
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
        <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow p-6 animate-fadeIn">
          <h3 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface mb-4 flex items-center gap-2">
            <MapPin className="w-4 h-4 text-success" />
            <span>Location &amp; Sets Breakdown ({sortedLocations.length} unique sets)</span>
          </h3>

          {sortedLocations.length === 0 ? (
            <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant text-sm">No locations found in the screenplay yet.</p>
          ) : (
            <div className="space-y-3">
              {sortedLocations.map(([locName, scenes]) => (
                <div key={locName} className="p-3.5 bg-light-surface-container-low dark:bg-dark-surface-container-low rounded-xl border border-light-outline-variant dark:border-dark-outline-variant">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-bold text-light-on-surface dark:text-dark-on-surface uppercase">{locName}</span>
                    <span className="text-xs font-mono text-light-primary dark:text-dark-primary font-semibold bg-light-primary-container dark:bg-dark-primary-container px-2.5 py-0.5 rounded-full">
                      {scenes.length} {scenes.length === 1 ? 'Scene' : 'Scenes'}
                    </span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {scenes.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => onNavigateToScene?.(s.id)}
                        title={s.text}
                        aria-label={`Navigate to Scene ${s.id}: ${s.text}`}
                        className={`text-[10px] font-mono px-2 py-0.5 rounded-md border cursor-pointer transition-all hover:scale-105 active:scale-95 ${
                          s.setting === 'INT'
                            ? 'bg-collab-1/10 text-collab-1 border-collab-1/25 hover:bg-collab-1/20'
                            : s.setting === 'EXT'
                            ? 'bg-success/10 text-success border-success/25 hover:bg-success/20'
                            : 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-secondary dark:text-dark-secondary border-light-outline-variant dark:border-dark-outline-variant'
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
        <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow p-6 animate-fadeIn space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface mb-1 flex items-center gap-2">
                <Calendar className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                <span>Day-Out-of-Days (DOOD) Cast Schedule Matrix</span>
              </h3>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono">
                Standard DOOD schedule: Work (W), Start-Work (SW), Finish-Work (FW), Start/Finish (SWF), Hold (H). Click any header or cell to inspect.
              </p>
            </div>

            {sortedCharacters.length > 0 && sceneHeadings.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-lg p-0.5 text-xs font-mono">
                  <button
                    type="button"
                    onClick={() => {
                      setDoodGrouping('scenes');
                      setInspectedColumnKey(null);
                      setInspectedCharacter(null);
                    }}
                    className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                      doodGrouping === 'scenes'
                        ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold'
                        : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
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
                    className={`px-2.5 py-1 rounded-md transition-colors flex items-center gap-1 cursor-pointer ${
                      doodGrouping === 'shoot-days'
                        ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold'
                        : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                    }`}
                  >
                    <Layers className="w-3 h-3" />
                    Shoot Days
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleDownloadDoodCsv}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-light-surface-container-low dark:bg-dark-surface-container-high hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg text-xs font-mono font-medium text-light-primary dark:text-dark-primary transition-colors cursor-pointer"
                  title="Export DOOD Matrix to CSV"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
              </div>
            )}
          </div>

          {doodMatrix.rows.length === 0 || doodMatrix.columns.length === 0 ? (
            <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant text-sm">Add scenes and speaking characters to view the DOOD matrix.</p>
          ) : (
            <div className="overflow-x-auto border border-light-outline-variant dark:border-dark-outline-variant rounded-xl">
              <table className="w-full text-left text-xs font-mono border-collapse">
                <thead>
                  <tr className="bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface-variant dark:text-dark-on-surface-variant border-b border-light-outline-variant dark:border-dark-outline-variant">
                    <th className="p-2.5 sticky left-0 bg-light-surface-container-low dark:bg-dark-surface-container-low z-10 border-r border-light-outline-variant dark:border-dark-outline-variant min-w-[140px]">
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
                          className={`p-2 text-center border-r border-light-outline-variant dark:border-dark-outline-variant min-w-[44px] cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-primary'
                              : 'hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high hover:text-light-on-surface dark:hover:text-dark-on-surface'
                          }`}
                        >
                          <div>{col.label}</div>
                          {doodGrouping === 'shoot-days' && (
                            <div className="text-[9px] font-normal opacity-75 truncate max-w-[84px]">
                              {col.location}
                            </div>
                          )}
                        </th>
                      );
                    })}
                    <th className="p-2.5 text-center font-bold text-light-primary dark:text-dark-primary min-w-[70px]">
                      TOTAL
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {doodMatrix.rows.map((row) => (
                    <tr key={row.character} className="border-b border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-low/50 dark:hover:bg-dark-surface-container-low/50">
                      <td className="p-2.5 font-bold text-light-on-surface dark:text-dark-on-surface sticky left-0 bg-light-surface-container-lowest dark:bg-dark-surface-container z-10 border-r border-light-outline-variant dark:border-dark-outline-variant truncate">
                        {row.character}
                      </td>
                      {doodMatrix.columns.map((col, colIdx) => {
                        const label = row.statuses[colIdx];
                        let badgeClass = 'text-light-on-surface-variant/40 dark:text-dark-on-surface-variant/40';
                        if (label === 'SWF') {
                          badgeClass = 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-secondary dark:text-dark-secondary font-bold';
                        } else if (label === 'SW') {
                          badgeClass = 'bg-success/15 text-success font-bold';
                        } else if (label === 'FW') {
                          badgeClass = 'bg-revision-pink/15 text-revision-pink font-bold';
                        } else if (label === 'W') {
                          badgeClass = 'bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-primary font-bold';
                        } else if (label === 'H') {
                          badgeClass = 'text-light-on-surface-variant dark:text-dark-on-surface-variant bg-light-surface-container-low dark:bg-dark-surface-container-low';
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
                            className={`p-1.5 text-center border-r border-light-outline-variant dark:border-dark-outline-variant cursor-pointer transition-colors ${
                              isCellSelected
                                ? 'bg-light-primary-container/70 dark:bg-dark-primary-container/70 ring-1 ring-inset ring-light-primary dark:ring-dark-primary'
                                : 'hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-low'
                            }`}
                          >
                            <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] ${badgeClass}`}>
                              {label}
                            </span>
                          </td>
                        );
                      })}
                      <td className="p-2.5 text-center font-bold text-light-primary dark:text-dark-primary">
                        {row.workingCount} {doodGrouping === 'shoot-days' ? 'd' : 'sc'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-light-surface-container-low dark:bg-dark-surface-container-low border-t-2 border-light-outline-variant dark:border-dark-outline-variant font-bold text-light-on-surface dark:text-dark-on-surface">
                    <td className="p-2.5 sticky left-0 bg-light-surface-container-low dark:bg-dark-surface-container-low z-10 border-r border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary">
                      DAILY CAST TOTAL
                    </td>
                    {doodMatrix.dailyCastTotals.map((count, idx) => (
                      <td key={doodMatrix.columns[idx].key} className="p-2 text-center border-r border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface">
                        {count}
                      </td>
                    ))}
                    <td className="p-2.5 text-center text-light-primary dark:text-dark-primary">
                      {doodMatrix.dailyCastTotals.reduce((acc, n) => acc + n, 0)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* Interactive Scene / Shoot Day Inspection Drawer */}
          {inspectedColumn && (
            <div className="mt-4 bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-primary/35 dark:border-dark-primary/35 rounded-xl p-4 space-y-3 animate-fadeIn">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-mono text-light-primary dark:text-dark-primary uppercase tracking-wider font-semibold">
                    {doodGrouping === 'shoot-days' ? 'Shoot Day Breakdown' : 'Scene Call Sheet Inspection'}
                    {inspectedCharacter ? ` · Focus: ${inspectedCharacter}` : ''}
                  </div>
                  <h4 className="text-sm font-bold text-light-on-surface dark:text-dark-on-surface mt-0.5">
                    {inspectedColumn.label} — {inspectedColumn.location}
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setInspectedColumnKey(null);
                    setInspectedCharacter(null);
                  }}
                  className="p-1 rounded hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface cursor-pointer"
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
                    <div key={scene.id} className="p-3 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-light-primary dark:text-dark-primary">
                          SCENE #{scene.id}: {scene.text}
                        </span>
                        <span className="text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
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
                                    ? 'bg-light-primary-container dark:bg-dark-primary-container border-light-primary dark:border-dark-primary text-light-primary dark:text-dark-primary font-bold'
                                    : 'bg-light-surface-container-low dark:bg-dark-surface-container-low border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface'
                                }`}
                              >
                                {charName} ({status})
                              </span>
                            );
                          })}
                        </div>
                      )}
                      {scene.previewLines && scene.previewLines.length > 0 && (
                        <div className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono space-y-1 border-t border-light-outline-variant dark:border-dark-outline-variant pt-2">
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
        <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow p-6 animate-fadeIn space-y-6">
          <h3 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface flex items-center gap-2">
            <PieChart className="w-4 h-4 text-success" />
            <span>Pacing &amp; Action/Dialogue Ratio Analysis</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 bg-light-surface-container-low dark:bg-dark-surface-container-low rounded-xl border border-light-outline-variant dark:border-dark-outline-variant space-y-3">
              <div className="text-xs font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase tracking-wider">
                Dialogue vs. Action Balance
              </div>
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-light-primary dark:text-dark-primary font-bold">Dialogue: {dialogueRatio}% ({dialogueWords} words)</span>
                <span className="text-collab-1 font-bold">Action: {actionRatio}% ({actionWords} words)</span>
              </div>
              <div className="w-full bg-light-surface-container-high dark:bg-dark-surface-container-high h-3 rounded-full overflow-hidden flex">
                <div className="bg-light-primary dark:bg-dark-primary h-full transition-all duration-500" style={{ width: `${dialogueRatio}%` }} />
                <div className="bg-collab-1 h-full transition-all duration-500" style={{ width: `${actionRatio}%` }} />
              </div>
              <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed font-sans">
                Industry standard features typically land between 45%–60% dialogue. Your script currently trends toward {dialogueRatio > 60 ? 'dialogue-heavy drama' : dialogueRatio < 40 ? 'visual action-driven pacing' : 'balanced dramatic pacing'}.
              </p>
            </div>

            <div className="p-4 bg-light-surface-container-low dark:bg-dark-surface-container-low rounded-xl border border-light-outline-variant dark:border-dark-outline-variant space-y-3">
              <div className="text-xs font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase tracking-wider">
                Average Scene Length
              </div>
              <div className="text-2xl font-bold font-mono text-light-on-surface dark:text-dark-on-surface tabular-nums">
                {sceneHeadings.length > 0 ? (totalWords / sceneHeadings.length / 220).toFixed(1) : 0} pages
              </div>
              <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed font-sans">
                Average scene duration is approximately {sceneHeadings.length > 0 ? (totalWords / sceneHeadings.length / 220 * 60).toFixed(0) : 0} seconds. Rapid scene transitions sustain higher audience engagement.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
