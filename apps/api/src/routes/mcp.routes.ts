import crypto from 'node:crypto';
import { FastifyPluginAsync } from 'fastify';
import { parseFountain, parseFountainWithMetadata, serializeFountain } from '@openscript/fountain';
import {
  CanonicalScreenplayDocumentSchema,
  CURRENT_TERMS_VERSION,
  isPlatformAdminRole,
  ScreenplayBlock,
  ensureSceneIds,
  WritersRoomDataSchema,
  createDefaultWritersRoomData,
} from '@openscript/screenplay-schema';
import { PatRecord, PatScope, PatService } from '../services/pat.service';
import { ResilientStore } from '../services/store.service';
import { SceneRevisionService } from '../services/sceneRevision.service';
import { SceneLeaseService } from '../services/sceneLease.service';
import { TierGateService } from '../services/tierGate.service';
import { syncCanonicalBlocksInActiveCollabRoom } from '../collab/server';

interface SceneSlice {
  sceneId: string;
  index: number;
  heading: string;
  startIdx: number;
  endIdx: number;
  blocks: ScreenplayBlock[];
}

function splitPreambleAndScenes(blocks: ScreenplayBlock[]): {
  preamble: ScreenplayBlock[];
  scenes: SceneSlice[];
} {
  const preamble: ScreenplayBlock[] = [];
  const scenes: SceneSlice[] = [];
  let current: SceneSlice | null = null;

  blocks.forEach((blk, idx) => {
    if (blk.type === 'sceneHeading') {
      if (current) {
        current.endIdx = idx;
        scenes.push(current);
      }
      const sceneId = blk.sceneId || crypto.randomUUID();
      current = {
        sceneId,
        index: scenes.length + 1,
        heading: blk.text || 'UNTITLED SCENE',
        startIdx: idx,
        endIdx: blocks.length,
        blocks: [blk],
      };
    } else if (current) {
      current.blocks.push(blk);
    } else {
      preamble.push(blk);
    }
  });

  if (current) {
    (current as SceneSlice).endIdx = blocks.length;
    scenes.push(current);
  }
  return { preamble, scenes };
}

function sliceScenes(blocks: ScreenplayBlock[]): SceneSlice[] {
  return splitPreambleAndScenes(blocks).scenes;
}

function countWords(blocks: ScreenplayBlock[]): number {
  return blocks
    .map((b) => b.text || '')
    .join(' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

function collectParserWarnings(blocks: ScreenplayBlock[]): string[] {
  const warnings: string[] = [];
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].type === 'character') {
      const next = blocks[i + 1];
      if (!next || (next.type !== 'dialogue' && next.type !== 'parenthetical')) {
        warnings.push(`Dangling character cue without dialogue: "${blocks[i].text}"`);
      }
    }
  }
  return warnings;
}

function buildCompactOutline(scenes: SceneSlice[]) {
  return scenes.map((s) => {
    const headingWordCount = countWords(s.blocks.slice(0, 1));
    const bodyWordCount = countWords(s.blocks.slice(1));
    return {
      sceneId: s.sceneId,
      index: s.index,
      heading: s.heading,
      isEmpty: isSceneEmpty(s),
      wordCount: bodyWordCount,
      bodyWordCount,
      headingWordCount,
    };
  });
}

function isScriptContentEmpty(blocks: ScreenplayBlock[]): boolean {
  if (!Array.isArray(blocks) || blocks.length === 0) return true;
  const nonEmpty = blocks.filter((b) => (b.text || '').trim().length > 0);
  return nonEmpty.length === 0;
}

function isSceneEmpty(scene: SceneSlice): boolean {
  const bodyBlocks = scene.blocks.slice(1).filter((b) => (b.text || '').trim().length > 0);
  return bodyBlocks.length === 0;
}

function blocksToFountainText(blocks: ScreenplayBlock[], title = 'Untitled Screenplay'): string {
  const now = new Date().toISOString();
  return serializeFountain({
    schemaVersion: 2,
    id: '00000000-0000-0000-0000-000000000000',
    projectId: '00000000-0000-0000-0000-000000000000',
    revisionNumber: 1,
    metadata: {
      title,
      credit: 'written by',
      authors: [],
      draftLabel: 'First Draft',
      draftColor: 'white',
      isLocked: false,
      createdAt: now,
      updatedAt: now,
    },
    content: blocks,
  });
}

function requireScope(pat: PatRecord, scope: PatScope) {
  if (!pat.scopes.includes(scope)) {
    throw new Error(`Forbidden: PAT is missing required scope '${scope}'`);
  }
}

