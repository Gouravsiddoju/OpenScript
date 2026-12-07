import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  isAdminPathname,
  isAdminLoginPathname,
  isAdminForgotPathname,
  formatAdminUptime,
} from '../../utils/adminRouting';
import {
  DEFAULT_SYSTEM_SETTINGS,
  SystemSettingsMapSchema,
  AdminBillingSummarySchema,
  AdminUserSummarySchema,
  AdminTargetsResponseSchema,
  isPlatformAdminRole,
} from '@openscript/screenplay-schema';

describe('Admin Dashboard Route & Lazy Console Shell (#197, #198, #199)', () => {
  it('detects /admin, /admin/login, /admin/forgot-password, and nested admin subpaths accurately', () => {
    expect(isAdminPathname('/admin')).toBe(true);
    expect(isAdminPathname('/admin/')).toBe(true);
    expect(isAdminPathname('/admin/login')).toBe(true);
    expect(isAdminPathname('/admin/forgot-password')).toBe(true);
    expect(isAdminPathname('/admin/audit-logs')).toBe(true);

    expect(isAdminLoginPathname('/admin/login')).toBe(true);
    expect(isAdminLoginPathname('/admin/login/')).toBe(true);
    expect(isAdminLoginPathname('/admin')).toBe(false);

    expect(isAdminForgotPathname('/admin/forgot-password')).toBe(true);
    expect(isAdminForgotPathname('/admin/forgot-password/')).toBe(true);
    expect(isAdminForgotPathname('/admin/login')).toBe(false);

    expect(isAdminPathname('/')).toBe(false);
    expect(isAdminPathname('/doc/123')).toBe(false);
    expect(isAdminPathname('/administrator')).toBe(false);
  });

  it('formats platform uptime durations cleanly', () => {
    expect(formatAdminUptime(0)).toBe('0s');
    expect(formatAdminUptime(42)).toBe('42s');
    expect(formatAdminUptime(125)).toBe('2m 5s');
    expect(formatAdminUptime(3720)).toBe('1h 2m');
    expect(formatAdminUptime(90060)).toBe('1d 1h 1m');
  });

  it('recognizes privileged platform admin roles strictly', () => {
    expect(isPlatformAdminRole('user')).toBe(false);
    expect(isPlatformAdminRole(null)).toBe(false);
    expect(isPlatformAdminRole(undefined)).toBe(false);
    expect(isPlatformAdminRole('support')).toBe(true);
    expect(isPlatformAdminRole('admin')).toBe(true);
    expect(isPlatformAdminRole('super_admin')).toBe(true);
  });

  it('validates default runtime system settings, user summaries, and billing schemas', () => {
    expect(SystemSettingsMapSchema.safeParse(DEFAULT_SYSTEM_SETTINGS).success).toBe(true);
    expect(
      AdminUserSummarySchema.safeParse({
        id: '00000000-0000-0000-0000-000000000001',
        email: 'admin@openscript.app',
        displayName: 'Admin',
        platformRole: 'super_admin',
        status: 'active',
        suspendedReason: null,
        mustChangePassword: true,
        planTier: 'studio',
        planExpiresAt: null,
        bonusAiCredits: 0,
        lastLoginAt: null,
        createdAt: new Date().toISOString(),
        projectCount: 0,
        activeSessionCount: 1,
      }).success
    ).toBe(true);
    expect(
      AdminBillingSummarySchema.safeParse({
        tierCounts: { free: 10, pro: 2, studio: 1 },
        activePromoGrants: 1,
        totalBonusCredits: 250,
        aiTierLimits: DEFAULT_SYSTEM_SETTINGS.ai_tier_limits,
        aiCopilotEnabled: true,
        aiSpendLast24h: { requests: 0, creditsUsed: 0, estimatedCostUsdMicros: 0 },
        aiSpendLast30d: { requests: 0, creditsUsed: 0, estimatedCostUsdMicros: 0 },
        byFeature: [],
        recentGrants: [],
      }).success
    ).toBe(true);
  });

  it('keeps AdminDashboard, AdminAuthScreen, and all sub-tabs lazy-loaded from App.tsx via React.lazy', () => {
    expect(
      AdminTargetsResponseSchema.safeParse({
        currentEnv: 'production',
        sessionScope: 'all',
        allowedTargets: ['production', 'dev'],
        targets: [
          {
            id: 'production',
            label: 'Production',
            kind: 'production',
            isCurrent: true,
            canBridgeFromPrimary: false,
          },
          {
            id: 'dev',
            label: 'Dev Sandbox',
            kind: 'dev',
            isCurrent: false,
            canBridgeFromPrimary: true,
          },
        ],
      }).success
    ).toBe(true);

    const appPath = path.resolve(__dirname, '../../App.tsx');
    const appSource = fs.readFileSync(appPath, 'utf8');
    expect(appSource).toContain("import('./components/admin/AdminDashboard')");
    expect(appSource).toContain("import('./components/admin/AdminAuthScreen')");
    expect(appSource).toContain('React.lazy');
    expect(appSource).toContain('/api/v1/system/public-config');
    expect(appSource).not.toMatch(/import\s*\{\s*AdminDashboard\s*\}\s*from\s*['"]\.\/components\/admin\/AdminDashboard['"]/);
    expect(appSource).not.toMatch(/import\s*\{\s*AdminAuthScreen\s*\}\s*from\s*['"]\.\/components\/admin\/AdminAuthScreen['"]/);

    const adminDashPath = path.resolve(__dirname, '../admin/AdminDashboard.tsx');
    const adminDashSource = fs.readFileSync(adminDashPath, 'utf8');
    expect(adminDashSource).toContain('AdminUsersTab');
    expect(adminDashSource).toContain('AdminProjectsTab');
    expect(adminDashSource).toContain('AdminOpsTab');
    expect(adminDashSource).toContain('AdminBillingTab');
    expect(adminDashSource).toContain('/api/v1/admin/targets');

    const adminAuthPath = path.resolve(__dirname, '../admin/AdminAuthScreen.tsx');
    const adminAuthSource = fs.readFileSync(adminAuthPath, 'utf8');
    expect(adminAuthSource).toContain('/api/v1/auth/admin-login');
  });
});
