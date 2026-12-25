import {
  CharacterProfile,
  CharacterRelationship,
  LocationEntry,
  LocationSettingType,
  ScratchpadNote,
  StructureBeat,
  StructureTemplateType,
  WritersRoomData,
  WritersRoomDataSchema,
  createDefaultWritersRoomData,
  generateStructureTemplate,
} from '@openscript/screenplay-schema';
export { generateStructureTemplate };
import { computeProductionReportData } from '../components/ProductionReports';

export interface LoglineGuidance {
  words: number;
  status: 'empty' | 'short' | 'ideal' | 'long';
  hint: string;
}

/**
 * Computes word count and studio logline length guidance (ideal: 25-45 words).
 */
export function countLoglineWords(logline: string): LoglineGuidance {
  const words = logline.trim().split(/\s+/).filter(Boolean).length;
  if (words === 0) {
    return { words: 0, status: 'empty', hint: 'Aim for 25–45 words: protagonist, inciting incident, goal, and stakes.' };
  }
  if (words < 25) {
    return { words, status: 'short', hint: `${words} words — tight, consider adding stakes or the central antagonist force.` };
  }
  if (words <= 45) {
    return { words, status: 'ideal', hint: `${words} words — crisp studio pitch length (25–45 words).` };
  }
  return { words, status: 'long', hint: `${words} words — trimming toward 25–45 words improves executive readability.` };
}

/**
 * Safely hydrates partial/legacy Writer's Room payloads using schema defaults.
 */
export function normalizeWritersRoomData(raw: unknown): WritersRoomData {
  const fallback = createDefaultWritersRoomData();
  if (!raw || typeof raw !== 'object') return fallback;
  const parsed = WritersRoomDataSchema.safeParse(raw);
  return parsed.success ? parsed.data : fallback;
}

export interface ScriptCastMetrics {
  name: string;
  sceneIds: number[];
  lineCount: number;
  wordCount: number;
}

/**
 * Extracts live speaking cast metrics from screenplay HTML using the shared sanitizer.
 */
export function getCastMetricsFromHtml(contentHtml: string): Record<string, ScriptCastMetrics> {
  const report = computeProductionReportData(contentHtml || '');
  const map: Record<string, ScriptCastMetrics> = {};
  for (const [name, stats] of report.sortedCharacters) {
    const key = name.trim().toUpperCase();
    map[key] = {
      name: key,
      sceneIds: Array.from(stats.scenes).sort((a, b) => a - b),
      lineCount: stats.lines,
      wordCount: stats.words,
    };
  }
  return map;
}

const PORTRAIT_COLORS = ['#f59e0b', '#38bdf8', '#a855f7', '#10b981', '#f43f5e', '#ec4899'];

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Non-destructively merges speaking characters from the screenplay into existing Character Bible entries.
 */
export function syncCastFromHtml(
  contentHtml: string,
  existingCharacters: CharacterProfile[]
): { characters: CharacterProfile[]; addedCount: number } {
  const metrics = getCastMetricsFromHtml(contentHtml);
  const existingNames = new Set(existingCharacters.map((c) => c.name.trim().toUpperCase()));
  const next = [...existingCharacters];
  let addedCount = 0;

  for (const [key] of Object.entries(metrics)) {
    if (existingNames.has(key)) continue;
    const colorIndex = next.length % PORTRAIT_COLORS.length;
    next.push({
      id: makeId('char'),
      name: key,
      roleType: next.length === 0 ? 'protagonist' : 'supporting',
      age: '',
      occupation: '',
      want: '',
      need: '',
      flaw: '',
      backstory: '',
      voiceNotes: '',
      relationships: [],
      portraitColor: PORTRAIT_COLORS[colorIndex],
    });
    existingNames.add(key);
    addedCount++;
  }

  return { characters: next, addedCount };
}

export interface ScriptLocationMetrics {
  name: string;
  settingType: LocationSettingType;
  sceneIds: number[];
  recurringScenesCount: number;
}

/**
 * Extracts normalized unique screenplay locations and scene counts from script HTML.
 */
export function getLocationMetricsFromHtml(contentHtml: string): Record<string, ScriptLocationMetrics> {
  const report = computeProductionReportData(contentHtml || '');
  const map: Record<string, ScriptLocationMetrics> = {};
  for (const [locationName, scenes] of report.sortedLocations) {
    const clean = locationName.trim().toUpperCase();
    if (!clean) continue;
    const settings = new Set(scenes.map((s) => s.setting));
    let settingType: LocationSettingType = 'INT';
    if (settings.has('INT/EXT') || (settings.has('INT') && settings.has('EXT'))) {
      settingType = 'INT/EXT';
    } else if (settings.has('EXT')) {
      settingType = 'EXT';
    }
    map[clean] = {
      name: clean,
      settingType,
      sceneIds: scenes.map((s) => s.id).sort((a, b) => a - b),
      recurringScenesCount: scenes.length,
    };
  }
  return map;
}

/**
 * Non-destructively promotes unique screenplay slugline locations into Location Bible entries.
 */
export function syncLocationsFromHtml(
  contentHtml: string,
  existingLocations: LocationEntry[]
): { locations: LocationEntry[]; addedCount: number } {
  const metrics = getLocationMetricsFromHtml(contentHtml);
  const existingByName = new Map(existingLocations.map((l) => [l.name.trim().toUpperCase(), l]));
  const updated: LocationEntry[] = existingLocations.map((loc) => {
    const found = metrics[loc.name.trim().toUpperCase()];
    return found ? { ...loc, recurringScenesCount: found.recurringScenesCount } : loc;
  });

  let addedCount = 0;
  for (const [cleanName, info] of Object.entries(metrics)) {
    if (existingByName.has(cleanName)) continue;
    updated.push({
      id: makeId('loc'),
      name: cleanName,
      settingType: info.settingType,
      visualLook: '',
      lightingAndAtmosphere: '',
      keyProps: '',
      recurringScenesCount: info.recurringScenesCount,
    });
    addedCount++;
  }

  return { locations: updated, addedCount };
}

