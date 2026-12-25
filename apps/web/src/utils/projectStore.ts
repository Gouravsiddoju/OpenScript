import {
  RevisionColor,
  StructureBeat,
  StructureTemplateType,
  createDefaultWritersRoomData,
  normalizeRevisionColor,
} from '@openscript/screenplay-schema';

export type ScreenplayProjectTemplate = 'blank' | 'feature' | 'tv_drama' | 'sitcom' | 'short';
export interface ProjectCardCollaborator {
  id: string;
  displayName: string;
}
export interface ScreenplayProject {
  id: string;
  title: string;
  author: string;
  credit: string;
  draftLabel: string;
  draftColor: RevisionColor;
  scriptHtml: string;
  fountainText: string;
  sceneCount: number;
  wordCount: number;
  pageCount?: number;
  cardCollaborators?: ProjectCardCollaborator[];
  createdAt: string;
  updatedAt: string;
  isLocked?: boolean;
  contact?: string;
  sceneTakes?: any[];
  notes?: any[];
  metadata?: Record<string, any>;
  syncedToServer?: boolean;
}

const STORAGE_PROJECTS_KEY = 'openscript_studio_projects';
const STORAGE_ACTIVE_PROJECT_ID_KEY = 'openscript_active_project_id';
const STORAGE_DELETED_PROJECTS_KEY = 'openscript_deleted_project_ids';
const STORAGE_WORKSPACE_USER_ID_KEY = 'openscript_workspace_user_id';

export interface AuthenticatedServerProject {
  id: string;
  name?: string | null;
  description?: string | null;
  author?: string | null;
  ownerDisplayName?: string | null;
  createdAt?: string;
  updatedAt?: string;
  sceneCount?: number;
  wordCount?: number;
  pageCount?: number;
  cardCollaborators?: ProjectCardCollaborator[];
  draftLabel?: string | null;
  draftColor?: string | null;
}

export function isPlaceholderTitle(title?: string | null): boolean {
  const normalized = (title || '').trim().toLowerCase();
  return (
    !normalized ||
    normalized === 'untitled screenplay' ||
    normalized === 'untitled' ||
    normalized === 'screenplay project'
  );
}

export function resolveCanonicalTitle(
  primary?: string | null,
  fallback?: string | null,
  defaultTitle: string = 'Untitled Screenplay'
): string {
  const p = (primary || '').trim();
  if (!isPlaceholderTitle(p)) return p;
  const f = (fallback || '').trim();
  if (!isPlaceholderTitle(f)) return f;
  return p || f || defaultTitle;
}

export function normalizeAuthorName(raw?: string | null): string {
  let s = (raw || '').trim();
  if (!s) return '';
  let prev = '';
  while (s !== prev) {
    prev = s;
    s = s.replace(/^(screenplay\s+by|written\s+by|by)\s+/i, '').trim();
  }
  s = s.replace(/\s*\((feature|tv|short|blank|pilot)\)\s*$/i, '').trim();
  if (
    /^(imported screenplay|synchronized screenplay project|collaborative screenplay|default studio project|screenplay project|unknown author|scrivener import|screenplay import|author name)/i.test(
      s
    )
  ) {
    return '';
  }
  return s;
}

