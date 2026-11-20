import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../apps/api/src/server';

describe('Backend API: Authentication, Sessions & Profile Verification', () => {
  let server: FastifyInstance;

  beforeAll(async () => {
    server = buildServer();
    await server.ready();
  });

  afterAll(async () => {
    await server.close();
  });

  const uniqueId = Date.now();
  const testEmail = `writer_${uniqueId}@openscript.test`;
  const testPassword = 'Password123!';
  const testDisplayName = 'Christopher Nolan';

  let authToken: string;
  let userId: string;

  describe('User Registration (POST /api/v1/auth/register)', () => {
    it('registers a new user and returns JWT token + user profile', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: testEmail,
          password: testPassword,
          displayName: testDisplayName,
        },
      });

      expect(res.statusCode).toBe(201);
      const data = JSON.parse(res.body);
      expect(data.token).toBeDefined();
      expect(data.user).toBeDefined();
      expect(data.user.email).toBe(testEmail);
      expect(data.user.displayName).toBe(testDisplayName);

      authToken = data.token;
      userId = data.user.id;
    });

    it('rejects registration with weak password (missing number or < 8 chars)', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: `weak_${Date.now()}@test.com`,
          password: 'weak',
          displayName: 'Weak User',
        },
      });

      expect(res.statusCode).toBe(400);
      const data = JSON.parse(res.body);
      expect(data.error).toBeDefined();
    });

    it('rejects duplicate registration with an existing email', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: testEmail,
          password: testPassword,
          displayName: 'Duplicate Person',
        },
      });

      expect(res.statusCode).toBe(409);
      const data = JSON.parse(res.body);
      expect(data.error).toContain('already exists');
    });
  });

  describe('User Login (POST /api/v1/auth/login)', () => {
    it('authenticates valid credentials and issues a fresh session token', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: {
          email: testEmail,
          password: testPassword,
        },
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.token).toBeDefined();
      expect(data.user.email).toBe(testEmail);
    });

    it('rejects incorrect password with 401 Unauthorized', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: {
          email: testEmail,
          password: 'WrongPassword99!',
        },
      });

      expect(res.statusCode).toBe(401);
      const data = JSON.parse(res.body);
      expect(data.error).toBeDefined();
    });
  });

  describe('Protected Profile Verification (GET /api/v1/auth/me)', () => {
    it('returns authenticated user profile when Bearer token is provided', async () => {
      const res = await server.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: {
          authorization: `Bearer ${authToken}`,
        },
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.user.id).toBe(userId);
      expect(data.user.email).toBe(testEmail);
      expect(data.user.displayName).toBe(testDisplayName);
    });

    it('rejects unauthorized requests without Authorization header', async () => {
      const res = await server.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
      });

      expect(res.statusCode).toBe(401);
    });
  });

  describe('Google OAuth Configuration & Sign-In', () => {
    it('GET /api/v1/auth/config provides client auth configuration for Google Single Sign-On', async () => {
      const res = await server.inject({
        method: 'GET',
        url: '/api/v1/auth/config',
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.googleClientId).toBeDefined();
      expect(typeof data.hasGoogleAuth).toBe('boolean');
    });

    it('POST /api/v1/auth/google provisions a user account via Google verified identity', async () => {
      const googleEmail = `google_screenplay_${Date.now()}@gmail.com`;
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/google',
        payload: {
          credential: 'mock-google-token-test-user',
          email: googleEmail,
          displayName: 'Google Test Writer',
        },
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.success).toBe(true);
      expect(data.token).toBeDefined();
      expect(data.user.email).toBe(googleEmail);
      expect(data.user.displayName).toBe('Google Test Writer');
    });
  });
});
