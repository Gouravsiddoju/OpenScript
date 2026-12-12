import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../server';
import { EmailService } from '../services/email.service';
import { createTestUser } from './utils/test-credentials';

const SCENE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SCENE_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('Live Mode Server-Authoritative Scene Leases E2E', () => {
  let server: FastifyInstance;
  let ownerToken: string;
  let writer2Token: string;
  let projectId: string;
  let documentId: string;
  let ownerCredentials: ReturnType<typeof createTestUser>;
  let writer2Credentials: ReturnType<typeof createTestUser>;

  beforeAll(async () => {
    vi.spyOn(EmailService, 'sendInviteEmail').mockResolvedValue(true);
    vi.spyOn(EmailService, 'sendInviteConfirmationEmail').mockResolvedValue(true);
    server = buildServer();
    await server.ready();

    ownerCredentials = createTestUser('lease_owner', 'Owner');
    writer2Credentials = createTestUser('lease_w2', 'Writer2');
  });

  afterAll(async () => {
    await server.close();
    vi.restoreAllMocks();
  });

  it('1. Rejects lease acquisition in Revisions Mode, then enables Live Mode for concurrent scene leases', async () => {
    const regOwner = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: ownerCredentials.email, password: ownerCredentials.password, displayName: ownerCredentials.displayName },
    });
    ownerToken = JSON.parse(regOwner.body).token;

    const regW2 = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: writer2Credentials.email, password: writer2Credentials.password, displayName: writer2Credentials.displayName },
    });
    writer2Token = JSON.parse(regW2.body).token;

    const projRes = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { name: 'Lease Test Script' },
    });
    projectId = JSON.parse(projRes.body).project.id;

    await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/join`,
      headers: { authorization: `Bearer ${writer2Token}` },
      payload: { role: 'co-writer' },
    });

    const docRes = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/documents`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { title: 'Lease Test Script' },
    });
    documentId = JSON.parse(docRes.body).document.id;

    // Leases blocked in Revisions Mode
    const revModeAttempt = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/scenes/${SCENE_A}/lease`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(revModeAttempt.statusCode).toBe(409);

    // Owner enables Live Mode
    const modeRes = await server.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${documentId}/collab-mode`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { mode: 'live', expectedModeVersion: 1 },
    });
    expect(modeRes.statusCode).toBe(200);

    // Owner acquires SCENE_A; Writer2 cannot acquire SCENE_A (409) but can acquire SCENE_B (200)
    const ownerLeaseA = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/scenes/${SCENE_A}/lease`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { ttlMs: 30000 },
    });
    expect(ownerLeaseA.statusCode).toBe(200);
    const ownerLeaseToken = JSON.parse(ownerLeaseA.body).leaseToken;
    expect(ownerLeaseToken).toBeTruthy();

    const w2ConflictA = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/scenes/${SCENE_A}/lease`,
      headers: { authorization: `Bearer ${writer2Token}` },
    });
    expect(w2ConflictA.statusCode).toBe(409);

    const w2LeaseB = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/scenes/${SCENE_B}/lease`,
      headers: { authorization: `Bearer ${writer2Token}` },
    });
    expect(w2LeaseB.statusCode).toBe(200);
    const w2TokenB = JSON.parse(w2LeaseB.body).leaseToken;

    // Renew with valid token succeeds; wrong token fails 403
    const renewOk = await server.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${documentId}/scenes/${SCENE_A}/lease`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { leaseToken: ownerLeaseToken },
    });
    expect(renewOk.statusCode).toBe(200);

    const renewBad = await server.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${documentId}/scenes/${SCENE_A}/lease`,
      headers: { authorization: `Bearer ${writer2Token}` },
      payload: { leaseToken: 'forged-token' },
    });
    expect(renewBad.statusCode).toBe(403);

    // Owner can takeover SCENE_B; co-writer cannot takeover SCENE_A
    const w2Takeover = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/scenes/${SCENE_A}/lease/takeover`,
      headers: { authorization: `Bearer ${writer2Token}` },
    });
    expect(w2Takeover.statusCode).toBe(403);

    const ownerTakeoverB = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/scenes/${SCENE_B}/lease/takeover`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(ownerTakeoverB.statusCode).toBe(200);

    // Old holder's token on SCENE_B is now invalid
    const staleReleaseB = await server.inject({
      method: 'DELETE',
      url: `/api/v1/documents/${documentId}/scenes/${SCENE_B}/lease`,
      headers: { authorization: `Bearer ${writer2Token}` },
      payload: { leaseToken: w2TokenB },
    });
    expect(staleReleaseB.statusCode).toBe(403);
  });

  it('2. Expires short-lived leases and revokes all leases when switching back to Revisions Mode', async () => {
    // Release SCENE_A by owner takeover + release, then test expiry
    const takeoverA = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/scenes/${SCENE_A}/lease/takeover`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    const tokA = JSON.parse(takeoverA.body).leaseToken;
    await server.inject({
      method: 'DELETE',
      url: `/api/v1/documents/${documentId}/scenes/${SCENE_A}/lease`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { leaseToken: tokA },
    });

    // Writer2 acquires SCENE_A with 100ms TTL
    const shortLease = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/scenes/${SCENE_A}/lease`,
      headers: { authorization: `Bearer ${writer2Token}` },
      payload: { ttlMs: 100 },
    });
    expect(shortLease.statusCode).toBe(200);
    const shortTok = JSON.parse(shortLease.body).leaseToken;

    await new Promise((r) => setTimeout(r, 150));

    const expiredRenew = await server.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${documentId}/scenes/${SCENE_A}/lease`,
      headers: { authorization: `Bearer ${writer2Token}` },
      payload: { leaseToken: shortTok },
    });
    expect(expiredRenew.statusCode).toBe(409);

    // Owner switches back to Revisions Mode -> active leases (SCENE_B) are revoked
    const backToRev = await server.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${documentId}/collab-mode`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { mode: 'revisions', expectedModeVersion: 2 },
    });
    expect(backToRev.statusCode).toBe(200);

    const activeLeasesRes = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${documentId}/leases`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(activeLeasesRes.statusCode).toBe(200);
    expect(JSON.parse(activeLeasesRes.body).leases).toEqual([]);
  });
});
