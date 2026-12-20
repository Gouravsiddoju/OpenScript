import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../server';
import { ResilientStore } from '../services/store.service';
import { AuthService } from '../services/auth.service';
import { seedInternalAdminAccounts } from '../services/adminBootstrap.service';
import { CloudStorageService } from '../services/cloudStorage.service';
import { createTestUser, createAdminTestCredentials } from './utils/test-credentials';

const FREE_PW = 'FreePass123!';

describe('Draft Checkpoints API E2E (#238)', () => {
  let server: FastifyInstance;
  let superAuth: { token: string; user: any } | null = null;
  let freeAuth: { token: string; user: any };
  let proAuth: { token: string; user: any };
  let studioAuth: { token: string; user: any };
  let otherUserAuth: { token: string; user: any };
  let projectId: string;
  let documentId: string;
  const originalBootstrap = process.env.ADMIN_BOOTSTRAP_EMAILS;

  beforeAll(async () => {
    CloudStorageService.initialize();
    server = buildServer();
    await server.ready();

    const adminCredentials = createAdminTestCredentials('cpadmin');
    process.env.ADMIN_BOOTSTRAP_EMAILS = adminCredentials.email;
    await seedInternalAdminAccounts();
    const seeded = (await ResilientStore.findUserByEmail(adminCredentials.email))!;
    const setupToken = AuthService.generateSessionToken();
    await ResilientStore.createPasswordReset(
      seeded.id,
      AuthService.hashToken(setupToken),
      new Date(Date.now() + 3600_000)
    );
    const setupRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/reset-password',
      payload: { token: setupToken, newPassword: 'AdminPass123!' },
    });
    expect(setupRes.statusCode).toBe(200);
    const loginRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: adminCredentials.email, password: 'AdminPass123!' },
    });
    expect(loginRes.statusCode).toBe(200);
    superAuth = JSON.parse(loginRes.body);

    // Register free, pro, studio, and other users
    const freeCreds = createTestUser('cpfree', 'Free User');
    const proCreds = createTestUser('cppro', 'Pro User');
    const studioCreds = createTestUser('cpstudio', 'Studio User');
    const otherCreds = createTestUser('cpother', 'Other User');

    const freeRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: freeCreds.email, password: FREE_PW, displayName: freeCreds.displayName },
    });
    expect(freeRes.statusCode).toBe(201);
    freeAuth = JSON.parse(freeRes.body);

    const proRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: proCreds.email, password: FREE_PW, displayName: proCreds.displayName },
    });
    expect(proRes.statusCode).toBe(201);
    proAuth = JSON.parse(proRes.body);

    const studioRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: studioCreds.email, password: FREE_PW, displayName: studioCreds.displayName },
    });
    expect(studioRes.statusCode).toBe(201);
    studioAuth = JSON.parse(studioRes.body);

    const otherRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: otherCreds.email, password: FREE_PW, displayName: otherCreds.displayName },
    });
    expect(otherRes.statusCode).toBe(201);
    otherUserAuth = JSON.parse(otherRes.body);

    // Upgrade pro and studio via admin endpoint
    for (const [auth, tier] of [[proAuth, 'pro'], [studioAuth, 'studio']] as const) {
      const grantRes = await server.inject({
        method: 'PATCH',
        url: `/api/v1/admin/users/${auth.user.id}/plan`,
        headers: { authorization: `Bearer ${superAuth?.token}` },
        payload: { planTier: tier, reason: 'Test upgrade for checkpoint E2E' },
      });
      expect(grantRes.statusCode).toBe(200);
      const granted = JSON.parse(grantRes.body).user;
      expect(granted.planTier).toBe(tier);
      // Re-login so the session token resolves the upgraded planTier
      const reLoginRes = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email: auth.user.email, password: FREE_PW },
      });
      expect(reLoginRes.statusCode).toBe(200);
      const reLogged = JSON.parse(reLoginRes.body);
      auth.token = reLogged.token;
      auth.user = reLogged.user;
    }

    // Upgrade other user to pro so they can create checkpoints in their own project
    {
      const grantRes = await server.inject({
        method: 'PATCH',
        url: `/api/v1/admin/users/${otherUserAuth.user.id}/plan`,
        headers: { authorization: `Bearer ${superAuth?.token}` },
        payload: { planTier: 'pro', reason: 'Test upgrade for checkpoint E2E' },
      });
      expect(grantRes.statusCode).toBe(200);
      const reLoginRes = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email: otherUserAuth.user.email, password: FREE_PW },
      });
      expect(reLoginRes.statusCode).toBe(200);
      const reLogged = JSON.parse(reLoginRes.body);
      otherUserAuth.token = reLogged.token;
      otherUserAuth.user = reLogged.user;
    }

    // Create a project for the free user
    const projRes = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${freeAuth.token}` },
      payload: { name: 'Checkpoint Test Project', description: 'E2E test' },
    });
    expect(projRes.statusCode).toBe(201);
    projectId = JSON.parse(projRes.body).project.id;

    // Add pro and studio as collaborators so they can access the document
    for (const auth of [proAuth, studioAuth]) {
      const collabRes = await server.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/collaborators`,
        headers: { authorization: `Bearer ${freeAuth.token}` },
        payload: { email: auth.user.email, role: 'co-writer' },
      });
      expect(collabRes.statusCode).toBe(201);
    }

    // Create a document in the project
    const docRes = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/documents`,
      headers: { authorization: `Bearer ${freeAuth.token}` },
      payload: { title: 'Checkpoint Test Document' },
    });
    expect(docRes.statusCode).toBe(201);
    documentId = JSON.parse(docRes.body).document.id;
  });

  afterAll(async () => {
    if (originalBootstrap !== undefined) {
      process.env.ADMIN_BOOTSTRAP_EMAILS = originalBootstrap;
    } else {
      delete process.env.ADMIN_BOOTSTRAP_EMAILS;
    }
    await server.close();
  });

  it('1. Free user gets 403 when creating a checkpoint', async () => {
    const res = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/checkpoints`,
      headers: { authorization: `Bearer ${freeAuth.token}`, 'Content-Type': 'application/json' },
      payload: { name: 'Free Checkpoint' },
    });
    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).code).toBe('CHECKPOINT_PLAN_REQUIRED');
  });

  it('2. Pro user can create a named checkpoint', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/checkpoints`,
      headers: { authorization: `Bearer ${proAuth.token}`, 'Content-Type': 'application/json' },
      payload: { name: 'Act 1 Setup' },
    });
    expect(createRes.statusCode).toBe(201);
    const body = JSON.parse(createRes.body);
    expect(body.checkpoint.name).toBe('Act 1 Setup');
    expect(body.checkpoint.reason).toContain('Act 1 Setup');
    expect(body.checkpoint.revisionNumber).toBeGreaterThanOrEqual(1);
    expect(body.checkpoint.id).toBeTruthy();
    expect(body.checkpoint.createdAt).toBeTruthy();
  });

  it('3. Studio user can create a checkpoint and list checkpoints', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/checkpoints`,
      headers: { authorization: `Bearer ${studioAuth.token}`, 'Content-Type': 'application/json' },
      payload: { name: 'Studio Draft' },
    });
    expect(createRes.statusCode).toBe(201);

    const listRes = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${documentId}/checkpoints`,
      headers: { authorization: `Bearer ${studioAuth.token}` },
    });
    expect(listRes.statusCode).toBe(200);
    const listBody = JSON.parse(listRes.body);
    expect(Array.isArray(listBody.checkpoints)).toBe(true);
    expect(listBody.checkpoints.length).toBeGreaterThanOrEqual(2);
    const named = listBody.checkpoints.find((c: any) => c.name === 'Studio Draft');
    expect(named).toBeTruthy();
    expect(named.createdAt).toBeTruthy();
    expect(named.createdBy).toBeTruthy();
  });

  it('4. Checkpoint preview returns content snapshot without mutating document', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/checkpoints`,
      headers: { authorization: `Bearer ${proAuth.token}`, 'Content-Type': 'application/json' },
      payload: { name: 'Preview Checkpoint' },
    });
    expect(createRes.statusCode).toBe(201);
    const checkpointId = JSON.parse(createRes.body).checkpoint.id;

    const beforeDoc = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${proAuth.token}` },
    });
    const beforeRev = JSON.parse(beforeDoc.body).document.revisionNumber;

    const previewRes = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${documentId}/checkpoints/${checkpointId}`,
      headers: { authorization: `Bearer ${proAuth.token}` },
    });
    expect(previewRes.statusCode).toBe(200);
    const preview = JSON.parse(previewRes.body);
    expect(preview.checkpoint.id).toBe(checkpointId);
    expect(preview.checkpoint.contentSnapshot).toBeTruthy();

    const afterDoc = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${proAuth.token}` },
    });
    const afterRev = JSON.parse(afterDoc.body).document.revisionNumber;
    expect(afterRev).toBe(beforeRev);
  });

  it('5. Restore a checkpoint preserves current work as pre-restore snapshot and bumps revision', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/checkpoints`,
      headers: { authorization: `Bearer ${proAuth.token}`, 'Content-Type': 'application/json' },
      payload: { name: 'Restore Checkpoint' },
    });
    expect(createRes.statusCode).toBe(201);
    const checkpointId = JSON.parse(createRes.body).checkpoint.id;

    // Observe the current revision, then restore passing it for optimistic concurrency
    const docBefore = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${proAuth.token}` },
    });
    const revBefore = JSON.parse(docBefore.body).document.revisionNumber;

    const restoreRes = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/checkpoints/${checkpointId}/restore`,
      headers: { authorization: `Bearer ${proAuth.token}`, 'Content-Type': 'application/json' },
      payload: { expectedRevision: revBefore },
    });
    expect(restoreRes.statusCode).toBe(200);
    const restoreBody = JSON.parse(restoreRes.body);
    expect(restoreBody.success).toBe(true);
    expect(restoreBody.restored.preRestoreSnapshotId).toBeTruthy();
    expect(restoreBody.restored.revisionNumber).toBe(revBefore + 1);

    // The pre-restore snapshot should be listed as a checkpoint/revertable entry
    const listRes = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${documentId}/checkpoints`,
      headers: { authorization: `Bearer ${proAuth.token}` },
    });
    expect(listRes.statusCode).toBe(200);
    const list = JSON.parse(listRes.body).checkpoints;
    expect(list.some((c: any) => c.id === restoreBody.restored.preRestoreSnapshotId)).toBe(true);
  });

  it('5b. Restore with a stale expectedRevision returns 409 and does not mutate the document', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/checkpoints`,
      headers: { authorization: `Bearer ${proAuth.token}`, 'Content-Type': 'application/json' },
      payload: { name: 'Stale Revision Checkpoint' },
    });
    expect(createRes.statusCode).toBe(201);
    const checkpointId = JSON.parse(createRes.body).checkpoint.id;

    const docBefore = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${proAuth.token}` },
    });
    const currentRev = JSON.parse(docBefore.body).document.revisionNumber;

    // Simulate a concurrent edit: the owner saves to bump the revision
    const saveRes = await server.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${freeAuth.token}`, 'Content-Type': 'application/json' },
      payload: {
        revisionNumber: currentRev,
        content: JSON.parse(docBefore.body).document.contentJson,
        title: 'Concurrent Edit',
      },
    });
    expect(saveRes.statusCode).toBe(200);

    // Restore based on the pre-edit revision must be rejected with 409
    const staleRestore = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/checkpoints/${checkpointId}/restore`,
      headers: { authorization: `Bearer ${proAuth.token}`, 'Content-Type': 'application/json' },
      payload: { expectedRevision: currentRev }, // one behind the current revision
    });
    expect(staleRestore.statusCode).toBe(409);
    expect(JSON.parse(staleRestore.body).code).toBe('REVISION_CONFLICT');

    // Document must be unchanged by the rejected restore
    const docAfter = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${proAuth.token}` },
    });
    expect(JSON.parse(docAfter.body).document.revisionNumber).toBe(currentRev + 1);
  });

  it('5c. Restore snapshots the client-supplied current content (including unsaved edits)', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/checkpoints`,
      headers: { authorization: `Bearer ${proAuth.token}`, 'Content-Type': 'application/json' },
      payload: { name: 'Unsaved Snapshot Checkpoint' },
    });
    expect(createRes.statusCode).toBe(201);
    const checkpointId = JSON.parse(createRes.body).checkpoint.id;

    const docBefore = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${proAuth.token}` },
    });
    const revBefore = JSON.parse(docBefore.body).document.revisionNumber;

    // Client holds unsaved edits not yet persisted; supply them as currentContent
    const unsavedPayload = {
      ...(JSON.parse(docBefore.body).document.contentJson as any),
      content: [(JSON.parse(docBefore.body).document.contentJson as any).content, { type: 'action', text: 'UNSAVED EDIT THAT MUST BE PRESERVED' }].flat(),
    };

    const restoreRes = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/checkpoints/${checkpointId}/restore`,
      headers: { authorization: `Bearer ${proAuth.token}`, 'Content-Type': 'application/json' },
      payload: { expectedRevision: revBefore, currentContent: unsavedPayload },
    });
    expect(restoreRes.statusCode).toBe(200);
    const restoreBody = JSON.parse(restoreRes.body);

    // Fetch the pre-restore snapshot and confirm it contains the unsaved edit
    const snapshotRes = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${documentId}/checkpoints/${restoreBody.restored.preRestoreSnapshotId}`,
      headers: { authorization: `Bearer ${proAuth.token}` },
    });
    expect(snapshotRes.statusCode).toBe(200);
    const snap = JSON.parse(snapshotRes.body).checkpoint;
    const snapText = JSON.stringify(snap.contentSnapshot);
    expect(snapText).toContain('UNSAVED EDIT THAT MUST BE PRESERVED');
  });

  it('6. Free user gets 403 when restoring a checkpoint', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/checkpoints`,
      headers: { authorization: `Bearer ${proAuth.token}`, 'Content-Type': 'application/json' },
      payload: { name: 'Free Restore Checkpoint' },
    });
    expect(createRes.statusCode).toBe(201);
    const checkpointId = JSON.parse(createRes.body).checkpoint.id;

    const restoreRes = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/checkpoints/${checkpointId}/restore`,
      headers: { authorization: `Bearer ${freeAuth.token}` },
    });
    expect(restoreRes.statusCode).toBe(403);
    expect(JSON.parse(restoreRes.body).code).toBe('CHECKPOINT_PLAN_REQUIRED');
  });

  it('7. Cross-project checkpoint access is rejected', async () => {
    // Create a second project owned by the other user
    const otherProjRes = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${otherUserAuth.token}` },
      payload: { name: 'Other Project', description: 'E2E test' },
    });
    expect(otherProjRes.statusCode).toBe(201);
    const otherProjectId = JSON.parse(otherProjRes.body).project.id;

    const otherDocRes = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${otherProjectId}/documents`,
      headers: { authorization: `Bearer ${otherUserAuth.token}` },
      payload: { title: 'Other Document' },
    });
    expect(otherDocRes.statusCode).toBe(201);
    const otherDocId = JSON.parse(otherDocRes.body).document.id;

    // Other user creates a checkpoint in their own doc
    const otherCreateRes = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${otherDocId}/checkpoints`,
      headers: { authorization: `Bearer ${otherUserAuth.token}`, 'Content-Type': 'application/json' },
      payload: { name: 'Other Checkpoint' },
    });
    expect(otherCreateRes.statusCode).toBe(201);
    const otherCheckpointId = JSON.parse(otherCreateRes.body).checkpoint.id;

    // Free user (not a member of other project) tries to list/review/restore -> 403 or 404
    const listRes = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${otherDocId}/checkpoints`,
      headers: { authorization: `Bearer ${freeAuth.token}` },
    });
    expect(listRes.statusCode).toBeGreaterThanOrEqual(401);
    expect(listRes.statusCode).toBeLessThanOrEqual(403);

    const restoreRes = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${otherDocId}/checkpoints/${otherCheckpointId}/restore`,
      headers: { authorization: `Bearer ${freeAuth.token}` },
    });
    expect(restoreRes.statusCode).toBeGreaterThanOrEqual(401);
    expect(restoreRes.statusCode).toBeLessThanOrEqual(403);
  });

  it('8. Listing checkpoints requires document access (enforced server-side)', async () => {
    const noAuthRes = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${documentId}/checkpoints`,
    });
    expect(noAuthRes.statusCode).toBe(401);
  });
});