export function sortScratchpadNotes(notes: ScratchpadNote[]): ScratchpadNote[] {
  return [...notes].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

/**
 * Formats relationships cleanly for Markdown/Bible export.
 */
function formatRelationshipLabel(
  rel: CharacterRelationship,
  charMap: Map<string, CharacterProfile>
): string {
  const target = charMap.get(rel.targetCharacterId);
  const targetName = target ? target.name : rel.targetCharacterId;
  return `${targetName}: ${rel.dynamic || 'Connected'}`;
}

/**
 * Serializes the project's Writer's Room Story Bible into clean Plain Text (.txt) (Issues #79, #80, #82).
 */
export function serializeWritersRoomText(
  projectTitle: string,
  data: WritersRoomData,
  options: { includeScratchpad?: boolean } = {}
): string {
  const lines: string[] = [];
  const safeTitle = (projectTitle.trim() || 'Untitled Screenplay').toUpperCase();
  const titleHeader = `${safeTitle} — STORY BIBLE`;
  lines.push(titleHeader);
  lines.push('='.repeat(titleHeader.length));
  lines.push('');

  // 1. Pitch & Logline
  const { pitch } = data;
  lines.push('1. PITCH & LOGLINE');
  lines.push('------------------');
  if (pitch.genreTags.length > 0) lines.push(`Genres: ${pitch.genreTags.join(', ')}`);
  if (pitch.tone) lines.push(`Tone: ${pitch.tone}`);
  if (pitch.compTitles) lines.push(`Comp Titles: ${pitch.compTitles}`);
  if (pitch.theme) lines.push(`Theme: ${pitch.theme}`);
  if (pitch.dramaticQuestion) lines.push(`Dramatic Question: ${pitch.dramaticQuestion}`);
  lines.push('');
  lines.push('LOGLINE:');
  lines.push(pitch.logline || 'No logline written yet.');
  lines.push('');
  lines.push('SHORT SYNOPSIS:');
  lines.push(pitch.shortSynopsis || 'No synopsis written yet.');
  lines.push('');

  // 2. Character Bible
  lines.push('2. CHARACTER BIBLE');
  lines.push('------------------');
  if (data.characters.length === 0) {
    lines.push('No character profiles added yet.');
  } else {
    const charMap = new Map(data.characters.map((c) => [c.id, c]));
    for (const c of data.characters) {
      const meta = [c.roleType.toUpperCase(), c.age, c.occupation].filter(Boolean).join(' · ');
      lines.push(`${c.name} (${meta})`);
      if (c.want) lines.push(`  Want (External): ${c.want}`);
      if (c.need) lines.push(`  Need (Internal): ${c.need}`);
      if (c.flaw) lines.push(`  Flaw: ${c.flaw}`);
      if (c.voiceNotes) lines.push(`  Voice Notes: ${c.voiceNotes}`);
      if (c.backstory) lines.push(`  Backstory: ${c.backstory}`);
      if (c.relationships.length > 0) {
        lines.push(`  Relationships: ${c.relationships.map((r) => formatRelationshipLabel(r, charMap)).join('; ')}`);
      }
      lines.push('');
    }
  }
  lines.push('');

  // 3. Locations & World Rules
  lines.push('3. LOCATIONS & WORLD-BUILDING');
  lines.push('-----------------------------');
  if (data.locations.length > 0) {
    lines.push('RECURRING LOCATIONS:');
    for (const loc of data.locations) {
      lines.push(`  ${loc.settingType}. ${loc.name}`);
      if (loc.visualLook) lines.push(`    Visual Look: ${loc.visualLook}`);
      if (loc.lightingAndAtmosphere) lines.push(`    Lighting & Atmosphere: ${loc.lightingAndAtmosphere}`);
      if (loc.keyProps) lines.push(`    Key Props: ${loc.keyProps}`);
      lines.push('');
    }
  }
  if (data.worldRules.length > 0) {
    lines.push('WORLD & SERIES RULES:');
    for (const rule of data.worldRules) {
      lines.push(`  [${rule.category.toUpperCase()}] ${rule.title || 'Rule'}: ${rule.description}`);
    }
    lines.push('');
  }
  if (data.locations.length === 0 && data.worldRules.length === 0) {
    lines.push('No locations or world rules recorded yet.');
    lines.push('');
  }

  // 4. Treatment & Story Structure
  lines.push('4. TREATMENT & STORY STRUCTURE');
  lines.push('------------------------------');
  if (data.treatment.templateType !== 'blank') {
    lines.push(`Framework: ${data.treatment.templateType}`);
    lines.push('');
  }
  if (data.treatment.treatmentProse) {
    lines.push('TREATMENT:');
    lines.push(data.treatment.treatmentProse);
    lines.push('');
  }
  if (data.treatment.beats.length > 0) {
    lines.push('STRUCTURAL BEATS:');
    for (const beat of data.treatment.beats) {
      lines.push(`  [${beat.actLabel}] ${beat.title}: ${beat.description}`);
    }
    lines.push('');
  }

  if (options.includeScratchpad && data.scratchpad.length > 0) {
    lines.push('5. WRITER SCRATCHPAD');
    lines.push('--------------------');
    for (const note of sortScratchpadNotes(data.scratchpad)) {
      lines.push(`  [${note.category}] ${note.title || 'Untitled Note'}: ${note.body}`);
    }
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}
