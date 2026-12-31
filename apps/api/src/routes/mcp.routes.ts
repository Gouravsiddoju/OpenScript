import crypto from 'node:crypto';
import { FastifyPluginAsync } from 'fastify';
import { parseFountain, serializeFountain } from '@openscript/fountain';
import {
  CanonicalScreenplayDocumentSchema,
  CURRENT_TERMS_VERSION,
  isPlatformAdminRole,
  ScreenplayBlock,
  ensureSceneIds,
} from '@openscript/screenplay-schema';
import { PatRecord, PatScope, PatService } from '../services/pat.service';
import { ResilientStore } from '../services/store.service';
import { SceneRevisionService } from '../services/sceneRevision.service';
import { SceneLeaseService } from '../services/sceneLease.service';

interface SceneSlice {
  sceneId: string;
  index: number;
  heading: string;
  startIdx: number;
  endIdx: number;
  blocks: ScreenplayBlock[];
}

function sliceScenes(blocks: ScreenplayBlock[]): SceneSlice[] {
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
    }
  });

  if (current) {
    (current as SceneSlice).endIdx = blocks.length;
    scenes.push(current);
  }
  return scenes;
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
    description: 'List screenplay projects the user granted this token access to.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_script_outline',
    description: 'Get title, revisionNumber, and scene outline (sceneId, heading, wordCount) for a script.',
    inputSchema: {
      type: 'object',
      properties: { documentId: { type: 'string' } },
      required: ['documentId'],
    },
  },
  {
    name: 'get_scene',
    description: 'Read a specific scene in Fountain format along with its revisionNumber and open notes.',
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
      'Smart write: writes directly onto the paper when the script/scene is empty; when user-written content exists, creates a reviewable Scene Take by default unless directOverwrite=true with scripts:write scope and expectedRevisionNumber.',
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
];

const WRITE_TOOLS = new Set(['add_note', 'propose_scene_take', 'write_scene']);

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
        payload = {
          scripts: filtered.map((p: any) => ({
            id: p.id,
            title: p.name,
            updatedAt: p.updatedAt,
          })),
        };
      } else if (toolName === 'get_script_outline') {
        requireScope(pat, 'scripts:read');
        const { doc } = await assertDocAccess(String(args.documentId), ['owner', 'co-writer', 'commenter', 'reader']);
        const rawBlocks = Array.isArray((doc.contentJson as any)?.content) ? (doc.contentJson as any).content : [];
        const { blocks } = ensureSceneIds(rawBlocks);
        const scenes = sliceScenes(blocks).map((s) => ({
          sceneId: s.sceneId,
          index: s.index,
          heading: s.heading,
          isEmpty: isSceneEmpty(s),
          wordCount: s.blocks.map((b) => b.text || '').join(' ').trim().split(/\s+/).filter(Boolean).length,
        }));
        payload = {
          documentId: doc.id,
          projectId: doc.projectId,
          title: doc.title,
          revisionNumber: doc.revisionNumber,
          isEmpty: isScriptContentEmpty(blocks),
          scenes,
        };
      } else if (toolName === 'get_scene') {
        requireScope(pat, 'scripts:read');
        const { doc } = await assertDocAccess(String(args.documentId), ['owner', 'co-writer', 'commenter', 'reader']);
        const rawBlocks = Array.isArray((doc.contentJson as any)?.content) ? (doc.contentJson as any).content : [];
        const { blocks } = ensureSceneIds(rawBlocks);
        const scene = sliceScenes(blocks).find((s) => s.sceneId === String(args.sceneId));
        if (!scene) throw new Error('Scene not found');
        payload = {
          documentId: doc.id,
          sceneId: scene.sceneId,
          heading: scene.heading,
          revisionNumber: doc.revisionNumber,
          isEmpty: isSceneEmpty(scene),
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
          const parsedBlocks = ensureSceneIds(parseFountain(fountainText)).blocks;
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
          const nextAst = CanonicalScreenplayDocumentSchema.parse({
            schemaVersion: 2,
            id: doc.id,
            projectId: resolvedProjectId,
            revisionNumber: doc.revisionNumber,
            metadata: existingMeta,
            content: nextBlocks,
          });
          const saveRes = await ResilientStore.saveDocument(
            doc.id,
            resolvedProjectId,
            doc.title,
            nextAst,
            doc.revisionNumber,
            user.id
          );
          if (saveRes.isConflict) {
            throw new Error('Conflict: Script was modified concurrently. Please re-read and retry.');
          }
          payload = {
            mode: 'direct',
            reason: 'empty_target',
            newRevisionNumber: saveRes.doc?.revisionNumber ?? doc.revisionNumber + 1,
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

          const parsedBlocks = ensureSceneIds(parseFountain(fountainText)).blocks;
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
          payload = {
            mode: 'direct',
            reason: 'explicit_overwrite',
            newRevisionNumber: saveRes.doc?.revisionNumber ?? args.expectedRevisionNumber + 1,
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
      reply.header('Mcp-Session-Id', crypto.randomUUID());
      return {
        jsonrpc: '2.0',
        id: rpcId,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'openscript-mcp', version: '0.1.0' },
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
