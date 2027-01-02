import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../server';
import { ResilientStore } from '../services/store.service';
import { createTestUser } from './utils/test-credentials';

describe('OpenScript MCP Server & PAT Security E2E', () => {
  let server: FastifyInstance;
  let userToken = '';
  let userId = '';
  let proj1Id = '';
  let proj2Id = '';
  let emptyDocId = '';
  let writtenDocId = '';
  let writtenSceneId = '';

  beforeAll(async () => {
    server = buildServer();
    await server.ready();

    const creds = createTestUser('mcp_pat_writer');
    const regRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { ...creds, acceptedTerms: true },
    });
    const regBody = JSON.parse(regRes.body);
    userToken = regBody.token;
    userId = regBody.user.id;

    // 1. Create an empty project/document
    const p1Res = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${userToken}` },
      payload: { name: 'Blank AI Script', description: 'Empty test script' },
    });
    proj1Id = JSON.parse(p1Res.body).project.id;
    const d1Create = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${proj1Id}/documents`,
      headers: { authorization: `Bearer ${userToken}` },
      payload: { title: 'Blank AI Script' },
    });
    const doc1 = JSON.parse(d1Create.body).document;
    emptyDocId = doc1.id;
    await server.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${emptyDocId}`,
      headers: { authorization: `Bearer ${userToken}` },
      payload: {
        revisionNumber: doc1.revisionNumber,
        title: 'Blank AI Script',
        content: {
          ...doc1.contentJson,
          content: [],
        },
      },
    });

    // 2. Create a user-written project/document
    const p2Res = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${userToken}` },
      payload: { name: 'User Written Script', description: 'Has user content' },
    });
    proj2Id = JSON.parse(p2Res.body).project.id;
    const d2Create = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${proj2Id}/documents`,
      headers: { authorization: `Bearer ${userToken}` },
      payload: { title: 'User Written Script' },
    });
    const doc2 = JSON.parse(d2Create.body).document;
    writtenDocId = doc2.id;
    const writtenSceneUuid = '11111111-1111-4111-8111-111111111111';
    const patchRes = await server.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${writtenDocId}`,
      headers: { authorization: `Bearer ${userToken}` },
      payload: {
        revisionNumber: doc2.revisionNumber,
        title: 'User Written Script',
        content: {
          ...doc2.contentJson,
          content: [
            {
              id: writtenSceneUuid,
              sceneId: writtenSceneUuid,
              type: 'sceneHeading',
              text: 'INT. STUDIO - NIGHT',
            },
            {
              id: '22222222-2222-4222-8222-222222222222',
              sceneId: writtenSceneUuid,
              type: 'action',
              text: 'A writer types steadily at a glowing desk.',
            },
          ],
        },
      },
    });
    expect(patchRes.statusCode).toBe(200);
    writtenSceneId = writtenSceneUuid;
  });

  afterAll(async () => {
    await ResilientStore.setSystemSetting('enable_mcp_pat', true, null);
    await server.close();
  });

  it('creates, lists, and enforces PAT security boundaries', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/v1/tokens',
      headers: { authorization: `Bearer ${userToken}` },
      payload: {
        name: 'Antigravity Safe Token',
        scopes: ['scripts:read', 'notes:write', 'takes:write'],
        allowedProjectIds: [proj1Id, proj2Id],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const { token: pat, record } = JSON.parse(createRes.body);
    expect(pat.startsWith('os_pat_')).toBe(true);

    // Listing does not leak raw token or tokenHash
    const listRes = await server.inject({
      method: 'GET',
      url: '/api/v1/tokens',
      headers: { authorization: `Bearer ${userToken}` },
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.body).not.toContain(pat);
    expect(listRes.body).not.toContain('tokenHash');

    // PAT cannot access admin endpoints
    const adminRes = await server.inject({
      method: 'GET',
      url: '/api/v1/admin/settings',
      headers: { authorization: `Bearer ${pat}` },
    });
    expect(adminRes.statusCode).toBe(401);

    // Session JWT cannot call /mcp directly (must use PAT)
    const jwtMcpRes = await server.inject({
      method: 'POST',
      url: '/mcp',
      headers: { authorization: `Bearer ${userToken}` },
      payload: { jsonrpc: '2.0', id: 1, method: 'initialize' },
    });
    expect(jwtMcpRes.statusCode).toBe(401);

    // Initialize + list_scripts via MCP
    const initRes = await server.inject({
      method: 'POST',
      url: '/mcp',
      headers: { authorization: `Bearer ${pat}` },
      payload: { jsonrpc: '2.0', id: 1, method: 'initialize' },
    });
    expect(initRes.statusCode).toBe(200);
    expect(JSON.parse(initRes.body).result.serverInfo.name).toBe('openscript-mcp');

    // Also verify /api/v1/mcp (used via Cloudflare Pages /api/* proxy) serves tools/list
    const proxyToolsRes = await server.inject({
      method: 'POST',
      url: '/api/v1/mcp',
      headers: { authorization: `Bearer ${pat}` },
      payload: { jsonrpc: '2.0', id: 101, method: 'tools/list' },
    });
    expect(proxyToolsRes.statusCode).toBe(200);
    const toolNames = JSON.parse(proxyToolsRes.body).result.tools.map((t: { name: string }) => t.name);
    expect(toolNames).toContain('list_scripts');

    // Smart write on empty script -> writes directly onto paper
    const emptyWriteRes = await server.inject({
      method: 'POST',
      url: '/mcp',
      headers: { authorization: `Bearer ${pat}` },
      payload: {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'write_scene',
          arguments: {
            documentId: emptyDocId,
            fountainText: 'INT. COFFEE SHOP - MORNING\n\nSteam rises from two espresso cups.',
          },
        },
      },
    });
    const emptyWriteResult = JSON.parse(JSON.parse(emptyWriteRes.body).result.content[0].text);
    expect(emptyWriteResult.mode).toBe('direct');
    expect(emptyWriteResult.reason).toBe('empty_target');

    // Smart write on user-written scene -> creates a Scene Take instead of overwriting!
    const takeWriteRes = await server.inject({
      method: 'POST',
      url: '/mcp',
      headers: { authorization: `Bearer ${pat}` },
      payload: {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'write_scene',
          arguments: {
            documentId: writtenDocId,
            sceneId: writtenSceneId,
            summary: 'Punch up opening action',
            fountainText: 'INT. STUDIO - DAY\n\nRain taps the skylight while Gourav outlines.',
          },
        },
      },
    });
    const takeWriteResult = JSON.parse(JSON.parse(takeWriteRes.body).result.content[0].text);
    expect(takeWriteResult.mode).toBe('take');
    expect(takeWriteResult.status).toBe('submitted');

    // Direct overwrite without scripts:write scope is rejected
    const forbiddenDirectRes = await server.inject({
      method: 'POST',
      url: '/mcp',
      headers: { authorization: `Bearer ${pat}` },
      payload: {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'write_scene',
          arguments: {
            documentId: writtenDocId,
            sceneId: writtenSceneId,
            directOverwrite: true,
            expectedRevisionNumber: 1,
            fountainText: 'INT. STUDIO - DAY\n\nOverwrite attempt.',
          },
        },
      },
    });
    expect(JSON.parse(forbiddenDirectRes.body).result.isError).toBe(true);

    // Revoking token immediately blocks /mcp
    const revokeRes = await server.inject({
      method: 'DELETE',
      url: `/api/v1/tokens/${record.id}`,
      headers: { authorization: `Bearer ${userToken}` },
    });
    expect(revokeRes.statusCode).toBe(200);

    const afterRevokeRes = await server.inject({
      method: 'POST',
      url: '/mcp',
      headers: { authorization: `Bearer ${pat}` },
      payload: { jsonrpc: '2.0', id: 5, method: 'tools/list' },
    });
    expect(afterRevokeRes.statusCode).toBe(401);
  });

  it('respects the enable_mcp_pat Admin kill switch', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/v1/tokens',
      headers: { authorization: `Bearer ${userToken}` },
      payload: { name: 'Kill Switch Test', scopes: ['scripts:read'] },
    });
    const { token: pat } = JSON.parse(createRes.body);

    await ResilientStore.setSystemSetting('enable_mcp_pat', false, null);

    const blockedMcp = await server.inject({
      method: 'POST',
      url: '/mcp',
      headers: { authorization: `Bearer ${pat}` },
      payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });
    expect(blockedMcp.statusCode).toBe(503);

    const blockedCreate = await server.inject({
      method: 'POST',
      url: '/api/v1/tokens',
      headers: { authorization: `Bearer ${userToken}` },
      payload: { name: 'Blocked', scopes: ['scripts:read'] },
    });
    expect(blockedCreate.statusCode).toBe(403);
  });

  it('supports strict Streamable HTTP headers/methods and ChatGPT OpenAPI REST endpoints', async () => {
    await ResilientStore.setSystemSetting('enable_mcp_pat', true, null);

    const createRes = await server.inject({
      method: 'POST',
      url: '/api/v1/tokens',
      headers: { authorization: `Bearer ${userToken}` },
      payload: {
        name: 'ChatGPT Custom GPT',
        scopes: ['scripts:read', 'notes:write', 'takes:write'],
        allowedProjectIds: [proj2Id],
      },
    });
    const { token: pat } = JSON.parse(createRes.body);

    const getMcp = await server.inject({ method: 'GET', url: '/mcp' });
    expect(getMcp.statusCode).toBe(405);

    const delMcp = await server.inject({ method: 'DELETE', url: '/mcp' });
    expect(delMcp.statusCode).toBe(200);

    const initRes = await server.inject({
      method: 'POST',
      url: '/mcp',
      headers: { authorization: `Bearer ${pat}` },
      payload: { jsonrpc: '2.0', id: 1, method: 'initialize' },
    });
    expect(initRes.statusCode).toBe(200);
    expect(typeof initRes.headers['mcp-session-id']).toBe('string');

    const openapiRes = await server.inject({ method: 'GET', url: '/api/v1/ai/openapi.json' });
    expect(openapiRes.statusCode).toBe(200);
    const spec = JSON.parse(openapiRes.body);
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.paths['/api/v1/ai/scripts/{documentId}/write']).toBeDefined();

    const scriptsRes = await server.inject({
      method: 'GET',
      url: '/api/v1/ai/scripts',
      headers: { authorization: `Bearer ${pat}` },
    });
    expect(scriptsRes.statusCode).toBe(200);
    const scriptsBody = JSON.parse(scriptsRes.body);
    expect(scriptsBody.scripts.map((s: any) => s.id)).toEqual([proj2Id]);

    const writeRestRes = await server.inject({
      method: 'POST',
      url: `/api/v1/ai/scripts/${writtenDocId}/write`,
      headers: { authorization: `Bearer ${pat}` },
      payload: {
        sceneId: writtenSceneId,
        summary: 'ChatGPT Action Take',
        fountainText: 'INT. STUDIO - DAY\n\nNew take proposed from ChatGPT Action.',
      },
    });
    expect(writeRestRes.statusCode).toBe(200);
    expect(JSON.parse(writeRestRes.body).mode).toBe('take');
  });

  it('supports create_script, get_full_script (with preamble), delete_scene, update_script_metadata, and protocol negotiation', async () => {
    await ResilientStore.setSystemSetting('enable_mcp_pat', true, null);

    // Register a fresh user so the Free-plan 3-project limit is not hit by earlier tests
    const writer2Creds = createTestUser('mcp_pat_writer2');
    const reg2Res = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { ...writer2Creds, acceptedTerms: true },
    });
    const reg2Body = JSON.parse(reg2Res.body);
    const writer2Token = reg2Body.token;
    const writer2Id = reg2Body.user.id;

    // Create an orphaned project with no document to verify list_scripts filters it out
    await ResilientStore.createProject('Orphaned Draft', '', writer2Id);

    const tokenRes = await server.inject({
      method: 'POST',
      url: '/api/v1/tokens',
      headers: { authorization: `Bearer ${writer2Token}` },
      payload: {
        name: 'Full Writer PAT',
        scopes: ['scripts:read', 'scripts:write', 'takes:write', 'notes:write'],
        allowedProjectIds: [],
      },
    });
    expect(tokenRes.statusCode).toBe(201);
    const { token: writerPat } = JSON.parse(tokenRes.body);

    const initNegotiated = await server.inject({
      method: 'POST',
      url: '/api/v1/mcp',
      headers: { authorization: `Bearer ${writerPat}` },
      payload: { jsonrpc: '2.0', id: 10, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
    });
    expect(initNegotiated.statusCode).toBe(200);
    expect(JSON.parse(initNegotiated.body).result.protocolVersion).toBe('2025-03-26');

    const callTool = async (name: string, args: Record<string, any>) => {
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/mcp',
        headers: { authorization: `Bearer ${writerPat}` },
        payload: { jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name, arguments: args } },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.error).toBeUndefined();
      return JSON.parse(body.result.content[0].text);
    };

    const listBefore = await callTool('list_scripts', {});
    expect(listBefore.scripts).toEqual([]);

    const created = await callTool('create_script', {
      title: 'MCP Created Script',
      fountainText: [
        'Title: Monsoon Nights',
        'Credit: written by',
        'Author: Gourav Siddoju',
        '',
        '> FADE IN:',
        '',
        'INT. CAFE - DAY',
        '',
        'ABHI',
        'Super. Nenu kuda ostha ee saari.',
        '',
        'EXT. STREET - NIGHT',
        '',
        'Rain pours down.',
      ].join('\n'),
    });
    expect(created.title).toBe('Monsoon Nights');
    expect(created.sceneCount).toBe(2);
    expect(created.warnings).toEqual([]);

    const listAfter = await callTool('list_scripts', {});
    expect(listAfter.scripts.some((s: any) => s.title === 'Orphaned Draft')).toBe(false);
    expect(listAfter.scripts[0]).toHaveProperty('sceneCount', 2);
    expect(listAfter.scripts[0]).toHaveProperty('isEmpty', false);
    expect(listAfter.scripts[0]).toHaveProperty('scopes');

    const full = await callTool('get_full_script', { documentId: created.documentId });
    expect(full.hasPreamble).toBe(true);
    expect(full.fountainText).toContain('> FADE IN:');
    expect(full.fountainText).toContain('Super. Nenu kuda ostha ee saari.');
    expect(full.scenes).toHaveLength(2);

    const updatedMeta = await callTool('update_script_metadata', {
      documentId: created.documentId,
      expectedRevisionNumber: full.revisionNumber,
      draftLabel: 'Blue Revision',
      logline: 'A writer discovers his script edits reality in real time.',
      genreTags: ['Drama', 'Thriller'],
      beatSummaries: { '1': 'Opening cafe beat' },
      writersRoom: {
        characters: [{ id: 'char-abhi', name: 'ABHI', roleType: 'protagonist' }],
      },
    });
    expect(updatedMeta.metadata.draftLabel).toBe('Blue Revision');
    expect(updatedMeta.metadata.writersRoom.pitch.logline).toBe(
      'A writer discovers his script edits reality in real time.'
    );
    expect(updatedMeta.metadata.writersRoom.pitch.genreTags).toEqual(['Drama', 'Thriller']);
    expect(updatedMeta.metadata.writersRoom.characters[0].name).toBe('ABHI');
    expect(updatedMeta.metadata.beatSummaries['1']).toBe('Opening cafe beat');

    const inserted = await callTool('insert_scene', {
      documentId: created.documentId,
      afterSceneId: full.scenes[0].sceneId,
      fountainText: 'INT. BOOKSTORE - DAY\n\nDust motes float in sunlight.',
      expectedRevisionNumber: updatedMeta.newRevisionNumber,
    });
    expect(inserted.sceneCount).toBe(3);
    expect(inserted.scenes[1].heading).toBe('INT. BOOKSTORE - DAY');

    const reordered = await callTool('reorder_scenes', {
      documentId: created.documentId,
      fromIndex: 1,
      toIndex: 2,
      expectedRevisionNumber: inserted.newRevisionNumber,
    });
    expect(reordered.scenes[2].heading).toBe('INT. BOOKSTORE - DAY');

    const merged = await callTool('delete_scene', {
      documentId: created.documentId,
      sceneId: reordered.scenes[1].sceneId,
      mergeIntoPrevious: true,
      expectedRevisionNumber: reordered.newRevisionNumber,
    });
    expect(merged.sceneCount).toBe(2);

    const afterMerge = await callTool('get_full_script', { documentId: created.documentId });
    expect(afterMerge.fountainText).toContain('Rain pours down.');
  });
});
