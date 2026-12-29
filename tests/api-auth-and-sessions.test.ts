import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../apps/api/src/server';
import { createTestUser, generateIncorrectPassword, generateTestEmail } from './utils/test-credentials';

describe('Backend API: Authentication, Sessions & Profile Verification', () => {
  let server: FastifyInstance;

  beforeAll(async () => {
    server = buildServer();
    await server.ready();
  });

  afterAll(async () => {
    await server.close();
  });

  const testUser = createTestUser('writer', 'Christopher Nolan');
  const wrongPassword = generateIncorrectPassword(testUser.password);

  let authToken: string;
  let userId: string;

  describe('User Registration (POST /api/v1/auth/register)', () => {
    it('registers a new user and returns JWT token + user profile', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: testUser.email,
          password: testUser.password,
          displayName: testUser.displayName,
          acceptedTerms: true,
        },
      });

      expect(res.statusCode).toBe(201);
      const data = JSON.parse(res.body);
      expect(data.token).toBeDefined();
      expect(data.user).toBeDefined();
      expect(data.user.email).toBe(testUser.email);
      expect(data.user.displayName).toBe(testUser.displayName);

      authToken = data.token;
      userId = data.user.id;
    });

    it('rejects registration with weak password (missing number or < 8 chars)', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: generateTestEmail('weak'),
          password: 'weak',
          displayName: 'Weak User',
          acceptedTerms: true,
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
          email: testUser.email,
          password: testUser.password,
          displayName: 'Duplicate Person',
          acceptedTerms: true,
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
          email: testUser.email,
          password: testUser.password,
        },
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.token).toBeDefined();
      expect(data.user.email).toBe(testUser.email);
    });

    it('rejects incorrect password with 401 Unauthorized', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: {
          email: testUser.email,
          password: wrongPassword,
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
      expect(data.user.email).toBe(testUser.email);
      expect(data.user.displayName).toBe(testUser.displayName);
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
      const googleEmail = generateTestEmail('google_screenplay');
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