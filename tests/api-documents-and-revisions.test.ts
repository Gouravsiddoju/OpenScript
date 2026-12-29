import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../apps/api/src/server';
import { createScreenplayBlock } from '../packages/screenplay-schema/src';
import { createTestUser } from './utils/test-credentials';

describe('Backend API: Documents, Optimistic Locking & Revisions', () => {
  let server: FastifyInstance;

  beforeAll(async () => {
    server = buildServer();
    await server.ready();
  });

  afterAll(async () => {
    await server.close();
  });

  let ownerToken: string;
  let readerToken: string;
  let projectId: string;
  let documentId: string;

  beforeAll(async () => {
    const ownerCredentials = createTestUser('doc_owner', 'Doc Owner');
    const readerCredentials = createTestUser('doc_reader', 'Script Reader');

    // Register owner
    const regOwner = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: ownerCredentials.email, password: ownerCredentials.password, displayName: ownerCredentials.displayName, acceptedTerms: true },
    });
    ownerToken = JSON.parse(regOwner.body).token;

    // Create project
    const projRes = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { name: 'Document Test Workspace' },
    });
    projectId = JSON.parse(projRes.body).project.id;

    // Register reader & join project as reader
    const regReader = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: readerCredentials.email, password: readerCredentials.password, displayName: readerCredentials.displayName, acceptedTerms: true },
    });
    readerToken = JSON.parse(regReader.body).token;
    await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/join`,
      headers: { authorization: `Bearer ${readerToken}` },
      payload: { role: 'reader' },
    });
  });

  it('1. POST /api/v1/projects/:projectId/documents creates a canonical screenplay AST', async () => {
    const res = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/documents`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { title: 'The Quantum Heist' },
    });

    expect(res.statusCode).toBe(201);
    const data = JSON.parse(res.body);
    expect(data.document).toBeDefined();
    expect(data.document.id).toBeDefined();
    expect(data.document.revisionNumber).toBe(1);

    documentId = data.document.id;
  });

  it('2. GET /api/v1/documents/:id retrieves screenplay AST content', async () => {
    const res = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });

    expect(res.statusCode).toBe(200);
    const data = JSON.parse(res.body);
    expect(data.document.id).toBe(documentId);
    expect(data.document.title).toBe('The Quantum Heist');
  });

  it('3. PATCH /api/v1/documents/:id updates content and increments revision number', async () => {
    const updatedAst = {
      schemaVersion: 2,
      id: documentId,
      projectId,
      revisionNumber: 2,
      metadata: {
        title: 'The Quantum Heist (Rev 2)',
        credit: 'written by',
        authors: ['Doc Owner'],
        draftLabel: 'First Draft',
        draftColor: 'White',
        isLocked: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      content: [
        createScreenplayBlock({
          id: crypto.randomUUID(),
          type: 'sceneHeading',
          text: 'INT. VAULT - DAWN',
        }),
        createScreenplayBlock({
          id: crypto.randomUUID(),
          type: 'action',
          text: 'Laser beams illuminate diamond dust suspended in dry air.',
        }),
      ],
    };

    const res = await server.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        revisionNumber: 1, // Matches current revision
        content: updatedAst,
      },
    });

    expect(res.statusCode).toBe(200);
    const data = JSON.parse(res.body);
    expect(data.success).toBe(true);
    expect(data.newRevisionNumber).toBe(2);
  });

  it('4. Gracefully resolves concurrent edits by monotonically advancing revision number', async () => {
    const nowIso = new Date().toISOString();
    const concurrentAst = {
      schemaVersion: 2,
      id: documentId,
      projectId,
      revisionNumber: 2,
      metadata: {
        title: 'Concurrent Collaborator Edit',
        credit: 'written by',
        authors: ['Doc Owner'],
        draftLabel: 'First Draft',
        draftColor: 'White',
        isLocked: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      content: [
        createScreenplayBlock({
          id: crypto.randomUUID(),
          type: 'action',
          text: 'Collaborator added sentence without conflict.',
        }),
      ],
    };

    const res = await server.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        revisionNumber: 1, // Concurrent save with previous base
        content: concurrentAst,
      },
    });

    expect(res.statusCode).toBe(200);
    const data = JSON.parse(res.body);
    expect(data.success).toBe(true);
    // Monotonically advances beyond previous revision 2
    expect(data.newRevisionNumber).toBe(3);
  });

  it('5. Enforces RBAC by denying reader from modifying document content', async () => {
    const readerEdit = {
      schemaVersion: 2,
      id: documentId,
      projectId,
      revisionNumber: 3,
      metadata: { title: 'Unauthorized Reader Edit' },
      content: [
        createScreenplayBlock({
          id: crypto.randomUUID(),
          type: 'action',
          text: 'Reader trying to write.',
        }),
      ],
    };

    const res = await server.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${readerToken}` },
      payload: {
        revisionNumber: 2,
        content: readerEdit,
      },
    });

    expect(res.statusCode).toBe(403);
    const data = JSON.parse(res.body);
    expect(data.error).toContain('Forbidden');
  });

  it('6. DELETE /api/v1/documents/:id deletes screenplay document', async () => {
    const res = await server.inject({
      method: 'DELETE',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });

    expect(res.statusCode).toBe(200);
    const data = JSON.parse(res.body);
    expect(data.success).toBe(true);

    const checkRes = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect([403, 404]).toContain(checkRes.statusCode);
  });
});
