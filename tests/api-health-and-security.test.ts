import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../apps/api/src/server';

const originalEnv = { ...process.env };

function resetEnv() {
  process.env = { ...originalEnv };
}

function setEnv(env: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

async function createServer(env: Record<string, string | undefined> = {}): Promise<FastifyInstance> {
  setEnv(env);
  const server = buildServer();
  await server.ready();
  return server;
}

describe('Backend API: Health Checks, Discovery & Security Headers', () => {
  let server: FastifyInstance;

  afterEach(async () => {
    if (server) {
      await server.close();
      server = undefined as any;
    }
    resetEnv();
  });

  describe('Health Check Endpoints (default NODE_ENV=test)', () => {
    beforeEach(async () => {
      server = await createServer();
    });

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

    it('GET / returns verbose root discovery with all endpoint mappings', async () => {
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

  describe('Documentation & Swagger Endpoints (NODE_ENV=test)', () => {
    beforeEach(async () => {
      server = await createServer({ NODE_ENV: 'test' });
    });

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

  describe('Security & Crawler Shield Headers (NODE_ENV=test)', () => {
    beforeEach(async () => {
      server = await createServer({ NODE_ENV: 'test' });
    });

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

  describe('Content Security Policy Headers (NODE_ENV=test)', () => {
    beforeEach(async () => {
      server = await createServer({ NODE_ENV: 'test' });
    });

    it('enforces restrictive CSP on JSON API responses', async () => {
      const res = await server.inject({
        method: 'GET',
        url: '/api/v1/health',
      });

      expect(res.statusCode).toBe(200);
      const csp = res.headers['content-security-policy'];
      expect(csp).toBeDefined();
      expect(csp).toContain("default-src 'none'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("base-uri 'none'");
      expect(csp).toContain("form-action 'none'");
    });

    it('allows Swagger UI to function with appropriate CSP', async () => {
      const res = await server.inject({
        method: 'GET',
        url: '/docs/',
      });

      expect(res.statusCode).toBe(200);
      const csp = res.headers['content-security-policy'];
      expect(csp).toBeDefined();
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("script-src 'self' 'unsafe-inline'");
      expect(csp).toContain("style-src 'self' 'unsafe-inline' https://fonts.googleapis.com");
      expect(csp).toContain("font-src 'self' https://fonts.gstatic.com");
      expect(csp).toContain("frame-ancestors 'none'");
    });
  });

  describe('Documentation enablement: NODE_ENV=development', () => {
    beforeEach(async () => {
      server = await createServer({ NODE_ENV: 'development' });
    });

    it('GET / returns verbose root discovery with endpoints', async () => {
      const res = await server.inject({ method: 'GET', url: '/' });
      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.endpoints).toBeDefined();
      expect(data.endpoints.docs).toBe('/docs');
    });

    it('GET /docs returns 200', async () => {
      const res = await server.inject({ method: 'GET', url: '/docs/' });
      expect(res.statusCode).toBe(200);
    });
  });

  describe('Documentation disablement: NODE_ENV=production (default)', () => {
    beforeEach(async () => {
      server = await createServer({ NODE_ENV: 'production' });
    });

    it('GET / returns exact minimal response', async () => {
      const res = await server.inject({ method: 'GET', url: '/' });
      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data).toEqual({
        service: 'OpenScript Studio API',
        status: 'online',
      });
      expect(data.version).toBeUndefined();
      expect(data.endpoints).toBeUndefined();
      expect(data.swaggerUrl).toBeUndefined();
      expect(data.studioUiUrl).toBeUndefined();
    });

    it('GET /docs returns 404', async () => {
      const res = await server.inject({ method: 'GET', url: '/docs' });
      expect(res.statusCode).toBe(404);
    });

    it('GET /docs/ returns 404', async () => {
      const res = await server.inject({ method: 'GET', url: '/docs/' });
      expect(res.statusCode).toBe(404);
    });

    it('GET /documentation returns 404', async () => {
      const res = await server.inject({ method: 'GET', url: '/documentation' });
      expect(res.statusCode).toBe(404);
    });

    it('OpenAPI JSON discovery endpoint returns 404', async () => {
      const res = await server.inject({ method: 'GET', url: '/docs/json' });
      expect(res.statusCode).toBe(404);
    });

    it('OpenAPI YAML discovery endpoint returns 404', async () => {
      const res = await server.inject({ method: 'GET', url: '/docs/yaml' });
      expect(res.statusCode).toBe(404);
    });

    it('Health endpoints remain operational', async () => {
      const healthRes = await server.inject({ method: 'GET', url: '/api/v1/health' });
      expect(healthRes.statusCode).toBe(200);
      const healthData = JSON.parse(healthRes.body);
      expect(healthData.status).toBe('ok');

      const collabRes = await server.inject({ method: 'GET', url: '/api/collaboration' });
      expect(collabRes.statusCode).toBe(200);
      const collabData = JSON.parse(collabRes.body);
      expect(collabData.status).toBe('websocket_ready');
    });
  });

  describe('Documentation explicit opt-in: ENABLE_API_DOCS=true in production', () => {
    beforeEach(async () => {
      server = await createServer({ NODE_ENV: 'production', ENABLE_API_DOCS: 'true' });
    });

    it('GET / returns verbose root discovery with endpoints', async () => {
      const res = await server.inject({ method: 'GET', url: '/' });
      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.endpoints).toBeDefined();
      expect(data.endpoints.docs).toBe('/docs');
    });

    it('GET /docs returns 200', async () => {
      const res = await server.inject({ method: 'GET', url: '/docs/' });
      expect(res.statusCode).toBe(200);
    });

    it('GET /documentation redirects to /docs', async () => {
      const res = await server.inject({ method: 'GET', url: '/documentation' });
      expect(res.statusCode).toBe(302);
      expect(res.headers.location).toBe('/docs');
    });

    it('Health endpoints remain operational', async () => {
      const res = await server.inject({ method: 'GET', url: '/api/v1/health' });
      expect(res.statusCode).toBe(200);
    });
  });

  describe('Documentation explicit opt-out: ENABLE_API_DOCS=false in production', () => {
    beforeEach(async () => {
      server = await createServer({ NODE_ENV: 'production', ENABLE_API_DOCS: 'false' });
    });

    it('GET / returns minimal response', async () => {
      const res = await server.inject({ method: 'GET', url: '/' });
      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data).toEqual({
        service: 'OpenScript Studio API',
        status: 'online',
      });
    });

    it('GET /docs returns 404', async () => {
      const res = await server.inject({ method: 'GET', url: '/docs/' });
      expect(res.statusCode).toBe(404);
    });
  });

  describe('ENABLE_API_DOCS=false in development does not disable docs (NODE_ENV takes precedence)', () => {
    beforeEach(async () => {
      server = await createServer({ NODE_ENV: 'development', ENABLE_API_DOCS: 'false' });
    });

    it('GET / still returns verbose discovery', async () => {
      const res = await server.inject({ method: 'GET', url: '/' });
      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.endpoints).toBeDefined();
    });
  });

  describe('Existing API functionality remains unaffected in production', () => {
    beforeEach(async () => {
      server = await createServer({ NODE_ENV: 'production' });
    });

    it('API routes are still registered', async () => {
      const projectsRes = await server.inject({ method: 'GET', url: '/api/v1/projects' });
      expect(projectsRes.statusCode).not.toBe(404);

      const authRes = await server.inject({ method: 'POST', url: '/api/v1/auth/login' });
      expect(authRes.statusCode).not.toBe(404);
    });

    it('Admin routes are still registered', async () => {
      const res = await server.inject({ method: 'GET', url: '/api/v1/admin/overview' });
      expect(res.statusCode).not.toBe(404);
    });
  });
});