const MCP_TOOLS = [
  {
    name: 'list_scripts',
    description:
      'List screenplay projects the user granted this token access to, including documentId, isEmpty, sceneCount, revisionNumber, and token scopes.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'create_script',
    description:
      'Create a new screenplay project and canonical document (requires scripts:write and an all-projects PAT). Optionally accepts initial fountainText (including Fountain title-page frontmatter) and metadata.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        fountainText: { type: 'string' },
        metadata: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            credit: { type: 'string' },
            authors: { type: 'array', items: { type: 'string' } },
            draftLabel: { type: 'string' },
            contact: { type: 'string' },
            basedOn: { type: 'string' },
          },
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'get_script_outline',
    description:
      'Get title, metadata, revisionNumber, preamble info, and scene outline (sceneId, heading, isEmpty, bodyWordCount, headingWordCount) for a script.',
    inputSchema: {
      type: 'object',
      properties: { documentId: { type: 'string' } },
      required: ['documentId'],
    },
  },
  {
    name: 'get_full_script',
    description: 'Read the entire screenplay in a single call (metadata, preamble, scene outline, and full Fountain text).',
    inputSchema: {
      type: 'object',
      properties: { documentId: { type: 'string' } },
      required: ['documentId'],
    },
  },
  {
    name: 'get_scene',
    description: 'Read a specific scene in Fountain format along with its revisionNumber and preamble (if Scene 1).',
    inputSchema: {
      type: 'object',
      properties: {
        documentId: { type: 'string' },
        sceneId: { type: 'string' },
      },
      required: ['documentId', 'sceneId'],
    },
  },
  {
    name: 'list_notes',
    description: 'List script notes/comments for a screenplay.',
    inputSchema: {
      type: 'object',
      properties: {
        documentId: { type: 'string' },
        resolved: { type: 'boolean' },
      },
      required: ['documentId'],
    },
  },
  {
    name: 'add_note',
    description: 'Add a review note/comment on a screenplay without modifying the script text.',
    inputSchema: {
      type: 'object',
      properties: {
        documentId: { type: 'string' },
        blockId: { type: 'string' },
        category: { type: 'string', enum: ['dialogue', 'pacing', 'continuity', 'character', 'general'] },
        content: { type: 'string' },
      },
      required: ['documentId', 'content'],
    },
  },
  {
    name: 'propose_scene_take',
    description: 'Propose a rewrite for an existing scene as a reviewable Scene Take (does not overwrite main draft).',
    inputSchema: {
      type: 'object',
      properties: {
        documentId: { type: 'string' },
        sceneId: { type: 'string' },
        summary: { type: 'string' },
        fountainText: { type: 'string' },
      },
      required: ['documentId', 'sceneId', 'summary', 'fountainText'],
    },
  },
  {
    name: 'write_scene',
    description:
      'Smart write / full-script import: writes directly onto the paper when the script/scene is empty (supports full multi-scene Fountain + title-page frontmatter when script is empty); when user-written content exists, creates a reviewable Scene Take by default unless directOverwrite=true with scripts:write scope and expectedRevisionNumber.',
    inputSchema: {
      type: 'object',
      properties: {
        documentId: { type: 'string' },
        sceneId: { type: 'string' },
        summary: { type: 'string' },
        fountainText: { type: 'string' },
        directOverwrite: { type: 'boolean' },
        expectedRevisionNumber: { type: 'number' },
      },
      required: ['documentId', 'fountainText'],
    },
  },
  {
    name: 'delete_scene',
    description:
      'Delete a scene from the canonical script, or merge its body blocks into the previous scene when mergeIntoPrevious=true (requires scripts:write and expectedRevisionNumber).',
    inputSchema: {
      type: 'object',
      properties: {
        documentId: { type: 'string' },
        sceneId: { type: 'string' },
        mergeIntoPrevious: { type: 'boolean' },
        expectedRevisionNumber: { type: 'number' },
      },
      required: ['documentId', 'sceneId', 'expectedRevisionNumber'],
    },
  },
  {
    name: 'insert_scene',
    description:
      'Insert one or more new scenes at a specific position (afterSceneId or insertAtIndex) without overwriting other scenes (requires scripts:write and expectedRevisionNumber).',
    inputSchema: {
      type: 'object',
      properties: {
        documentId: { type: 'string' },
        fountainText: { type: 'string' },
        afterSceneId: { type: 'string' },
        insertAtIndex: { type: 'number' },
        expectedRevisionNumber: { type: 'number' },
      },
      required: ['documentId', 'fountainText', 'expectedRevisionNumber'],
    },
  },
  {
    name: 'reorder_scenes',
    description:
      'Reorder scenes in the canonical script by providing sceneOrder (array of all sceneIds in new order) or fromIndex/toIndex (requires scripts:write and expectedRevisionNumber).',
    inputSchema: {
      type: 'object',
      properties: {
        documentId: { type: 'string' },
        sceneOrder: { type: 'array', items: { type: 'string' } },
        fromIndex: { type: 'number' },
        toIndex: { type: 'number' },
        expectedRevisionNumber: { type: 'number' },
      },
      required: ['documentId', 'expectedRevisionNumber'],
    },
  },
  {
    name: 'update_script_metadata',
    description:
      'Update any screenplay metadata a user can edit: title-page fields (title, description, credit, authors, draftLabel, draftColor, contactInfo, source, copyright, isLocked), Writers Room & Story Bible (logline, shortSynopsis, genreTags, tone, compTitles, dramaticQuestion, theme, or full writersRoom object with characters/locations/worldRules/structureBeats/treatment/scratchpad), and Beat Board (beatSummaries, beatGraphPositions, beatGraphEdges).',
    inputSchema: {
      type: 'object',
      properties: {
        documentId: { type: 'string' },
        expectedRevisionNumber: { type: 'number' },
        title: { type: 'string' },
        description: { type: 'string' },
        credit: { type: 'string' },
        authors: { type: 'array', items: { type: 'string' } },
        draftLabel: { type: 'string' },
        draftColor: { type: 'string' },
        contact: { type: 'string' },
        contactInfo: { type: 'string' },
        basedOn: { type: 'string' },
        source: { type: 'string' },
        copyright: { type: 'string' },
        isLocked: { type: 'boolean' },
        logline: { type: 'string' },
        shortSynopsis: { type: 'string' },
        genreTags: { type: 'array', items: { type: 'string' } },
        tone: { type: 'string' },
        compTitles: { type: 'string' },
        dramaticQuestion: { type: 'string' },
        theme: { type: 'string' },
        writersRoom: { type: 'object' },
        beatSummaries: { type: 'object' },
        beatGraphPositions: { type: 'object' },
        beatGraphEdges: { type: 'array', items: { type: 'object' } },
      },
      required: ['documentId', 'expectedRevisionNumber'],
    },
  },
];

const WRITE_TOOLS = new Set([
  'create_script',
  'add_note',
  'propose_scene_take',
  'write_scene',
  'insert_scene',
  'reorder_scenes',
  'delete_scene',
  'update_script_metadata',
]);

interface PatUserContext {
  id: string;
  email: string;
  displayName: string;
  role: string;
  platformRole: string;
  status: string;
  acceptedTermsVersion: string | null;
}

async function authenticatePatRequest(authHeader: string | undefined): Promise<
  | { ok: true; pat: PatRecord; user: PatUserContext }
  | { ok: false; status: 401 | 403 | 503; message: string }
> {
  const settings = await ResilientStore.getAllSystemSettings();
  if (!settings.enable_mcp_pat) {
    return { ok: false, status: 503, message: 'MCP & PAT access is disabled by administrators' };
  }
  if (!authHeader || !authHeader.startsWith('Bearer os_pat_')) {
    return { ok: false, status: 401, message: 'Unauthorized: Bearer os_pat_... Personal Access Token required' };
  }
  const rawToken = authHeader.slice(7).trim();
  const verified = await PatService.verifyToken(rawToken);
  if (!verified) {
    return { ok: false, status: 401, message: 'Unauthorized: Invalid, expired, or revoked Personal Access Token' };
  }
  if (!isPlatformAdminRole(verified.user.platformRole) && verified.user.acceptedTermsVersion !== CURRENT_TERMS_VERSION) {
    return {
      ok: false,
      status: 403,
      message: 'Forbidden: Current Terms of Service and Privacy Policy acceptance is required before using Personal Access Tokens',
    };
  }
  return { ok: true, pat: verified.pat, user: verified.user };
}

