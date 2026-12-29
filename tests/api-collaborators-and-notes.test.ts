import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../apps/api/src/server';
import { createTestUser } from './utils/test-credentials';

describe('Backend API: Collaborators, Real-Time Presence & Comments', () => {
  let server: FastifyInstance;

  beforeAll(async () => {
    server = buildServer();
    await server.ready();
  });

  afterAll(async () => {
    await server.close();
  });

  let ownerToken: string;
  let ownerUser: any;
  let projectId: string;
  let documentId: string;
  let noteId: string;

  beforeAll(async () => {
    const ownerUserCredentials = createTestUser('collab_owner', 'Lead Producer');

    // Register owner
    const regOwner = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: ownerUserCredentials.email, password: ownerUserCredentials.password, displayName: ownerUserCredentials.displayName, acceptedTerms: true },
    });
    const ownerData = JSON.parse(regOwner.body);
    ownerToken = ownerData.token;
    ownerUser = ownerData.user;

    // Create project
    const projRes = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { name: 'Collab & Notes Studio Project' },
    });
    projectId = JSON.parse(projRes.body).project.id;

    // Create document in project
    const docRes = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/documents`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { title: 'Collab Screenplay' },
    });
    documentId = JSON.parse(docRes.body).document.id;
  });

  describe('Collaborator Team Management', () => {
    it('1. POST /api/v1/projects/:id/collaborators invites collaborator and returns direct share/invite URL', async () => {
      const res = await server.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/collaborators`,
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: {
          email: 'assistant_director@production.com',
          role: 'co-writer',
        },
      });

      expect(res.statusCode).toBe(201);
      const data = JSON.parse(res.body);
      expect(data.collaborator).toBeDefined();
      expect(data.collaborator.email).toBe('assistant_director@production.com');
      expect(data.collaborator.role).toBe('co-writer');
      expect(data.inviteUrl).toContain(`?doc=${projectId}`);
      expect(data.inviteUrl).toContain('join=true');
    });

    it('2. GET /api/v1/projects/:id/collaborators lists team roster and reports currentUserRole', async () => {
      const res = await server.inject({
        method: 'GET',
        url: `/api/v1/projects/${projectId}/collaborators`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.collaborators.length).toBeGreaterThanOrEqual(1);
      expect(data.currentUserRole).toBe('owner');

      // Verify owner is present in the roster
      const ownerEntry = data.collaborators.find((c: any) => c.role === 'owner');
      expect(ownerEntry).toBeDefined();
    });

    it('3. PATCH /api/v1/projects/:id/collaborators/:userId updates collaborator role', async () => {
      // Fetch roster to get user ID
      const listRes = await server.inject({
        method: 'GET',
        url: `/api/v1/projects/${projectId}/collaborators`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      const data = JSON.parse(listRes.body);
      const assistant = data.collaborators.find((c: any) => c.email === 'assistant_director@production.com');

      if (assistant) {
        const updateRes = await server.inject({
          method: 'PATCH',
          url: `/api/v1/projects/${projectId}/collaborators/${assistant.userId}`,
          headers: { authorization: `Bearer ${ownerToken}` },
          payload: { role: 'commenter' },
        });

        expect(updateRes.statusCode).toBe(200);
        const updateData = JSON.parse(updateRes.body);
        expect(updateData.success).toBe(true);
      }
    });
  });

  describe('Real-Time Awareness & Heartbeat Presence', () => {
    it('4. POST /api/v1/projects/:id/presence sends live typing & cursor heartbeat', async () => {
      const res = await server.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/presence`,
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: {
          userId: ownerUser.id,
          displayName: ownerUser.displayName,
          color: '#f59e0b',
          role: 'owner',
          activeSceneHeading: 'INT. STAGE 4 - DAY',
          isTyping: true,
        },
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(Array.isArray(data.peers)).toBe(true);
      expect(data.peers.some((p: any) => p.userId === ownerUser.id)).toBe(true);
    });

    it('5. GET /api/v1/projects/:id/presence returns active online peers', async () => {
      const res = await server.inject({
        method: 'GET',
        url: `/api/v1/projects/${projectId}/presence`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(Array.isArray(data.peers)).toBe(true);
      expect(data.peers.some((p: any) => p.userId === ownerUser.id)).toBe(true);
    });
  });

  describe('Comments & Annotations Flow', () => {
    it('6. POST /api/v1/documents/:id/comments creates a categorized comment on a block', async () => {
      const blockId = crypto.randomUUID();
      const res = await server.inject({
        method: 'POST',
        url: `/api/v1/documents/${documentId}/comments`,
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: {
          blockId,
          authorName: 'Director Quentin',
          authorColor: '#eab308',
          category: 'dialogue',
          content: 'Add sharp wit to this line before the gunshot.',
        },
      });

      expect(res.statusCode).toBe(201);
      const data = JSON.parse(res.body);
      expect(data.comment).toBeDefined();
      expect(data.comment.category).toBe('dialogue');
      expect(data.comment.content).toContain('Add sharp wit');

      noteId = data.comment.id;
    });

    it('7. GET /api/v1/documents/:id/comments retrieves active comments list', async () => {
      const res = await server.inject({
        method: 'GET',
        url: `/api/v1/documents/${documentId}/comments`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.comments.some((n: any) => n.id === noteId)).toBe(true);
    });

    it('8. POST /api/v1/comments/:id/replies adds a reply to a discussion thread', async () => {
      const res = await server.inject({
        method: 'POST',
        url: `/api/v1/comments/${noteId}/replies`,
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: {
          authorName: 'Writer Aaron',
          content: 'Updated with a quick punchline.',
        },
      });

      expect(res.statusCode).toBe(201);
      const data = JSON.parse(res.body);
      expect(data.reply).toBeDefined();
      expect(data.reply.content).toBe('Updated with a quick punchline.');
    });

    it('9. PATCH /api/v1/comments/:id/resolve marks comment as resolved', async () => {
      const res = await server.inject({
        method: 'PATCH',
        url: `/api/v1/comments/${noteId}/resolve`,
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { isResolved: true },
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.success).toBe(true);
      expect(data.note.isResolved).toBe(true);
    });

    it('10. DELETE /api/v1/comments/:id removes comment from document', async () => {
      const res = await server.inject({
        method: 'DELETE',
        url: `/api/v1/comments/${noteId}`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });

      expect(res.statusCode).toBe(200);

      // Verify comment is gone
      const listRes = await server.inject({
        method: 'GET',
        url: `/api/v1/documents/${documentId}/comments`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      const data = JSON.parse(listRes.body);
      expect(data.comments.some((n: any) => n.id === noteId)).toBe(false);
    });
  });
});
