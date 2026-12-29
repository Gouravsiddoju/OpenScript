import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildServer } from '../apps/api/src/server';
import { FastifyInstance } from 'fastify';
import { ResilientStore } from '../apps/api/src/services/store.service';
import { AuthService } from '../apps/api/src/services/auth.service';
import { createCollabServer, seedYdocFromCanonicalContent, Y } from '../apps/api/src/collab/server';
import { createTestUser } from './utils/test-credentials';

describe('Backend API: Collaboration Server & Real-time Rooms', () => {
  let server: FastifyInstance;
  let testProjectId: string;
  let ownerToken: string;
  let ownerId: string;
  let writer2Token: string;
  let writer2Id: string;
  let collaboratorUserId: string;
  let ownerCredentials: ReturnType<typeof createTestUser>;
  let writer2Credentials: ReturnType<typeof createTestUser>;

  beforeAll(async () => {
    server = buildServer();
    await server.ready();

    ownerCredentials = createTestUser('room_owner', 'Room Owner');
    writer2Credentials = createTestUser('room_writer2', 'Active Writer 2');

    // Register owner user
    const userRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: ownerCredentials.email,
        password: ownerCredentials.password,
        displayName: ownerCredentials.displayName,
        acceptedTerms: true,
      },
    });
    const ownerData = JSON.parse(userRes.body);
    ownerToken = ownerData.token;
    ownerId = ownerData.user.id;

    // Register second participant user
    const w2Res = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: writer2Credentials.email,
        password: writer2Credentials.password,
        displayName: writer2Credentials.displayName,
        acceptedTerms: true,
      },
    });
    const w2Data = JSON.parse(w2Res.body);
    writer2Token = w2Data.token;
    writer2Id = w2Data.user.id;

    // Create project
    const projRes = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        name: 'Presence Test Screenplay',
        description: 'Testing live presence and leaves',
      },
    });
    testProjectId = JSON.parse(projRes.body).project.id;

    // Writer 2 joins project via share link
    await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${testProjectId}/join`,
      headers: { authorization: `Bearer ${writer2Token}` },
      payload: { role: 'commenter' },
    });

    // Add a collaborator
    const collabRes = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${testProjectId}/collaborators`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        email: 'cowriter.presence@example.com',
        role: 'co-writer',
      },
    });
    collaboratorUserId = JSON.parse(collabRes.body).collaborator.userId;
  });

  afterAll(async () => {
    await server.close();
  });

  describe('Presence Room & Leave Flow', () => {
    it('records presence and allows a participant to cleanly leave', async () => {
      // 1. Participant 1 (owner) sends heartbeat
      const heartbeatRes = await server.inject({
        method: 'POST',
        url: `/api/v1/projects/${testProjectId}/presence`,
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: {
          userId: ownerId,
          displayName: 'Room Owner',
          role: 'owner',
          color: '#3b82f6',
          isTyping: true,
          activeSceneHeading: 'INT. COFFEE SHOP - DAY',
        },
      });

      expect(heartbeatRes.statusCode).toBe(200);
      let data = JSON.parse(heartbeatRes.body);
      expect(data.count).toBe(1);
      expect(data.peers[0].displayName).toBe('Room Owner');

      // 2. Second participant enters
      await server.inject({
        method: 'POST',
        url: `/api/v1/projects/${testProjectId}/presence`,
        headers: { authorization: `Bearer ${writer2Token}` },
        payload: {
          userId: writer2Id,
          displayName: 'Active Writer 2',
          role: 'commenter',
          color: '#10b981',
          isTyping: false,
        },
      });

      const getRes = await server.inject({
        method: 'GET',
        url: `/api/v1/projects/${testProjectId}/presence`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      data = JSON.parse(getRes.body);
      expect(data.count).toBe(2);

      // 3. First participant leaves
      const leaveRes = await server.inject({
        method: 'POST',
        url: `/api/v1/projects/${testProjectId}/presence/leave`,
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: {
          userId: ownerId,
        },
      });

      expect(leaveRes.statusCode).toBe(200);
      expect(JSON.parse(leaveRes.body).success).toBe(true);

      // 4. Verify presence count is now 1 (only writer2Id remains)
      const afterLeaveRes = await server.inject({
        method: 'GET',
        url: `/api/v1/projects/${testProjectId}/presence`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      const afterData = JSON.parse(afterLeaveRes.body);
      expect(afterData.count).toBe(1);
      expect(afterData.peers[0].userId).toBe(writer2Id);
    });

    it('allows resending an invitation email for an existing collaborator', async () => {
      const res = await server.inject({
        method: 'POST',
        url: `/api/v1/projects/${testProjectId}/collaborators/${collaboratorUserId}/resend`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.success).toBe(true);
      expect(data.message).toContain('Invitation resent');
    });

    it('returns 404 when resending invitation for non-existent collaborator', async () => {
      const res = await server.inject({
        method: 'POST',
        url: `/api/v1/projects/${testProjectId}/collaborators/non_existent_user_id/resend`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });

      expect(res.statusCode).toBe(404);
      expect(JSON.parse(res.body).error).toBe('Collaborator not found');
    });
  });

  describe('CollabServer (Hocuspocus / Yjs)', () => {
    it('creates Hocuspocus collab server instance with configured hooks', () => {
      const collabServer = createCollabServer(3899);
      expect(collabServer).toBeDefined();
      expect(typeof (collabServer as any).configuration.onAuthenticate).toBe('function');
      expect(typeof (collabServer as any).configuration.onLoadDocument).toBe('function');
      expect(typeof (collabServer as any).configuration.onStoreDocument).toBe('function');
    });

    it('authenticates anonymous users with reader permissions', async () => {
      const collabServer = createCollabServer(3898);
      const authHook = (collabServer as any).configuration.onAuthenticate;

      const result = await authHook({
        token: 'anonymous',
      });

      expect(result.user).toBeDefined();
      expect(result.user.role).toBe('reader');
    });

    it('authenticates valid session token and loads user profile', async () => {
      const collabServer = createCollabServer(3897);
      const authHook = (collabServer as any).configuration.onAuthenticate;

      const result = await authHook({
        token: ownerToken,
      });

      expect(result.user).toBeDefined();
      expect(result.user.email).toBe(ownerCredentials.email);
      expect(result.user.displayName).toBe('Room Owner');
    });

    it('persists and loads Yjs document updates', async () => {
      const collabServer = createCollabServer(3896);
      const loadHook = (collabServer as any).configuration.onLoadDocument;
      const storeHook = (collabServer as any).configuration.onStoreDocument;

      const testDocName = 'doc_yjs_test_123';
      const ydocSource = new Y.Doc();
      const text = ydocSource.getText('content');
      text.insert(0, 'FADE IN: Live collaborative screenplay text.');

      // 1. Store document via hook
      await storeHook({
        documentName: testDocName,
        document: ydocSource,
      });

      // 2. Load into a fresh Ydoc instance
      const ydocTarget = new Y.Doc();
      await loadHook({
        documentName: testDocName,
        document: ydocTarget,
      });

      const loadedText = ydocTarget.getText('content').toString();
      expect(loadedText).toBe('FADE IN: Live collaborative screenplay text.');
    });

    it('deterministically seeds server Y.XmlFragment once from canonical content when yjsState is absent (#110)', async () => {
      const collabServer = createCollabServer(3895);
      const loadHook = (collabServer as any).configuration.onLoadDocument;
      const docId = crypto.randomUUID();

      await ResilientStore.saveDocument(
        docId,
        testProjectId,
        'Server Seed Test',
        {
          schemaVersion: 2,
          id: docId,
          projectId: testProjectId,
          revisionNumber: 1,
          metadata: { title: 'Server Seed Test' },
          content: [
            { id: 'b1', type: 'sceneHeading', text: 'INT. MORNING - TEA STALL' },
            { id: 'b2', type: 'sceneHeading', text: 'EXT. EVE' },
          ],
        },
        0,
        ownerId
      );

      const ydocLoaded = new Y.Doc();
      await loadHook({ documentName: docId, document: ydocLoaded });

      const frag = ydocLoaded.getXmlFragment('default');
      expect(frag.length).toBe(2);

      // Calling seedYdocFromCanonicalContent again on a non-empty fragment must be a no-op
      const seededAgain = seedYdocFromCanonicalContent(ydocLoaded, [
        { id: 'b1', type: 'sceneHeading', text: 'INT. MORNING - TEA STALL' },
      ]);
      expect(seededAgain).toBe(false);
      expect(frag.length).toBe(2);
    });
  });
});