async function executeMcpTool(
  toolName: string,
  args: Record<string, any>,
  pat: PatRecord,
  user: PatUserContext
): Promise<any> {
  const assertDocAccess = async (documentId: string, requiredRoles: string[]) => {
    const doc = await ResilientStore.getDocument(documentId);
    if (!doc) throw new Error('Document not found');
    const resolvedProjectId = doc.projectId || doc.id;
    if (!PatService.isProjectAllowed(pat, resolvedProjectId)) {
      throw new Error('Forbidden: PAT is not permitted to access this script');
    }
    const access = await ResilientStore.checkProjectAccess(resolvedProjectId, user.id, user.email);
    if (!access.hasAccess || !access.role || !requiredRoles.includes(access.role)) {
      throw new Error('Forbidden: Insufficient project role for this action');
    }
    return { doc, resolvedProjectId, role: access.role };
  };

  let payload: any;

      if (toolName === 'list_scripts') {
        requireScope(pat, 'scripts:read');
        const projects = await ResilientStore.listProjects(user.id);
        const filtered = projects.filter((p: any) => PatService.isProjectAllowed(pat, p.id));
        const scripts: any[] = [];
        for (const p of filtered) {
          const projectDocs = await ResilientStore.getProjectDocuments(p.id);
          const doc = projectDocs[0] || (await ResilientStore.getDocument(p.id));
          if (!doc) continue; // Filter out orphaned/uninitialized projects without a backing document
          const rawBlocks = Array.isArray((doc.contentJson as any)?.content) ? (doc.contentJson as any).content : [];
          const { blocks } = ensureSceneIds(rawBlocks);
          const scenes = sliceScenes(blocks);
          scripts.push({
            id: p.id,
            documentId: doc.id,
            projectId: p.id,
            title: doc.title || p.name,
            updatedAt: doc.updatedAt || p.updatedAt,
            revisionNumber: doc.revisionNumber ?? 1,
            isEmpty: isScriptContentEmpty(blocks),
            sceneCount: scenes.length,
            scopes: pat.scopes,
          });
        }
        payload = { scripts };
      } else if (toolName === 'create_script') {
        requireScope(pat, 'scripts:write');
        if (Array.isArray(pat.allowedProjectIds) && pat.allowedProjectIds.length > 0) {
          throw new Error('Forbidden: Project-scoped PAT cannot create new projects; use an all-projects PAT.');
        }
        const rawTitle = String(args.title || '').trim();
        if (!rawTitle) throw new Error('title is required');
        const gate = await TierGateService.checkProjectCreationLimit(user.id);
        if (!gate.allowed) {
          throw new Error((gate.payload as any)?.error || 'Project creation limit reached');
        }

        const fountainText = typeof args.fountainText === 'string' ? args.fountainText : '';
        const parsed = fountainText.trim()
          ? parseFountainWithMetadata(fountainText)
          : { metadata: {}, blocks: [] };
        const parsedBlocks = ensureSceneIds(parsed.blocks).blocks;
        const argMeta = (args.metadata && typeof args.metadata === 'object' ? args.metadata : {}) as Record<string, any>;
        const resolvedTitle = String(argMeta.title || parsed.metadata.title || rawTitle).trim();
        const now = new Date().toISOString();

        const project = await ResilientStore.createProject(
          resolvedTitle,
          typeof args.description === 'string' ? args.description : undefined,
          user.id
        );
        const initialAst = CanonicalScreenplayDocumentSchema.parse({
          schemaVersion: 2,
          id: project.id,
          projectId: project.id,
          revisionNumber: 1,
          metadata: {
            title: resolvedTitle,
            credit: String(argMeta.credit || parsed.metadata.credit || 'written by'),
            authors: Array.isArray(argMeta.authors)
              ? argMeta.authors
              : parsed.metadata.authors || [user.displayName || user.email],
            draftLabel: String(argMeta.draftLabel || parsed.metadata.draftLabel || 'First Draft'),
            draftColor: 'white',
            isLocked: false,
            contact: typeof argMeta.contact === 'string' ? argMeta.contact : parsed.metadata.contact,
            basedOn: typeof argMeta.basedOn === 'string' ? argMeta.basedOn : parsed.metadata.basedOn,
            createdAt: now,
            updatedAt: now,
          },
          content: parsedBlocks,
        });
        const saveRes = await ResilientStore.saveDocument(
          project.id,
          project.id,
          resolvedTitle,
          initialAst,
          0,
          user.id
        );
        const { scenes } = splitPreambleAndScenes(parsedBlocks);
        payload = {
          projectId: project.id,
          documentId: saveRes.doc?.id || project.id,
          title: resolvedTitle,
          revisionNumber: saveRes.doc?.revisionNumber ?? 1,
          isEmpty: isScriptContentEmpty(parsedBlocks),
          sceneCount: scenes.length,
          scenes: buildCompactOutline(scenes),
          warnings: collectParserWarnings(parsedBlocks),
        };
      } else if (toolName === 'get_script_outline') {
        requireScope(pat, 'scripts:read');
        const { doc } = await assertDocAccess(String(args.documentId), ['owner', 'co-writer', 'commenter', 'reader']);
        const rawBlocks = Array.isArray((doc.contentJson as any)?.content) ? (doc.contentJson as any).content : [];
        const { blocks } = ensureSceneIds(rawBlocks);
        const { preamble, scenes } = splitPreambleAndScenes(blocks);
        payload = {
          documentId: doc.id,
          projectId: doc.projectId,
          title: doc.title,
          metadata: (doc.contentJson as any)?.metadata || { title: doc.title },
          revisionNumber: doc.revisionNumber,
          isEmpty: isScriptContentEmpty(blocks),
          hasPreamble: preamble.length > 0,
          preambleText: preamble.length > 0 ? blocksToFountainText(preamble, doc.title) : '',
          sceneCount: scenes.length,
          scenes: buildCompactOutline(scenes),
        };
      } else if (toolName === 'get_full_script') {
        requireScope(pat, 'scripts:read');
        const { doc } = await assertDocAccess(String(args.documentId), ['owner', 'co-writer', 'commenter', 'reader']);
        const rawBlocks = Array.isArray((doc.contentJson as any)?.content) ? (doc.contentJson as any).content : [];
        const { blocks } = ensureSceneIds(rawBlocks);
        const { preamble, scenes } = splitPreambleAndScenes(blocks);
        payload = {
          documentId: doc.id,
          projectId: doc.projectId,
          title: doc.title,
          metadata: (doc.contentJson as any)?.metadata || { title: doc.title },
          revisionNumber: doc.revisionNumber,
          isEmpty: isScriptContentEmpty(blocks),
          hasPreamble: preamble.length > 0,
          preambleText: preamble.length > 0 ? blocksToFountainText(preamble, doc.title) : '',
          sceneCount: scenes.length,
          scenes: buildCompactOutline(scenes),
          fountainText: blocksToFountainText(blocks, doc.title),
        };
      } else if (toolName === 'get_scene') {
        requireScope(pat, 'scripts:read');
        const { doc } = await assertDocAccess(String(args.documentId), ['owner', 'co-writer', 'commenter', 'reader']);
        const rawBlocks = Array.isArray((doc.contentJson as any)?.content) ? (doc.contentJson as any).content : [];
        const { blocks } = ensureSceneIds(rawBlocks);
        const { preamble, scenes } = splitPreambleAndScenes(blocks);
        const scene = scenes.find((s) => s.sceneId === String(args.sceneId));
        if (!scene) throw new Error('Scene not found');
        payload = {
          documentId: doc.id,
          sceneId: scene.sceneId,
          index: scene.index,
          heading: scene.heading,
          revisionNumber: doc.revisionNumber,
          isEmpty: isSceneEmpty(scene),
          ...(scene.index === 1 && preamble.length > 0
            ? { preambleFountainText: blocksToFountainText(preamble, doc.title) }
            : {}),
          fountainText: blocksToFountainText(scene.blocks, doc.title),
        };
      } else if (toolName === 'list_notes') {
        requireScope(pat, 'scripts:read');
        const { doc } = await assertDocAccess(String(args.documentId), ['owner', 'co-writer', 'commenter', 'reader']);
        const notes = await ResilientStore.listNotes(doc.id);
        const filtered =
          typeof args.resolved === 'boolean' ? notes.filter((n: any) => Boolean(n.isResolved) === args.resolved) : notes;
        payload = { notes: filtered };
      } else if (toolName === 'add_note') {
        requireScope(pat, 'notes:write');
        const { doc } = await assertDocAccess(String(args.documentId), ['owner', 'co-writer', 'commenter']);
        const content = String(args.content || '').trim();
        if (!content) throw new Error('Note content is required');
        const note = await ResilientStore.createNote(
          doc.id,
          String(args.blockId || 'general'),
          `${user.displayName || user.email} (via ${pat.name})`,
          '#38bdf8',
          String(args.category || 'general'),
          `${content}`,
          user.id
        );
        payload = { note };
      } else if (toolName === 'propose_scene_take' || toolName === 'write_scene') {
        const documentId = String(args.documentId || '');
        const fountainText = String(args.fountainText || '');
        if (!fountainText.trim()) throw new Error('fountainText is required');

        const { doc, resolvedProjectId, role } = await assertDocAccess(documentId, ['owner', 'co-writer']);
        const rawBlocks = Array.isArray((doc.contentJson as any)?.content) ? (doc.contentJson as any).content : [];
        const { blocks: existingBlocks } = ensureSceneIds(rawBlocks);
        const scenes = sliceScenes(existingBlocks);
        const targetSceneId = args.sceneId ? String(args.sceneId) : undefined;
        const targetScene = targetSceneId ? scenes.find((s) => s.sceneId === targetSceneId) : undefined;

        const scriptEmpty = isScriptContentEmpty(existingBlocks);
        const targetEmpty = scriptEmpty || (targetScene ? isSceneEmpty(targetScene) : false);
        const wantsDirect = toolName === 'write_scene' && (targetEmpty || Boolean(args.directOverwrite));

        if (wantsDirect && targetEmpty) {
          if (!pat.scopes.includes('takes:write') && !pat.scopes.includes('scripts:write')) {
            throw new Error("Forbidden: PAT requires 'takes:write' or 'scripts:write' to write an empty script/scene");
          }
          const parsed = parseFountainWithMetadata(fountainText);
          const parsedBlocks = ensureSceneIds(parsed.blocks).blocks;
          let nextBlocks: ScreenplayBlock[];
          if (scriptEmpty) {
            nextBlocks = parsedBlocks;
          } else if (targetScene) {
            nextBlocks = [
              ...existingBlocks.slice(0, targetScene.startIdx),
              ...parsedBlocks.map((b, idx) => (idx === 0 && b.type === 'sceneHeading' ? { ...b, sceneId: targetScene.sceneId } : b)),
              ...existingBlocks.slice(targetScene.endIdx),
            ];
          } else {
            nextBlocks = [...existingBlocks, ...parsedBlocks];
          }

          const existingMeta = (doc.contentJson as any)?.metadata || { title: doc.title };
          const mergedMeta = scriptEmpty
            ? {
                ...existingMeta,
                ...(parsed.metadata.title ? { title: parsed.metadata.title } : {}),
                ...(parsed.metadata.credit ? { credit: parsed.metadata.credit } : {}),
                ...(parsed.metadata.authors ? { authors: parsed.metadata.authors } : {}),
                ...(parsed.metadata.draftLabel ? { draftLabel: parsed.metadata.draftLabel } : {}),
                ...(parsed.metadata.contact ? { contact: parsed.metadata.contact } : {}),
                ...(parsed.metadata.basedOn ? { basedOn: parsed.metadata.basedOn } : {}),
              }
            : existingMeta;
          const nextTitle = (mergedMeta as any).title || doc.title;
          const nextAst = CanonicalScreenplayDocumentSchema.parse({
            schemaVersion: 2,
            id: doc.id,
            projectId: resolvedProjectId,
            revisionNumber: doc.revisionNumber,
            metadata: mergedMeta,
            content: nextBlocks,
          });
          const saveRes = await ResilientStore.saveDocument(
            doc.id,
            resolvedProjectId,
            nextTitle,
            nextAst,
            doc.revisionNumber,
            user.id
          );
          if (saveRes.isConflict) {
            throw new Error('Conflict: Script was modified concurrently. Please re-read and retry.');
          }
          await syncCanonicalBlocksInActiveCollabRoom(doc.id, nextBlocks);
          const resultScenes = sliceScenes(nextBlocks);
          payload = {
            mode: 'direct',
            reason: 'empty_target',
            newRevisionNumber: saveRes.doc?.revisionNumber ?? doc.revisionNumber + 1,
            sceneCount: resultScenes.length,
            scenes: buildCompactOutline(resultScenes),
            warnings: collectParserWarnings(parsedBlocks),
          };
        } else if (toolName === 'write_scene' && Boolean(args.directOverwrite)) {
          requireScope(pat, 'scripts:write');
          if (role !== 'owner' && (doc.collabMode || 'revisions') === 'revisions') {
            throw new Error('Forbidden: Canonical script is in Revisions Mode; co-writers must propose a Scene Take.');
          }
          if (typeof args.expectedRevisionNumber !== 'number') {
            throw new Error('expectedRevisionNumber is required for directOverwrite on non-empty scripts');
          }
          if (targetSceneId) {
            const { leases } = await SceneLeaseService.listActiveLeases(doc.id);
            const lease = leases.find((l: any) => l.sceneId === targetSceneId);
            if (lease && lease.holderUserId !== user.id) {
              throw new Error(`Conflict: Scene is currently leased by ${lease.holderDisplayName || 'another writer'}`);
            }
          }

          const parsed = parseFountainWithMetadata(fountainText);
          const parsedBlocks = ensureSceneIds(parsed.blocks).blocks;
          const nextBlocks = targetScene
            ? [
                ...existingBlocks.slice(0, targetScene.startIdx),
                ...parsedBlocks.map((b, idx) => (idx === 0 && b.type === 'sceneHeading' ? { ...b, sceneId: targetScene.sceneId } : b)),
                ...existingBlocks.slice(targetScene.endIdx),
              ]
            : parsedBlocks;

          const existingMeta = (doc.contentJson as any)?.metadata || { title: doc.title };
          const nextAst = CanonicalScreenplayDocumentSchema.parse({
            schemaVersion: 2,
            id: doc.id,
            projectId: resolvedProjectId,
            revisionNumber: args.expectedRevisionNumber,
            metadata: existingMeta,
            content: nextBlocks,
          });
          const saveRes = await ResilientStore.saveDocument(
            doc.id,
            resolvedProjectId,
            doc.title,
            nextAst,
            args.expectedRevisionNumber,
            user.id
          );
          if (saveRes.isConflict) {
            throw new Error(
              `Conflict: expectedRevisionNumber=${args.expectedRevisionNumber} is stale (serverRevisionNumber=${(saveRes as any).serverRevisionNumber})`
            );
          }
          await syncCanonicalBlocksInActiveCollabRoom(doc.id, nextBlocks);
          const resultScenes = sliceScenes(nextBlocks);
          payload = {
            mode: 'direct',
            reason: 'explicit_overwrite',
            newRevisionNumber: saveRes.doc?.revisionNumber ?? args.expectedRevisionNumber + 1,
            sceneCount: resultScenes.length,
            scenes: buildCompactOutline(resultScenes),
            warnings: collectParserWarnings(parsedBlocks),
          };
        } else {
          // Safe default for user-written content: propose & submit a Scene Take
          requireScope(pat, 'takes:write');
          const resolvedScene = targetScene || scenes[0];
          if (!resolvedScene) {
            throw new Error('Target sceneId not found in script');
          }
          const parsedBlocks = parseFountain(fountainText);
          const created = await SceneRevisionService.createTake({
            documentId: doc.id,
            sceneId: resolvedScene.sceneId,
            authorId: user.id,
            authorDisplayName: `${user.displayName || user.email} (${pat.name})`,
            label: `${pat.name} Take`,
            description: String(args.summary || 'AI proposed scene rewrite'),
            blocksJson: parsedBlocks,
          });
          const submitted = await SceneRevisionService.submitTake(created.id, user.id, role);
          payload = {
            mode: 'take',
            takeId: submitted.id,
            sceneId: resolvedScene.sceneId,
            status: submitted.status,
          };
        }
      } else if (toolName === 'delete_scene') {
        requireScope(pat, 'scripts:write');
        const documentId = String(args.documentId || '');
        const targetSceneId = String(args.sceneId || '');
        if (!targetSceneId) throw new Error('sceneId is required');
        if (typeof args.expectedRevisionNumber !== 'number') {
          throw new Error('expectedRevisionNumber is required for delete_scene');
        }
        const { doc, resolvedProjectId, role } = await assertDocAccess(documentId, ['owner', 'co-writer']);
        if (role !== 'owner' && (doc.collabMode || 'revisions') === 'revisions') {
          throw new Error('Forbidden: Canonical script is in Revisions Mode; only owners can delete/merge scenes.');
        }
        if ((doc.revisionNumber || 1) !== args.expectedRevisionNumber) {
          throw new Error(
            `Conflict: expectedRevisionNumber=${args.expectedRevisionNumber} is stale (serverRevisionNumber=${doc.revisionNumber})`
          );
        }
        const rawBlocks = Array.isArray((doc.contentJson as any)?.content) ? (doc.contentJson as any).content : [];
        const { blocks: existingBlocks } = ensureSceneIds(rawBlocks);
        const scenes = sliceScenes(existingBlocks);
        const targetIdx = scenes.findIndex((s) => s.sceneId === targetSceneId);
        if (targetIdx === -1) throw new Error('Scene not found');
        const targetScene = scenes[targetIdx];

        const { leases } = await SceneLeaseService.listActiveLeases(doc.id);
        const lease = leases.find((l: any) => l.sceneId === targetSceneId);
        if (lease && lease.holderUserId !== user.id) {
          throw new Error(`Conflict: Scene is currently leased by ${lease.holderDisplayName || 'another writer'}`);
        }

        const mergeIntoPrevious = Boolean(args.mergeIntoPrevious);
        if (mergeIntoPrevious && targetIdx === 0) {
          throw new Error('Cannot merge the first scene into a previous scene');
        }
        const replacementBlocks = mergeIntoPrevious
          ? targetScene.blocks.slice(1).map((b) => ({
              ...b,
              sceneId: scenes[targetIdx - 1].sceneId,
            }))
          : [];
        const nextBlocks = ensureSceneIds([
          ...existingBlocks.slice(0, targetScene.startIdx),
          ...replacementBlocks,
          ...existingBlocks.slice(targetScene.endIdx),
        ]).blocks;

        const existingMeta = (doc.contentJson as any)?.metadata || { title: doc.title };
        const nextAst = CanonicalScreenplayDocumentSchema.parse({
          schemaVersion: 2,
          id: doc.id,
          projectId: resolvedProjectId,
          revisionNumber: args.expectedRevisionNumber,
          metadata: existingMeta,
          content: nextBlocks,
        });
        const saveRes = await ResilientStore.saveDocument(
          doc.id,
          resolvedProjectId,
          doc.title,
          nextAst,
          args.expectedRevisionNumber,
          user.id
        );
        await syncCanonicalBlocksInActiveCollabRoom(doc.id, nextBlocks);
        const resultScenes = sliceScenes(nextBlocks);
        payload = {
          documentId: doc.id,
          deletedSceneId: targetSceneId,
          mergedIntoSceneId: mergeIntoPrevious ? scenes[targetIdx - 1].sceneId : null,
          newRevisionNumber: saveRes.doc?.revisionNumber ?? args.expectedRevisionNumber + 1,
          sceneCount: resultScenes.length,
          scenes: buildCompactOutline(resultScenes),
        };
      } else if (toolName === 'insert_scene') {
        requireScope(pat, 'scripts:write');
        const documentId = String(args.documentId || '');
        const fountainText = String(args.fountainText || '');
        if (!fountainText.trim()) throw new Error('fountainText is required');
        if (typeof args.expectedRevisionNumber !== 'number') {
          throw new Error('expectedRevisionNumber is required for insert_scene');
        }
        const { doc, resolvedProjectId, role } = await assertDocAccess(documentId, ['owner', 'co-writer']);
        if (role !== 'owner' && (doc.collabMode || 'revisions') === 'revisions') {
          throw new Error('Forbidden: Canonical script is in Revisions Mode; only owners can insert scenes directly.');
        }
        if ((doc.revisionNumber || 1) !== args.expectedRevisionNumber) {
          throw new Error(
            `Conflict: expectedRevisionNumber=${args.expectedRevisionNumber} is stale (serverRevisionNumber=${doc.revisionNumber})`
          );
        }
        const rawBlocks = Array.isArray((doc.contentJson as any)?.content) ? (doc.contentJson as any).content : [];
        const { blocks: existingBlocks } = ensureSceneIds(rawBlocks);
        const { preamble, scenes } = splitPreambleAndScenes(existingBlocks);
        const parsedBlocks = ensureSceneIds(parseFountainWithMetadata(fountainText).blocks).blocks;

        let insertBlockIdx = existingBlocks.length;
        if (typeof args.afterSceneId === 'string' && args.afterSceneId.trim()) {
          const target = scenes.find((s) => s.sceneId === args.afterSceneId.trim());
          if (!target) throw new Error('afterSceneId not found');
          insertBlockIdx = target.endIdx;
        } else if (typeof args.insertAtIndex === 'number') {
          if (args.insertAtIndex <= 0) {
            insertBlockIdx = scenes[0] ? scenes[0].startIdx : preamble.length;
          } else if (args.insertAtIndex < scenes.length) {
            insertBlockIdx = scenes[args.insertAtIndex].startIdx;
          }
        }

        const nextBlocks = ensureSceneIds([
          ...existingBlocks.slice(0, insertBlockIdx),
          ...parsedBlocks,
          ...existingBlocks.slice(insertBlockIdx),
        ]).blocks;

        const existingMeta = (doc.contentJson as any)?.metadata || { title: doc.title };
        const nextAst = CanonicalScreenplayDocumentSchema.parse({
          schemaVersion: 2,
          id: doc.id,
          projectId: resolvedProjectId,
          revisionNumber: args.expectedRevisionNumber,
          metadata: existingMeta,
          content: nextBlocks,
        });
        const saveRes = await ResilientStore.saveDocument(
          doc.id,
          resolvedProjectId,
          doc.title,
          nextAst,
          args.expectedRevisionNumber,
          user.id
        );
        await syncCanonicalBlocksInActiveCollabRoom(doc.id, nextBlocks);
        const resultScenes = sliceScenes(nextBlocks);
        payload = {
          documentId: doc.id,
          newRevisionNumber: saveRes.doc?.revisionNumber ?? args.expectedRevisionNumber + 1,
          sceneCount: resultScenes.length,
          scenes: buildCompactOutline(resultScenes),
          warnings: collectParserWarnings(parsedBlocks),
        };
      } else if (toolName === 'reorder_scenes') {
        requireScope(pat, 'scripts:write');
        const documentId = String(args.documentId || '');
        if (typeof args.expectedRevisionNumber !== 'number') {
          throw new Error('expectedRevisionNumber is required for reorder_scenes');
        }
        const { doc, resolvedProjectId, role } = await assertDocAccess(documentId, ['owner', 'co-writer']);
        if (role !== 'owner' && (doc.collabMode || 'revisions') === 'revisions') {
          throw new Error('Forbidden: Canonical script is in Revisions Mode; only owners can reorder scenes.');
        }
        if ((doc.revisionNumber || 1) !== args.expectedRevisionNumber) {
          throw new Error(
            `Conflict: expectedRevisionNumber=${args.expectedRevisionNumber} is stale (serverRevisionNumber=${doc.revisionNumber})`
          );
        }
        const rawBlocks = Array.isArray((doc.contentJson as any)?.content) ? (doc.contentJson as any).content : [];
        const { blocks: existingBlocks } = ensureSceneIds(rawBlocks);
        const { preamble, scenes } = splitPreambleAndScenes(existingBlocks);
        let reorderedScenes: SceneSlice[];

        if (Array.isArray(args.sceneOrder)) {
          const byId = new Map(scenes.map((s) => [s.sceneId, s]));
          const orderIds = args.sceneOrder.map(String);
          if (orderIds.length !== scenes.length || orderIds.some((id) => !byId.has(id))) {
            throw new Error('sceneOrder must contain every existing sceneId exactly once');
          }
          reorderedScenes = orderIds.map((id) => byId.get(id)!);
        } else if (typeof args.fromIndex === 'number' && typeof args.toIndex === 'number') {
          if (
            args.fromIndex < 0 ||
            args.fromIndex >= scenes.length ||
            args.toIndex < 0 ||
            args.toIndex >= scenes.length
          ) {
            throw new Error('fromIndex / toIndex out of bounds');
          }
          reorderedScenes = [...scenes];
          const [moved] = reorderedScenes.splice(args.fromIndex, 1);
          reorderedScenes.splice(args.toIndex, 0, moved);
        } else {
          throw new Error('Provide either sceneOrder or fromIndex & toIndex');
        }

        const nextBlocks = ensureSceneIds([
          ...preamble,
          ...reorderedScenes.flatMap((s) => s.blocks),
        ]).blocks;

        const existingMeta = (doc.contentJson as any)?.metadata || { title: doc.title };
        const nextAst = CanonicalScreenplayDocumentSchema.parse({
          schemaVersion: 2,
          id: doc.id,
          projectId: resolvedProjectId,
          revisionNumber: args.expectedRevisionNumber,
          metadata: existingMeta,
          content: nextBlocks,
        });
        const saveRes = await ResilientStore.saveDocument(
          doc.id,
          resolvedProjectId,
          doc.title,
          nextAst,
          args.expectedRevisionNumber,
          user.id
        );
        await syncCanonicalBlocksInActiveCollabRoom(doc.id, nextBlocks);
        const resultScenes = sliceScenes(nextBlocks);
        payload = {
          documentId: doc.id,
          newRevisionNumber: saveRes.doc?.revisionNumber ?? args.expectedRevisionNumber + 1,
          sceneCount: resultScenes.length,
          scenes: buildCompactOutline(resultScenes),
        };
      } else if (toolName === 'update_script_metadata') {
        requireScope(pat, 'scripts:write');
        const documentId = String(args.documentId || '');
        if (typeof args.expectedRevisionNumber !== 'number') {
          throw new Error('expectedRevisionNumber is required for update_script_metadata');
        }
        const { doc, resolvedProjectId, role } = await assertDocAccess(documentId, ['owner', 'co-writer']);
        if (role !== 'owner' && (doc.collabMode || 'revisions') === 'revisions') {
          throw new Error('Forbidden: Canonical script is in Revisions Mode; only owners can update metadata.');
        }
        if ((doc.revisionNumber || 1) !== args.expectedRevisionNumber) {
          throw new Error(
            `Conflict: expectedRevisionNumber=${args.expectedRevisionNumber} is stale (serverRevisionNumber=${doc.revisionNumber})`
          );
        }
        const rawBlocks = Array.isArray((doc.contentJson as any)?.content) ? (doc.contentJson as any).content : [];
        const { blocks } = ensureSceneIds(rawBlocks);
        const existingMeta = (doc.contentJson as any)?.metadata || { title: doc.title };
        const existingRoom = existingMeta.writersRoom
          ? WritersRoomDataSchema.parse(existingMeta.writersRoom)
          : createDefaultWritersRoomData();
        const argRoom = args.writersRoom && typeof args.writersRoom === 'object' ? args.writersRoom : {};
        const argRoomPitch = argRoom.pitch && typeof argRoom.pitch === 'object' ? argRoom.pitch : {};
        const nextPitch = {
          ...existingRoom.pitch,
          ...argRoomPitch,
          ...(typeof args.logline === 'string' ? { logline: args.logline } : {}),
          ...(typeof args.shortSynopsis === 'string' ? { shortSynopsis: args.shortSynopsis } : {}),
          ...(Array.isArray(args.genreTags) ? { genreTags: args.genreTags.map(String) } : {}),
          ...(typeof args.tone === 'string' ? { tone: args.tone } : {}),
          ...(typeof args.compTitles === 'string' ? { compTitles: args.compTitles } : {}),
          ...(typeof args.dramaticQuestion === 'string' ? { dramaticQuestion: args.dramaticQuestion } : {}),
          ...(typeof args.theme === 'string' ? { theme: args.theme } : {}),
        };
        const nextWritersRoom = WritersRoomDataSchema.parse({
          ...existingRoom,
          ...argRoom,
          pitch: nextPitch,
        });

        const contactVal =
          typeof args.contactInfo === 'string'
            ? args.contactInfo
            : typeof args.contact === 'string'
              ? args.contact
              : undefined;
        const sourceVal =
          typeof args.source === 'string'
            ? args.source
            : typeof args.basedOn === 'string'
              ? args.basedOn
              : undefined;

        const nextMeta = {
          ...existingMeta,
          ...(typeof args.title === 'string' && args.title.trim() ? { title: args.title.trim() } : {}),
          ...(typeof args.credit === 'string' ? { credit: args.credit } : {}),
          ...(Array.isArray(args.authors) ? { authors: args.authors.map(String) } : {}),
          ...(typeof args.draftLabel === 'string' ? { draftLabel: args.draftLabel } : {}),
          ...(typeof args.draftColor === 'string' ? { draftColor: args.draftColor } : {}),
          ...(contactVal !== undefined ? { contactInfo: contactVal } : {}),
          ...(sourceVal !== undefined ? { source: sourceVal } : {}),
          ...(typeof args.copyright === 'string' ? { copyright: args.copyright } : {}),
          ...(typeof args.isLocked === 'boolean' ? { isLocked: args.isLocked } : {}),
          ...(args.beatSummaries && typeof args.beatSummaries === 'object'
            ? { beatSummaries: { ...(existingMeta.beatSummaries || {}), ...args.beatSummaries } }
            : {}),
          ...(args.beatGraphPositions && typeof args.beatGraphPositions === 'object'
            ? { beatGraphPositions: { ...(existingMeta.beatGraphPositions || {}), ...args.beatGraphPositions } }
            : {}),
          ...(Array.isArray(args.beatGraphEdges) ? { beatGraphEdges: args.beatGraphEdges } : {}),
          writersRoom: nextWritersRoom,
          updatedAt: new Date().toISOString(),
        };
        const nextTitle = nextMeta.title || doc.title;
        if (
          (typeof args.title === 'string' && args.title.trim()) ||
          typeof args.description === 'string'
        ) {
          await ResilientStore.updateProject(
            resolvedProjectId,
            typeof args.title === 'string' && args.title.trim() ? args.title.trim() : nextTitle,
            typeof args.description === 'string' ? args.description : undefined
          );
        }
        const nextAst = CanonicalScreenplayDocumentSchema.parse({
          schemaVersion: 2,
          id: doc.id,
          projectId: resolvedProjectId,
          revisionNumber: args.expectedRevisionNumber,
          metadata: nextMeta,
          content: blocks,
        });
        const saveRes = await ResilientStore.saveDocument(
          doc.id,
          resolvedProjectId,
          nextTitle,
          nextAst,
          args.expectedRevisionNumber,
          user.id
        );
        payload = {
          documentId: doc.id,
          title: nextTitle,
          metadata: nextMeta,
          newRevisionNumber: saveRes.doc?.revisionNumber ?? args.expectedRevisionNumber + 1,
        };
      } else {
        throw new Error(`Unknown tool: ${toolName}`);
      }

  return payload;
}

