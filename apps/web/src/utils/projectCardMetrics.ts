import {
  normalizeRevisionColor,
  PRODUCTION_REVISION_SEQUENCE,
  RevisionDraftInfo,
  ScreenplayBlock,
  countScreenplayPages,
} from '@openscript/screenplay-schema';
import { parseFountain } from '@openscript/fountain';
import { htmlToBlocks } from './exporter';
import { ScreenplayProject } from './projectStore';

export type ProjectFormatCategory = 'Feature' | 'TV' | 'Short';

export interface ProjectCardMetrics {
  pageCount: number;
  sceneCount: number;
  runtimeLabel: string;
  pageRuntimeLabel: string;
  draftInfo: RevisionDraftInfo;
  isLocked: boolean;
  openNotesCount: number;
  formatCategory: ProjectFormatCategory;
  logline: string;
}

/**
 * Infers a coarse screenplay format category from pitch genre tags, title, and draft label.
 */
export function inferProjectCategory(project: ScreenplayProject): ProjectFormatCategory {
  const tags = (project.metadata?.writersRoom?.pitch?.genreTags || []).join(' ').toLowerCase();
  const titleAndDraft = `${project.title} ${project.draftLabel}`.toLowerCase();
  const combined = `${tags} ${titleAndDraft}`;
  if (combined.includes('short')) return 'Short';
  if (
    combined.includes('tv') ||
    combined.includes('pilot') ||
    combined.includes('sitcom') ||
    combined.includes('episodic') ||
    combined.includes('tv series')
  ) {
    return 'TV';
  }
  return 'Feature';
}

/**
 * Formats estimated screen time from page count using the industry standard 1 page ≈ 1 minute rule.
 */
export function formatEstimatedRuntime(pageCount: number): string {
  if (pageCount <= 0) return '';
  if (pageCount < 60) return `~${pageCount}m`;
  const hours = Math.floor(pageCount / 60);
  const mins = pageCount % 60;
  return mins === 0 ? `~${hours}h` : `~${hours}h ${mins}m`;
}

function readOpenNotesCount(project: ScreenplayProject): number {
  let notesList: any[] | null = null;
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(`openscript_script_notes_${project.id}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) notesList = parsed;
      }
    } catch {}
  }
  if (!notesList && Array.isArray(project.notes)) {
    notesList = project.notes;
  }
  if (!notesList) return 0;
  return notesList.filter((note) => note && note.isResolved !== true).length;
}

function readLockedStatus(project: ScreenplayProject): boolean {
  if (project.isLocked) return true;
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(`openscript_title_metadata_${project.id}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.isLocked === 'boolean') return parsed.isLocked;
      }
    } catch {}
  }
  return false;
}

function resolveProjectBlocks(project: ScreenplayProject): ScreenplayBlock[] {
  const html = project.scriptHtml?.trim();
  if (html) {
    const blocks = htmlToBlocks(html);
    if (blocks.length > 0) return blocks;
  }
  const fountain = project.fountainText?.trim();
  if (fountain) {
    return parseFountain(fountain);
  }
  return [];
}

/**
 * Computes screenwriter-centric dashboard card metrics (page count, estimated runtime,
 * revision draft color, production lock status, open script notes, format, and logline).
 */
export function computeProjectCardMetrics(project: ScreenplayProject): ProjectCardMetrics {
  const hasServerMetrics = project.syncedToServer && typeof project.pageCount === 'number';
  const blocks = hasServerMetrics ? [] : resolveProjectBlocks(project);
  const pageCount =
    hasServerMetrics
      ? project.pageCount!
      : blocks.length > 0
      ? countScreenplayPages(blocks)
      : typeof project.pageCount === 'number'
        ? project.pageCount
        : project.wordCount > 0
          ? Math.max(1, Math.ceil(project.wordCount / 160))
          : 0;
  const sceneCount = hasServerMetrics
    ? project.sceneCount
    : blocks.length > 0
      ? blocks.filter((block) => block.type === 'sceneHeading' && block.text.trim()).length
      : project.sceneCount;
  const runtimeLabel = formatEstimatedRuntime(pageCount);
  const pageWord = pageCount === 1 ? 'page' : 'pages';
  const pageRuntimeLabel =
    pageCount > 0 ? `${pageCount} ${pageWord} · ${runtimeLabel}` : '0 pages';

  const normalizedColor = normalizeRevisionColor(project.draftColor);
  const draftInfo =
    PRODUCTION_REVISION_SEQUENCE.find((d) => d.color === normalizedColor) ||
    PRODUCTION_REVISION_SEQUENCE[0];

  return {
    pageCount,
    sceneCount,
    runtimeLabel,
    pageRuntimeLabel,
    draftInfo,
    isLocked: readLockedStatus(project),
    openNotesCount: readOpenNotesCount(project),
    formatCategory: inferProjectCategory(project),
    logline: (project.metadata?.writersRoom?.pitch?.logline || '').trim(),
  };
}
