import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildServer } from '../apps/api/src/server';
import { FastifyInstance } from 'fastify';
import { ResilientStore } from '../apps/api/src/services/store.service';
import { AuthService } from '../apps/api/src/services/auth.service';
import { createPasswordResetTestUser, generateIncorrectPassword, generateTestPassword } from './utils/test-credentials';

describe('Backend API: Password Reset & Profile Security', () => {
  let server: FastifyInstance;
  const { initialCredentials, newPassword } = createPasswordResetTestUser('reset');
  const updatedPassword = newPassword;
  const wrongCurrentPassword = generateIncorrectPassword(updatedPassword);
  const newPasswordFinal = generateTestPassword();
  let userId: string;
  let sessionToken: string;

  beforeAll(async () => {
    server = buildServer();
    await server.ready();

    // Register test user
    const res = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: initialCredentials.email,
        password: initialCredentials.password,
        displayName: 'Original Name',
        acceptedTerms: true,
      },
    });

    const body = JSON.parse(res.body);
    userId = body.user.id;
    sessionToken = body.token;
  });

  afterAll(async () => {
    await server.close();
  });

  describe('POST /api/v1/auth/forgot-password & reset-password flow', () => {
    it('generates a password reset record and responds successfully', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/forgot-password',
        payload: {
          email: initialCredentials.email,
        },
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.success).toBe(true);
      expect(data.message).toContain('password reset link has been sent');
    });

    it('rejects invalid email addresses on forgot-password', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/forgot-password',
        payload: {
          email: 'invalid-email-format',
        },
      });

      expect(res.statusCode).toBe(400);
      const data = JSON.parse(res.body);
      expect(data.error).toBe('Valid email address required');
    });

    it('resets password using a valid reset token and issues a fresh session', async () => {
      // Simulate generated reset token
      const rawResetToken = 'mock_reset_token_secret_12345';
      const tokenHash = AuthService.hashToken(rawResetToken);
      const expiresAt = new Date(Date.now() + 3600000);

      await ResilientStore.createPasswordReset(userId, tokenHash, expiresAt);

      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/reset-password',
        payload: {
          token: rawResetToken,
          newPassword: updatedPassword,
        },
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.success).toBe(true);
      expect(data.token).toBeDefined();
      expect(data.user.email).toBe(initialCredentials.email);

      // Verify new password can be used to log in
      const loginRes = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: {
          email: initialCredentials.email,
          password: updatedPassword,
        },
      });
      expect(loginRes.statusCode).toBe(200);
    });

    it('rejects invalid or already-consumed reset tokens', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/reset-password',
        payload: {
          token: 'invalid_or_expired_token_value',
          newPassword: generateTestPassword(),
        },
      });

      expect(res.statusCode).toBe(400);
      const data = JSON.parse(res.body);
      expect(data.error).toContain('Invalid or expired password reset link');
    });

    it('rejects weak new passwords failing complexity rules', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/reset-password',
        payload: {
          token: 'any_valid_token_string_here',
          newPassword: 'short',
        },
      });

      expect(res.statusCode).toBe(400);
      const data = JSON.parse(res.body);
      expect(data.error).toBe('Validation failed');
    });
  });

  describe('PATCH /api/v1/auth/profile', () => {
    let authHeader: { authorization: string };

    beforeAll(async () => {
      // Login with current updated password to get a fresh token
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: {
          email: initialCredentials.email,
          password: updatedPassword,
        },
      });
      const data = JSON.parse(res.body);
      authHeader = { authorization: `Bearer ${data.token}` };
    });

    it('updates user display name when authenticated', async () => {
      const res = await server.inject({
        method: 'PATCH',
        url: '/api/v1/auth/profile',
        headers: authHeader,
        payload: {
          displayName: 'Screenplay Showrunner',
        },
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.user.displayName).toBe('Screenplay Showrunner');

      // Verify GET /me returns the updated name
      const meRes = await server.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: authHeader,
      });
      expect(JSON.parse(meRes.body).user.displayName).toBe('Screenplay Showrunner');
    });

    it('rejects profile update without authorization header', async () => {
      const res = await server.inject({
        method: 'PATCH',
        url: '/api/v1/auth/profile',
        payload: {
          displayName: 'Unauthorized Update',
        },
      });

      expect(res.statusCode).toBe(401);
    });
  });

  describe('POST /api/v1/auth/change-password & revoke-all-sessions', () => {
    let activeToken: string;

    beforeAll(async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: {
          email: initialCredentials.email,
          password: updatedPassword,
        },
      });
      activeToken = JSON.parse(res.body).token;
    });

    it('rejects password change if current password is wrong', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/change-password',
        headers: { authorization: `Bearer ${activeToken}` },
        payload: {
          currentPassword: wrongCurrentPassword,
          newPassword: newPasswordFinal,
        },
      });

      expect(res.statusCode).toBe(401);
      const data = JSON.parse(res.body);
      expect(data.error).toContain('Current password is incorrect');
    });

    it('successfully changes password and keeps current session active', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/change-password',
        headers: { authorization: `Bearer ${activeToken}` },
        payload: {
          currentPassword: updatedPassword,
          newPassword: newPasswordFinal,
        },
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.success).toBe(true);

      // Current session must still be valid
      const meRes = await server.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { authorization: `Bearer ${activeToken}` },
      });
      expect(meRes.statusCode).toBe(200);
    });

    it('revokes all other active sessions across devices', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/revoke-all-sessions',
        headers: { authorization: `Bearer ${activeToken}` },
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.success).toBe(true);
      expect(data.message).toContain('All other active devices');
    });
  });
});
