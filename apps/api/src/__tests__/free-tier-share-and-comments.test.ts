import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../server';
import { ResilientStore } from '../services/store.service';
import { createTestUser } from './utils/test-credentials';

describe('Free-Tier Share Links & Reviewer Comments (S2-A2 #231)', () => {
  let server: FastifyInstance;

  beforeAll(async () => {
    server = buildServer();
    await server.ready();
    await ResilientStore.setSystemSetting('allow_public_signups', true, null);
    await ResilientStore.setSystemSetting('coming_soon_mode', false, null);
    await ResilientStore.setSystemSetting('enable_realtime_collab', true, null);
  });

  afterAll(async () => {
    await server.close();
  });

  async function registerFreeUser(prefix: string, displayName: string) {
    const creds = createTestUser(prefix);
    const res = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: creds.email,
        password: creds.password,
        displayName,
        acceptedTerms: true,
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.user.planTier).toBe('free');
    return { token: body.token as string, user: body.user, creds };
  }

  it('allows a Free-tier owner to share read-only and reviewer links and lets Free reviewers read & comment', async () => {
    const owner = await registerFreeUser('s2a2_owner', 'Free Owner');
    const reader = await registerFreeUser('s2a2_reader', 'Free Reader');
    const commenter = await registerFreeUser('s2a2_commenter', 'Free Commenter');
    const blockId = '11111111-1111-4111-8111-111111111111';

    // 1. Free-tier owner creates a screenplay project & document
    const createProj = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { name: 'Free Tier Feedback Script', description: 'Draft 1' },
    });
    expect(createProj.statusCode).toBe(201);
    const projectId = createProj.json().project.id;

    const createDoc = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/documents`,
      headers: { authorization: `Bearer ${owner.token}` },
      payload: {
        title: 'Free Tier Feedback Script',
        contentJson: {
          type: 'doc',
          content: [{ type: 'sceneHeading', attrs: { sceneId: 'sc-1' }, content: [{ type: 'text', text: 'INT. CAFE - DAY' }] }],
        },
      },
    });
    expect(createDoc.statusCode).toBe(201);
    const documentId = createDoc.json().document.id;

    // 2. Free-tier owner invites a read-only reader via /collaborators
    const inviteReader = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/collaborators`,
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { email: reader.creds.email, role: 'reader', documentId },
    });
    expect(inviteReader.statusCode).toBe(201);
    expect(inviteReader.json().collaborator.role).toBe('reader');
    expect(inviteReader.json().inviteUrl).toContain(`doc=${documentId}`);

    // 3. Reader reads the document and notes, but cannot edit script or post notes
    const readerDoc = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${reader.token}` },
    });
    expect(readerDoc.statusCode).toBe(200);

    const readerEditBlocked = await server.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${reader.token}` },
      payload: { revisionNumber: 1, title: 'Reader Hijack' },
    });
    expect(readerEditBlocked.statusCode).toBe(403);

    const readerNoteBlocked = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/notes`,
      headers: { authorization: `Bearer ${reader.token}` },
      payload: {
        blockId,
        authorName: 'Free Reader',
        authorColor: '#f59e0b',
        category: 'general',
        content: 'Should not be allowed for reader',
      },
    });
    expect(readerNoteBlocked.statusCode).toBe(403);

    // 4. Free-tier owner enables feedback sharing and reviewer (Free) joins via tokenized share link
    const enableShare = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/feedback-sharing/enable`,
      headers: { authorization: `Bearer ${owner.token}` },
    });
    expect(enableShare.statusCode).toBe(200);
    const shareToken = enableShare.json().token;
    expect(shareToken).toBeTruthy();

    const joinCommenter = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/join`,
      headers: { authorization: `Bearer ${commenter.token}` },
      payload: { shareToken },
    });
    expect(joinCommenter.statusCode).toBe(200);
    expect(joinCommenter.json().role).toBe('commenter');

    const commenterDoc = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${commenter.token}` },
    });
    expect(commenterDoc.statusCode).toBe(200);

    const createComment = await server.inject({
      method: 'POST',
      url: `/api/v1/documents/${documentId}/comments`,
      headers: { authorization: `Bearer ${commenter.token}` },
      payload: {
        blockId,
        authorName: 'Free Commenter',
        authorColor: '#ec4899',
        category: 'dialogue',
        content: 'Love the pacing in this opening scene!',
      },
    });
    expect(createComment.statusCode).toBe(201);
    const commentId = createComment.json().comment.id;

    // Reader can view the reviewer's comment
    const readerListNotes = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${documentId}/notes`,
      headers: { authorization: `Bearer ${reader.token}` },
    });
    expect(readerListNotes.statusCode).toBe(200);
    expect(readerListNotes.json().notes.some((n: any) => n.id === commentId)).toBe(true);

    // Commenter can reply and resolve without paid-plan errors
    const addReply = await server.inject({
      method: 'POST',
      url: `/api/v1/comments/${commentId}/replies`,
      headers: { authorization: `Bearer ${commenter.token}` },
      payload: {
        authorName: 'Free Commenter',
        authorColor: '#ec4899',
        content: 'Follow-up thought on line 2.',
      },
    });
    expect(addReply.statusCode).toBe(201);

    const resolveComment = await server.inject({
      method: 'PATCH',
      url: `/api/v1/comments/${commentId}/resolve`,
      headers: { authorization: `Bearer ${commenter.token}` },
      payload: { isResolved: true },
    });
    expect(resolveComment.statusCode).toBe(200);
    expect(resolveComment.json().note.isResolved).toBe(true);

    // Commenter still cannot edit screenplay body directly
    const commenterEditBlocked = await server.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${commenter.token}` },
      payload: { revisionNumber: 1, title: 'Commenter Hijack' },
    });
    expect(commenterEditBlocked.statusCode).toBe(403);

    // Commenter can delete their own comment
    const deleteOwn = await server.inject({
      method: 'DELETE',
      url: `/api/v1/comments/${commentId}`,
      headers: { authorization: `Bearer ${commenter.token}` },
    });
    expect(deleteOwn.statusCode).toBe(200);
  });
});
