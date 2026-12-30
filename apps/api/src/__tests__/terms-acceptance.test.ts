import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FastifyInstance } from 'fastify';
import { CURRENT_TERMS_VERSION } from '@openscript/screenplay-schema';
import { buildServer } from '../server';
import { AuthService } from '../services/auth.service';
import { ResilientStore } from '../services/store.service';

describe('Terms of Service & Privacy Acceptance Enforcement', () => {
  let server: FastifyInstance;

  beforeAll(async () => {
    server = buildServer();
    await server.ready();
    await ResilientStore.setSystemSetting('allow_public_signups', true, null);
    await ResilientStore.setSystemSetting('coming_soon_mode', false, null);
  });

  afterAll(async () => {
    await server.close();
  });

  it('rejects registration when acceptedTerms is omitted or false and records version when true', async () => {
    const email = `terms-reg-${Date.now()}@example.com`;
    const omitted = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email,
        password: 'WriterPassword123!',
        displayName: 'Writer Test',
      },
    });
    expect(omitted.statusCode).toBe(400);
    expect(omitted.json().code).toBe('TERMS_NOT_ACCEPTED');

    const rejected = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email,
        password: 'WriterPassword123!',
        displayName: 'Writer Test',
        acceptedTerms: false,
      },
    });
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json().code).toBe('TERMS_NOT_ACCEPTED');

    const accepted = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email,
        password: 'WriterPassword123!',
        displayName: 'Writer Test',
        acceptedTerms: true,
      },
    });
    expect(accepted.statusCode).toBe(201);
    const body = accepted.json();
    expect(body.user.acceptedTermsVersion).toBe(CURRENT_TERMS_VERSION);
    expect(body.user.acceptedTermsAt).toBeTruthy();
  });

  it('blocks protected routes for legacy/outdated sessions while keeping me, accept-terms, and logout accessible', async () => {
    const email = `terms-legacy-${Date.now()}@example.com`;
    const passwordHash = await AuthService.hashPassword('WriterPassword123!');
    const legacyUser = await ResilientStore.createUser(email, passwordHash, 'Legacy Writer');
    expect(legacyUser.acceptedTermsVersion ?? null).toBeNull();

    const loginRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email,
        password: 'WriterPassword123!',
      },
    });
    expect(loginRes.statusCode).toBe(200);
    const { token } = loginRes.json();

    // Protected project routes and profile update must return 403 TERMS_ACCEPTANCE_REQUIRED
    const listProjectsBlocked = await server.inject({
      method: 'GET',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(listProjectsBlocked.statusCode).toBe(403);
    expect(listProjectsBlocked.json().code).toBe('TERMS_ACCEPTANCE_REQUIRED');
    expect(listProjectsBlocked.json().requiredVersion).toBe(CURRENT_TERMS_VERSION);

    const createProjectBlocked = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'Should Be Blocked' },
    });
    expect(createProjectBlocked.statusCode).toBe(403);
    expect(createProjectBlocked.json().code).toBe('TERMS_ACCEPTANCE_REQUIRED');

    const profileBlocked = await server.inject({
      method: 'PATCH',
      url: '/api/v1/auth/profile',
      headers: { authorization: `Bearer ${token}` },
      payload: { displayName: 'Blocked Update' },
    });
    expect(profileBlocked.statusCode).toBe(403);
    expect(profileBlocked.json().code).toBe('TERMS_ACCEPTANCE_REQUIRED');

    // Outdated version is also blocked
    await ResilientStore.acceptTerms(legacyUser.id, '2020-01-01');
    const outdatedBlocked = await server.inject({
      method: 'GET',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(outdatedBlocked.statusCode).toBe(403);
    expect(outdatedBlocked.json().code).toBe('TERMS_ACCEPTANCE_REQUIRED');

    // Session inspection (/auth/me) stays accessible so UI can show the gate
    const meBefore = await server.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(meBefore.statusCode).toBe(200);
    expect(meBefore.json().user.acceptedTermsVersion).toBe('2020-01-01');

    // Accepting current terms unblocks protected routes for the same session
    const acceptRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/accept-terms',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(acceptRes.statusCode).toBe(200);
    expect(acceptRes.json().success).toBe(true);
    expect(acceptRes.json().user.acceptedTermsVersion).toBe(CURRENT_TERMS_VERSION);
    expect(acceptRes.json().user.acceptedTermsAt).toBeTruthy();

    const listProjectsAllowed = await server.inject({
      method: 'GET',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(listProjectsAllowed.statusCode).toBe(200);

    // Logout stays accessible even for outdated/non-accepted users
    await ResilientStore.acceptTerms(legacyUser.id, '2020-01-01');
    const logoutRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(logoutRes.statusCode).toBe(200);
    expect(logoutRes.json().success).toBe(true);
  });

  it('blocks PAT/MCP requests when the token owner has not accepted the current terms version', async () => {
    const email = `terms-pat-${Date.now()}@example.com`;
    const reg = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email,
        password: 'WriterPassword123!',
        displayName: 'PAT Writer',
        acceptedTerms: true,
      },
    });
    expect(reg.statusCode).toBe(201);
    const { token, user } = reg.json();

    await ResilientStore.setSystemSetting('enable_mcp_pat', true, null);
    const createPat = await server.inject({
      method: 'POST',
      url: '/api/v1/tokens',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        name: 'Claude PAT',
        scopes: ['scripts:read'],
      },
    });
    expect(createPat.statusCode).toBe(201);
    const patToken = createPat.json().token as string;

    // Simulate terms version bump after PAT issuance
    await ResilientStore.acceptTerms(user.id, '2020-01-01');

    const blockedMcp = await server.inject({
      method: 'GET',
      url: '/api/v1/ai/scripts',
      headers: { authorization: `Bearer ${patToken}` },
    });
    expect(blockedMcp.statusCode).toBe(403);

    // Accepting current terms restores PAT access
    await ResilientStore.acceptTerms(user.id, CURRENT_TERMS_VERSION);
    const allowedMcp = await server.inject({
      method: 'GET',
      url: '/api/v1/ai/scripts',
      headers: { authorization: `Bearer ${patToken}` },
    });
    expect(allowedMcp.statusCode).toBe(200);
  });

  it('exempts platform admin and super_admin accounts from the terms acceptance gate', async () => {
    for (const role of ['admin', 'super_admin'] as const) {
      const email = `terms-${role}-${Date.now()}@example.com`;
      const passwordHash = await AuthService.hashPassword('AdminPassword123!');
      const adminUser = await ResilientStore.createUser(email, passwordHash, `Platform ${role}`);
      await ResilientStore.setUserPlatformRole(adminUser.id, role);
      expect(adminUser.acceptedTermsVersion ?? null).toBeNull();

      const loginRes = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email, password: 'AdminPassword123!' },
      });
      expect(loginRes.statusCode).toBe(200);
      const { token } = loginRes.json();

      const projectsRes = await server.inject({
        method: 'GET',
        url: '/api/v1/projects',
        headers: { authorization: `Bearer ${token}` },
      });
      expect(projectsRes.statusCode).toBe(200);

      const adminOverviewRes = await server.inject({
        method: 'GET',
        url: '/api/v1/admin/overview',
        headers: { authorization: `Bearer ${token}` },
      });
      expect(adminOverviewRes.statusCode).toBe(200);
    }
  });
});
