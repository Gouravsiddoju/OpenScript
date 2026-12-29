import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../server';

describe('Deleted Project Resurrection Guard', () => {
  let server: FastifyInstance;
  let ownerToken: string;

  beforeAll(async () => {
    server = buildServer();
    await server.ready();

    const reg = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `del-guard-${Date.now()}@studio.com`,
        password: 'OwnerPassword123!',
        displayName: 'Owner',
        acceptedTerms: true,
      },
    });
    ownerToken = JSON.parse(reg.body).token;
  });

  afterAll(async () => {
    await server.close();
  });

  it('returns 404 on stale document PATCH after project deletion and does not resurrect the project', async () => {
    const projRes = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { name: 'To Be Deleted' },
    });
    expect(projRes.statusCode).toBe(201);
    const projectId = JSON.parse(projRes.body).project.id;

    const docRes = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/documents`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { title: 'To Be Deleted' },
    });
    expect(docRes.statusCode).toBe(201);
    const docId = JSON.parse(docRes.body).document.id;

    const delRes = await server.inject({
      method: 'DELETE',
      url: `/api/v1/projects/${projectId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(delRes.statusCode).toBe(200);

    // Stale autosave from another tab/device must NOT resurrect the deleted project
    const stalePatch = await server.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${docId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        revisionNumber: 1,
        title: 'To Be Deleted',
        content: {
          schemaVersion: 2,
          id: docId,
          projectId,
          revisionNumber: 1,
          metadata: {
            title: 'To Be Deleted',
            credit: 'written by',
            authors: ['Owner'],
            draftLabel: 'First Draft',
            draftColor: 'White',
            isLocked: false,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          content: [
            { id: crypto.randomUUID(), type: 'sceneHeading', text: 'INT. ROOM - DAY' },
          ],
        },
      },
    });
    expect(stalePatch.statusCode).toBe(404);

    const listRes = await server.inject({
      method: 'GET',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    const projects = JSON.parse(listRes.body).projects;
    expect(projects.some((p: any) => p.id === projectId)).toBe(false);
  });
});