export function getDeletedProjectIds(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_DELETED_PROJECTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function isProjectDeleted(id: string): boolean {
  if (!id) return false;
  return getDeletedProjectIds().includes(id);
}

export function addDeletedProjectId(id: string): void {
  if (!id) return;
  try {
    const ids = getDeletedProjectIds();
    if (!ids.includes(id)) {
      ids.push(id);
      localStorage.setItem(STORAGE_DELETED_PROJECTS_KEY, JSON.stringify(ids));
    }
  } catch {}
}

export const LEGACY_UNTITLED_PLACEHOLDER_LINE = 'Every story begins with a blank page.';

export const DEFAULT_STARTER_TITLE = 'HIS GIRL FRIDAY';
export const DEFAULT_STARTER_AUTHOR = 'Charles Lederer';

export const DEFAULT_STARTER_SCRIPT_HTML = `
  <div class="script-scene-heading">INT. MORNING POST ANTEROOM - DAY</div>
  <div class="script-action">Two telephone operators sit at the switchboard, busy plugging in and out, answering calls.</div>
  <div class="script-character">1ST OPERATOR</div>
  <div class="script-dialogue">This is the Morning Post... The City Room? Just a moment, I'll connect you.</div>
  <div class="script-character">2ND OPERATOR</div>
  <div class="script-dialogue">Morning Post... Sports Department? Just a moment--</div>
  <div class="script-action">CAMERA PULLS BACK to disclose the anteroom, elevators, and a waist-high iron grill separating the switchboard from the bustling city room beyond. An office boy sits working a crossword puzzle under the big wall clock reading nearly one o'clock.</div>
  <div class="script-scene-heading">INT. MORNING POST CITY ROOM - CONTINUOUS</div>
  <div class="script-action">HILDY JOHNSON strides past the brass gate toward the inner office of managing editor WALTER BURNS, four months after leaving the paper and divorcing him in Reno.</div>
  <div class="script-character">WALTER</div>
  <div class="script-dialogue">How long is it?</div>
  <div class="script-character">HILDY</div>
  <div class="script-dialogue">How long is what?</div>
  <div class="script-character">WALTER</div>
  <div class="script-dialogue">You know what. How long is it since we've seen each other?</div>
  <div class="script-character">HILDY</div>
  <div class="script-dialogue">Well, let's see. I spent six weeks in Reno, then Bermuda. About four months.</div>
  <div class="script-character">WALTER</div>
  <div class="script-dialogue">Seems like yesterday.</div>
  <div class="script-character">HILDY</div>
  <div class="script-parenthetical">(realizing)</div>
  <div class="script-dialogue">Maybe it was yesterday, Hildy. Been seeing me in your dreams?</div>
  <div class="script-character">WALTER</div>
  <div class="script-dialogue">Mama doesn't dream about you.</div>
  <div class="script-transition">CUT TO:</div>
  <div class="script-scene-heading">INT. WALTER BURNS' PRIVATE OFFICE - LATER</div>
  <div class="script-action">Walter leans across his cluttered desk while phones clamor down the hall, already scheming to pull his star reporter back onto one last front-page story.</div>
  <div class="script-character">HILDY</div>
  <div class="script-dialogue">I didn't come up here to fight, Walter. I came to tell you I'm getting married and leaving the newspaper business for good.</div>
`.trim();

export const DEFAULT_STARTER_FOUNTAIN = `Title: HIS GIRL FRIDAY
Credit: screenplay by
Author: Charles Lederer (from The Front Page by Ben Hecht & Charles MacArthur)
Draft date: Shooting Script (1940)

INT. MORNING POST ANTEROOM - DAY

Two telephone operators sit at the switchboard, busy plugging in and out, answering calls.

1ST OPERATOR
This is the Morning Post... The City Room? Just a moment, I'll connect you.

2ND OPERATOR
Morning Post... Sports Department? Just a moment--

CAMERA PULLS BACK to disclose the anteroom, elevators, and a waist-high iron grill separating the switchboard from the bustling city room beyond. An office boy sits working a crossword puzzle under the big wall clock reading nearly one o'clock.

INT. MORNING POST CITY ROOM - CONTINUOUS

HILDY JOHNSON strides past the brass gate toward the inner office of managing editor WALTER BURNS, four months after leaving the paper and divorcing him in Reno.

WALTER
How long is it?

HILDY
How long is what?

WALTER
You know what. How long is it since we've seen each other?

HILDY
Well, let's see. I spent six weeks in Reno, then Bermuda. About four months.

WALTER
Seems like yesterday.

HILDY
(realizing)
Maybe it was yesterday, Hildy. Been seeing me in your dreams?

WALTER
Mama doesn't dream about you.

> CUT TO:

INT. WALTER BURNS' PRIVATE OFFICE - LATER

Walter leans across his cluttered desk while phones clamor down the hall, already scheming to pull his star reporter back onto one last front-page story.

HILDY
I didn't come up here to fight, Walter. I came to tell you I'm getting married and leaving the newspaper business for good.`;

interface ClassicScriptSeed {
  title: string;
  author: string;
  credit: string;
  draftLabel: string;
  logline: string;
  genreTags: string[];
  scriptHtml: string;
  fountainText: string;
}

const CLASSIC_STARTER_SCRIPTS: ClassicScriptSeed[] = [
  {
    title: DEFAULT_STARTER_TITLE,
    author: DEFAULT_STARTER_AUTHOR,
    credit: 'screenplay by',
    draftLabel: 'Shooting Script (1940)',
    logline: 'When his star reporter and ex-wife plans to remarry and leave journalism behind, a cunning newspaper editor schemes to hook her back with one last front-page execution story.',
    genreTags: ['Comedy', 'Newsroom', 'Classic'],
    scriptHtml: DEFAULT_STARTER_SCRIPT_HTML,
    fountainText: DEFAULT_STARTER_FOUNTAIN,
  },
  {
    title: 'NIGHT OF THE LIVING DEAD',
    author: 'George A. Romero & John A. Russo',
    credit: 'written by',
    draftLabel: '1968 Release Script',
    logline: 'On an isolated drive to tend their father’s rural grave outside Pittsburgh, two siblings are ambushed as the recently dead begin to rise.',
    genreTags: ['Horror', 'Survival', 'Classic'],
    scriptHtml: `
      <div class="script-scene-heading">EXT. RURAL CEMETERY - LATE AFTERNOON</div>
      <div class="script-action">A quiet hillside cemetery miles from Pittsburgh. Shadows lengthen across weathered headstones as JOHNNY and his sister BARBARA walk up the gravel path with a floral wreath.</div>
      <div class="script-character">JOHNNY</div>
      <div class="script-dialogue">They're coming to get you, Barbara.</div>
      <div class="script-character">BARBARA</div>
      <div class="script-dialogue">Stop it. You shouldn't make fun like that.</div>
      <div class="script-character">JOHNNY</div>
      <div class="script-parenthetical">(walking toward the grave)</div>
      <div class="script-dialogue">You're still scared of graveyards, aren't you? That's why we're here.</div>
      <div class="script-character">BARBARA</div>
      <div class="script-dialogue">Johnny, it's dark. We're miles from anywhere... please, let's go back to the car.</div>
      <div class="script-character">JOHNNY</div>
      <div class="script-dialogue">You know, I figure we're either gonna have to move mother out here, or move the grave into Pittsburgh.</div>
      <div class="script-action">Johnny stops mid-sentence, spotting a pale, stiff-limbed figure staggering silently between the tombstones toward them.</div>
      <div class="script-character">JOHNNY</div>
      <div class="script-dialogue">All right, all right... look, here comes a man now.</div>
      <div class="script-transition">CUT TO:</div>
      <div class="script-scene-heading">EXT. FARMHOUSE PORCH - DUSK</div>
      <div class="script-action">Headlights cut across an abandoned clapboard farmhouse at the end of a dirt lane. Barbara stumbles breathless toward the porch steps.</div>
    `.trim(),
    fountainText: `Title: NIGHT OF THE LIVING DEAD
Credit: written by
Author: George A. Romero & John A. Russo
Draft date: 1968 Release Script

EXT. RURAL CEMETERY - LATE AFTERNOON

A quiet hillside cemetery miles from Pittsburgh. Shadows lengthen across weathered headstones as JOHNNY and his sister BARBARA walk up the gravel path with a floral wreath.

JOHNNY
They're coming to get you, Barbara.

BARBARA
Stop it. You shouldn't make fun like that.

JOHNNY
(walking toward the grave)
You're still scared of graveyards, aren't you? That's why we're here.

BARBARA
Johnny, it's dark. We're miles from anywhere... please, let's go back to the car.

JOHNNY
You know, I figure we're either gonna have to move mother out here, or move the grave into Pittsburgh.

Johnny stops mid-sentence, spotting a pale, stiff-limbed figure staggering silently between the tombstones toward them.

JOHNNY
All right, all right... look, here comes a man now.

> CUT TO:

EXT. FARMHOUSE PORCH - DUSK

Headlights cut across an abandoned clapboard farmhouse at the end of a dirt lane. Barbara stumbles breathless toward the porch steps.`,
  },
  {
    title: 'CHARADE',
    author: 'Peter Stone & Marc Behm',
    credit: 'written by',
    draftLabel: '1963 Production Draft',
    logline: 'Returning to Paris after an alpine holiday to find her husband murdered and a fortune missing, a widow must untangle which charming stranger is actually on her side.',
    genreTags: ['Mystery', 'Thriller', 'Romance'],
    scriptHtml: `
      <div class="script-scene-heading">EXT. MEGEVE SUN DECK - DAY</div>
      <div class="script-action">A handsome and elegant hotel perched on the mountainside overlooking the French resort town. On a wide open sun deck beneath gaily colored parasols, REGINA LAMPERT relaxes in alpine sunlight until a small boy points a water pistol at her face.</div>
      <div class="script-character">REGINA</div>
      <div class="script-parenthetical">(startled, then amused)</div>
      <div class="script-dialogue">If you pull that trigger, I'm afraid we'll both have a very short vacation.</div>
      <div class="script-transition">CUT TO:</div>
      <div class="script-scene-heading">INT. ALPINE HOTEL DINING TERRACE - LATER</div>
      <div class="script-action">Chilled glasses and crisp white linen overlook snow-capped peaks. PETER JOSHUA steps calmly toward Regina's table with an easy smile.</div>
      <div class="script-character">PETER JOSHUA</div>
      <div class="script-dialogue">We haven't been introduced yet, but we appear to have the entire dining room watching us.</div>
      <div class="script-character">REGINA</div>
      <div class="script-dialogue">Only until my plane leaves for Paris. After that, I'm somebody else's mystery.</div>
    `.trim(),
    fountainText: `Title: CHARADE
Credit: written by
Author: Peter Stone & Marc Behm
Draft date: 1963 Production Draft

EXT. MEGEVE SUN DECK - DAY

A handsome and elegant hotel perched on the mountainside overlooking the French resort town. On a wide open sun deck beneath gaily colored parasols, REGINA LAMPERT relaxes in alpine sunlight until a small boy points a water pistol at her face.

REGINA
(startled, then amused)
If you pull that trigger, I'm afraid we'll both have a very short vacation.

> CUT TO:

INT. ALPINE HOTEL DINING TERRACE - LATER

Chilled glasses and crisp white linen overlook snow-capped peaks. PETER JOSHUA steps calmly toward Regina's table with an easy smile.

PETER JOSHUA
We haven't been introduced yet, but we appear to have the entire dining room watching us.

REGINA
Only until my plane leaves for Paris. After that, I'm somebody else's mystery.`,
  },
];

export function isLegacyUntitledPlaceholder(title?: string, contentText?: string): boolean {
  const normalizedTitle = (title || '').trim().toUpperCase();
  return (
    (normalizedTitle === 'UNTITLED SCREENPLAY' || normalizedTitle === '') &&
    Boolean(contentText && contentText.includes(LEGACY_UNTITLED_PLACEHOLDER_LINE))
  );
}

function buildStarterProjectFromSeed(seed: ClassicScriptSeed, id?: string, authorOverride?: string): ScreenplayProject {
  const sceneCount = Math.max(1, (seed.scriptHtml.match(/class="script-scene-heading"/g) || []).length);
  const wordCount = seed.fountainText.trim().split(/\s+/).filter(Boolean).length;
  const writersRoom = createDefaultWritersRoomData('three-act');
  writersRoom.pitch.logline = seed.logline;
  writersRoom.pitch.genreTags = seed.genreTags;

  return {
    id: id || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : 'project-default-001'),
    title: seed.title,
    author: authorOverride && authorOverride !== 'Screenwriter' ? authorOverride : seed.author,
    credit: seed.credit,
    draftLabel: seed.draftLabel,
    draftColor: 'white',
    scriptHtml: seed.scriptHtml,
    fountainText: seed.fountainText,
    sceneCount,
    wordCount,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    isLocked: false,
    sceneTakes: [],
    notes: [],
    metadata: {
      isImported: false,
      writersRoom,
    },
  };
}

