import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../server';
import { ResilientStore } from '../services/store.service';
import { SceneRevisionService } from '../services/sceneRevision.service';

async function registerWriter(server: FastifyInstance, suffix: string) {
  const email = `tier-${suffix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
  const res = await server.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: {
      email,
      password: 'StrongPassword123!',
      displayName: `Writer ${suffix}`,
      acceptedTerms: true,
    },
  });
  expect(res.statusCode).toBe(201);
  const data = JSON.parse(res.body);
  return { id: data.user.id as string, email, token: data.token as string };
}

describe('Freemium Tier Gates (S3-A2 #236)', () => {
  let server: FastifyInstance;

  beforeAll(async () => {
    server = buildServer();
    await server.ready();
    await ResilientStore.setSystemSetting('enable_realtime_collab', true, null);
    await ResilientStore.setSystemSetting('enable_ai_copilot', true, null);
    await ResilientStore.setSystemSetting('free_project_limit', 3, null);
  });

  afterAll(async () => {
    await server.close();
  });

  it('enforces free_project_limit on POST /api/v1/projects and allows unlimited for pro and studio', async () => {
    const freeUser = await registerWriter(server, 'proj-free');
    for (let i = 1; i <= 3; i++) {
      const ok = await server.inject({
        method: 'POST',
        url: '/api/v1/projects',
        headers: { authorization: `Bearer ${freeUser.token}` },
        payload: { name: `Free Script ${i}` },
      });
      expect(ok.statusCode).toBe(201);
    }

    const blocked = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${freeUser.token}` },
      payload: { name: 'Free Script 4' },
    });
    expect(blocked.statusCode).toBe(402);
    const blockedBody = JSON.parse(blocked.body);
    expect(blockedBody.code).toBe('UPGRADE_REQUIRED');
    expect(blockedBody.feature).toBe('project_limit');
    expect(blockedBody.requiredPlan).toBe('pro');
    expect(blockedBody.currentPlan).toBe('free');
    expect(blockedBody.limit).toBe(3);

    // Upgrade to Pro -> 4th project succeeds
    await ResilientStore.updateUserPlanAndCredits(freeUser.id, { planTier: 'pro' });
    const proProject = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${freeUser.token}` },
      payload: { name: 'Pro Script 4' },
    });
    expect(proProject.statusCode).toBe(201);

    // Expired Pro override falls back to Free and is blocked again
    await ResilientStore.updateUserPlanAndCredits(freeUser.id, {
      planTier: 'pro',
      planExpiresAt: new Date(Date.now() - 60_000),
    });
    const expiredBlocked = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${freeUser.token}` },
      payload: { name: 'Expired Pro Script 5' },
    });
    expect(expiredBlocked.statusCode).toBe(402);

    // Upgrade to Studio -> unlimited
    await ResilientStore.updateUserPlanAndCredits(freeUser.id, { planTier: 'studio', planExpiresAt: null });
    const studioProject = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${freeUser.token}` },
      payload: { name: 'Studio Script 5' },
    });
    expect(studioProject.statusCode).toBe(201);
  });

  it('enforces ai_tier_limits (free: 25, pro: 250, studio: 1000) and bonusAiCredits on /api/v1/ai/quota', async () => {
    const user = await registerWriter(server, 'ai-quota');

    const freeQuota = await server.inject({
      method: 'GET',
      url: '/api/v1/ai/quota',
      headers: { authorization: `Bearer ${user.token}` },
    });
    expect(freeQuota.statusCode).toBe(200);
    expect(JSON.parse(freeQuota.body)).toMatchObject({
      allowed: true,
      currentPlan: 'free',
      limit: 25,
      currentUsage: 0,
      remaining: 25,
    });

    await ResilientStore.recordAiUsageLog({
      userId: user.id,
      projectId: null,
      feature: 'copilot',
      model: 'friday-core',
      inputTokens: 100,
      outputTokens: 50,
      creditsUsed: 25,
      estimatedCostUsdMicros: 100,
    });

    const freeBlocked = await server.inject({
      method: 'POST',
      url: '/api/v1/ai/quota/check',
      headers: { authorization: `Bearer ${user.token}` },
      payload: { creditsNeeded: 1 },
    });
    expect(freeBlocked.statusCode).toBe(402);
    expect(JSON.parse(freeBlocked.body)).toMatchObject({
      code: 'UPGRADE_REQUIRED',
      feature: 'ai_quota',
      requiredPlan: 'pro',
      currentPlan: 'free',
      limit: 25,
      currentUsage: 25,
    });

    // Pro tier raises limit to 250
    await ResilientStore.updateUserPlanAndCredits(user.id, { planTier: 'pro' });
    const proOk = await server.inject({
      method: 'POST',
      url: '/api/v1/ai/quota/check',
      headers: { authorization: `Bearer ${user.token}` },
      payload: { creditsNeeded: 1 },
    });
    expect(proOk.statusCode).toBe(200);
    expect(JSON.parse(proOk.body)).toMatchObject({
      allowed: true,
      currentPlan: 'pro',
      limit: 250,
      currentUsage: 25,
      remaining: 225,
    });

    // Studio tier raises limit to 1000 (+ bonus credits)
    await ResilientStore.updateUserPlanAndCredits(user.id, { planTier: 'studio', bonusAiCreditsDelta: 100 });
    const studioOk = await server.inject({
      method: 'GET',
      url: '/api/v1/ai/quota',
      headers: { authorization: `Bearer ${user.token}` },
    });
    expect(studioOk.statusCode).toBe(200);
    expect(JSON.parse(studioOk.body)).toMatchObject({
      allowed: true,
      currentPlan: 'studio',
      limit: 1100,
      currentUsage: 25,
      remaining: 1075,
    });
  });

  it('gates co-writer invites and Protected Scene Takes approvals to studio while keeping reader/commenter free', async () => {
    const freeOwner = await registerWriter(server, 'cowrite-owner');
    const guest = await registerWriter(server, 'cowrite-guest');

    const projRes = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${freeOwner.token}` },
      payload: { name: 'Collab Gate Script' },
    });
    const projectId = JSON.parse(projRes.body).project.id as string;

    const docRes = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/documents`,
      headers: { authorization: `Bearer ${freeOwner.token}` },
      payload: { title: 'Collab Gate Script' },
    });
    expect(docRes.statusCode).toBe(201);
    const documentId = JSON.parse(docRes.body).document.id as string;

    const sceneId = '11111111-1111-4111-8111-111111111111';
    const patchDoc = await server.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${freeOwner.token}` },
      payload: {
        revisionNumber: 1,
        content: {
          schemaVersion: 2,
          id: documentId,
          projectId,
          revisionNumber: 1,
          metadata: {
            title: 'Collab Gate Script',
            credit: 'written by',
            authors: ['Owner'],
            draftLabel: 'First Draft',
            draftColor: 'White',
            isLocked: false,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          content: [
            { id: '11111111-1111-4111-8111-111111111112', type: 'sceneHeading', text: 'INT. STUDIO - DAY', sceneId },
            { id: '11111111-1111-4111-8111-111111111113', type: 'action', text: 'Original beat.' },
          ],
        },
      },
    });
    expect(patchDoc.statusCode).toBe(200);

    // 1. Free owner CAN invite reader & commenter
    const readerInvite = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/collaborators`,
      headers: { authorization: `Bearer ${freeOwner.token}` },
      payload: { email: guest.email, role: 'commenter' },
    });
    expect(readerInvite.statusCode).toBe(201);

    // 2. Free & Pro owners are BLOCKED from inviting co-writer or promoting to co-writer
    const freeCoInvite = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/collaborators`,
      headers: { authorization: `Bearer ${freeOwner.token}` },
      payload: { email: 'cowriter@example.com', role: 'co-writer' },
    });
    expect(freeCoInvite.statusCode).toBe(402);
    expect(JSON.parse(freeCoInvite.body)).toMatchObject({
      code: 'UPGRADE_REQUIRED',
      feature: 'active_co_writing',
      requiredPlan: 'studio',
      currentPlan: 'free',
    });

    await ResilientStore.updateUserPlanAndCredits(freeOwner.id, { planTier: 'pro' });
    const proPromote = await server.inject({
      method: 'PATCH',
      url: `/api/v1/projects/${projectId}/collaborators/${guest.id}`,
      headers: { authorization: `Bearer ${freeOwner.token}` },
      payload: { role: 'co-writer' },
    });
    expect(proPromote.statusCode).toBe(402);
    expect(JSON.parse(proPromote.body)).toMatchObject({
      code: 'UPGRADE_REQUIRED',
      feature: 'active_co_writing',
      requiredPlan: 'studio',
      currentPlan: 'pro',
    });

    // 3. Protected Scene Takes review/promote/rollback are gated to studio
    const take = await SceneRevisionService.createTake({
      documentId,
      sceneId: '11111111-1111-4111-8111-111111111111',
      authorId: freeOwner.id,
      authorDisplayName: 'Owner',
      label: 'Alt Take',
      blocksJson: [
        { id: '22222222-2222-4222-8222-222222222221', type: 'sceneHeading', text: 'INT. STUDIO - DAY', sceneId },
        { id: '22222222-2222-4222-8222-222222222222', type: 'action', text: 'Alt beat' },
      ],
    });
    const proReviewTake = await server.inject({
      method: 'POST',
      url: `/api/v1/scene-revisions/${take.id}/review`,
      headers: { authorization: `Bearer ${freeOwner.token}` },
      payload: { decision: 'accepted' },
    });
    expect(proReviewTake.statusCode).toBe(402);
    expect(JSON.parse(proReviewTake.body).code).toBe('UPGRADE_REQUIRED');

    // 4. Studio owner CAN invite co-writer and review Protected Scene Takes
    await ResilientStore.updateUserPlanAndCredits(freeOwner.id, { planTier: 'studio' });
    const studioCoInvite = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/collaborators`,
      headers: { authorization: `Bearer ${freeOwner.token}` },
      payload: { email: 'cowriter-studio@example.com', role: 'co-writer' },
    });
    expect(studioCoInvite.statusCode).toBe(201);

    const studioReviewTake = await server.inject({
      method: 'POST',
      url: `/api/v1/scene-revisions/${take.id}/review`,
      headers: { authorization: `Bearer ${freeOwner.token}` },
      payload: { decision: 'accepted' },
    });
    expect(studioReviewTake.statusCode).toBe(200);
  });

  it('bypasses all subscription tier gates when enable_tier_gates is switched off', async () => {
    const freeUser = await registerWriter(server, 'bypass-gates');
    for (let i = 1; i <= 3; i++) {
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/projects',
        headers: { authorization: `Bearer ${freeUser.token}` },
        payload: { name: `Bypass Script ${i}` },
      });
      expect(res.statusCode).toBe(201);
    }

    // Confirmed blocked while enable_tier_gates is true
    const blocked = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${freeUser.token}` },
      payload: { name: 'Bypass Script 4' },
    });
    expect(blocked.statusCode).toBe(402);

    // Master switch OFF -> 4th project, AI quota, and co-writer invite all succeed on Free account
    await ResilientStore.setSystemSetting('enable_tier_gates', false, null);
    try {
      const fourth = await server.inject({
        method: 'POST',
        url: '/api/v1/projects',
        headers: { authorization: `Bearer ${freeUser.token}` },
        payload: { name: 'Bypass Script 4' },
      });
      expect(fourth.statusCode).toBe(201);
      const fourthProjectId = JSON.parse(fourth.body).project.id as string;

      await ResilientStore.recordAiUsageLog({
        userId: freeUser.id,
        projectId: fourthProjectId,
        feature: 'copilot',
        model: 'friday-core',
        inputTokens: 100,
        outputTokens: 50,
        creditsUsed: 30,
        estimatedCostUsdMicros: 100,
      });
      const aiBypass = await server.inject({
        method: 'POST',
        url: '/api/v1/ai/quota/check',
        headers: { authorization: `Bearer ${freeUser.token}` },
        payload: { creditsNeeded: 5 },
      });
      expect(aiBypass.statusCode).toBe(200);

      const coInvite = await server.inject({
        method: 'POST',
        url: `/api/v1/projects/${fourthProjectId}/collaborators`,
        headers: { authorization: `Bearer ${freeUser.token}` },
        payload: { email: 'beta-cowriter@example.com', role: 'co-writer' },
      });
      expect(coInvite.statusCode).toBe(201);
    } finally {
      await ResilientStore.setSystemSetting('enable_tier_gates', true, null);
    }
  });
});
