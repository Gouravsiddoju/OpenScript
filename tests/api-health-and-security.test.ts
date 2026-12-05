import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../apps/api/src/server';

describe('Backend API: Health Checks, Discovery & Security Headers', () => {
  let server: FastifyInstance;

  beforeAll(async () => {
    server = buildServer();
    await server.ready();
  });

  afterAll(async () => {
    await server.close();
  });

  describe('Health Check Endpoints', () => {
    it('GET /api/v1/health returns 200 OK with service info and timestamp', async () => {
      const res = await server.inject({
        method: 'GET',
        url: '/api/v1/health',
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.status).toBe('ok');
      expect(data.service).toBe('openscript-api');
      expect(data.storage).toEqual({ status: expect.stringMatching(/^(connected|local)$/) });
      expect(res.body).not.toMatch(/localPath|bucket|endpoint/i);
      expect(data.timestamp).toBeDefined();
      expect(new Date(data.timestamp).getTime()).not.toBeNaN();
    });

    it('GET /api/collaboration returns 200 with websocket readiness status', async () => {
      const res = await server.inject({
        method: 'GET',
        url: '/api/collaboration',
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.status).toBe('websocket_ready');
      expect(data.service).toBe('openscript-collaboration');
      expect(data.protocol).toBe('yjs-hocuspocus');
      expect(data.timestamp).toBeDefined();
    });

    it('GET / returns root API discovery directory with all endpoint mappings', async () => {
      const res = await server.inject({
        method: 'GET',
        url: '/',
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.service).toBe('OpenScript Studio API');
      expect(data.status).toBe('online');
      expect(data.version).toBe('0.2.0');
      expect(data.endpoints).toBeDefined();
      expect(data.endpoints.health).toBe('/api/v1/health');
      expect(data.endpoints.projects).toBe('/api/v1/projects');
      expect(data.endpoints.docs).toBe('/docs');
    });
  });

  describe('Documentation & Swagger Endpoints', () => {
    it('GET /documentation redirects to /docs', async () => {
      const res = await server.inject({
        method: 'GET',
        url: '/documentation',
      });

      expect(res.statusCode).toBe(302);
      expect(res.headers.location).toBe('/docs');
    });

    it('GET /docs returns interactive OpenAPI documentation UI', async () => {
      const res = await server.inject({
        method: 'GET',
        url: '/docs/',
      });

      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });
  });

  describe('Security & Crawler Shield Headers', () => {
    it('attaches strict anti-crawler X-Robots-Tag to prevent search engine indexing', async () => {
      const res = await server.inject({
        method: 'GET',
        url: '/api/v1/health',
      });

      expect(res.headers['x-robots-tag']).toBe('noindex, nofollow, noarchive, nosnippet');
    });

    it('enforces MIME-sniffing protection and clickjacking defense headers', async () => {
      const res = await server.inject({
        method: 'GET',
        url: '/',
      });

      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    });

    it('supports CORS preflight checks for authorized web origins', async () => {
      const res = await server.inject({
        method: 'OPTIONS',
        url: '/api/v1/health',
        headers: {
          origin: 'http://localhost:5173',
          'access-control-request-method': 'GET',
        },
      });

      expect(res.statusCode).toBe(204);
      expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
      expect(res.headers['access-control-allow-credentials']).toBe('true');
    });
  });
});