export function createStarterLibraryProjects(): ScreenplayProject[] {
  return CLASSIC_STARTER_SCRIPTS.map((seed) => buildStarterProjectFromSeed(seed));
}

export function createDefaultStartingProject(authorName: string = DEFAULT_STARTER_AUTHOR): ScreenplayProject {
  return buildStarterProjectFromSeed(CLASSIC_STARTER_SCRIPTS[0], undefined, authorName);
}

export function listProjects(): ScreenplayProject[] {
  try {
    const raw = localStorage.getItem(STORAGE_PROJECTS_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const deletedIds = getDeletedProjectIds();
      // Purge tombstoned projects and invalid system placeholder IDs
      const clean = parsed.filter(
        (p) =>
          p.id !== '00000000-0000-0000-0000-000000000000' &&
          p.author !== 'Default Studio Project' &&
          !deletedIds.includes(p.id)
      );

      localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(clean));
      return clean;
    }
    return [];
  } catch {
    return [];
  }
}

export function getProject(id: string): ScreenplayProject | null {
  const projects = listProjects();
  return projects.find((p) => p.id === id) || null;
}

export function saveProject(project: ScreenplayProject): void {
  if (!project.id || project.id === '00000000-0000-0000-0000-000000000000' || project.author === 'Default Studio Project' || isProjectDeleted(project.id)) {
    return;
  }
  const projects = listProjects();
  const index = projects.findIndex((p) => p.id === project.id);
  const updated = {
    ...project,
    updatedAt: new Date().toISOString(),
  };

  if (index >= 0) {
    projects[index] = updated;
  } else {
    projects.unshift(updated);
  }

  localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(projects));
}

