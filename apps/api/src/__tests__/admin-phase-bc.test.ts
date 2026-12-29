import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../server';
import { ResilientStore } from '../services/store.service';
import { AuthService } from '../services/auth.service';
import { seedInternalAdminAccounts } from '../services/adminBootstrap.service';
import { RateLimiterService } from '../services/rate-limit.service';
import { CloudStorageService } from '../services/cloudStorage.service';
import { AdminBillingSummarySchema } from '@openscript/screenplay-schema';
import { createTestUser, createAdminTestCredentials, generateTestPassword } from './utils/test-credentials';

describe('Admin Dashboard Phase B & Phase C Full Suite (#198, #199)', () => {
  let server: FastifyInstance;
  const originalBootstrap = process.env.ADMIN_BOOTSTRAP_EMAILS;

  beforeAll(async () => {
    server = buildServer();
    await server.ready();
  });

  afterAll(async () => {
    // Restore default runtime flags so no subsequent tests see closed signups/OAuth
    await ResilientStore.setSystemSetting('allow_public_signups', true, null);
    await ResilientStore.setSystemSetting('enable_google_oauth', true, null);
    await ResilientStore.setSystemSetting('enable_ai_copilot', true, null);
    await ResilientStore.setSystemSetting(
      'maintenance_banner',
      { enabled: false, message: '', severity: 'info' },
      null
    );

    if (originalBootstrap === undefined) {
      delete process.env.ADMIN_BOOTSTRAP_EMAILS;
    } else {
      process.env.ADMIN_BOOTSTRAP_EMAILS = originalBootstrap;
    }
    await server.close();
  });

  async function registerUser(prefix: string, displayName: string) {
    const credentials = createTestUser(prefix, displayName);
    const res = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: credentials.email, password: credentials.password, displayName: credentials.displayName, acceptedTerms: true },
    });
    expect(res.statusCode).toBe(201);
    return { ...JSON.parse(res.body), credentials } as { token: string; user: any; credentials: ReturnType<typeof createTestUser> };
  }

  async function createReadySuperAdmin(prefix: string) {
    const adminCredentials = createAdminTestCredentials(prefix);
    process.env.ADMIN_BOOTSTRAP_EMAILS = adminCredentials.email;
    await seedInternalAdminAccounts();
    const seeded = (await ResilientStore.findUserByEmail(adminCredentials.email))!;
    const setupToken = AuthService.generateSessionToken();
    await ResilientStore.createPasswordReset(
      seeded.id,
      AuthService.hashToken(setupToken),
      new Date(Date.now() + 3600_000)
    );
    const superPassword = generateTestPassword();
    const setRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/reset-password',
      payload: { token: setupToken, newPassword: superPassword },
    });
    expect(setRes.statusCode).toBe(200);
    const loginRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: adminCredentials.email, password: superPassword },
    });
    expect(loginRes.statusCode).toBe(200);
    return { ...JSON.parse(loginRes.body), credentials: adminCredentials, superPassword } as { token: string; user: any; credentials: ReturnType<typeof createAdminTestCredentials>; superPassword: string };
  }

  it('1. Enforces granular platform role permissions across Users Governance (#198)', async () => {
    const superAuth = await createReadySuperAdmin('super');
    expect(superAuth.user.platformRole).toBe('super_admin');

    // Provision an internal support staff member directly with mandatory password setup
    const staffEmail = `internal-staff-${Date.now()}@openscript.test`;
    const provStaffRes = await server.inject({
      method: 'POST',
      url: '/api/v1/admin/users/provision-internal',
      headers: { authorization: `Bearer ${superAuth.token}` },
      payload: { email: staffEmail, displayName: 'Internal Support', platformRole: 'support' },
    });
    expect(provStaffRes.statusCode).toBe(201);
    expect(JSON.parse(provStaffRes.body).user.mustChangePassword).toBe(true);

    const supportAcc = await registerUser('support', 'Support Agent');
    const adminAcc = await registerUser('admin', 'Ops Admin');
    const writerAcc = await registerUser('writer', 'Screenwriter');

    // Non-super_admin cannot promote users
    const nonSuperPromote = await server.inject({
      method: 'PATCH',
      url: `/api/v1/admin/users/${supportAcc.user.id}/role`,
      headers: { authorization: `Bearer ${adminAcc.token}` },
      payload: { platformRole: 'support', reason: 'Attempt without super_admin' },
    });
    expect(nonSuperPromote.statusCode).toBe(403);

    // Super admin promotes support & admin accounts
    const promoteSupport = await server.inject({
      method: 'PATCH',
      url: `/api/v1/admin/users/${supportAcc.user.id}/role`,
      headers: { authorization: `Bearer ${superAuth.token}` },
      payload: { platformRole: 'support', reason: 'Onboarded support engineer' },
    });
    expect(promoteSupport.statusCode).toBe(200);
    expect(JSON.parse(promoteSupport.body).user.platformRole).toBe('support');

    const promoteAdmin = await server.inject({
      method: 'PATCH',
      url: `/api/v1/admin/users/${adminAcc.user.id}/role`,
      headers: { authorization: `Bearer ${superAuth.token}` },
      payload: { platformRole: 'admin', reason: 'Onboarded ops admin' },
    });
    expect(promoteAdmin.statusCode).toBe(200);

    // Super admin cannot demote themselves
    const selfDemote = await server.inject({
      method: 'PATCH',
      url: `/api/v1/admin/users/${superAuth.user.id}/role`,
      headers: { authorization: `Bearer ${superAuth.token}` },
      payload: { platformRole: 'admin', reason: 'Self demotion test' },
    });
    expect(selfDemote.statusCode).toBe(400);

    // Support can trigger password reset without seeing token, cannot suspend user
    const supportReset = await server.inject({
      method: 'POST',
      url: `/api/v1/admin/users/${writerAcc.user.id}/trigger-password-reset`,
      headers: { authorization: `Bearer ${supportAcc.token}` },
      payload: { reason: 'User locked out of inbox' },
    });
    expect(supportReset.statusCode).toBe(200);
    expect(supportReset.body).not.toContain('tokenHash');

    const supportSuspend = await server.inject({
      method: 'PATCH',
      url: `/api/v1/admin/users/${writerAcc.user.id}/status`,
      headers: { authorization: `Bearer ${supportAcc.token}` },
      payload: { status: 'suspended', reason: 'Support lacks suspend role' },
    });
    expect(supportSuspend.statusCode).toBe(403);

    // Admin can revoke sessions & search user directory
    const revokeRes = await server.inject({
      method: 'POST',
      url: `/api/v1/admin/users/${writerAcc.user.id}/revoke-sessions`,
      headers: { authorization: `Bearer ${adminAcc.token}` },
      payload: { reason: 'Device stolen' },
    });
    expect(revokeRes.statusCode).toBe(200);

    const listUsersRes = await server.inject({
      method: 'GET',
      url: `/api/v1/admin/users?q=${encodeURIComponent(writerAcc.credentials.email)}`,
      headers: { authorization: `Bearer ${supportAcc.token}` },
    });
    expect(listUsersRes.statusCode).toBe(200);
    const listBody = JSON.parse(listUsersRes.body);
    expect(listBody.users.length).toBe(1);
    expect(listBody.users[0].email).toBe(writerAcc.credentials.email);
    expect(listBody.users[0].activeSessionCount).toBe(0);
  });

  it('2. Governs projects metadata, ownership transfer, spam deletion, and orphan storage cleanup (#198)', async () => {
    const adminAuth = await createReadySuperAdmin('proj_admin');
    const owner1 = await registerUser('owner1', 'Original Owner');
    const owner2 = await registerUser('owner2', 'New Owner');

    const proj = await ResilientStore.createProject('Studio Feature', 'Metadata only check', owner1.user.id);
    const secretText = 'PRIVATE_DIALOGUE_DO_NOT_EXPOSED_IN_ADMIN_PROJECTS';
    await ResilientStore.saveDocument(
      crypto.randomUUID(),
      proj.id,
      'Studio Feature',
      { title: 'Studio Feature', content: [{ id: 'b1', type: 'dialogue', text: secretText }] },
      1,
      owner1.user.id
    );

    const projectsRes = await server.inject({
      method: 'GET',
      url: `/api/v1/admin/projects?q=${encodeURIComponent('Studio Feature')}`,
      headers: { authorization: `Bearer ${adminAuth.token}` },
    });
    expect(projectsRes.statusCode).toBe(200);
    expect(projectsRes.body).not.toContain(secretText);
    expect(projectsRes.body).not.toContain('contentJson');
    const pData = JSON.parse(projectsRes.body);
    expect(pData.projects.some((p: any) => p.id === proj.id && p.documentCount === 1)).toBe(true);

    // Transfer ownership
    const transferRes = await server.inject({
      method: 'POST',
      url: `/api/v1/admin/projects/${proj.id}/transfer-owner`,
      headers: { authorization: `Bearer ${adminAuth.token}` },
      payload: { newOwnerEmail: owner2.user.email, reason: 'Producer took over project' },
    });
    expect(transferRes.statusCode).toBe(200);
    expect(JSON.parse(transferRes.body).newOwner.id).toBe(owner2.user.id);

    const updatedProj = await ResilientStore.getProject(proj.id);
    expect(updatedProj?.ownerId).toBe(owner2.user.id);

    // Save an orphaned backup & verify storage summary + cleanup
    const orphanId = `orphan-${Date.now()}`;
    await CloudStorageService.saveBackup(orphanId, 'orphan.fountain', 'INT. ROOM - DAY');

    const storageSummaryRes = await server.inject({
      method: 'GET',
      url: '/api/v1/admin/storage/summary',
      headers: { authorization: `Bearer ${adminAuth.token}` },
    });
    expect(storageSummaryRes.statusCode).toBe(200);
    expect(JSON.parse(storageSummaryRes.body).orphanObjects).toBeGreaterThanOrEqual(1);

    const cleanupRes = await server.inject({
      method: 'POST',
      url: '/api/v1/admin/storage/cleanup-orphans',
      headers: { authorization: `Bearer ${adminAuth.token}` },
      payload: { reason: 'Clean test orphan backups' },
    });
    expect(cleanupRes.statusCode).toBe(200);
    expect(JSON.parse(cleanupRes.body).deletedObjects).toBeGreaterThanOrEqual(1);

    // Delete project
    const deleteRes = await server.inject({
      method: 'DELETE',
      url: `/api/v1/admin/projects/${proj.id}`,
      headers: { authorization: `Bearer ${adminAuth.token}` },
      payload: { reason: 'Remove test project' },
    });
    expect(deleteRes.statusCode).toBe(200);
    expect(await ResilientStore.getProject(proj.id)).toBeNull();
  });

  it('3. Tracks email logs, manages auth rate-limit lockouts, and supports broadcast dry-run (#198)', async () => {
    const superAuth = await createReadySuperAdmin('ops_super');

    // Trigger diagnostic test email
    const testEmailRes = await server.inject({
      method: 'POST',
      url: '/api/v1/admin/ops/emails/test',
      headers: { authorization: `Bearer ${superAuth.token}` },
      payload: { toEmail: 'diagnostic@studio.local' },
    });
    expect(testEmailRes.statusCode).toBe(200);

    const emailLogsRes = await server.inject({
      method: 'GET',
      url: '/api/v1/admin/ops/emails?templateType=admin_test',
      headers: { authorization: `Bearer ${superAuth.token}` },
    });
    expect(emailLogsRes.statusCode).toBe(200);
    const emailBody = JSON.parse(emailLogsRes.body);
    expect(emailBody.logs.some((l: any) => l.recipientEmail === 'diagnostic@studio.local')).toBe(true);

    // Simulate locked key in RateLimiterService and unlock via admin endpoint
    const lockKey = `login:127.0.0.1:locked-${Date.now()}@studio.local`;
    for (let i = 0; i < 5; i++) {
      RateLimiterService.recordFailure(lockKey, 5, 60_000, 60_000);
    }
    expect(RateLimiterService.check(lockKey, 5, 60_000, 60_000).isAllowed).toBe(false);

    const rlListRes = await server.inject({
      method: 'GET',
      url: '/api/v1/admin/ops/rate-limits',
      headers: { authorization: `Bearer ${superAuth.token}` },
    });
    expect(rlListRes.statusCode).toBe(200);
    const rlBody = JSON.parse(rlListRes.body);
    expect(rlBody.entries.some((e: any) => e.key === lockKey && e.isBlocked === true)).toBe(true);

    const unlockRes = await server.inject({
      method: 'DELETE',
      url: `/api/v1/admin/ops/rate-limits/${encodeURIComponent(lockKey)}`,
      headers: { authorization: `Bearer ${superAuth.token}` },
    });
    expect(unlockRes.statusCode).toBe(200);
    expect(JSON.parse(unlockRes.body).removed).toBe(true);
    expect(RateLimiterService.check(lockKey, 5, 60_000, 60_000).isAllowed).toBe(true);

    // Broadcast dry-run
    const broadcastRes = await server.inject({
      method: 'POST',
      url: '/api/v1/admin/ops/broadcast',
      headers: { authorization: `Bearer ${superAuth.token}` },
      payload: {
        subject: 'Planned Upgrade Window',
        message: 'Studio upgrades occur Sunday 02:00 UTC.',
        dryRun: true,
      },
    });
    expect(broadcastRes.statusCode).toBe(200);
    expect(JSON.parse(broadcastRes.body).dryRun).toBe(true);
  });

  it('4. Enforces runtime feature flags, maintenance banner, billing grants, AI summary, and CSV export (#199)', async () => {
    const superAuth = await createReadySuperAdmin('phasec_super');
    const writer = await registerUser('billing_writer', 'Billing Writer');

    // Disable public signups & verify regular register + Google new-user fail, while invited activation still works
    const disableSignups = await server.inject({
      method: 'PATCH',
      url: '/api/v1/admin/settings/allow_public_signups',
      headers: { authorization: `Bearer ${superAuth.token}` },
      payload: { value: false, reason: 'Private beta lock' },
    });
    expect(disableSignups.statusCode).toBe(200);

    const blockedReg = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `blocked-${Date.now()}@studio.local`,
        password: generateTestPassword(),
        displayName: 'Blocked Signup',
        acceptedTerms: true,
      },
    });
    expect(blockedReg.statusCode).toBe(403);
    expect(JSON.parse(blockedReg.body).code).toBe('SIGNUPS_DISABLED');

    const blockedGoogleNew = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/google',
      payload: {
        credential: 'mock-google-token-blocked-new',
        email: `blocked-google-${Date.now()}@gmail.com`,
        displayName: 'Blocked Google',
      },
    });
    expect(blockedGoogleNew.statusCode).toBe(403);

    // Invited collaborator activation MUST still work when allow_public_signups === false
    const collabProj = await ResilientStore.createProject('Invite Test', 'Private beta', superAuth.user.id);
    const invitedEmail = `invited-beta-${Date.now()}@studio.local`;
    await ResilientStore.addCollaborator(collabProj.id, invitedEmail, 'co-writer', superAuth.user.id);
    const invitedActivate = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: invitedEmail,
        password: generateTestPassword(),
        displayName: 'Invited Beta Writer',
        acceptedTerms: true,
      },
    });
    expect(invitedActivate.statusCode).toBe(200);

    // Disable Google OAuth completely
    const disableGoogle = await server.inject({
      method: 'PATCH',
      url: '/api/v1/admin/settings/enable_google_oauth',
      headers: { authorization: `Bearer ${superAuth.token}` },
      payload: { value: false, reason: 'Google OAuth outage mitigation' },
    });
    expect(disableGoogle.statusCode).toBe(200);

    const googleDisabledRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/google',
      payload: {
        credential: 'mock-google-token-existing',
        email: superAuth.credentials.email,
      },
    });
    expect(googleDisabledRes.statusCode).toBe(403);
    expect(JSON.parse(googleDisabledRes.body).code).toBe('GOOGLE_OAUTH_DISABLED');

    // Maintenance banner & public-config reflection
    const bannerRes = await server.inject({
      method: 'PATCH',
      url: '/api/v1/admin/settings/maintenance_banner',
      headers: { authorization: `Bearer ${superAuth.token}` },
      payload: {
        value: { enabled: true, message: 'Read-only window in 15 mins', severity: 'warning' },
        reason: 'Announce DB upgrade',
      },
    });
    expect(bannerRes.statusCode).toBe(200);

    const publicConfigRes = await server.inject({
      method: 'GET',
      url: '/api/v1/system/public-config',
    });
    expect(publicConfigRes.statusCode).toBe(200);
    const pubCfg = JSON.parse(publicConfigRes.body);
    expect(pubCfg.allowPublicSignups).toBe(false);
    expect(pubCfg.enableGoogleOauth).toBe(false);
    expect(pubCfg.maintenanceBanner.enabled).toBe(true);
    expect(pubCfg.maintenanceBanner.message).toBe('Read-only window in 15 mins');

    // Plan grant + bonus AI credits + AI usage summary
    const expiryIso = new Date(Date.now() + 30 * 86400_000).toISOString();
    const grantRes = await server.inject({
      method: 'PATCH',
      url: `/api/v1/admin/users/${writer.user.id}/plan`,
      headers: { authorization: `Bearer ${superAuth.token}` },
      payload: {
        planTier: 'studio',
        planExpiresAt: expiryIso,
        bonusAiCreditsDelta: 500,
        reason: 'Festival Jury Partner Grant',
      },
    });
    expect(grantRes.statusCode).toBe(200);
    const grantedUser = JSON.parse(grantRes.body).user;
    expect(grantedUser.planTier).toBe('studio');
    expect(grantedUser.bonusAiCredits).toBe(500);

    await ResilientStore.recordAiUsageLog({
      userId: writer.user.id,
      projectId: collabProj.id,
      feature: 'complete-scene',
      model: 'gemini-2.5-pro',
      inputTokens: 1200,
      outputTokens: 450,
      creditsUsed: 4,
      estimatedCostUsdMicros: 3200,
    });

    const billingRes = await server.inject({
      method: 'GET',
      url: '/api/v1/admin/billing',
      headers: { authorization: `Bearer ${superAuth.token}` },
    });
    expect(billingRes.statusCode).toBe(200);
    const billingParsed = AdminBillingSummarySchema.safeParse(JSON.parse(billingRes.body));
    expect(billingParsed.success).toBe(true);
    if (billingParsed.success) {
      expect(billingParsed.data.tierCounts.studio).toBeGreaterThanOrEqual(1);
      expect(billingParsed.data.totalBonusCredits).toBeGreaterThanOrEqual(500);
      expect(billingParsed.data.aiSpendLast24h.creditsUsed).toBeGreaterThanOrEqual(4);
      expect(billingParsed.data.byFeature.some((f) => f.feature === 'complete-scene')).toBe(true);
    }

    // Audit CSV Export
    const csvRes = await server.inject({
      method: 'GET',
      url: '/api/v1/admin/audit-logs/export',
      headers: { authorization: `Bearer ${superAuth.token}` },
    });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.body).toContain('admin.user.plan_grant');
  });
});
