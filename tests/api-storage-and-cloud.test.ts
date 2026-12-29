import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../apps/api/src/server';
import { RateLimiterService } from '../apps/api/src/services/rate-limit.service';
import { createTestUser } from './utils/test-credentials';

describe('Backend API: Cloud Storage, Backups & Rate Limiting Defense', () => {
  let server: FastifyInstance;
  let ownerToken: string;
  let projectId: string;

  beforeAll(async () => {
    server = buildServer();
    await server.ready();

    const ownerCredentials = createTestUser('storage_owner', 'Storage Owner');

    const reg = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: ownerCredentials.email,
        password: ownerCredentials.password,
        displayName: ownerCredentials.displayName,
        acceptedTerms: true,
      },
    });
    ownerToken = JSON.parse(reg.body).token;

    const proj = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { name: 'Storage Test Project' },
    });
    projectId = JSON.parse(proj.body).project.id;
  });

  afterAll(async () => {
    await server.close();
  });

  describe('Storage Status & Health', () => {
    it('1. GET /api/v1/storage/status reports active storage provider and health info', async () => {
      const res = await server.inject({
        method: 'GET',
        url: '/api/v1/storage/status',
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.provider).toBeDefined();
      expect(['s3', 'r2', 'minio', 'local']).toContain(data.provider);
      expect(typeof data.configured).toBe('boolean');
      expect(Object.keys(data).sort()).toEqual(['configured', 'provider']);
      expect(data).not.toHaveProperty('localPath');
      expect(data).not.toHaveProperty('bucket');
      expect(data).not.toHaveProperty('endpoint');
      expect(res.body).not.toMatch(/localPath|bucket|endpoint/i);
    });

    it('2. POST /api/v1/storage/backup saves a screenplay snapshot backup', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/storage/backup',
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: {
          projectId,
          filename: 'snapshot_v1.json',
          content: JSON.stringify({ title: 'Backup Script', rev: 1 }),
          contentType: 'application/json',
          metadata: { author: 'Screenwriter' },
        },
      });

      expect(res.statusCode).toBe(201);
      const data = JSON.parse(res.body);
      expect(data.success).toBe(true);
      expect(data.backup).toBeDefined();
      expect(data.backup.filename).toBe('snapshot_v1.json');
    });
  });

  describe('RateLimiterService (Brute-Force & Credential Stuffing Shield)', () => {
    const testKey = `test_rate_limit_${Date.now()}`;

    it('allows initial requests under the limit threshold', () => {
      const status = RateLimiterService.check(testKey, 3, 60000, 60000);
      expect(status.isAllowed).toBe(true);
      expect(status.remainingAttempts).toBe(3);
    });

    it('records failed attempts and blocks requests when limit is exceeded', () => {
      // Record 3 failures
      RateLimiterService.recordFailure(testKey, 3, 60000, 60000);
      RateLimiterService.recordFailure(testKey, 3, 60000, 60000);
      RateLimiterService.recordFailure(testKey, 3, 60000, 60000);

      const status = RateLimiterService.check(testKey, 3, 60000, 60000);
      expect(status.isAllowed).toBe(false);
      expect(status.remainingAttempts).toBe(0);
      expect(status.retryAfterSeconds).toBeGreaterThan(0);
    });

    it('clears rate limit lock upon successful authentication / reset', () => {
      RateLimiterService.reset(testKey);

      const status = RateLimiterService.check(testKey, 3, 60000, 60000);
      expect(status.isAllowed).toBe(true);
      expect(status.remainingAttempts).toBe(3);
    });
  });
});