export function getActiveProjectId(): string {
  const active = localStorage.getItem(STORAGE_ACTIVE_PROJECT_ID_KEY);
  if (active && !isProjectDeleted(active)) return active;
  const projects = listProjects();
  return projects[0]?.id || '';
}

export function setActiveProjectId(id: string): void {
  localStorage.setItem(STORAGE_ACTIVE_PROJECT_ID_KEY, id);
}

export function clearActiveWorkspaceSelection(): void {
  localStorage.removeItem(STORAGE_ACTIVE_PROJECT_ID_KEY);
  localStorage.removeItem('openscript_doc_id');
}

export function reconcileAuthenticatedProjects(
  userId: string,
  serverProjects: AuthenticatedServerProject[]
): ScreenplayProject[] {
  const cachedProjectsRaw = localStorage.getItem(STORAGE_PROJECTS_KEY);
  let cachedProjects: ScreenplayProject[] = [];
  if (cachedProjectsRaw) {
    try {
      const parsed = JSON.parse(cachedProjectsRaw);
      if (Array.isArray(parsed)) cachedProjects = parsed;
    } catch (error) {
      console.warn('Ignoring unreadable cached projects during login reconciliation:', error);
    }
  }

  const belongsToSameUser = localStorage.getItem(STORAGE_WORKSPACE_USER_ID_KEY) === userId;
  const serverIds = new Set(serverProjects.map((project) => project.id));
  if (!belongsToSameUser && cachedProjects.length > 0) {
    const archiveId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(`openscript_unclaimed_projects_${archiveId}`, JSON.stringify(cachedProjects));
  }

  const cachedById = new Map(cachedProjects.map((project) => [project.id, project]));
  const reconciled: ScreenplayProject[] = serverProjects
    .filter((project) => project.id && project.id !== '00000000-0000-0000-0000-000000000000')
    .map((project) => {
      const cached = cachedById.get(project.id);
      const resolvedTitle = resolveCanonicalTitle(project.name, cached?.title, 'Screenplay Project');
      const resolvedAuthor =
        normalizeAuthorName(project.author) ||
        normalizeAuthorName(project.description) ||
        (project.ownerDisplayName || '').trim() ||
        normalizeAuthorName(cached?.author) ||
        'Screenwriter';
      return {
        id: project.id,
        title: resolvedTitle,
        author: resolvedAuthor,
        credit: cached?.credit || 'written by',
        draftLabel: project.draftLabel || cached?.draftLabel || 'First Draft',
        draftColor: project.draftColor ? normalizeRevisionColor(project.draftColor) : (cached?.draftColor || 'white'),
        scriptHtml: cached?.scriptHtml || '',
        fountainText: cached?.fountainText || '',
        sceneCount: typeof project.sceneCount === 'number' ? project.sceneCount : (cached?.sceneCount ?? 0),
        wordCount: typeof project.wordCount === 'number' ? project.wordCount : (cached?.wordCount || 0),
        ...(typeof project.pageCount === 'number' ? { pageCount: project.pageCount } : {}),
        ...(Array.isArray(project.cardCollaborators) ? { cardCollaborators: project.cardCollaborators } : {}),
        createdAt: project.createdAt || cached?.createdAt || new Date().toISOString(),
        updatedAt: project.updatedAt || cached?.updatedAt || new Date().toISOString(),
        syncedToServer: true,
        ...(cached?.metadata ? { metadata: cached.metadata } : {}),
      };
    });

  if (belongsToSameUser) {
    const unsyncedOffline = cachedProjects.filter(
      (project) => !serverIds.has(project.id) && !project.syncedToServer
    );
    if (unsyncedOffline.length > 0) {
      localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(unsyncedOffline));
    } else {
      localStorage.removeItem(STORAGE_PROJECTS_KEY);
    }
    reconciled.push(...unsyncedOffline);
  } else {
    localStorage.removeItem(STORAGE_PROJECTS_KEY);
  }

  localStorage.setItem(STORAGE_WORKSPACE_USER_ID_KEY, userId);
  clearActiveWorkspaceSelection();
  return reconciled;
}

