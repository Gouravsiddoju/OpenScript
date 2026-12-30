import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../server';
import { EmailService } from '../services/email.service';
import { ResilientStore } from '../services/store.service';
import { createCollabServer } from '../collab/server';
import * as Y from 'yjs';
import { createTestUser } from './utils/test-credentials';

const SCENE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SCENE_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('Scene Revisions ("Takes"), Revisions Mode Enforcement & Rollback E2E', () => {
  let server: FastifyInstance;
  let ownerToken: string;
  let coWriterToken: string;
  let readerToken: string;
  let projectId: string;
  let documentId: string;
  let take1Id: string;
  let staleTakeId: string;
  let originalSnapshotId: string;
  let ownerCredentials: ReturnType<typeof createTestUser>;
  let coWriterCredentials: ReturnType<typeof createTestUser>;
  let readerCredentials: ReturnType<typeof createTestUser>;

  beforeAll(async () => {
    vi.spyOn(EmailService, 'sendInviteEmail').mockResolvedValue(true);
    vi.spyOn(EmailService, 'sendInviteConfirmationEmail').mockResolvedValue(true);
    server = buildServer();
    await server.ready();

    ownerCredentials = createTestUser('owner', 'Director');
    coWriterCredentials = createTestUser('cowriter', 'CoWriter');
    readerCredentials = createTestUser('reader', 'Reader');
  });

  afterAll(async () => {
    await server.close();
    vi.restoreAllMocks();
  });

  it('1. Sets up owner, co-writer, reader, and a 2-scene screenplay defaulting to Revisions Mode', async () => {

    const regOwner = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: ownerCredentials.email, password: ownerCredentials.password, displayName: ownerCredentials.displayName, acceptedTerms: true },
    });
    expect(regOwner.statusCode).toBe(201);
    const ownerData = JSON.parse(regOwner.body);
    ownerToken = ownerData.token;
    await ResilientStore.updateUserPlanAndCredits(ownerData.user.id, { planTier: 'studio' });

    const regCo = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: coWriterCredentials.email, password: coWriterCredentials.password, displayName: coWriterCredentials.displayName, acceptedTerms: true },
    });
    expect(regCo.statusCode).toBe(201);
    coWriterToken = JSON.parse(regCo.body).token;

    const regReader = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: readerCredentials.email, password: readerCredentials.password, displayName: readerCredentials.displayName, acceptedTerms: true },
    });
    expect(regReader.statusCode).toBe(201);
    readerToken = JSON.parse(regReader.body).token;

    const projRes = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { name: 'Revisions Test Script', description: 'E2E test' },
    });
    expect(projRes.statusCode).toBe(201);
    projectId = JSON.parse(projRes.body).project.id;

    // Owner invites co-writer before join
    await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/collaborators`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { email: coWriterCredentials.email, role: 'co-writer' },
    });

    // Co-writer and reader join
    const joinCo = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/join`,
      headers: { authorization: `Bearer ${coWriterToken}` },
      payload: { role: 'co-writer' },
    });
    expect(joinCo.statusCode).toBe(200);

    await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/collaborators`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { email: readerCredentials.email, role: 'reader' },
    });

    const joinReader = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/join`,
      headers: { authorization: `Bearer ${readerToken}` },
      payload: { role: 'reader' },
    });
    expect(joinReader.statusCode).toBe(200);

    // Create document via project documents endpoint, then populate 2 scenes as owner
    const docRes = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/documents`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        title: 'Revisions Test Script',
      },
    });
    expect(docRes.statusCode).toBe(201);
    documentId = JSON.parse(docRes.body).document.id;

    const initPatchRes = await server.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        revisionNumber: 1,
        content: {
          schemaVersion: 2,
          id: documentId,
          projectId,
          revisionNumber: 1,
          metadata: {
            title: 'Revisions Test Script',
            credit: 'written by',
            authors: ['Director'],
            draftLabel: 'First Draft',
            draftColor: 'White',
            isLocked: false,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          content: [
            { id: crypto.randomUUID(), type: 'sceneHeading', text: 'INT. LAB - NIGHT', sceneId: SCENE_A },
            { id: crypto.randomUUID(), type: 'action', text: 'Original lab action.' },
            { id: crypto.randomUUID(), type: 'sceneHeading', text: 'EXT. ROOF - DAWN', sceneId: SCENE_B },
            { id: crypto.randomUUID(), type: 'action', text: 'Untouched roof scene.' },
          ],
        },
      },
    });
    expect(initPatchRes.statusCode).toBe(200);

    const modeRes = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${documentId}/collab-mode`,
      headers: { authorization: `Bearer ${coWriterToken}` },
    });
    expect(modeRes.statusCode).toBe(200);
    expect(JSON.parse(modeRes.body).mode).toBe('revisions');
  });

  it('2. Enforces Revisions Mode: co-writer cannot mutate canonical screenplay via REST or Hocuspocus', async () => {
    const patchRes = await server.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${coWriterToken}` },
      payload: {
        revisionNumber: 1,
        content: {
          schemaVersion: 2,
          id: documentId,
          projectId,
          revisionNumber: 1,
          metadata: {
            title: 'Hacked',
            credit: 'written by',
            authors: ['CoWriter'],
            draftLabel: 'First Draft',
            draftColor: 'White',
            isLocked: false,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          content: [
            { id: crypto.randomUUID(), type: 'sceneHeading', text: 'INT. LAB - NIGHT', sceneId: SCENE_A },
            { id: crypto.randomUUID(), type: 'action', text: 'Co-writer overwrite attempt.' },
          ],
        },
      },
    });
    expect(patchRes.statusCode).toBe(403);

    // Verify Hocuspocus onAuthenticate marks co-writer readOnly=true in Revisions Mode, and onStoreDocument rejects
    const collabServer = createCollabServer(0) as any;
    const connectionConfig: any = { readOnly: false };
    const authCtx = await collabServer.configuration.onAuthenticate({
      token: coWriterToken,
      documentName: documentId,
      connectionConfig,
    });
    expect(authCtx.user.role).toBe('co-writer');
    expect(connectionConfig.readOnly).toBe(true);

    const ydoc = new Y.Doc();
    await expect(
      collabServer.configuration.onStoreDocument({
        documentName: documentId,
        document: ydoc,
        context: authCtx,
      })
    ).rejects.toThrow(/Forbidden/);
  });

  it('3. Co-writer creates, edits, and submits a Take; Reader and non-owners are properly restricted', async () => {
    const readerAttempt = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/scene-revisions`,
      headers: { authorization: `Bearer ${readerToken}` },
      payload: {
        sceneId: SCENE_A,
        label: 'Reader take',
        blocksJson: [{ id: crypto.randomUUID(), type: 'sceneHeading', text: 'INT. LAB - NIGHT' }],
      },
    });
    expect(readerAttempt.statusCode).toBe(403);

    const takeBlocks = [
      { id: crypto.randomUUID(), type: 'sceneHeading', text: 'INT. LAB - NIGHT' },
      { id: crypto.randomUUID(), type: 'action', text: 'Co-writer revised lab action.' },
      { id: crypto.randomUUID(), type: 'character', text: 'MAYA' },
      { id: crypto.randomUUID(), type: 'dialogue', text: 'We isolate the core now.' },
    ];

    const createRes = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/scene-revisions`,
      headers: { authorization: `Bearer ${coWriterToken}` },
      payload: {
        sceneId: SCENE_A,
        label: 'Sharper dialogue take',
        description: 'Adds Maya cue',
        blocksJson: takeBlocks,
        baseSceneVersion: 1,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const createdTake = JSON.parse(createRes.body).take;
    take1Id = createdTake.id;
    expect(createdTake.status).toBe('draft');

    // Create a second Take at version 1 to test stale conflict detection later
    const staleCreateRes = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/scene-revisions`,
      headers: { authorization: `Bearer ${coWriterToken}` },
      payload: {
        sceneId: SCENE_A,
        label: 'Alternate take',
        blocksJson: [
          { id: crypto.randomUUID(), type: 'sceneHeading', text: 'INT. LAB - NIGHT' },
          { id: crypto.randomUUID(), type: 'action', text: 'Another take.' },
        ],
        baseSceneVersion: 1,
      },
    });
    expect(staleCreateRes.statusCode).toBe(201);
    staleTakeId = JSON.parse(staleCreateRes.body).take.id;

    // Co-writer updates draft Take
    const updateRes = await server.inject({
      method: 'PATCH',
      url: `/api/v1/scene-revisions/${take1Id}`,
      headers: { authorization: `Bearer ${coWriterToken}` },
      payload: { label: 'Sharper dialogue take v2' },
    });
    expect(updateRes.statusCode).toBe(200);
    expect(JSON.parse(updateRes.body).take.label).toBe('Sharper dialogue take v2');

    // Co-writer submits Take
    const submitRes = await server.inject({
      method: 'POST',
      url: `/api/v1/scene-revisions/${take1Id}/submit`,
      headers: { authorization: `Bearer ${coWriterToken}` },
    });
    expect(submitRes.statusCode).toBe(200);
    expect(JSON.parse(submitRes.body).take.status).toBe('submitted');

    // Co-writer cannot edit submitted Take or promote it
    const editSubmittedRes = await server.inject({
      method: 'PATCH',
      url: `/api/v1/scene-revisions/${take1Id}`,
      headers: { authorization: `Bearer ${coWriterToken}` },
      payload: { label: 'Should fail' },
    });
    expect(editSubmittedRes.statusCode).toBe(409);

    const coPromoteRes = await server.inject({
      method: 'POST',
      url: `/api/v1/scene-revisions/${take1Id}/promote`,
      headers: { authorization: `Bearer ${coWriterToken}` },
      payload: { expectedSceneVersion: 1, idempotencyKey: 'co-promote-attempt' },
    });
    expect(coPromoteRes.statusCode).toBe(403);
  });

  it('4. Owner promotes Take atomically, preserves surrounding scenes, and enforces idempotency + stale 409', async () => {
    const idempotencyKey = `promote-${Date.now()}`;
    const promoteRes = await server.inject({
      method: 'POST',
      url: `/api/v1/scene-revisions/${take1Id}/promote`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { expectedSceneVersion: 1, idempotencyKey },
    });
    expect(promoteRes.statusCode).toBe(200);
    const promo = JSON.parse(promoteRes.body);
    expect(promo.status).toBe('committed');
    expect(promo.previousSceneVersion).toBe(1);
    expect(promo.newSceneVersion).toBe(2);
    originalSnapshotId = promo.snapshotId;

    // Idempotent retry returns the exact same operation without advancing version
    const retryRes = await server.inject({
      method: 'POST',
      url: `/api/v1/scene-revisions/${take1Id}/promote`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { expectedSceneVersion: 1, idempotencyKey },
    });
    expect(retryRes.statusCode).toBe(200);
    expect(JSON.parse(retryRes.body).operationId).toBe(promo.operationId);

    // Canonical document has new Scene A and untouched Scene B
    const docRes = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    const content = JSON.parse(docRes.body).document.contentJson.content;
    expect(content.some((b: any) => b.text === 'We isolate the core now.')).toBe(true);
    expect(content.some((b: any) => b.text === 'Untouched roof scene.')).toBe(true);
    expect(content.some((b: any) => b.text === 'Original lab action.')).toBe(false);

    // Promoting stale Take with expectedSceneVersion: 1 fails with 409 Conflict
    const stalePromote = await server.inject({
      method: 'POST',
      url: `/api/v1/scene-revisions/${staleTakeId}/promote`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { expectedSceneVersion: 1, idempotencyKey: `stale-${Date.now()}` },
    });
    expect(stalePromote.statusCode).toBe(409);
  });

  it('5. Owner rolls back Scene A to the immutable snapshot and can toggle collabMode safely', async () => {
    const coRollback = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/scenes/${SCENE_A}/rollback`,
      headers: { authorization: `Bearer ${coWriterToken}` },
      payload: {
        snapshotId: originalSnapshotId,
        expectedSceneVersion: 2,
        idempotencyKey: 'co-rollback',
      },
    });
    expect(coRollback.statusCode).toBe(403);

    const rollbackRes = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/scenes/${SCENE_A}/rollback`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        snapshotId: originalSnapshotId,
        expectedSceneVersion: 2,
        idempotencyKey: `rollback-${Date.now()}`,
      },
    });
    expect(rollbackRes.statusCode).toBe(200);
    const rb = JSON.parse(rollbackRes.body);
    expect(rb.newSceneVersion).toBe(3);

    const docRes = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    const content = JSON.parse(docRes.body).document.contentJson.content;
    expect(content.some((b: any) => b.text === 'Original lab action.')).toBe(true);
    expect(content.some((b: any) => b.text === 'Untouched roof scene.')).toBe(true);

    // Main-script live editing is disabled for collaborators.
    const coModeAttempt = await server.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${documentId}/collab-mode`,
      headers: { authorization: `Bearer ${coWriterToken}` },
      payload: { mode: 'live', expectedModeVersion: 1 },
    });
    expect(coModeAttempt.statusCode).toBe(403);

    const modeChange = await server.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${documentId}/collab-mode`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { mode: 'live', expectedModeVersion: 1 },
    });
    expect(modeChange.statusCode).toBe(409);

    const revisionsMode = await server.inject({
      method: 'PATCH', url: `/api/v1/documents/${documentId}/collab-mode`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { mode: 'revisions', expectedModeVersion: 1 },
    });
    expect(revisionsMode.statusCode).toBe(200);
    expect(JSON.parse(revisionsMode.body).modeVersion).toBe(2);

    const staleModeChange = await server.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${documentId}/collab-mode`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { mode: 'revisions', expectedModeVersion: 1 },
    });
    expect(staleModeChange.statusCode).toBe(409);
  });
});
