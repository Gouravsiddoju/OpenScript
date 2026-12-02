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
} from '@openscript/screenplay-schema';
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

/**
 * Generates clean, editable structure beats for classic screenplay frameworks (Issue #82).
 */
export function generateStructureTemplate(templateType: StructureTemplateType): StructureBeat[] {
  const mk = (actLabel: string, title: string, description: string): StructureBeat => ({
    id: makeId('beat'),
    actLabel,
    title,
    description,
  });

  if (templateType === 'three-act') {
    return [
      mk('Act I', 'Opening Image & Setup', 'Establish the protagonist’s ordinary world, status quo, and central flaw.'),
      mk('Act I', 'Inciting Incident', 'The catalyst event that disrupts equilibrium and poses the dramatic question.'),
      mk('Act I', 'Plot Point 1 (Break into Two)', 'Protagonist commits to the central goal; no turning back.'),
      mk('Act II-A', 'Rising Action & B-Story', 'New allies, rules, or subplot relationships test the protagonist.'),
      mk('Act II', 'Midpoint', 'A major reversal, revelation, or false victory raises the personal stakes.'),
      mk('Act II-B', 'All Is Lost / Dark Night', 'The lowest point where the protagonist’s flaw catches up with them.'),
      mk('Act III', 'Climax', 'Final confrontation where the protagonist proves internal growth or falls.'),
      mk('Act III', 'Resolution', 'New equilibrium showing how the world and characters have changed.'),
    ];
  }

  if (templateType === 'save-the-cat') {
    return [
      mk('Act I', '1. Opening Image', 'Visual snapshot of the story world before change.'),
      mk('Act I', '2. Theme Stated', 'A line or moment hinting at the story’s central truth.'),
      mk('Act I', '3. Set-Up', 'Protagonist’s flaws, daily life, and what needs fixing.'),
      mk('Act I', '4. Catalyst', 'Life-changing disruption sets the plot in motion.'),
      mk('Act I', '5. Debate', 'Protagonist hesitates before crossing the threshold.'),
      mk('Act I', '6. Break into Two', 'Active choice enters the upside-down Act II world.'),
      mk('Act II-A', '7. B Story', 'Secondary storyline carrying the heart and theme.'),
      mk('Act II-A', '8. Fun and Games', 'Promise of the premise — core set-pieces and exploration.'),
      mk('Act II', '9. Midpoint', 'Stakes escalate via false victory or false defeat.'),
      mk('Act II-B', '10. Bad Guys Close In', 'External pressure and internal dissent tighten the vise.'),
      mk('Act II-B', '11. All Is Lost', 'Apparent defeat; whiff of death to the old self.'),
      mk('Act II-B', '12. Dark Night of the Soul', 'Grief and reflection before realizing the true answer.'),
      mk('Act III', '13. Break into Three', 'A-story and B-story merge into a final plan.'),
      mk('Act III', '14. Finale', 'Execute the plan, defeat the threat, transform the world.'),
      mk('Act III', '15. Final Image', 'Mirror opposite of the Opening Image proving transformation.'),
    ];
  }

  if (templateType === 'tv-episodic') {
    return [
      mk('Teaser', 'Cold Open / Teaser', 'High-hook opening before titles framing the episode’s immediate problem.'),
      mk('Act I', 'Act I — Inciting Disruption', 'Introduce episode stakes and A/B/C runner threads.'),
      mk('Act II', 'Act II — First Complication', 'Initial plan fails or uncovers deeper opposition.'),
      mk('Act III', 'Act III — Escalation & Turn', 'Mid-episode twist shifts alliances or raises deadline pressure.'),
      mk('Act IV', 'Act IV — Crisis Act-Out', 'Protagonist cornered at an emotional or physical cliffhanger.'),
      mk('Act V', 'Act V — Climax & Fallout', 'Resolve episode crisis while advancing series-long character arcs.'),
      mk('Tag', 'Tag / Stinger', 'Final character beat or setup for next episode.'),
    ];
  }

  return [mk('Act I', 'Key Story Beat', 'Outline what shifts dynamically in this section.')];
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
 * Serializes the project's Writer's Room Story Bible into clean Markdown (Issues #79, #80, #82).
 */
export function serializeWritersRoomMarkdown(
  projectTitle: string,
  data: WritersRoomData,
  options: { includeScratchpad?: boolean } = {}
): string {
  const lines: string[] = [];
  const safeTitle = projectTitle.trim() || 'Untitled Screenplay';
  lines.push(`# ${safeTitle} — Story Bible`);
  lines.push('');

  // 1. Pitch & Logline
  const { pitch } = data;
  lines.push('## 1. Pitch & Logline');
  if (pitch.genreTags.length > 0) lines.push(`- **Genres:** ${pitch.genreTags.join(', ')}`);
  if (pitch.tone) lines.push(`- **Tone:** ${pitch.tone}`);
  if (pitch.compTitles) lines.push(`- **Comp Titles:** ${pitch.compTitles}`);
  if (pitch.theme) lines.push(`- **Theme:** ${pitch.theme}`);
  if (pitch.dramaticQuestion) lines.push(`- **Dramatic Question:** ${pitch.dramaticQuestion}`);
  lines.push('');
  lines.push('### Logline');
  lines.push(pitch.logline || '_No logline written yet._');
  lines.push('');
  lines.push('### Short Synopsis');
  lines.push(pitch.shortSynopsis || '_No synopsis written yet._');
  lines.push('');

  // 2. Character Bible
  lines.push('## 2. Character Bible');
  if (data.characters.length === 0) {
    lines.push('_No character profiles added yet._');
  } else {
    const charMap = new Map(data.characters.map((c) => [c.id, c]));
    for (const c of data.characters) {
      const meta = [c.roleType.toUpperCase(), c.age, c.occupation].filter(Boolean).join(' · ');
      lines.push(`### ${c.name} (${meta})`);
      if (c.want) lines.push(`- **Want (External):** ${c.want}`);
      if (c.need) lines.push(`- **Need (Internal):** ${c.need}`);
      if (c.flaw) lines.push(`- **Flaw:** ${c.flaw}`);
      if (c.voiceNotes) lines.push(`- **Voice Notes:** ${c.voiceNotes}`);
      if (c.backstory) lines.push(`- **Backstory:** ${c.backstory}`);
      if (c.relationships.length > 0) {
        lines.push(`- **Relationships:** ${c.relationships.map((r) => formatRelationshipLabel(r, charMap)).join('; ')}`);
      }
      lines.push('');
    }
  }
  lines.push('');

  // 3. Locations & World Rules
  lines.push('## 3. Locations & World-Building');
  if (data.locations.length > 0) {
    lines.push('### Recurring Locations');
    for (const loc of data.locations) {
      lines.push(`#### ${loc.settingType}. ${loc.name}`);
      if (loc.visualLook) lines.push(`- **Visual Look:** ${loc.visualLook}`);
      if (loc.lightingAndAtmosphere) lines.push(`- **Lighting & Atmosphere:** ${loc.lightingAndAtmosphere}`);
      if (loc.keyProps) lines.push(`- **Key Props:** ${loc.keyProps}`);
      lines.push('');
    }
  }
  if (data.worldRules.length > 0) {
    lines.push('### World & Series Rules');
    for (const rule of data.worldRules) {
      lines.push(`- **[${rule.category.toUpperCase()}] ${rule.title || 'Rule'}:** ${rule.description}`);
    }
    lines.push('');
  }
  if (data.locations.length === 0 && data.worldRules.length === 0) {
    lines.push('_No locations or world rules recorded yet._');
    lines.push('');
  }

  // 4. Treatment & Story Structure
  lines.push('## 4. Treatment & Story Structure');
  lines.push(`- **Framework:** ${data.treatment.templateType}`);
  lines.push('');
  if (data.treatment.treatmentProse) {
    lines.push('### Treatment');
    lines.push(data.treatment.treatmentProse);
    lines.push('');
  }
  if (data.treatment.beats.length > 0) {
    lines.push('### Structural Beats');
    for (const beat of data.treatment.beats) {
      lines.push(`- **[${beat.actLabel}] ${beat.title}:** ${beat.description}`);
    }
    lines.push('');
  }

  if (options.includeScratchpad && data.scratchpad.length > 0) {
    lines.push('## 5. Writer Scratchpad');
    for (const note of sortScratchpadNotes(data.scratchpad)) {
      lines.push(`- **[${note.category}] ${note.title || 'Untitled Note'}:** ${note.body}`);
    }
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}
