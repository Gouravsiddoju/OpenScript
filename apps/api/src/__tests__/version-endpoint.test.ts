import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../server';
import { getAppVersionManifest } from '../utils/appVersion';

describe('API Version Exposure', () => {
  let server: FastifyInstance;

  beforeAll(async () => {
    server = buildServer();
    await server.ready();
  });

  afterAll(async () => {
    await server.close();
  });

  it('exposes appVersion and minSupportedClientVersion on public-config and health', async () => {
    const manifest = getAppVersionManifest();

    const healthRes = await server.inject({ method: 'GET', url: '/api/v1/health' });
    expect(healthRes.statusCode).toBe(200);
    expect(healthRes.json().version).toBe(manifest.version);

    const configRes = await server.inject({ method: 'GET', url: '/api/v1/system/public-config' });
    expect(configRes.statusCode).toBe(200);
    const configBody = configRes.json();
    expect(configBody.appVersion).toBe(manifest.version);
    expect(configBody.minSupportedClientVersion).toBe(manifest.minSupportedClientVersion);
    expect(configBody.termsVersion).toBe(manifest.termsVersion);
  });
});
