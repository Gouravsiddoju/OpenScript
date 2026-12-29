import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../apps/api/src/server';
import { createTestUser } from './utils/test-credentials';

describe('Backend API: Projects Lifecycle, RBAC Access & Share Joining', () => {
  let server: FastifyInstance;

  beforeAll(async () => {
    server = buildServer();
    await server.ready();
  });

  afterAll(async () => {
    await server.close();
  });

  let ownerToken: string;
  let collaboratorToken: string;
  let strangerToken: string;
  let projectId: string;

  beforeAll(async () => {
    const ownerCredentials = createTestUser('owner', 'Studio Owner');
    const collaboratorCredentials = createTestUser('collab', 'Staff Writer');
    const strangerCredentials = createTestUser('stranger', 'Random Stranger');

    // Register owner
    const regOwner = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: ownerCredentials.email, password: ownerCredentials.password, displayName: ownerCredentials.displayName, acceptedTerms: true },
    });
    ownerToken = JSON.parse(regOwner.body).token;

    // Register collaborator
    const regCollab = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: collaboratorCredentials.email, password: collaboratorCredentials.password, displayName: collaboratorCredentials.displayName, acceptedTerms: true },
    });
    collaboratorToken = JSON.parse(regCollab.body).token;

    // Register stranger
    const regStranger = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: strangerCredentials.email, password: strangerCredentials.password, displayName: strangerCredentials.displayName, acceptedTerms: true },
    });
    strangerToken = JSON.parse(regStranger.body).token;
  });

  it('1. POST /api/v1/projects creates a new screenplay project workspace', async () => {
    const res = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        name: 'The Solaris Paradox',
        description: 'Hard sci-fi psychological thriller',
      },
    });

    expect(res.statusCode).toBe(201);
    const data = JSON.parse(res.body);
    expect(data.project).toBeDefined();
    expect(data.project.name).toBe('The Solaris Paradox');
    expect(data.project.id).toBeDefined();

    projectId = data.project.id;
  });

  it('2. GET /api/v1/projects lists accessible projects for authenticated user', async () => {
    const res = await server.inject({
      method: 'GET',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${ownerToken}` },
    });

    expect(res.statusCode).toBe(200);
    const data = JSON.parse(res.body);
    expect(Array.isArray(data.projects)).toBe(true);
    expect(data.projects.some((p: any) => p.id === projectId)).toBe(true);
  });

  it('3. GET /api/v1/projects/:id allows owner to retrieve project details', async () => {
    const res = await server.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });

    expect(res.statusCode).toBe(200);
    const data = JSON.parse(res.body);
    expect(data.project.id).toBe(projectId);
    expect(data.project.name).toBe('The Solaris Paradox');
  });

  it('4. Rejects stranger access with 403 Forbidden before joining', async () => {
    const res = await server.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}`,
      headers: { authorization: `Bearer ${strangerToken}` },
    });

    expect(res.statusCode).toBe(403);
  });

  it('5. POST /api/v1/projects/:id/join admits stranger via share link', async () => {
    const res = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/join`,
      headers: { authorization: `Bearer ${strangerToken}` },
      payload: { role: 'co-writer' },
    });

    expect(res.statusCode).toBe(200);
    const data = JSON.parse(res.body);
    expect(data.success).toBe(true);
    expect(data.role).toBe('co-writer');

    // Stranger can now access the project
    const accessRes = await server.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}`,
      headers: { authorization: `Bearer ${strangerToken}` },
    });
    expect(accessRes.statusCode).toBe(200);
  });

  it('6. PATCH /api/v1/projects/:id updates project title and description', async () => {
    const res = await server.inject({
      method: 'PATCH',
      url: `/api/v1/projects/${projectId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        name: 'The Solaris Paradox (Shooting Draft)',
        description: 'Approved for principal photography',
      },
    });

    expect(res.statusCode).toBe(200);
    const data = JSON.parse(res.body);
    expect(data.project.name).toBe('The Solaris Paradox (Shooting Draft)');
    expect(data.project.description).toBe('Approved for principal photography');
  });

  it('7. DELETE /api/v1/projects/:id deletes project workspace', async () => {
    const res = await server.inject({
      method: 'DELETE',
      url: `/api/v1/projects/${projectId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });

    expect(res.statusCode).toBe(200);
    const data = JSON.parse(res.body);
    expect(data.success).toBe(true);

    // Verify it is no longer listed in user's projects
    const listRes = await server.inject({
      method: 'GET',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    const listData = JSON.parse(listRes.body);
    expect(listData.projects.some((p: any) => p.id === projectId)).toBe(false);

    // Verify access is blocked (403 or 404)
    const checkRes = await server.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect([403, 404]).toContain(checkRes.statusCode);
  });
});
