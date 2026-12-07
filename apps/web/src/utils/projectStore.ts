import {
  RevisionColor,
  StructureBeat,
  StructureTemplateType,
  createDefaultWritersRoomData,
} from '@openscript/screenplay-schema';

export type ScreenplayProjectTemplate = 'blank' | 'feature' | 'tv_drama' | 'sitcom' | 'short';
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
  createdAt: string;
  updatedAt: string;
  isLocked?: boolean;
  contact?: string;
  sceneTakes?: any[];
  notes?: any[];
  metadata?: Record<string, any>;
}

const STORAGE_PROJECTS_KEY = 'openscript_studio_projects';
const STORAGE_ACTIVE_PROJECT_ID_KEY = 'openscript_active_project_id';
const STORAGE_DELETED_PROJECTS_KEY = 'openscript_deleted_project_ids';
const STORAGE_WORKSPACE_USER_ID_KEY = 'openscript_workspace_user_id';

export interface AuthenticatedServerProject {
  id: string;
  name?: string | null;
  description?: string | null;
  createdAt?: string;
  updatedAt?: string;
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

export function createDefaultStartingProject(authorName: string = 'Screenwriter'): ScreenplayProject {
  const scriptHtml = `
    <div class="script-scene-heading">EXT. CITY STREET - DAY</div>
    <div class="script-action">A quiet morning. Sunlight filters through the skyscrapers as the city begins to move.</div>
    <div class="script-character">WRITER</div>
    <div class="script-dialogue">Every story begins with a blank page.</div>
  `;

  const fountainText = `Title: UNTITLED SCREENPLAY
Author: ${authorName}
Draft date: First Draft

EXT. CITY STREET - DAY

A quiet morning. Sunlight filters through the skyscrapers as the city begins to move.

WRITER
Every story begins with a blank page.`;

  return {
    id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : 'project-default-001',
    title: 'UNTITLED SCREENPLAY',
    author: authorName,
    credit: 'written by',
    draftLabel: 'First Draft',
    draftColor: 'white',
    scriptHtml,
    fountainText,
    sceneCount: 1,
    wordCount: 22,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    isLocked: false,
    sceneTakes: [],
    notes: [],
  };
}

export function listProjects(): ScreenplayProject[] {
  try {
    const raw = localStorage.getItem(STORAGE_PROJECTS_KEY);
    if (!raw) {
      const initial = [createDefaultStartingProject()];
      localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(initial));
      return initial;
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
    const initial = [createDefaultStartingProject()];
    localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(initial));
    return initial;
  } catch {
    return [createDefaultStartingProject()];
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
  return projects[0]?.id || "project-default-001";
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
  const reconciled = serverProjects
    .filter((project) => project.id && project.id !== '00000000-0000-0000-0000-000000000000')
    .map((project) => {
      const cached = cachedById.get(project.id);
      return {
        id: project.id,
        title: project.name || cached?.title || 'Screenplay Project',
        author: project.description || cached?.author || 'Collaborative Screenplay',
        credit: cached?.credit || 'written by',
        draftLabel: cached?.draftLabel || 'First Draft',
        draftColor: cached?.draftColor || 'white',
        scriptHtml: cached?.scriptHtml || '',
        fountainText: cached?.fountainText || '',
        sceneCount: cached?.sceneCount || 1,
        wordCount: cached?.wordCount || 0,
        createdAt: project.createdAt || cached?.createdAt || new Date().toISOString(),
        updatedAt: project.updatedAt || cached?.updatedAt || new Date().toISOString(),
        ...(cached?.metadata ? { metadata: cached.metadata } : {}),
      };
    });

  if (belongsToSameUser) {
    reconciled.push(...cachedProjects.filter((project) => !serverIds.has(project.id)));
  }

  localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(reconciled));
  localStorage.setItem(STORAGE_WORKSPACE_USER_ID_KEY, userId);
  clearActiveWorkspaceSelection();
  return reconciled;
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
    const htmlBlocks: string[] = [];
    const fountainBlocks: string[] = [];

