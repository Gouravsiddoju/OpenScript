import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../server';
import { ResilientStore, memStore } from '../services/store.service';
import { AuthService } from '../services/auth.service';
import { seedInternalAdminAccounts } from '../services/adminBootstrap.service';
import { createCollabServer } from '../collab/server';
import { AdminOverviewSchema } from '@openscript/screenplay-schema';
import { createTestUser, createAdminTestCredentials, generateTestPassword, generateIncorrectPassword } from './utils/test-credentials';

describe('Admin Dashboard Phase A Security & Telemetry (#197)', () => {
  let server: FastifyInstance;
  const originalBootstrap = process.env.ADMIN_BOOTSTRAP_EMAILS;

  beforeAll(async () => {
    server = buildServer();
    await server.ready();
  });

  afterAll(async () => {
    if (originalBootstrap === undefined) {
      delete process.env.ADMIN_BOOTSTRAP_EMAILS;
    } else {
      process.env.ADMIN_BOOTSTRAP_EMAILS = originalBootstrap;
    }
    await server.close();
  });

  it('1. Rejects unauthenticated and regular users on /api/v1/admin/* endpoints', async () => {
    const unauthRes = await server.inject({
      method: 'GET',
      url: '/api/v1/admin/me',
    });
    expect(unauthRes.statusCode).toBe(401);

    const regularUser = createTestUser('regular_writer', 'Regular Writer');
    const regRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: regularUser.email,
        password: regularUser.password,
        displayName: regularUser.displayName,
        acceptedTerms: true,
      },
    });
    expect(regRes.statusCode).toBe(201);
    const { token, user } = JSON.parse(regRes.body);
    expect(user.platformRole).toBe('user');
    expect(user.status).toBe('active');

    for (const url of ['/api/v1/admin/me', '/api/v1/admin/overview', '/api/v1/admin/audit-logs']) {
      const forbiddenRes = await server.inject({
        method: 'GET',
        url,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(forbiddenRes.statusCode).toBe(403);
    }
  });

  it('2. Blocks direct signup for internal admin emails, enforces mandatory email set-password + login, and returns schema-valid overview', async () => {
    const adminUser = createAdminTestCredentials('founder');
    const adminEmail = adminUser.email;
    process.env.ADMIN_BOOTSTRAP_EMAILS = adminEmail;

    // 1. Public registration & Google SSO cannot self-register internal admin emails
    const publicRegRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: adminEmail,
        password: adminUser.password,
        displayName: 'Unauthorized Signup',
        acceptedTerms: true,
      },
    });
    expect(publicRegRes.statusCode).toBe(403);
    expect(JSON.parse(publicRegRes.body).code).toBe('INTERNAL_ACCOUNT_RESTRICTED');

    // 2. Startup seeding embeds internal account with sample password + mustChangePassword=true
    await seedInternalAdminAccounts();
    const seededUser = await ResilientStore.findUserByEmail(adminEmail);
    expect(seededUser).toBeTruthy();
    expect(seededUser?.mustChangePassword).toBe(true);
    expect(seededUser?.platformRole).toBe('super_admin');

    // 3. Logging in with sample password before email link setup is blocked (403 PASSWORD_SETUP_REQUIRED)
    const sampleLoginBlocked = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: adminEmail,
        password: process.env.ADMIN_SAMPLE_PASSWORD || 'OpenScriptSample#2026',
      },
    });
    expect(sampleLoginBlocked.statusCode).toBe(403);
    expect(JSON.parse(sampleLoginBlocked.body).code).toBe('PASSWORD_SETUP_REQUIRED');

    // 4. Complete password setup via token -> requires explicit login (no session token returned yet)
    const setupToken = AuthService.generateSessionToken();
    await ResilientStore.createPasswordReset(
      seededUser!.id,
      AuthService.hashToken(setupToken),
      new Date(Date.now() + 3600_000)
    );

    const tokenInfoRes = await server.inject({
      method: 'GET',
      url: `/api/v1/auth/setup-token-info?token=${encodeURIComponent(setupToken)}`,
    });
    expect(tokenInfoRes.statusCode).toBe(200);
    expect(tokenInfoRes.body).not.toContain('passwordHash');
    const tokenInfo = JSON.parse(tokenInfoRes.body);
    expect(tokenInfo.valid).toBe(true);
    expect(tokenInfo.email).toBe(adminEmail);
    expect(tokenInfo.platformRole).toBe('super_admin');
    expect(tokenInfo.mustChangePassword).toBe(true);

    const badTokenInfoRes = await server.inject({
      method: 'GET',
      url: '/api/v1/auth/setup-token-info?token=invalid-token',
    });
    expect(badTokenInfoRes.statusCode).toBe(404);

    const permanentAdminPassword = generateTestPassword();
    const setPassRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/reset-password',
      payload: { token: setupToken, newPassword: permanentAdminPassword },
    });
    expect(setPassRes.statusCode).toBe(200);
    const setPassBody = JSON.parse(setPassRes.body);
    expect(setPassBody.requireLogin).toBe(true);
    expect(setPassBody.token).toBeUndefined();

    // 5. Mandatory login step with newly set password succeeds
    const loginRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: adminEmail, password: permanentAdminPassword },
    });
    expect(loginRes.statusCode).toBe(200);
    const { token, user } = JSON.parse(loginRes.body);
    expect(user.platformRole).toBe('super_admin');

    // Create a private project & screenplay document containing secret dialogue text
    const project = await ResilientStore.createProject('Top Secret Feature', 'Admin Test', user.id);
    const secretLine = 'TOP_SECRET_SCREENPLAY_DIALOGUE_SHOULD_NEVER_LEAK';
    await ResilientStore.saveDocument(
      crypto.randomUUID(),
      project.id,
      'Top Secret Feature',
      {
        title: 'Top Secret Feature',
        author: 'Admin Test',
        content: [{ id: 'b1', type: 'action', text: secretLine }],
      },
      1,
      user.id
    );

    const meRes = await server.inject({
      method: 'GET',
      url: '/api/v1/admin/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(meRes.statusCode).toBe(200);
    const meBody = JSON.parse(meRes.body);
    expect(meBody.admin.email).toBe(adminEmail);
    expect(meBody.admin.platformRole).toBe('super_admin');

    const overviewRes = await server.inject({
      method: 'GET',
      url: '/api/v1/admin/overview',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(overviewRes.statusCode).toBe(200);
    expect(overviewRes.body).not.toContain(secretLine);
    expect(overviewRes.body).not.toContain('contentJson');
    expect(overviewRes.body).not.toContain('yjsState');

    const overviewParsed = AdminOverviewSchema.safeParse(JSON.parse(overviewRes.body));
    expect(overviewParsed.success).toBe(true);
    if (overviewParsed.success) {
      expect(overviewParsed.data.totalUsers).toBeGreaterThanOrEqual(1);
      expect(overviewParsed.data.adminUsers).toBeGreaterThanOrEqual(1);
      expect(overviewParsed.data.totalProjects).toBeGreaterThanOrEqual(1);
      expect(overviewParsed.data.totalDocuments).toBeGreaterThanOrEqual(1);
    }

    // Confirm email delivery log captured the onboarding email
    expect(memStore.emailDeliveryLogs.some((l) => l.templateType === 'admin_account_setup' && l.recipientEmail === adminEmail)).toBe(true);
  });

  it('3. Records and filters platform admin audit logs', async () => {
    const auditAdminUser = createAdminTestCredentials('audit_admin');
    const adminEmail = auditAdminUser.email;
    process.env.ADMIN_BOOTSTRAP_EMAILS = adminEmail;
    await seedInternalAdminAccounts();
    const seededUser = (await ResilientStore.findUserByEmail(adminEmail))!;
    const setupToken = AuthService.generateSessionToken();
    await ResilientStore.createPasswordReset(
      seededUser.id,
      AuthService.hashToken(setupToken),
      new Date(Date.now() + 3600_000)
    );
    const auditAdminPassword = generateTestPassword();
    await server.inject({
      method: 'POST',
      url: '/api/v1/auth/reset-password',
      payload: { token: setupToken, newPassword: auditAdminPassword },
    });
    const loginRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: adminEmail, password: auditAdminPassword },
    });
    const { token, user } = JSON.parse(loginRes.body);

    await ResilientStore.recordAdminAuditLog({
      actorUserId: user.id,
      actorEmail: adminEmail,
      action: 'admin.test.suspend',
      targetType: 'user',
      targetId: 'target-user-1',
      reason: 'Abuse prevention test',
      ipAddress: '127.0.0.1',
    });

    await ResilientStore.recordAdminAuditLog({
      actorUserId: user.id,
      actorEmail: adminEmail,
      action: 'admin.test.role_change',
      targetType: 'user',
      targetId: 'target-user-2',
      reason: 'Promoted to support',
      ipAddress: '127.0.0.1',
    });

    const filteredRes = await server.inject({
      method: 'GET',
      url: '/api/v1/admin/audit-logs?action=admin.test.suspend&limit=10&offset=0',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(filteredRes.statusCode).toBe(200);
    const body = JSON.parse(filteredRes.body);
    expect(body.logs.length).toBeGreaterThanOrEqual(1);
    expect(body.logs.every((l: any) => l.action === 'admin.test.suspend')).toBe(true);
  });

  it('4. Blocks suspended accounts across REST auth, protected routes, and Hocuspocus WS auth', async () => {
    const targetUser = createTestUser('suspended', 'Soon Suspended');
    const targetEmail = targetUser.email;
    const regRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: targetEmail,
        password: targetUser.password,
        displayName: targetUser.displayName,
        acceptedTerms: true,
      },
    });
    expect(regRes.statusCode).toBe(201);
    const { token, user } = JSON.parse(regRes.body);

    const updated = await ResilientStore.setUserAccountStatus(user.id, 'suspended', 'Terms violation');
    expect(updated?.status).toBe('suspended');

    // Suspending immediately revokes all existing sessions
    const revokedMeRes = await server.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(revokedMeRes.statusCode).toBe(401);

    // Even if a session exists while status is suspended, middleware and Hocuspocus enforce 403 block
    const orphanRawToken = AuthService.generateSessionToken();
    await ResilientStore.createSession(
      user.id,
      AuthService.hashToken(orphanRawToken),
      new Date(Date.now() + 60_000)
    );

    const meRes = await server.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${orphanRawToken}` },
    });
    expect(meRes.statusCode).toBe(403);
    expect(JSON.parse(meRes.body).code).toBe('ACCOUNT_SUSPENDED');

    const projRes = await server.inject({
      method: 'GET',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${orphanRawToken}` },
    });
    expect(projRes.statusCode).toBe(403);

    // Password login and Google SSO login must both refuse suspended users
    const loginRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: targetEmail, password: targetUser.password },
    });
    expect(loginRes.statusCode).toBe(403);

    const googleRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/google',
      payload: {
        credential: 'mock-google-token-suspended',
        email: targetEmail,
        displayName: 'Soon Suspended',
      },
    });
    expect(googleRes.statusCode).toBe(403);

    // Hocuspocus WS onAuthenticate must reject suspended users
    const collabServer = createCollabServer(0);
    const onAuth = (collabServer as any).configuration.onAuthenticate;
    await expect(
      onAuth({ token: orphanRawToken, documentName: '00000000-0000-0000-0000-000000000000' })
    ).rejects.toThrow(/suspended/i);

    // Reactivating restores access cleanly
    await ResilientStore.setUserAccountStatus(user.id, 'active', null);
    const restoredLogin = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: targetEmail, password: targetUser.password },
    });
    expect(restoredLogin.statusCode).toBe(200);
  });
});
