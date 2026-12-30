import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../server';
import { EmailService } from '../services/email.service';
import { ResilientStore } from '../services/store.service';
import { createTestUser } from './utils/test-credentials';

const SCENE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

describe('Main script protection for working copies', () => {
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

  it('1. Rejects live editing and scene leases in working-copy mode', async () => {
    const regOwner = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: ownerCredentials.email, password: ownerCredentials.password, displayName: ownerCredentials.displayName, acceptedTerms: true },
    });
    const ownerData = JSON.parse(regOwner.body);
    ownerToken = ownerData.token;
    await ResilientStore.updateUserPlanAndCredits(ownerData.user.id, { planTier: 'studio' });

    const regW2 = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: writer2Credentials.email, password: writer2Credentials.password, displayName: writer2Credentials.displayName, acceptedTerms: true },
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
      url: `/api/v1/projects/${projectId}/collaborators`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { email: writer2Credentials.email, role: 'co-writer' },
    });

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

    const modeRes = await server.inject({
      method: 'PATCH', url: `/api/v1/documents/${documentId}/collab-mode`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { mode: 'live', expectedModeVersion: 1 },
    });
    expect(modeRes.statusCode).toBe(409);

    const writerLease = await server.inject({
      method: 'POST', url: `/api/v1/documents/${documentId}/scenes/${SCENE_A}/lease`,
      headers: { authorization: `Bearer ${writer2Token}` },
    });
    expect(writerLease.statusCode).toBe(409);
  });
});