    beats.forEach((beat, idx) => {
      const sceneNum = idx + 1;
      const cleanBeatTitle = beat.title
        .replace(/^\d+\.\s*/, '')
        .toUpperCase()
        .replace(/[^A-Z0-9 '\-&/]+/g, '')
        .trim() || `BEAT ${sceneNum}`;
      const slugline = `INT. ${cleanBeatTitle} - DAY`;
      const actionLine = `[${beat.actLabel}] ${beat.title}: ${beat.description}`;

      htmlBlocks.push(`<div class="script-scene-heading">${escapeHtmlText(slugline)}</div>`);
      htmlBlocks.push(`<div class="script-action">${escapeHtmlText(actionLine)}</div>`);
      fountainBlocks.push(`${slugline}\n\n${actionLine}`);

      const folder = seenActs.get((beat.actLabel || 'Act I').trim());
      if (folder) {
        sceneFolderMap[sceneNum] = folder.id;
      }

      slugCounts[slugline] = (slugCounts[slugline] || 0) + 1;
      beatSummaries[`${slugline}#${slugCounts[slugline]}`] = beat.description;
    });

    return {
      scriptHtml: htmlBlocks.join('\n'),
      fountainText: fountainBlocks.join('\n\n'),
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
    scriptHtml = `
      <div class="script-scene-heading">EXT. LOS ANGELES SKYLINE - DAWN</div>
      <div class="script-action">Smog hangs over the sleeping metropolis like amber silk. Sirens whisper from five miles away.</div>
      <div class="script-scene-heading">INT. CLUTTERED WORKSHOP - CONTINUOUS</div>
      <div class="script-action">Vintage lens glass and micro-circuitry cover the workbench. MAYA CHEN (32), laser-focused, adjusts an antique optical scanner with a jeweler's screwdriver.</div>
      <div class="script-character">MAYA</div>
      <div class="script-parenthetical">(whispering)</div>
      <div class="script-dialogue">Almost there. Hold steady...</div>
      <div class="script-action">The front door bell chimes violently. A sealed black courier pouch slides through the brass mail slot.</div>
      <div class="script-scene-heading">INT. WORKSHOP HALLWAY - SECONDS LATER</div>
      <div class="script-action">Maya kneels, examines the package. Wax seal: an ouroboros clutching a key. Her hands freeze.</div>
      <div class="script-transition">CUT TO:</div>
      <div class="script-scene-heading">EXT. DOWNTOWN METRO PLATFORM - NIGHT</div>
      <div class="script-action">Rain washes over the concrete. Maya clutching her leather bag, waiting for the midnight express. She isn't alone.</div>
    `;
    fountainText = `EXT. LOS ANGELES SKYLINE - DAWN\n\nSmog hangs over the sleeping metropolis like amber silk. Sirens whisper from five miles away.\n\nINT. CLUTTERED WORKSHOP - CONTINUOUS\n\nVintage lens glass and micro-circuitry cover the workbench. MAYA CHEN (32), laser-focused, adjusts an antique optical scanner with a jeweler's screwdriver.\n\nMAYA\n(whispering)\nAlmost there. Hold steady...\n\nThe front door bell chimes violently. A sealed black courier pouch slides through the brass mail slot.\n\nINT. WORKSHOP HALLWAY - SECONDS LATER\n\nMaya kneels, examines the package. Wax seal: an ouroboros clutching a key. Her hands freeze.\n\nCUT TO:\n\nEXT. DOWNTOWN METRO PLATFORM - NIGHT\n\nRain washes over the concrete. Maya clutching her leather bag, waiting for the midnight express. She isn't alone.`;
  } else if (template === 'tv_drama') {
    draftLabel = 'Pilot Episode - Network Draft';
    scriptHtml = `
      <div class="script-scene-heading">EXT. ROOFTOP HELIPAD - NIGHT (TEASER)</div>
      <div class="script-action">Wind thrashes rain against industrial spotlight towers. A corporate helicopter touches down with engines roaring.</div>
      <div class="script-character">DETECTIVE REYES</div>
      <div class="script-parenthetical">(shouting over blades)</div>
      <div class="script-dialogue">Nobody leaves this roof until forensics confirms the vault breach!</div>
      <div class="script-action">A suited figure steps out, rain running off a titanium briefcase.</div>
      <div class="script-character">STRANGER</div>
      <div class="script-dialogue">It wasn't a breach, Detective. It was a trade.</div>
      <div class="script-transition">SMASH CUT TO:</div>
      <div class="script-scene-heading">INT. PRECINCT BULLPEN - NEXT MORNING (ACT I)</div>
      <div class="script-action">Fluorescent lights hum. Phones ring across twenty desks. Reyes pins a crime scene photo onto the glass murder board.</div>
    `;
    fountainText = `EXT. ROOFTOP HELIPAD - NIGHT (TEASER)\n\nWind thrashes rain against industrial spotlight towers. A corporate helicopter touches down with engines roaring.\n\nDETECTIVE REYES\n(shouting over blades)\nNobody leaves this roof until forensics confirms the vault breach!\n\nA suited figure steps out, rain running off a titanium briefcase.\n\nSTRANGER\nIt wasn't a breach, Detective. It was a trade.\n\nSMASH CUT TO:\n\nINT. PRECINCT BULLPEN - NEXT MORNING (ACT I)\n\nFluorescent lights hum. Phones ring across twenty desks. Reyes pins a crime scene photo onto the glass murder board.`;
  } else if (template === 'sitcom') {
    draftLabel = 'Showrunner Production Draft';
    scriptHtml = `
      <div class="script-scene-heading">INT. COZY APARTMENT KITCHEN - MORNING (COLD OPEN)</div>
      <div class="script-action">Smoke BILLOWS from the toaster. SAM (28) stands frozen with an oven mitt on one hand and a fire extinguisher in the other.</div>
      <div class="script-character">SAM</div>
      <div class="script-dialogue">Remain calm. The bagels are merely... caramelizing.</div>
      <div class="script-action">RILEY (29) enters in professional attire, sees the inferno, and calmly sips coffee.</div>
      <div class="script-character">RILEY</div>
      <div class="script-dialogue">Our landlord called. He smelled ambition and burnt sesame seeds.</div>
      <div class="script-transition">MAIN TITLES.</div>
      <div class="script-scene-heading">INT. DOWNTOWN DESIGN AGENCY - DAY (ACT I)</div>
      <div class="script-action">A sleek glass office. Riley rehearses her pitch to an empty conference table.</div>
    `;
    fountainText = `INT. COZY APARTMENT KITCHEN - MORNING (COLD OPEN)\n\nSmoke BILLOWS from the toaster. SAM (28) stands frozen with an oven mitt on one hand and a fire extinguisher in the other.\n\nSAM\nRemain calm. The bagels are merely... caramelizing.\n\nRILEY (29) enters in professional attire, sees the inferno, and calmly sips coffee.\n\nRILEY\nOur landlord called. He smelled ambition and burnt sesame seeds.\n\nMAIN TITLES.\n\nINT. DOWNTOWN DESIGN AGENCY - DAY (ACT I)\n\nA sleek glass office. Riley rehearses her pitch to an empty conference table.`;
  } else if (template === 'short') {
    draftLabel = 'Festival Submission Draft';
    scriptHtml = `
      <div class="script-scene-heading">EXT. LONELY HIGHWAY - TWILIGHT</div>
      <div class="script-action">Headlights cut a solitary cone of light through gathering fog. An antique station wagon hums down empty asphalt.</div>
      <div class="script-character">STRANGER</div>
      <div class="script-parenthetical">(into shortwave radio)</div>
      <div class="script-dialogue">Package is en route. Ensure the lighthouse dock is cleared.</div>
      <div class="script-scene-heading">INT. ROADSIDE DINER - NIGHT</div>
      <div class="script-action">Neon sign BUZZES outside: 'LAST CHANCE COFFEE'. The stranger takes a stool. The elderly waitress slides a handwritten napkin forward.</div>
    `;
    fountainText = `EXT. LONELY HIGHWAY - TWILIGHT\n\nHeadlights cut a solitary cone of light through gathering fog. An antique station wagon hums down empty asphalt.\n\nSTRANGER\n(into shortwave radio)\nPackage is en route. Ensure the lighthouse dock is cleared.\n\nINT. ROADSIDE DINER - NIGHT\n\nNeon sign BUZZES outside: 'LAST CHANCE COFFEE'. The stranger takes a stool. The elderly waitress slides a handwritten napkin forward.`;
  } else {
    // Blank Screenplay
    draftLabel = 'First Draft';
    scriptHtml = `
      <div class="script-scene-heading">INT. COFFEE SHOP - DAY</div>
      <div class="script-action">Rain drums steadily against tall glass windows. A hot cup of espresso cools on the counter.</div>
      <div class="script-character">WRITER</div>
      <div class="script-dialogue">Every great screenplay begins with a single line.</div>
    `;
    fountainText = `INT. COFFEE SHOP - DAY\n\nRain drums steadily against tall glass windows. A hot cup of espresso cools on the counter.\n\nWRITER\nEvery great screenplay begins with a single line.`;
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
  setActiveProjectId(id);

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
  const original = getProject(id) || listProjects()[0] || createDefaultStartingProject();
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
