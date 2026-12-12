import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AuthModal } from '../../components/AuthModal';
import { describe, it, expect, vi } from 'vitest';
import {
  authenticateWithApi,
  getInitialAuthToken,
  isLocalAuthToken,
  isLocalDemoModeEnabled,
  shouldVerifySessionWithServer,
} from '../authSession';
import { createTestUser, generateTestPassword } from './utils/test-credentials';

describe('authSession (Issue #148: Single Sign-In & No Silent Local Fallback)', () => {
  const testUser = createTestUser('writer', 'Writer');
  testUser.email = 'writer@studio.com'; // Keep the specific email for test assertions

  describe('authenticateWithApi', () => {
    it('returns the API session when login succeeds', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            user: { id: 'u1', email: testUser.email, displayName: testUser.displayName, role: 'owner' },
            token: 'real-session-token-123',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

      const res = await authenticateWithApi({
        mode: 'login',
        email: `  ${testUser.email} `,
        password: testUser.password,
        fetchFn: fetchMock as unknown as typeof fetch,
      });

      expect(res.token).toBe('real-session-token-123');
      expect(res.user.id).toBe('u1');
      expect(fetchMock).toHaveBeenCalledWith('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: testUser.email, password: testUser.password }),
      });
    });

    it('throws an explicit service error on network failure instead of creating a local token', async () => {
      const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

      await expect(
        authenticateWithApi({
          mode: 'login',
          email: testUser.email,
          password: testUser.password,
          fetchFn: fetchMock as unknown as typeof fetch,
        })
      ).rejects.toThrow('Unable to reach the authentication service');
    });

    it('throws an explicit service error on 502/503/500 responses', async () => {
      const html502 = vi.fn().mockResolvedValue(
        new Response('<html>Bad Gateway</html>', { status: 502 })
      );

      await expect(
        authenticateWithApi({
          mode: 'login',
          email: testUser.email,
          password: testUser.password,
          fetchFn: html502 as unknown as typeof fetch,
        })
      ).rejects.toThrow('temporarily unavailable (HTTP 502)');

      const json500 = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({}), { status: 500 })
      );

      await expect(
        authenticateWithApi({
          mode: 'register',
          email: testUser.email,
          password: testUser.password,
          displayName: testUser.displayName,
          fetchFn: json500 as unknown as typeof fetch,
        })
      ).rejects.toThrow('temporarily unavailable (HTTP 500)');
    });

    it('propagates 400, 401, 409, and 429 API errors without local fallback', async () => {
      const badReq = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: 'Invalid login request' }), { status: 400 })
      );
      await expect(
        authenticateWithApi({
          mode: 'login',
          email: 'bad',
          password: 'x',
          fetchFn: badReq as unknown as typeof fetch,
        })
      ).rejects.toThrow('Invalid login request');

      const validationErr = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: 'Validation failed',
            details: { fieldErrors: { displayName: ['String must contain at least 2 character(s)'] } },
          }),
          { status: 400 }
        )
      );
      await expect(
        authenticateWithApi({
          mode: 'register',
          email: testUser.email,
          password: testUser.password,
          displayName: 'A',
          fetchFn: validationErr as unknown as typeof fetch,
        })
      ).rejects.toThrow('Validation failed (displayName: String must contain at least 2 character(s))');

      const conflict = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: 'User with this email already exists' }), { status: 409 })
      );
      await expect(
        authenticateWithApi({
          mode: 'register',
          email: testUser.email,
          password: testUser.password,
          displayName: testUser.displayName,
          fetchFn: conflict as unknown as typeof fetch,
        })
      ).rejects.toThrow('An account with this email already exists');

      const rateLimited = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: 'Too many failed login attempts.' }), { status: 429 })
      );
      await expect(
        authenticateWithApi({
          mode: 'login',
          email: testUser.email,
          password: testUser.password,
          fetchFn: rateLimited as unknown as typeof fetch,
        })
      ).rejects.toThrow('Too many failed login attempts.');
    });

    it('rejects incomplete 200 payloads that lack a real token or user', async () => {
      const missingToken = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ user: { id: 'u1', email: 'w@s.com' } }), { status: 200 })
      );

      await expect(
        authenticateWithApi({
          mode: 'login',
          email: 'w@s.com',
          password: generateTestPassword(),
          fetchFn: missingToken as unknown as typeof fetch,
        })
      ).rejects.toThrow('incomplete session response');
    });
  });

  describe('token sanitization and local/demo mode gating', () => {
    it('rejects local-token-* values when local/demo mode is disabled', () => {
      const prodEnv = {};
      expect(isLocalDemoModeEnabled(prodEnv)).toBe(false);
      expect(isLocalAuthToken('local-token-1700000000')).toBe(true);
      expect(getInitialAuthToken('local-token-1700000000', prodEnv)).toBeNull();
      expect(getInitialAuthToken('real-session-token', prodEnv)).toBe('real-session-token');
      expect(shouldVerifySessionWithServer('real-session-token', prodEnv)).toBe(true);
    });

    it('permits local-token-* and skips /auth/me only when intentional local/demo mode is enabled', () => {
      const demoEnv = { VITE_LOCAL_DEMO_MODE: 'true' };
      expect(isLocalDemoModeEnabled(demoEnv)).toBe(true);
      expect(getInitialAuthToken('local-token-1700000000', demoEnv)).toBe('local-token-1700000000');
      expect(shouldVerifySessionWithServer('local-token-1700000000', demoEnv)).toBe(false);
      expect(shouldVerifySessionWithServer('real-session-token', demoEnv)).toBe(true);
    });
  });

  describe('App.tsx & AuthModal.tsx regression guards', () => {
    it.each(['false', 'true'])('renders the login form with demo mode set to %s', (mode) => {
      vi.stubEnv('VITE_LOCAL_DEMO_MODE', mode);
      vi.stubEnv('VITE_ENABLE_LOCAL_AUTH', 'false');
      try {
        const html = renderToStaticMarkup(createElement(AuthModal, {
          isOpen: true, defaultMode: 'login', onClose: vi.fn(), onAuthSuccess: vi.fn(),
        }));
        expect(html).toContain('Sign In to OpenScript');
        expect(html.includes('Continue in Local Demo Mode')).toBe(mode === 'true');
      } finally {
        vi.unstubAllEnvs();
      }
    });

    it('ensures AuthModal.handleSubmit never falls back silently to handleLocalStudioAuth', () => {
      const authModalSrc = fs.readFileSync(
        path.resolve(__dirname, '../../components/AuthModal.tsx'),
        'utf8'
      );
      const submitStart = authModalSrc.indexOf('const handleSubmit =');
      const submitEnd = authModalSrc.indexOf('const localDemoMode =');
      expect(submitStart).toBeGreaterThan(-1);
      expect(submitEnd).toBeGreaterThan(submitStart);
      const submitBody = authModalSrc.slice(submitStart, submitEnd);
      expect(submitBody).toContain('authenticateWithApi');
      expect(submitBody).not.toContain('handleLocalStudioAuth');
      expect(submitBody).not.toContain('token-${Date.now()}');
    });

    it('ensures App.tsx closes any secondary auth modal state on logout and auth success', () => {
      const appSrc = fs.readFileSync(
        path.resolve(__dirname, '../../App.tsx'),
        'utf8'
      );

      const logoutStart = appSrc.indexOf('const handleLogout =');
      const logoutEnd = appSrc.indexOf('const handleAuthSuccess =');
      const logoutBody = appSrc.slice(logoutStart, logoutEnd);
      expect(logoutBody).toContain('setAuthToken(null)');
      expect(logoutBody).toContain('setIsAuthModalOpen(false)');
      expect(logoutBody).not.toContain('setIsAuthModalOpen(true)');

      const successStart = appSrc.indexOf('const handleAuthSuccess =');
      const successEnd = appSrc.indexOf('// 1. Initial backend sync');
      const successBody = appSrc.slice(successStart, successEnd);
      expect(successBody).toContain('setIsAuthModalOpen(false)');
      expect(successBody).toContain('setAuthResetToken(null)');
    });
  });
});
