import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { buildServer } from '../server';
import { ResilientStore } from '../services/store.service';
import { AuthService } from '../services/auth.service';

describe('Coming Soon Early-Access Gate & One-Button Production Release', () => {
  let app: Awaited<ReturnType<typeof buildServer>>;
  const originalEnv = { ...process.env };

  beforeEach(async () => {
    process.env.ADMIN_ENV_NAME = 'dev';
    delete process.env.DEFAULT_COMING_SOON_MODE;
    delete process.env.PROD_RENDER_DEPLOY_HOOK_URL;
    delete process.env.PROD_CF_PAGES_DEPLOY_HOOK_URL;
    app = await buildServer();
    await app.ready();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
    await app.close();
  });

  async function createAdminToken(email = 'release.admin@openscript.test') {
    const hash = await AuthService.hashPassword('AdminPass123!');
    const admin = await ResilientStore.createUser(email, hash, 'Release Admin');
    await ResilientStore.setUserPlatformRole(admin.id, 'super_admin');
    const token = AuthService.generateSessionToken();
    await ResilientStore.createSession(
      admin.id,
      AuthService.hashToken(token),
      new Date(Date.now() + 60 * 60 * 1000)
    );
    return { admin, token };
  }

  it('enforces coming_soon_mode allowlist on register/login and hides allowlist from public-config', async () => {
    const { token: adminToken } = await createAdminToken();

    const flagRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/settings/coming_soon_mode',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { value: true, reason: 'Enable coming soon gate' },
    });
    expect(flagRes.statusCode).toBe(200);

    const allowRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/settings/early_access_emails',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { value: ['vip.writer@openscript.test'], reason: 'Approve VIP writer' },
    });
    expect(allowRes.statusCode).toBe(200);

    const publicRes = await app.inject({
      method: 'GET',
      url: '/api/v1/system/public-config',
    });
    expect(publicRes.statusCode).toBe(200);
    const publicJson = publicRes.json();
    expect(publicJson.comingSoonMode).toBe(true);
    expect(publicJson.early_access_emails).toBeUndefined();
    expect(publicJson.earlyAccessEmails).toBeUndefined();

    // Unapproved user cannot register
    const blockedReg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: 'random.visitor@openscript.test',
        password: 'Password123!',
        displayName: 'Random Visitor',
      },
    });
    expect(blockedReg.statusCode).toBe(403);
    expect(blockedReg.json().code).toBe('COMING_SOON_EARLY_ACCESS');

    // Approved user can register and log in
    const allowedReg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: 'vip.writer@openscript.test',
        password: 'Password123!',
        displayName: 'VIP Writer',
      },
    });
    expect(allowedReg.statusCode).toBe(201);

    const allowedLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: 'vip.writer@openscript.test',
        password: 'Password123!',
      },
    });
    expect(allowedLogin.statusCode).toBe(200);
  });

  it('blocks one-button production deploy on Dev and triggers hooks on Production', async () => {
    const { token: adminToken } = await createAdminToken('prod.release.admin@openscript.test');

    // On Dev, deploy-production must refuse
    const devDeploy = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/ops/deploy-production',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(devDeploy.statusCode).toBe(403);
    expect(devDeploy.json().code).toBe('PRODUCTION_ENV_REQUIRED');

    // Switch to Production env with both deploy hooks configured
    process.env.ADMIN_ENV_NAME = 'production';
    process.env.PROD_RENDER_DEPLOY_HOOK_URL = 'https://api.render.com/deploy/srv-prod-hook';
    process.env.PROD_CF_PAGES_DEPLOY_HOOK_URL = 'https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/cf-prod-hook';

    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const prodDeploy = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/ops/deploy-production',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(prodDeploy.statusCode).toBe(200);
    const prodJson = prodDeploy.json();
    expect(prodJson.success).toBe(true);
    expect(prodJson.triggered.render.ok).toBe(true);
    expect(prodJson.triggered.cloudflarePages.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const statusRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/ops/release-status',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(statusRes.statusCode).toBe(200);
    const statusJson = statusRes.json();
    expect(statusJson.isProduction).toBe(true);
    expect(statusJson.ready).toBe(true);
    expect(statusJson.lastDeploy.actorEmail).toBe('prod.release.admin@openscript.test');
  });
});