function buildAiOpenApiSpec(baseUrl: string) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'OpenScript Studio AI & Scriptwriting API',
      version: '0.1.0',
      description: 'Scoped PAT API for ChatGPT Custom GPT Actions and external AI writing assistants.',
    },
    servers: [{ url: baseUrl }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          description: 'OpenScript Personal Access Token (os_pat_...)',
        },
      },
    },
    security: [{ bearerAuth: [] }],
    paths: {
      '/api/v1/ai/scripts': {
        get: {
          operationId: 'listScripts',
          summary: 'List screenplay projects accessible to this token',
          responses: { '200': { description: 'List of scripts' } },
        },
      },
      '/api/v1/ai/scripts/{documentId}/outline': {
        get: {
          operationId: 'getScriptOutline',
          summary: 'Get title, revisionNumber, and scene outline',
          parameters: [{ name: 'documentId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Script outline' } },
        },
      },
      '/api/v1/ai/scripts/{documentId}/scenes/{sceneId}': {
        get: {
          operationId: 'getScene',
          summary: 'Read a scene in Fountain format',
          parameters: [
            { name: 'documentId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'sceneId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Scene content' } },
        },
      },
      '/api/v1/ai/scripts/{documentId}/notes': {
        get: {
          operationId: 'listNotes',
          summary: 'List notes on a script',
          parameters: [{ name: 'documentId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Notes list' } },
        },
        post: {
          operationId: 'addNote',
          summary: 'Add a review note on a script',
          parameters: [{ name: 'documentId', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['content'],
                  properties: {
                    content: { type: 'string' },
                    blockId: { type: 'string' },
                    category: { type: 'string', enum: ['dialogue', 'pacing', 'continuity', 'character', 'general'] },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Created note' } },
        },
      },
      '/api/v1/ai/scripts/{documentId}/takes': {
        post: {
          operationId: 'proposeSceneTake',
          summary: 'Propose a scene rewrite as a reviewable Scene Take',
          parameters: [{ name: 'documentId', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['sceneId', 'summary', 'fountainText'],
                  properties: {
                    sceneId: { type: 'string' },
                    summary: { type: 'string' },
                    fountainText: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Created Scene Take' } },
        },
      },
      '/api/v1/ai/scripts/{documentId}/write': {
        post: {
          operationId: 'writeScene',
          summary: 'Smart write: writes directly when empty, or creates a Scene Take when user content exists',
          parameters: [{ name: 'documentId', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['fountainText'],
                  properties: {
                    sceneId: { type: 'string' },
                    summary: { type: 'string' },
                    fountainText: { type: 'string' },
                    directOverwrite: { type: 'boolean' },
                    expectedRevisionNumber: { type: 'number' },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Write result' } },
        },
      },
    },
  };
}

export const mcpRoutes: FastifyPluginAsync = async (server) => {
  // Strict MCP Streamable HTTP: GET returns 405 when no unsolicited SSE stream is offered
  const handleGet = async (_request: any, reply: any) => {
    reply.header('Allow', 'POST, DELETE');
    return reply.status(405).send({ error: 'Method Not Allowed: use POST /api/v1/mcp for JSON-RPC requests' });
  };

  const handleDelete = async () => ({ ok: true });

  const handlePost = async (request: any, reply: any) => {
    const auth = await authenticatePatRequest(request.headers.authorization);
    if (!auth.ok) {
      return reply.status(auth.status).send({
        jsonrpc: '2.0',
        id: null,
        error: { code: auth.status === 503 ? -32000 : -32001, message: auth.message },
      });
    }

    const { pat, user } = auth;
    const rpc = (request.body || {}) as { jsonrpc?: string; id?: any; method?: string; params?: any };
    const rpcId = rpc.id ?? null;

    const incomingSessionId = request.headers['mcp-session-id'];
    if (typeof incomingSessionId === 'string' && incomingSessionId.trim()) {
      reply.header('Mcp-Session-Id', incomingSessionId.trim());
    }

    if (rpc.method === 'notifications/initialized') {
      return reply.status(202).send();
    }
    if (rpc.method === 'ping') {
      return { jsonrpc: '2.0', id: rpcId, result: {} };
    }
    if (rpc.method === 'initialize') {
      const requestedVersion = typeof rpc.params?.protocolVersion === 'string' ? rpc.params.protocolVersion : '';
      const supportedVersions = new Set(['2025-06-18', '2025-03-26', '2024-11-05']);
      const protocolVersion = supportedVersions.has(requestedVersion) ? requestedVersion : '2025-03-26';
      reply.header('Mcp-Session-Id', crypto.randomUUID());
      return {
        jsonrpc: '2.0',
        id: rpcId,
        result: {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: 'openscript-mcp', version: '0.2.0' },
        },
      };
    }
    if (rpc.method === 'tools/list') {
      return { jsonrpc: '2.0', id: rpcId, result: { tools: MCP_TOOLS } };
    }
    if (rpc.method !== 'tools/call') {
      return {
        jsonrpc: '2.0',
        id: rpcId,
        error: { code: -32601, message: `Method not found: ${rpc.method || 'unknown'}` },
      };
    }

    const toolName = String(rpc.params?.name || '');
    const args = (rpc.params?.arguments || {}) as Record<string, any>;
    if (!PatService.checkRateLimit(pat.id, WRITE_TOOLS.has(toolName))) {
      return reply.status(429).send({
        jsonrpc: '2.0',
        id: rpcId,
        error: { code: -32002, message: 'Rate limit exceeded for Personal Access Token' },
      });
    }

    try {
      const payload = await executeMcpTool(toolName, args, pat, user);
      return {
        jsonrpc: '2.0',
        id: rpcId,
        result: {
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        },
      };
    } catch (err: any) {
      return {
        jsonrpc: '2.0',
        id: rpcId,
        result: {
          content: [{ type: 'text', text: err?.message || 'Tool execution failed' }],
          isError: true,
        },
      };
    }
  };

  for (const mcpPath of ['/mcp', '/api/v1/mcp']) {
    server.get(mcpPath, handleGet);
    server.delete(mcpPath, handleDelete);
    server.post(mcpPath, handlePost);
  }

  // Public OpenAPI 3.1 schema for ChatGPT Custom GPT Actions
  server.get('/api/v1/ai/openapi.json', async (request) => {
    const proto = String(request.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
    const host = String(request.headers['x-forwarded-host'] || request.headers.host || 'openscript-api.onrender.com');
    return buildAiOpenApiSpec(`${proto}://${host}`);
  });

  const runRestTool = async (
    request: any,
    reply: any,
    toolName: string,
    args: Record<string, any>
  ) => {
    const auth = await authenticatePatRequest(request.headers.authorization);
    if (!auth.ok) {
      return reply.status(auth.status).send({ error: auth.message });
    }
    if (!PatService.checkRateLimit(auth.pat.id, WRITE_TOOLS.has(toolName))) {
      return reply.status(429).send({ error: 'Rate limit exceeded for Personal Access Token' });
    }
    try {
      return await executeMcpTool(toolName, args, auth.pat, auth.user);
    } catch (err: any) {
      const msg = err?.message || 'Request failed';
      const status = msg.startsWith('Forbidden:') ? 403 : msg.startsWith('Conflict:') ? 409 : msg.includes('not found') ? 404 : 400;
      return reply.status(status).send({ error: msg });
    }
  };

  server.get('/api/v1/ai/scripts', (req, rep) => runRestTool(req, rep, 'list_scripts', {}));
  server.get<{ Params: { documentId: string } }>('/api/v1/ai/scripts/:documentId/outline', (req, rep) =>
    runRestTool(req, rep, 'get_script_outline', { documentId: req.params.documentId })
  );
  server.get<{ Params: { documentId: string; sceneId: string } }>('/api/v1/ai/scripts/:documentId/scenes/:sceneId', (req, rep) =>
    runRestTool(req, rep, 'get_scene', { documentId: req.params.documentId, sceneId: req.params.sceneId })
  );
  server.get<{ Params: { documentId: string }; Querystring: { resolved?: string } }>('/api/v1/ai/scripts/:documentId/notes', (req, rep) =>
    runRestTool(req, rep, 'list_notes', {
      documentId: req.params.documentId,
      ...(req.query.resolved !== undefined ? { resolved: req.query.resolved === 'true' } : {}),
    })
  );
  server.post<{ Params: { documentId: string }; Body: Record<string, any> }>('/api/v1/ai/scripts/:documentId/notes', (req, rep) =>
    runRestTool(req, rep, 'add_note', { ...(req.body || {}), documentId: req.params.documentId })
  );
  server.post<{ Params: { documentId: string }; Body: Record<string, any> }>('/api/v1/ai/scripts/:documentId/takes', (req, rep) =>
    runRestTool(req, rep, 'propose_scene_take', { ...(req.body || {}), documentId: req.params.documentId })
  );
  server.post<{ Params: { documentId: string }; Body: Record<string, any> }>('/api/v1/ai/scripts/:documentId/write', (req, rep) =>
    runRestTool(req, rep, 'write_scene', { ...(req.body || {}), documentId: req.params.documentId })
  );
};
