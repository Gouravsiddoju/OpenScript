import http from 'node:http';
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../server';
import { ResilientStore, memStore } from '../services/store.service';
import { AuthService } from '../services/auth.service';
import {
  BRIDGE_HEADERS,
  canAcceptInboundBridge,
  getPublicTargetDescriptors,
  signBridgeHeaders,
  verifyBridgeHeaders,
} from '../services/adminTargets.service';
import { AdminTargetsResponseSchema } from '@openscript/screenplay-schema';

describe('Multi-Environment Admin Portal & One-Way Bridge Security', () => {
  let server: FastifyInstance;
  let mockRemoteServer: http.Server | null = null;
  let mockRemoteUrl = '';

  const envBackup: Record<string, string | undefined> = {};
  const saveEnv = (keys: string[]) => {
    for (const k of keys) {
      if (!(k in envBackup)) envBackup[k] = process.env[k];
    }
  };

  beforeAll(async () => {
    saveEnv([
      'ADMIN_ENV_NAME',
      'ADMIN_ALLOW_INBOUND_BRIDGE',
      'ADMIN_BRIDGE_SECRET',
      'ADMIN_TARGETS_JSON',
      'ADMIN_REMOTE_DEV_API_URL',
    ]);
    server = buildServer();
    await server.ready();
  });

  afterEach(async () => {
    if (mockRemoteServer) {
      await new Promise<void>((resolve) => mockRemoteServer!.close(() => resolve()));
      mockRemoteServer = null;
      mockRemoteUrl = '';
    }
  });

  afterAll(async () => {
    for (const [k, v] of Object.entries(envBackup)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await server.close();
  });

  it('1. Enforces strict one-way bridge signature verification (Prod -> Dev allowed, Dev -> Prod always blocked)', () => {
    const secret = 'super-secure-multi-env-bridge-secret-2026';
    process.env.ADMIN_BRIDGE_SECRET = secret;

    // Production NEVER accepts inbound bridge even if ADMIN_ALLOW_INBOUND_BRIDGE is true
    process.env.ADMIN_ENV_NAME = 'production';
    process.env.ADMIN_ALLOW_INBOUND_BRIDGE = 'true';
    expect(canAcceptInboundBridge()).toBe(false);

    const signedHeaders = signBridgeHeaders({
      method: 'GET',
      pathWithQuery: '/api/v1/admin/overview',
      actorId: '11111111-1111-4111-8111-111111111111',
      actorEmail: 'prod-boss@openscript.app',
      actorDisplayName: 'Prod Boss',
      actorRole: 'super_admin',
    });

    const prodInboundAttempt = verifyBridgeHeaders({
      headers: signedHeaders,
      method: 'GET',
      pathWithQuery: '/api/v1/admin/overview',
    });
    expect(prodInboundAttempt.valid).toBe(false);

    // Non-production target (dev) with ADMIN_ALLOW_INBOUND_BRIDGE=true accepts valid signatures
    process.env.ADMIN_ENV_NAME = 'dev';
    expect(canAcceptInboundBridge()).toBe(true);

    const devVerified = verifyBridgeHeaders({
      headers: signedHeaders,
      method: 'GET',
      pathWithQuery: '/api/v1/admin/overview',
    });
    expect(devVerified.valid).toBe(true);
    if (devVerified.valid) {
      expect(devVerified.actor.actorEmail).toBe('prod-boss@openscript.app');
      expect(devVerified.actor.platformRole).toBe('super_admin');
    }

    // Tampered method or expired timestamp must fail
    const wrongMethod = verifyBridgeHeaders({
      headers: signedHeaders,
      method: 'DELETE',
      pathWithQuery: '/api/v1/admin/overview',
    });
    expect(wrongMethod.valid).toBe(false);

    const staleHeaders = {
      ...signedHeaders,
      [BRIDGE_HEADERS.timestamp]: String(Date.now() - 120_000),
    };
    expect(
      verifyBridgeHeaders({
        headers: staleHeaders,
        method: 'GET',
        pathWithQuery: '/api/v1/admin/overview',
      }).valid
    ).toBe(false);
  });

  it('2. Dev server accepts inbound bridged super_admin calls and logs actor audit attribution', async () => {
    process.env.ADMIN_ENV_NAME = 'dev';
    process.env.ADMIN_ALLOW_INBOUND_BRIDGE = 'true';
    process.env.ADMIN_BRIDGE_SECRET = 'shared-dev-bridge-secret-1234567890';
    delete process.env.ADMIN_TARGETS_JSON;

    const bridgedHeaders = signBridgeHeaders({
      method: 'PATCH',
      pathWithQuery: '/api/v1/admin/settings/enable_ai_copilot',
      actorId: '99999999-9999-4999-8999-999999999999',
      actorEmail: 'remote-superadmin@openscript.app',
      actorDisplayName: 'Remote SuperAdmin',
      actorRole: 'super_admin',
    });

    const patchRes = await server.inject({
      method: 'PATCH',
      url: '/api/v1/admin/settings/enable_ai_copilot',
      headers: bridgedHeaders,
      payload: {
        value: false,
        reason: 'Bridged toggle from Production console',
      },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(
      memStore.adminAuditLogs.some(
        (l) =>
          l.actorEmail === 'remote-superadmin@openscript.app' &&
          l.action === 'admin.setting.enable_ai_copilot' &&
          l.reason === 'Bridged toggle from Production console'
      )
    ).toBe(true);
  });

  it('3. Single portal on Production handles scoped admin-login (Prod = all targets, Dev = dev-only) and signed X-Admin-Target bridge forwarding', async () => {
    const bridgeSecret = 'prod-to-dev-bridge-secret-abcdef123456';
    const capturedRequests: Array<{
      url: string;
      method: string;
      headers: http.IncomingHttpHeaders;
      body: any;
    }> = [];

    mockRemoteServer = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(Buffer.from(c)));
      req.on('end', () => {
        const rawBody = Buffer.concat(chunks).toString('utf8');
        let parsedBody: any = null;
        try {
          parsedBody = rawBody ? JSON.parse(rawBody) : null;
        } catch {
          parsedBody = rawBody;
        }
        capturedRequests.push({
          url: req.url || '/',
          method: req.method || 'GET',
          headers: req.headers,
          body: parsedBody,
        });

        if (req.url === '/api/v1/auth/admin-login' && req.method === 'POST') {
          if (parsedBody?.email === 'devqa@openscript.app' && parsedBody?.password === 'DevQaPass99') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                user: {
                  id: 'dev-qa-user-id',
                  email: 'devqa@openscript.app',
                  displayName: 'Dev QA',
                  role: 'owner',
                  platformRole: 'admin',
                  status: 'active',
                },
                token: 'dev-only-bearer-token-xyz',
                expiresAt: new Date(Date.now() + 3600_000).toISOString(),
                sessionScope: 'scoped',
                allowedTargets: ['dev'],
                primaryTarget: 'dev',
              })
            );
            return;
          }
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid email or password' }));
          return;
        }

        if (req.url === '/api/v1/admin/targets') {
          if (req.headers.authorization === 'Bearer dev-only-bearer-token-xyz') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                currentEnv: 'dev',
                sessionScope: 'scoped',
                allowedTargets: ['dev'],
                targets: [
                  {
                    id: 'dev',
                    label: 'Dev Sandbox',
                    kind: 'dev',
                    isCurrent: true,
                    canBridgeFromPrimary: false,
                  },
                ],
              })
            );
            return;
          }
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Unauthorized' }));
          return;
        }

        if (req.url?.startsWith('/api/v1/admin/overview')) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              totalUsers: 42,
              activeUsers24h: 7,
              suspendedUsers: 0,
              adminUsers: 3,
              activeSessions: 12,
              totalProjects: 19,
              totalDocuments: 25,
              totalRevisions: 80,
              liveCollabRooms: 1,
              liveCollabSockets: 2,
              presenceRooms: 1,
              presencePeers: 2,
              storage: { configured: true, provider: 'r2', bucket: 'openscript-dev-backups' },
              emailConfigured: true,
              dbActive: true,
              serverUptimeSeconds: 120,
              timestamp: new Date().toISOString(),
            })
          );
          return;
        }

        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Not found' }));
      });
    });

    await new Promise<void>((resolve) => mockRemoteServer!.listen(0, '127.0.0.1', resolve));
    const addr = mockRemoteServer.address() as { port: number };
    mockRemoteUrl = `http://127.0.0.1:${addr.port}`;

    process.env.ADMIN_ENV_NAME = 'production';
    process.env.ADMIN_ALLOW_INBOUND_BRIDGE = 'false';
    process.env.ADMIN_BRIDGE_SECRET = bridgeSecret;
    process.env.ADMIN_TARGETS_JSON = JSON.stringify([
      { id: 'production', label: 'Production', kind: 'production', url: 'self' },
      { id: 'dev', label: 'Dev Sandbox', kind: 'dev', url: mockRemoteUrl },
    ]);

    // Public config exposes non-secret target descriptors without URLs
    const pubRes = await server.inject({ method: 'GET', url: '/api/v1/system/public-config' });
    expect(pubRes.statusCode).toBe(200);
    expect(pubRes.body).not.toContain(mockRemoteUrl);
    expect(pubRes.body).not.toContain(bridgeSecret);
    const pubJson = JSON.parse(pubRes.body);
    expect(pubJson.adminTargets.map((t: any) => t.id)).toEqual(['production', 'dev']);

    // Provision a Production super_admin locally
    const prodAdminEmail = `prod-owner-${Date.now()}@openscript.app`;
    const prodHash = await AuthService.hashPassword('ProdSecretPass99');
    await ResilientStore.provisionInternalAdminAccount({
      email: prodAdminEmail,
      displayName: 'Prod Owner',
      passwordHash: prodHash,
      platformRole: 'super_admin',
      mustChangePassword: false,
    });

    // A. Production Admin logs into Production -> unlocks both 'production' and 'dev'
    const prodLogin = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/admin-login',
      payload: { email: prodAdminEmail, password: 'ProdSecretPass99', targetEnv: 'production' },
    });
    expect(prodLogin.statusCode).toBe(200);
    const prodLoginBody = JSON.parse(prodLogin.body);
    expect(prodLoginBody.sessionScope).toBe('all');
    expect(prodLoginBody.allowedTargets).toEqual(['production', 'dev']);

    const targetsRes = await server.inject({
      method: 'GET',
      url: '/api/v1/admin/targets',
      headers: { authorization: `Bearer ${prodLoginBody.token}` },
    });
    expect(targetsRes.statusCode).toBe(200);
    expect(AdminTargetsResponseSchema.safeParse(JSON.parse(targetsRes.body)).success).toBe(true);

    // Prod Admin switches to X-Admin-Target: dev -> forwards signed HMAC bridge headers!
    const bridgedOverview = await server.inject({
      method: 'GET',
      url: '/api/v1/admin/overview',
      headers: {
        authorization: `Bearer ${prodLoginBody.token}`,
        'x-admin-target': 'dev',
      },
    });
    expect(bridgedOverview.statusCode).toBe(200);
    expect(JSON.parse(bridgedOverview.body).totalUsers).toBe(42);
    const lastForwarded = capturedRequests[capturedRequests.length - 1];
    expect(lastForwarded.headers[BRIDGE_HEADERS.actorEmail]).toBe(prodAdminEmail.toLowerCase());
    expect(lastForwarded.headers[BRIDGE_HEADERS.signature]).toBeTruthy();

    // B. Dev QA tester signs into Dev Sandbox via the same portal -> gets Dev-only session
    const devLogin = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/admin-login',
      payload: { email: 'devqa@openscript.app', password: 'DevQaPass99', targetEnv: 'dev' },
    });
    expect(devLogin.statusCode).toBe(200);
    const devLoginBody = JSON.parse(devLogin.body);
    expect(devLoginBody.sessionScope).toBe('scoped');
    expect(devLoginBody.allowedTargets).toEqual(['dev']);

    // Dev QA token can fetch Dev targets & Dev overview via X-Admin-Target: dev (passed as Bearer, NO bridge sig!)
    const devTargetsRes = await server.inject({
      method: 'GET',
      url: '/api/v1/admin/targets',
      headers: {
        authorization: `Bearer ${devLoginBody.token}`,
        'x-admin-target': 'dev',
      },
    });
    expect(devTargetsRes.statusCode).toBe(200);
    expect(JSON.parse(devTargetsRes.body).sessionScope).toBe('scoped');

    const devOverviewRes = await server.inject({
      method: 'GET',
      url: '/api/v1/admin/overview',
      headers: {
        authorization: `Bearer ${devLoginBody.token}`,
        'x-admin-target': 'dev',
      },
    });
    expect(devOverviewRes.statusCode).toBe(200);
    const devReq = capturedRequests[capturedRequests.length - 1];
    expect(devReq.headers.authorization).toBe(`Bearer ${devLoginBody.token}`);
    expect(devReq.headers[BRIDGE_HEADERS.signature]).toBeUndefined();

    // Dev QA token CANNOT access Production overview (rejected with 401/403)!
    const blockedProdOverview = await server.inject({
      method: 'GET',
      url: '/api/v1/admin/overview',
      headers: {
        authorization: `Bearer ${devLoginBody.token}`,
        'x-admin-target': 'production',
      },
    });
    expect([401, 403]).toContain(blockedProdOverview.statusCode);

    // Also verify public descriptor helper never leaks URLs
    const publicList = getPublicTargetDescriptors();
    expect(publicList.length).toBe(2);
    expect((publicList[1] as any).url).toBeUndefined();
  });
});
