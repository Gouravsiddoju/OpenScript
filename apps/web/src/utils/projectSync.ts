import { parseFountain } from '@openscript/fountain';
import { normalizeRevisionColor, type CanonicalScreenplayDocument } from '@openscript/screenplay-schema';
import { normalizeAuthorName, type ScreenplayProject } from './projectStore';

/**
 * Builds a schema-v2 canonical screenplay document payload from a local ScreenplayProject,
 * preserving template scenes, beat board metadata, and Writers' Room data.
 */
export function buildCanonicalProjectDocument(
  project: ScreenplayProject
): CanonicalScreenplayDocument {
  const now = new Date().toISOString();
  const blocks = parseFountain(project.fountainText || '');
  const extraMeta = project.metadata || {};

  const cleanAuthor = normalizeAuthorName(project.author) || 'Screenwriter';
  return {
    schemaVersion: 2,
    id: project.id,
    projectId: project.id,
    revisionNumber: 1,
    metadata: {
      title: project.title || 'Untitled Screenplay',
      credit: project.credit || 'written by',
      authors: [cleanAuthor],
      draftLabel: project.draftLabel || 'First Draft',
      draftColor: normalizeRevisionColor(project.draftColor),
      isLocked: Boolean(project.isLocked),
      createdAt: project.createdAt || now,
      updatedAt: project.updatedAt || now,
      ...(extraMeta.beatSummaries ? { beatSummaries: extraMeta.beatSummaries } : {}),
      ...(extraMeta.beatGraphPositions ? { beatGraphPositions: extraMeta.beatGraphPositions } : {}),
      ...(extraMeta.beatGraphEdges ? { beatGraphEdges: extraMeta.beatGraphEdges } : {}),
      ...(extraMeta.writersRoom ? { writersRoom: extraMeta.writersRoom } : {}),
    },
    content: blocks,
  };
}

export interface ProjectProvisionResult {
  projectOk: boolean;
  documentOk: boolean;
  newRevisionNumber?: number;
}

/**
 * Provisions both the project record (`POST /api/v1/projects`) and its initial canonical
 * screenplay document (`PATCH /api/v1/documents/:id`) on the backend so newly created or
 * duplicated projects immediately persist across reloads and devices.
 */
export async function provisionProjectAndDocumentOnServer(
  project: ScreenplayProject,
  token: string,
  description?: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch
): Promise<ProjectProvisionResult> {
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  let projectOk = false;
  let documentOk = false;
  let newRevisionNumber: number | undefined;

  const projectRes = await fetchImpl('/api/v1/projects', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      id: project.id,
      name: project.title,
      description: description || normalizeAuthorName(project.author) || 'Screenwriter',
    }),
    ...(signal ? { signal } : {}),
  });
  projectOk = projectRes.ok;

  if (projectOk) {
    const docPayload = buildCanonicalProjectDocument(project);
    const docRes = await fetchImpl(`/api/v1/documents/${project.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        revisionNumber: 1,
        title: project.title,
        content: docPayload,
      }),
      ...(signal ? { signal } : {}),
    });
    documentOk = docRes.ok;
    if (docRes.ok) {
      try {
        const data = await docRes.json();
        newRevisionNumber = typeof data?.newRevisionNumber === 'number' ? data.newRevisionNumber : 1;
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(`openscript_rev_${project.id}`, String(newRevisionNumber));
        }
      } catch {}
    }
  }

  return { projectOk, documentOk, newRevisionNumber };
}