/**
 * Removes a project and its document-scoped draft keys from localStorage once it is
 * safely persisted in PostgreSQL, without adding a deletion tombstone.
 */
export function removeProjectFromLocalCache(id: string): void {
  if (!id) return;
  try {
    const raw = localStorage.getItem(STORAGE_PROJECTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const remaining = parsed.filter((p: any) => p?.id !== id);
        if (remaining.length > 0) {
          localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(remaining));
        } else {
          localStorage.removeItem(STORAGE_PROJECTS_KEY);
        }
      }
    }
  } catch {}
  for (const prefix of SESSION_DOC_KEY_PREFIXES) {
    if (prefix === 'openscript_rev_' || prefix === 'openscript_loaded_doc_') continue;
    try {
      localStorage.removeItem(`${prefix}${id}`);
    } catch {}
  }
}

const SESSION_DOC_KEY_PREFIXES = [
  'openscript_draft_html_',
  'openscript_draft_fountain_',
  'openscript_rev_',
  'openscript_loaded_doc_',
  'openscript_title_metadata_',
  'openscript_writers_room_',
  'openscript_scene_folders_',
  'openscript_scene_folder_map_',
  'openscript_beat_summaries_',
  'openscript_beat_graph_pos_',
  'openscript_beat_graph_edges_',
  'openscript_scene_takes_',
  'openscript_script_notes_',
  'openscript_collaborators_',
];

