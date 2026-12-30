import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../server';
import { ResilientStore } from '../services/store.service';
import { AuthService } from '../services/auth.service';
import { seedInternalAdminAccounts } from '../services/adminBootstrap.service';
import { CloudStorageService } from '../services/cloudStorage.service';
import { DEFAULT_SYSTEM_SETTINGS, SystemSettingKey, SYSTEM_SETTING_KEYS } from '@openscript/screenplay-schema';
import { createTestUser, createAdminTestCredentials, generateTestPassword } from './utils/test-credentials';

const PUBLIC_FLAGS: SystemSettingKey[] = [
  'enable_production_reports',
  'enable_fountain_source_view',
  'enable_cloud_storage_modal',
  'enable_production_revisions',
  'enable_beat_board',
  'enable_writers_room',
  'enable_realtime_collab',
  'enable_mcp_pat',
  'watermark_free_pdf',
  'enable_tier_gates',
];

const ALL_PUBLIC_SYSTEM_KEYS: SystemSettingKey[] = [
  ...PUBLIC_FLAGS,
  'free_project_limit',
];

describe('System Feature Flags API (S1-A1 #225)', () => {
  let server: FastifyInstance;
  const originalBootstrap = process.env.ADMIN_BOOTSTRAP_EMAILS;

  beforeAll(async () => {
    server = buildServer();
    await server.ready();
  });

  afterAll(async () => {
    // Reset all public flags and freemium settings to defaults so subsequent test suites are unaffected
    for (const key of ALL_PUBLIC_SYSTEM_KEYS) {
      await ResilientStore.setSystemSetting(key, DEFAULT_SYSTEM_SETTINGS[key], null);
    }
    if (originalBootstrap === undefined) {
      delete process.env.ADMIN_BOOTSTRAP_EMAILS;
    } else {
      process.env.ADMIN_BOOTSTRAP_EMAILS = originalBootstrap;
    }
    await server.close();
  });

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
    await server.inject({
      method: 'POST',
      url: '/api/v1/auth/reset-password',
      payload: { token: setupToken, newPassword: 'AdminPass123!' },
    });
    const loginRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: adminCredentials.email, password: 'AdminPass123!' },
    });
    return JSON.parse(loginRes.body);
  }

  describe('GET /api/v1/system/flags (public, no auth)', () => {
    it('returns all public flags and freemium limits with default values', async () => {
      const res = await server.inject({
        method: 'GET',
        url: '/api/v1/system/flags',
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.flags).toEqual({
        enable_production_reports: false,
        enable_fountain_source_view: false,
        enable_cloud_storage_modal: false,
        enable_production_revisions: false,
        enable_beat_board: true,
        enable_writers_room: true,
        enable_realtime_collab: true,
        enable_mcp_pat: true,
        watermark_free_pdf: true,
        enable_tier_gates: true,
        free_project_limit: 3,
      });
    });

    it('excludes sensitive settings (early_access_emails, maintenance_banner, etc.)', async () => {
      const res = await server.inject({
        method: 'GET',
        url: '/api/v1/system/flags',
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      const keys = Object.keys(body.flags);
      for (const key of keys) {
        expect(ALL_PUBLIC_SYSTEM_KEYS).toContain(key as SystemSettingKey);
      }
      expect(body.flags).not.toHaveProperty('early_access_emails');
      expect(body.flags).not.toHaveProperty('maintenance_banner');
      expect(body.flags).not.toHaveProperty('ai_tier_limits');
      expect(body.flags).not.toHaveProperty('allow_public_signups');
      expect(body.flags).not.toHaveProperty('enable_google_oauth');
      expect(body.flags).not.toHaveProperty('enable_ai_copilot');
      expect(body.flags).not.toHaveProperty('coming_soon_mode');
    });

    it('preserves explicitly stored false values (not coerced to true by defaults)', async () => {
      // Force all public flags to false via admin PATCH
      const superAuth = await createReadySuperAdmin('flags_false_admin');
      for (const key of PUBLIC_FLAGS) {
        const patchRes = await server.inject({
          method: 'PATCH',
          url: `/api/v1/admin/settings/${key}`,
          headers: { authorization: `Bearer ${superAuth.token}` },
          payload: { value: false, reason: 'Disable all public flags for test' },
        });
        expect(patchRes.statusCode).toBe(200);
      }

      const res = await server.inject({
        method: 'GET',
        url: '/api/v1/system/flags',
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      for (const key of PUBLIC_FLAGS) {
        expect(body.flags[key]).toBe(false);
      }
    });
  });

  describe('PATCH /api/v1/admin/settings/:key (admin integration)', () => {
    it('accepts authorized admin updates for all seven flags', async () => {
      const superAuth = await createReadySuperAdmin('flags_patch_admin');
      for (const key of PUBLIC_FLAGS) {
        const patchRes = await server.inject({
          method: 'PATCH',
          url: `/api/v1/admin/settings/${key}`,
          headers: { authorization: `Bearer ${superAuth.token}` },
          payload: { value: true, reason: 'Enable flag for test' },
        });
        expect(patchRes.statusCode).toBe(200);
        const body = JSON.parse(patchRes.body);
        expect(body.success).toBe(true);
        expect(body.settings[key]).toBe(true);
      }
    });

    it('rejects non-boolean values with 400', async () => {
      const superAuth = await createReadySuperAdmin('flags_invalid_admin');
      const patchRes = await server.inject({
        method: 'PATCH',
        url: '/api/v1/admin/settings/enable_production_reports',
        headers: { authorization: `Bearer ${superAuth.token}` },
        payload: { value: 'not-a-boolean', reason: 'Invalid input test' },
      });
      expect(patchRes.statusCode).toBe(400);
    });

    it('rejects unauthorized access with 401/403', async () => {
      const patchRes = await server.inject({
        method: 'PATCH',
        url: '/api/v1/admin/settings/enable_production_reports',
        payload: { value: true, reason: 'No auth test' },
      });
      expect([401, 403]).toContain(patchRes.statusCode);
    });

    it('creates an audit log for every successful update', async () => {
      const superAuth = await createReadySuperAdmin('flags_audit_admin');
      await server.inject({
        method: 'PATCH',
        url: '/api/v1/admin/settings/enable_beat_board',
        headers: { authorization: `Bearer ${superAuth.token}` },
        payload: { value: false, reason: 'Audit log test' },
      });

      const logs = await ResilientStore.listAdminAuditLogs({ action: 'admin.setting.enable_beat_board' });
      expect(logs.logs.length).toBeGreaterThan(0);
      const latest = logs.logs[0];
      expect(latest.action).toBe('admin.setting.enable_beat_board');
      expect(latest.targetId).toBe('enable_beat_board');
      expect(latest.metadataJson).toMatchObject({ value: false });
    });

    it('updated flags are visible through subsequent GET /api/v1/system/flags requests', async () => {
      const superAuth = await createReadySuperAdmin('flags_visible_admin');

      // Set enable_production_revisions to true
      await server.inject({
        method: 'PATCH',
        url: '/api/v1/admin/settings/enable_production_revisions',
        headers: { authorization: `Bearer ${superAuth.token}` },
        payload: { value: true, reason: 'Visibility test' },
      });

      const res = await server.inject({
        method: 'GET',
        url: '/api/v1/system/flags',
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.flags.enable_production_revisions).toBe(true);
    });

    it('updates free_project_limit with validation and audit logging (#230)', async () => {
      const superAuth = await createReadySuperAdmin('flags_limit_admin');

      const badZero = await server.inject({
        method: 'PATCH',
        url: '/api/v1/admin/settings/free_project_limit',
        headers: { authorization: `Bearer ${superAuth.token}` },
        payload: { value: 0, reason: 'Invalid zero limit' },
      });
      expect(badZero.statusCode).toBe(400);

      const badFloat = await server.inject({
        method: 'PATCH',
        url: '/api/v1/admin/settings/free_project_limit',
        headers: { authorization: `Bearer ${superAuth.token}` },
        payload: { value: 2.5, reason: 'Invalid float limit' },
      });
      expect(badFloat.statusCode).toBe(400);

      const badString = await server.inject({
        method: 'PATCH',
        url: '/api/v1/admin/settings/free_project_limit',
        headers: { authorization: `Bearer ${superAuth.token}` },
        payload: { value: '5', reason: 'Invalid string limit' },
      });
      expect(badString.statusCode).toBe(400);

      const okRes = await server.inject({
        method: 'PATCH',
        url: '/api/v1/admin/settings/free_project_limit',
        headers: { authorization: `Bearer ${superAuth.token}` },
        payload: { value: 5, reason: 'Raise free limit for beta' },
      });
      expect(okRes.statusCode).toBe(200);
      expect(JSON.parse(okRes.body).settings.free_project_limit).toBe(5);

      const publicRes = await server.inject({ method: 'GET', url: '/api/v1/system/flags' });
      expect(publicRes.statusCode).toBe(200);
      expect(JSON.parse(publicRes.body).flags.free_project_limit).toBe(5);

      const logs = await ResilientStore.listAdminAuditLogs({ action: 'admin.setting.free_project_limit' });
      expect(logs.logs.length).toBeGreaterThan(0);
      expect(logs.logs[0].metadataJson).toMatchObject({ value: 5 });
    });

    it('updates watermark_free_pdf with validation and audit logging (#230)', async () => {
      const superAuth = await createReadySuperAdmin('flags_watermark_admin');

      const badRes = await server.inject({
        method: 'PATCH',
        url: '/api/v1/admin/settings/watermark_free_pdf',
        headers: { authorization: `Bearer ${superAuth.token}` },
        payload: { value: 'yes', reason: 'Invalid watermark value' },
      });
      expect(badRes.statusCode).toBe(400);

      const okRes = await server.inject({
        method: 'PATCH',
        url: '/api/v1/admin/settings/watermark_free_pdf',
        headers: { authorization: `Bearer ${superAuth.token}` },
        payload: { value: false, reason: 'Disable watermark for beta' },
      });
      expect(okRes.statusCode).toBe(200);
      expect(JSON.parse(okRes.body).settings.watermark_free_pdf).toBe(false);

      const publicRes = await server.inject({ method: 'GET', url: '/api/v1/system/flags' });
      expect(publicRes.statusCode).toBe(200);
      expect(JSON.parse(publicRes.body).flags.watermark_free_pdf).toBe(false);

      const logs = await ResilientStore.listAdminAuditLogs({ action: 'admin.setting.watermark_free_pdf' });
      expect(logs.logs.length).toBeGreaterThan(0);
      expect(logs.logs[0].metadataJson).toMatchObject({ value: false });
    });
  });

  describe('SystemSettingsMap schema', () => {
    it('includes all public keys in SYSTEM_SETTING_KEYS', () => {
      for (const key of ALL_PUBLIC_SYSTEM_KEYS) {
        expect(SYSTEM_SETTING_KEYS).toContain(key);
      }
    });

    it('DEFAULT_SYSTEM_SETTINGS has exact defaults for all flags and freemium settings', () => {
      expect(DEFAULT_SYSTEM_SETTINGS.enable_production_reports).toBe(false);
      expect(DEFAULT_SYSTEM_SETTINGS.enable_fountain_source_view).toBe(false);
      expect(DEFAULT_SYSTEM_SETTINGS.enable_cloud_storage_modal).toBe(false);
      expect(DEFAULT_SYSTEM_SETTINGS.enable_production_revisions).toBe(false);
      expect(DEFAULT_SYSTEM_SETTINGS.enable_beat_board).toBe(true);
      expect(DEFAULT_SYSTEM_SETTINGS.enable_writers_room).toBe(true);
      expect(DEFAULT_SYSTEM_SETTINGS.enable_realtime_collab).toBe(true);
      expect(DEFAULT_SYSTEM_SETTINGS.free_project_limit).toBe(3);
      expect(DEFAULT_SYSTEM_SETTINGS.watermark_free_pdf).toBe(true);
    });
  });
});
