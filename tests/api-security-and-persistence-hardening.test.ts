import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import { buildServer } from '../apps/api/src/server';
import { createCollabServer, Y } from '../apps/api/src/collab/server';
import { CloudStorageService } from '../apps/api/src/services/cloudStorage.service';
import { ResilientStore } from '../apps/api/src/services/store.service';
import { passwordResets } from '../packages/database/src/schema';
import { createTestUser, generateTestPassword } from './utils/test-credentials';

describe('Backend Security, RBAC & Persistence Hardening Suite', () => {
  let server: FastifyInstance;
  let ownerToken: string;
  let ownerUser: any;
  let cowriterToken: string;
  let cowriterUser: any;
  let commenterToken: string;
  let commenterUser: any;
  let readerToken: string;
  let readerUser: any;
  let strangerToken: string;
  let projectId: string;
  let documentId: string;
  let ownerNoteId: string;
  let commenterNoteId: string;
  let backupKey: string;

  beforeAll(async () => {
    server = buildServer();
    await server.ready();

    const strongPassword = generateTestPassword();
    const registerUser = async (prefix: string, name: string) => {
      const credentials = createTestUser(prefix, name);
      credentials.password = strongPassword;
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { email: credentials.email, password: credentials.password, displayName: credentials.displayName, acceptedTerms: true },
      });
      return JSON.parse(res.body);
    };

    const ownerData = await registerUser('owner', 'Studio Owner');
    ownerToken = ownerData.token;
    ownerUser = ownerData.user;

    const cowriterData = await registerUser('cowriter', 'Staff CoWriter');
    cowriterToken = cowriterData.token;
    cowriterUser = cowriterData.user;

    const commenterData = await registerUser('commenter', 'Script Commenter');
    commenterToken = commenterData.token;
    commenterUser = commenterData.user;

    const readerData = await registerUser('reader', 'Studio Reader');
    readerToken = readerData.token;
    readerUser = readerData.user;

    const strangerData = await registerUser('stranger', 'Outside Stranger');
    strangerToken = strangerData.token;

    // Owner creates project & document
    const projRes = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { name: 'Confidential Feature', description: 'Private project' },
    });
    projectId = JSON.parse(projRes.body).project.id;

    const docRes = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/documents`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { title: 'Confidential Draft' },
    });
    documentId = JSON.parse(docRes.body).document.id;

    // Assign roles: co-writer, commenter, reader
    await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/join`,
      headers: { authorization: `Bearer ${cowriterToken}` },
      payload: { role: 'co-writer' },
    });
    await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/join`,
      headers: { authorization: `Bearer ${commenterToken}` },
      payload: { role: 'commenter' },
    });
    await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/join`,
      headers: { authorization: `Bearer ${readerToken}` },
      payload: { role: 'reader' },
    });

    // Seed two notes (one by owner, one by commenter)
    const note1Res = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/notes`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { blockId: crypto.randomUUID(), authorName: ownerUser.displayName, content: 'Owner note' },
    });
    ownerNoteId = JSON.parse(note1Res.body).note.id;

    const note2Res = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/notes`,
      headers: { authorization: `Bearer ${commenterToken}` },
      payload: { blockId: crypto.randomUUID(), authorName: commenterUser.displayName, content: 'Commenter note' },
    });
    commenterNoteId = JSON.parse(note2Res.body).note.id;

    // Seed a backup snapshot
    const backupRes = await server.inject({
      method: 'POST',
      url: '/api/v1/storage/backup',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        projectId,
        filename: 'secret_draft.json',
        content: JSON.stringify({ secret: 'CONFIDENTIAL_SCRIPT' }),
      },
    });
    backupKey = JSON.parse(backupRes.body).backup.key;
  });

  afterAll(async () => {
    await server.close();
  });

  describe('1. Credential & Source Hygiene', () => {
    it('does not contain hardcoded Gmail SMTP credentials in EmailService', () => {
      const emailServiceSrc = fs.readFileSync(
        path.resolve(__dirname, '../apps/api/src/services/email.service.ts'),
        'utf8'
      );
      expect(emailServiceSrc).not.toContain('dplfroehddmmldke');
      expect(emailServiceSrc).not.toContain('ssnpictures1@gmail.com');
    });

    it('exports passwordResets table in @openscript/database schema and uses DB in store.service.ts', () => {
      expect(passwordResets).toBeDefined();
      const storeSrc = fs.readFileSync(
        path.resolve(__dirname, '../apps/api/src/services/store.service.ts'),
        'utf8'
      );
      expect(storeSrc).toContain('db.insert(scriptNotes)');
      expect(storeSrc).toContain('db.insert(scriptNoteReplies)');
      expect(storeSrc).toContain('db.update(projectMembers)');
      expect(storeSrc).toContain('db.delete(projectMembers)');
      expect(storeSrc).toContain('db.insert(passwordResets)');
      expect(storeSrc).toContain('db.update(users)');
    });
  });

  describe('2. Unauthenticated Access & Cross-Tenant Isolation', () => {
    it('blocks unauthenticated GET /api/v1/projects and POST /api/v1/projects with 401', async () => {
      const listRes = await server.inject({ method: 'GET', url: '/api/v1/projects' });
      expect(listRes.statusCode).toBe(401);

      const createRes = await server.inject({
        method: 'POST',
        url: '/api/v1/projects',
        payload: { name: 'Spoofed Project', ownerId: ownerUser.id },
      });
      expect(createRes.statusCode).toBe(401);
    });

    it('blocks unauthenticated & stranger access to production reports endpoints', async () => {
      expect((await server.inject({ method: 'GET', url: `/api/v1/documents/${documentId}/reports/speaking-cast` })).statusCode).toBe(401);
      expect((await server.inject({ method: 'GET', url: `/api/v1/documents/${documentId}/reports/locations` })).statusCode).toBe(401);

      expect((await server.inject({
        method: 'GET',
        url: `/api/v1/documents/${documentId}/reports/speaking-cast`,
        headers: { authorization: `Bearer ${strangerToken}` },
      })).statusCode).toBe(403);

      expect((await server.inject({
        method: 'GET',
        url: `/api/v1/documents/${documentId}/reports/locations`,
        headers: { authorization: `Bearer ${strangerToken}` },
      })).statusCode).toBe(403);
    });

    it('blocks unauthenticated & stranger access to presence endpoints', async () => {
      expect((await server.inject({ method: 'GET', url: `/api/v1/projects/${projectId}/presence` })).statusCode).toBe(401);
      expect((await server.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/presence`,
        payload: { userId: 'spoof', displayName: 'Spoof', role: 'owner' },
      })).statusCode).toBe(401);
      expect((await server.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/presence/leave`,
        payload: { userId: ownerUser.id },
      })).statusCode).toBe(401);

      expect((await server.inject({
        method: 'GET',
        url: `/api/v1/projects/${projectId}/presence`,
        headers: { authorization: `Bearer ${strangerToken}` },
      })).statusCode).toBe(403);
    });

    it('blocks unauthenticated & stranger access to note replies, resolve, and delete', async () => {
      expect((await server.inject({
        method: 'POST',
        url: `/api/v1/notes/${ownerNoteId}/replies`,
        payload: { authorName: 'Anon', content: 'Spam' },
      })).statusCode).toBe(401);

      expect((await server.inject({
        method: 'PATCH',
        url: `/api/v1/notes/${ownerNoteId}/resolve`,
        payload: { isResolved: true },
      })).statusCode).toBe(401);

      expect((await server.inject({
        method: 'DELETE',
        url: `/api/v1/notes/${ownerNoteId}`,
      })).statusCode).toBe(401);

      expect((await server.inject({
        method: 'POST',
        url: `/api/v1/notes/${ownerNoteId}/replies`,
        headers: { authorization: `Bearer ${strangerToken}` },
        payload: { authorName: 'Stranger', content: 'Intrusion' },
      })).statusCode).toBe(403);
    });

    it('blocks unauthenticated & stranger access to cloud storage backup & download', async () => {
      expect((await server.inject({
        method: 'POST',
        url: '/api/v1/storage/backup',
        payload: { projectId, filename: 'evil.json', content: '{}' },
      })).statusCode).toBe(401);

      expect((await server.inject({
        method: 'GET',
        url: `/api/v1/storage/content/${backupKey}`,
      })).statusCode).toBe(401);

      expect((await server.inject({
        method: 'POST',
        url: '/api/v1/storage/backup',
        headers: { authorization: `Bearer ${strangerToken}` },
        payload: { projectId, filename: 'evil.json', content: '{}' },
      })).statusCode).toBe(403);

      expect((await server.inject({
        method: 'GET',
        url: `/api/v1/storage/content/${backupKey}`,
        headers: { authorization: `Bearer ${strangerToken}` },
      })).statusCode).toBe(403);
    });
  });

  describe('3. RBAC Privilege Escalation & Spoofing Prevention', () => {
    it('prevents non-owners from deleting projects or managing team roles', async () => {
      for (const token of [cowriterToken, commenterToken, readerToken]) {
        expect((await server.inject({
          method: 'DELETE',
          url: `/api/v1/projects/${projectId}`,
          headers: { authorization: `Bearer ${token}` },
        })).statusCode).toBe(403);

        expect((await server.inject({
          method: 'POST',
          url: `/api/v1/projects/${projectId}/collaborators`,
          headers: { authorization: `Bearer ${token}` },
          payload: { email: 'rogue@test.com', role: 'co-writer' },
        })).statusCode).toBe(403);

        expect((await server.inject({
          method: 'PATCH',
          url: `/api/v1/projects/${projectId}/collaborators/${readerUser.id}`,
          headers: { authorization: `Bearer ${token}` },
          payload: { role: 'owner' },
        })).statusCode).toBe(403);
      }
    });

    it('prevents readers and commenters from editing project metadata or deleting documents', async () => {
      for (const token of [readerToken, commenterToken]) {
        expect((await server.inject({
          method: 'PATCH',
          url: `/api/v1/projects/${projectId}`,
          headers: { authorization: `Bearer ${token}` },
          payload: { name: 'Hacked Title' },
        })).statusCode).toBe(403);

        expect((await server.inject({
          method: 'DELETE',
          url: `/api/v1/documents/${documentId}`,
          headers: { authorization: `Bearer ${token}` },
        })).statusCode).toBe(403);
      }

      // Co-writer also cannot delete documents (owner only)
      expect((await server.inject({
        method: 'DELETE',
        url: `/api/v1/documents/${documentId}`,
        headers: { authorization: `Bearer ${cowriterToken}` },
      })).statusCode).toBe(403);
    });

    it('blocks readers from creating, replying to, resolving, or deleting notes', async () => {
      expect((await server.inject({
        method: 'POST',
        url: `/api/v1/documents/${documentId}/notes`,
        headers: { authorization: `Bearer ${readerToken}` },
        payload: { blockId: crypto.randomUUID(), authorName: 'Reader', content: 'Unauthorized note' },
      })).statusCode).toBe(403);

      expect((await server.inject({
        method: 'POST',
        url: `/api/v1/notes/${ownerNoteId}/replies`,
        headers: { authorization: `Bearer ${readerToken}` },
        payload: { authorName: 'Reader', content: 'Unauthorized reply' },
      })).statusCode).toBe(403);

      expect((await server.inject({
        method: 'PATCH',
        url: `/api/v1/notes/${ownerNoteId}/resolve`,
        headers: { authorization: `Bearer ${readerToken}` },
        payload: { isResolved: true },
      })).statusCode).toBe(403);

      // Commenter cannot delete owner's note, only their own
      expect((await server.inject({
        method: 'DELETE',
        url: `/api/v1/notes/${ownerNoteId}`,
        headers: { authorization: `Bearer ${commenterToken}` },
      })).statusCode).toBe(403);

      expect((await server.inject({
        method: 'DELETE',
        url: `/api/v1/notes/${commenterNoteId}`,
        headers: { authorization: `Bearer ${commenterToken}` },
      })).statusCode).toBe(200);
    });

    it('prevents share-link self-promotion to owner and enforces authoritative presence identity/role', async () => {
      const joinRes = await server.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/join`,
        headers: { authorization: `Bearer ${strangerToken}` },
        payload: { role: 'owner' as any },
      });
      expect(joinRes.statusCode).toBe(200);
      expect(JSON.parse(joinRes.body).role).not.toBe('owner');

      // Presence spoofing attempt by reader claiming userId=ownerUser.id and role='owner'
      const presRes = await server.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/presence`,
        headers: { authorization: `Bearer ${readerToken}` },
        payload: {
          userId: ownerUser.id,
          displayName: 'Fake Owner',
          role: 'owner',
          isTyping: false,
        },
      });
      expect(presRes.statusCode).toBe(200);
      const peers = JSON.parse(presRes.body).peers;
      const recorded = peers.find((p: any) => p.userId === readerUser.id);
      expect(recorded).toBeDefined();
      expect(recorded.role).toBe('reader');
      expect(peers.some((p: any) => p.userId === ownerUser.id && p.displayName === 'Fake Owner')).toBe(false);
    });
  });

  describe('4. Path Traversal, Invited User Activation & Collaborator ID Integrity', () => {
    it('blocks directory traversal in CloudStorageService and GET /api/v1/storage/content/*', async () => {
      expect(CloudStorageService.resolveSafeLocalPath('../../package.json')).toBeNull();
      expect(CloudStorageService.resolveSafeLocalPath('..\\..\\secret.txt')).toBeNull();
      expect(CloudStorageService.resolveSafeLocalPath('proj/file\0.json')).toBeNull();

      const travRes = await server.inject({
        method: 'GET',
        url: '/api/v1/storage/content/..%2F..%2Fpackage.json',
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      expect(travRes.statusCode).toBe(400);
    });

    it('enforces StrongPasswordSchema on invited collaborator activation & reuses existing userId', async () => {
      const invitedCredentials = createTestUser('invited_hardening');
      const invitedEmail = invitedCredentials.email;
      await server.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/collaborators`,
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { email: invitedEmail, role: 'co-writer' },
      });

      const weakLogin = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email: invitedEmail, password: 'weak' },
      });
      expect(weakLogin.statusCode).toBe(400);

      // Re-inviting already registered cowriter reuses their real userId
      const existingInvite = await ResilientStore.addCollaborator(projectId, cowriterUser.email, 'co-writer');
      expect(existingInvite.collaborator.userId).toBe(cowriterUser.id);
    });
  });

  describe('5. CollabServer WebSocket Auth & Read-Only Guards', () => {
    it('rejects anonymous and stranger connections on private collaborative documents', async () => {
      const collab = createCollabServer(3910);
      const authHook = (collab as any).configuration.onAuthenticate;
      const storeHook = (collab as any).configuration.onStoreDocument;

      await expect(authHook({ token: 'anonymous', documentName: documentId })).rejects.toThrow();
      await expect(authHook({ token: 'invalid-token', documentName: documentId })).rejects.toThrow();

      // Clean out stranger joined earlier or use a fresh unrelated user
      const outsiderCredentials = createTestUser('outsider', 'Outsider');
      outsiderCredentials.password = generateTestPassword();
      const fresh = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { email: outsiderCredentials.email, password: outsiderCredentials.password, displayName: outsiderCredentials.displayName, acceptedTerms: true },
      });
      const outsiderToken = JSON.parse(fresh.body).token;
      await expect(authHook({ token: outsiderToken, documentName: documentId })).rejects.toThrow(/Forbidden/);

      // Reader connects as readOnly and cannot store document updates
      const connCfg: any = {};
      const readerAuth = await authHook({
        token: readerToken,
        documentName: documentId,
        connectionConfig: connCfg,
      });
      expect(readerAuth.user.role).toBe('reader');
      expect(connCfg.readOnly).toBe(true);

      const ydoc = new Y.Doc();
      ydoc.getText('content').insert(0, 'Illegal edit');
      await expect(
        storeHook({
          documentName: documentId,
          document: ydoc,
          context: { user: { role: 'reader', token: readerToken } },
        })
      ).rejects.toThrow(/Forbidden/);
    });
  });

  describe('6. Persistence Verification (Profile, Notes & Project Documents)', () => {
    it('persists profile displayName updates across GET /auth/me and retrieves project documents', async () => {
      const newName = 'Verified Updated Writer';
      const patchRes = await server.inject({
        method: 'PATCH',
        url: '/api/v1/auth/profile',
        headers: { authorization: `Bearer ${cowriterToken}` },
        payload: { displayName: newName },
      });
      expect(patchRes.statusCode).toBe(200);
      expect(JSON.parse(patchRes.body).user.displayName).toBe(newName);

      const meRes = await server.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { authorization: `Bearer ${cowriterToken}` },
      });
      expect(JSON.parse(meRes.body).user.displayName).toBe(newName);

      const projDetails = await server.inject({
        method: 'GET',
        url: `/api/v1/projects/${projectId}`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      expect(projDetails.statusCode).toBe(200);
      const docs = JSON.parse(projDetails.body).documents;
      expect(docs.some((d: any) => d.id === documentId)).toBe(true);
    });
  });
});