/**
 * Clears cached project lists and document-scoped drafts from browser storage so switching
 * or signing out of an account never leaks the previous user's projects into another session.
 */
export function clearSessionWorkspaceCache(): void {
  try {
    localStorage.removeItem(STORAGE_PROJECTS_KEY);
    localStorage.removeItem(STORAGE_ACTIVE_PROJECT_ID_KEY);
    localStorage.removeItem(STORAGE_DELETED_PROJECTS_KEY);
    localStorage.removeItem('openscript_doc_id');

    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && SESSION_DOC_KEY_PREFIXES.some((prefix) => key.startsWith(prefix))) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      localStorage.removeItem(key);
    }
  } catch {}
}

const ACT_FOLDER_PALETTE = ['#f59e0b', '#38bdf8', '#10b981', '#a855f7', '#ec4899', '#6366f1'];

function slugifyActFolderId(actLabel: string): string {
  const slug = actLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `folder-${slug || 'act'}`;
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function seedStructureArtifacts(
  beats: StructureBeat[],
  template: ScreenplayProjectTemplate,
  baseHtml: string,
  baseFountain: string
): {
  scriptHtml: string;
  fountainText: string;
  sceneFolders: Array<{ id: string; name: string; color: string }>;
  sceneFolderMap: Record<number, string>;
  beatSummaries: Record<string, string>;
} {
  if (!beats || beats.length === 0) {
    return {
      scriptHtml: baseHtml,
      fountainText: baseFountain,
      sceneFolders: [],
      sceneFolderMap: {},
      beatSummaries: {},
    };
  }

  const seenActs = new Map<string, { id: string; name: string; color: string }>();
  for (const beat of beats) {
    const actName = (beat.actLabel || 'Act I').trim();
    if (!seenActs.has(actName)) {
      seenActs.set(actName, {
        id: slugifyActFolderId(actName),
        name: actName,
        color: ACT_FOLDER_PALETTE[seenActs.size % ACT_FOLDER_PALETTE.length],
      });
    }
  }
  const sceneFolders = Array.from(seenActs.values());
  const sceneFolderMap: Record<number, string> = {};
  const beatSummaries: Record<string, string> = {};
  const slugCounts: Record<string, number> = {};

  if (template === 'blank') {
    return {
      scriptHtml: baseHtml,
      fountainText: baseFountain,
      sceneFolders,
      sceneFolderMap,
      beatSummaries,
    };
  }

  // Non-blank templates keep their sample scenes while distributing them across the structure's Act folders
  const headingMatches = baseFountain.match(/^(?:INT\.|EXT\.|INT\/EXT\.|I\/E\.)[^\r\n]*/gim) || [];
  headingMatches.forEach((rawHeading, idx) => {
    const sceneNum = idx + 1;
    const normalized = rawHeading.trim().toUpperCase();
    const folderIdx = Math.min(
      sceneFolders.length - 1,
      Math.floor((idx * sceneFolders.length) / Math.max(1, headingMatches.length))
    );
    if (sceneFolders[folderIdx]) {
      sceneFolderMap[sceneNum] = sceneFolders[folderIdx].id;
    }
    const matchingBeat = beats[Math.min(beats.length - 1, idx)];
    if (matchingBeat) {
      slugCounts[normalized] = (slugCounts[normalized] || 0) + 1;
      beatSummaries[`${normalized}#${slugCounts[normalized]}`] = `${matchingBeat.title}: ${matchingBeat.description}`;
    }
  });

  return {
    scriptHtml: baseHtml,
    fountainText: baseFountain,
    sceneFolders,
    sceneFolderMap,
    beatSummaries,
  };
}

export function createProject(
  title: string = 'Untitled Screenplay',
  author: string = 'Author Name',
  template: ScreenplayProjectTemplate = 'blank',
  storyStructure: StructureTemplateType = 'blank'
): ScreenplayProject {
  const id = crypto.randomUUID();
  let scriptHtml = '';
  let fountainText = '';
  let draftLabel = 'First Draft';

  if (template === 'feature') {
    draftLabel = 'First Draft - Feature Spec';
  } else if (template === 'tv_drama') {
    draftLabel = 'Pilot Episode - Network Draft';
  } else if (template === 'sitcom') {
    draftLabel = 'Showrunner Production Draft';
  } else if (template === 'short') {
    draftLabel = 'Festival Submission Draft';
  } else {
    draftLabel = 'First Draft';
  }

  const initialWritersRoom = createDefaultWritersRoomData(storyStructure);
  const seeded = seedStructureArtifacts(
    initialWritersRoom.treatment.beats,
    template,
    scriptHtml,
    fountainText
  );
  scriptHtml = seeded.scriptHtml;
  fountainText = seeded.fountainText;

  const scenes = (fountainText.match(/^(INT\.|EXT\.|INT\/EXT\.|I\/E\.)/gim) || []).length;

  const newProject: ScreenplayProject = {
    id,
    title: title.trim() || 'Untitled Screenplay',
    author: author.trim() || 'Author Name',
    credit: 'written by',
    draftLabel,
    draftColor: 'white',
    scriptHtml,
    fountainText,
    sceneCount: Math.max(1, scenes),
    wordCount: fountainText.split(/\s+/).filter(Boolean).length,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    isLocked: false,
    sceneTakes: [],
    notes: [],
    metadata: {
      isImported: false,
      writersRoom: initialWritersRoom,
      sceneFolders: seeded.sceneFolders,
      sceneFolderMap: seeded.sceneFolderMap,
      beatSummaries: seeded.beatSummaries,
    },
  };

  saveProject(newProject);

  // Immediately seed document-scoped storage for the new project so it never falls back to previous script cache
  try {
    localStorage.setItem('openscript_draft_html_' + id, scriptHtml);
    localStorage.setItem('openscript_draft_fountain_' + id, fountainText);
    localStorage.setItem('openscript_writers_room_' + id, JSON.stringify(initialWritersRoom));
    localStorage.setItem('openscript_scene_folders_' + id, JSON.stringify(seeded.sceneFolders));
    localStorage.setItem('openscript_scene_folder_map_' + id, JSON.stringify(seeded.sceneFolderMap));
    localStorage.setItem('openscript_beat_summaries_' + id, JSON.stringify(seeded.beatSummaries));
    localStorage.setItem('openscript_title_metadata_' + id, JSON.stringify({
      title: title.trim() || 'Untitled Screenplay',
      author: author.trim() || 'Author Name',
      credit: 'written by',
      draftLabel,
      draftColor: 'white',
      draftDate: new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
      showTitlePage: true,
      contact: '',
      basedOn: '',
      showWatermark: false,
      watermarkText: '',
    }));
  } catch {}

  return newProject;
}

export function duplicateProject(id: string): ScreenplayProject {
  const original = getProject(id) || listProjects()[0] || createProject('Untitled Screenplay', 'Author Name', 'blank', 'blank');
  const newId = crypto.randomUUID();
  const copy: ScreenplayProject = {
    ...original,
    id: newId,
    title: `${original.title} (Copy)`,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  saveProject(copy);

  // Clone document-scoped metadata and notes to the duplicate
  try {
    if (copy.scriptHtml) {
      localStorage.setItem('openscript_draft_html_' + newId, copy.scriptHtml);
    }
    if (copy.fountainText) {
      localStorage.setItem('openscript_draft_fountain_' + newId, copy.fountainText);
    }
  } catch {}

  const savedMeta = localStorage.getItem('openscript_title_metadata_' + id);
  if (savedMeta) {
    try {
      const parsedMeta = JSON.parse(savedMeta);
      parsedMeta.title = `${original.title} (Copy)`;
      localStorage.setItem('openscript_title_metadata_' + newId, JSON.stringify(parsedMeta));
    } catch {}
  }
  const savedNotes = localStorage.getItem('openscript_script_notes_' + id);
  if (savedNotes) localStorage.setItem('openscript_script_notes_' + newId, savedNotes);
  const savedTakes = localStorage.getItem('openscript_scene_takes_' + id);
  if (savedTakes) localStorage.setItem('openscript_scene_takes_' + newId, savedTakes);
  const savedFolders = localStorage.getItem('openscript_scene_folders_' + id);
  if (savedFolders) localStorage.setItem('openscript_scene_folders_' + newId, savedFolders);
  const savedFolderMap = localStorage.getItem('openscript_scene_folder_map_' + id);
  if (savedFolderMap) localStorage.setItem('openscript_scene_folder_map_' + newId, savedFolderMap);

  return copy;
}

export function deleteProject(id: string): ScreenplayProject[] {
  addDeletedProjectId(id);
  const projects = listProjects().filter((p) => p.id !== id);
  localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(projects));

  if (getActiveProjectId() === id) {
    if (projects.length > 0) {
      setActiveProjectId(projects[0].id);
    } else {
      localStorage.removeItem(STORAGE_ACTIVE_PROJECT_ID_KEY);
    }
  }
  if (localStorage.getItem('openscript_doc_id') === id) {
    if (projects.length > 0) {
      localStorage.setItem('openscript_doc_id', projects[0].id);
    } else {
      localStorage.removeItem('openscript_doc_id');
    }
  }

  // Clean up all document-scoped keys for the deleted project
  localStorage.removeItem('openscript_draft_html_' + id);
  localStorage.removeItem('openscript_draft_fountain_' + id);
  localStorage.removeItem('openscript_title_metadata_' + id);
  localStorage.removeItem('openscript_collaborators_' + id);
  localStorage.removeItem('openscript_script_notes_' + id);
  localStorage.removeItem('openscript_scene_takes_' + id);
  localStorage.removeItem('openscript_scene_folders_' + id);
  localStorage.removeItem('openscript_scene_folder_map_' + id);
  localStorage.removeItem('openscript_beat_summaries_' + id);
  localStorage.removeItem('openscript_beat_graph_pos_' + id);
  localStorage.removeItem('openscript_beat_graph_edges_' + id);
  localStorage.removeItem('openscript_rev_' + id);
  localStorage.removeItem('openscript_loaded_doc_' + id);
  localStorage.removeItem('openscript_scroll_' + id);
  localStorage.removeItem('openscript_cursor_' + id);

  return projects;
}
