import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { buildServer } from '../server';
import { FastifyInstance } from 'fastify';
import { EmailService } from '../services/email.service';
import { ResilientStore } from '../services/store.service';
import { createTestUser } from './utils/test-credentials';

describe('Concurrent Multi-Writer Collaboration & Realtime Sync Tests', () => {
  let server: FastifyInstance;
  let writer1Token: string;
  let writer1Id: string;
  let writer2Token: string;
  let writer2Id: string;
  let projectId: string;
  let documentId: string;
  let writer1Credentials: ReturnType<typeof createTestUser>;
  let writer2Credentials: ReturnType<typeof createTestUser>;

  beforeAll(async () => {
    vi.spyOn(EmailService, 'sendInviteEmail').mockResolvedValue(true);
    vi.spyOn(EmailService, 'sendInviteConfirmationEmail').mockResolvedValue(true);

    server = buildServer();
    await server.ready();

    writer1Credentials = createTestUser('gourav', 'Gourav Siddoju');
    writer2Credentials = createTestUser('navateja', 'Poshala Navateja');
  });

  afterAll(async () => {
    await server.close();
    vi.restoreAllMocks();
  });

  it('1. Owner (Writer 1) registers, creates project and initial screenplay document', async () => {
    const regRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: writer1Credentials.email,
        password: writer1Credentials.password,
        displayName: writer1Credentials.displayName,
        acceptedTerms: true,
      },
    });

    expect(regRes.statusCode).toBe(201);
    const regData = JSON.parse(regRes.body);
    writer1Token = regData.token;
    writer1Id = regData.user.id;
    await ResilientStore.updateUserPlanAndCredits(writer1Id, { planTier: 'studio' });

    // Create project
    const projRes = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${writer1Token}` },
      payload: {
        name: 'THE LAST DOWNLOAD',
        description: 'Collaborative Sci-Fi Feature',
      },
    });

    expect(projRes.statusCode).toBe(201);
    const projData = JSON.parse(projRes.body);
    projectId = projData.project.id;

    // Create initial screenplay document
    const docRes = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/documents`,
      headers: { authorization: `Bearer ${writer1Token}` },
      payload: {
        title: 'THE LAST DOWNLOAD',
        fountainText: 'INT. CONTROL ROOM - NIGHT\n\nGourav monitors the mainframe terminal.\n',
      },
    });

    expect(docRes.statusCode).toBe(201);
    const docData = JSON.parse(docRes.body);
    documentId = docData.document.id;
    expect(docData.document.revisionNumber).toBe(1);
  });

  it('2. Co-writer (Writer 2 / Navateja) is invited, activates, and joins the screenplay', async () => {
    const inviteRes = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/collaborators`,
      headers: { authorization: `Bearer ${writer1Token}` },
      payload: {
        email: writer2Credentials.email,
        role: 'co-writer',
        projectName: 'THE LAST DOWNLOAD',
      },
    });

    expect(inviteRes.statusCode).toBe(201);

    // Navateja activates account
    const regRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: writer2Credentials.email,
        password: writer2Credentials.password,
        displayName: writer2Credentials.displayName,
        acceptedTerms: true,
      },
    });

    expect(regRes.statusCode).toBe(200);
    const regData = JSON.parse(regRes.body);
    writer2Token = regData.token;
    writer2Id = regData.user.id;

    // Verify roster reports Navateja as active co-writer
    const rosterRes = await server.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/collaborators`,
      headers: { authorization: `Bearer ${writer1Token}` },
    });

    expect(rosterRes.statusCode).toBe(200);
    const roster = JSON.parse(rosterRes.body).collaborators;
    const navatejaMember = roster.find((m: any) => m.email.toLowerCase() === writer2Credentials.email.toLowerCase());
    expect(navatejaMember).toBeDefined();
    expect(navatejaMember.role).toBe('co-writer');
    expect(navatejaMember.status).toBe('active');
  });

  it('3. Co-writer autosaves to a working copy without changing the main script', async () => {
    const headers = { authorization: `Bearer ${writer2Token}` };
    const url = `/api/v1/documents/${documentId}`;
    const opened = await server.inject({ method: 'POST', url: `${url}/working-copy/open`, headers });
    expect(opened.statusCode).toBe(200);
    const copy = JSON.parse(opened.body).copy;
    const content = [
      { id: crypto.randomUUID(), type: 'sceneHeading', sceneId: crypto.randomUUID(), text: 'INT. CONTROL ROOM - NIGHT' },
      { id: crypto.randomUUID(), type: 'action', text: 'A private edit.' },
    ];
    const saved = await server.inject({ method: 'PUT', url: `${url}/working-copy`, headers, payload: { expectedVersion: copy.version, content } });
    expect(saved.statusCode).toBe(200);
    const forbidden = await server.inject({ method: 'PATCH', url, headers, payload: { revisionNumber: 1, content: {} } });
    expect(forbidden.statusCode).toBe(403);
    const main = await server.inject({ method: 'GET', url, headers: { authorization: `Bearer ${writer1Token}` } });
    expect(JSON.parse(main.body).document.contentJson.content.some((b: any) => b.text === 'A private edit.')).toBe(false);
  });
  it('4. Realtime presence broadcasts scene locations and typing status between co-writers', async () => {
    // Writer 1 pings presence in Scene 1
    const p1Res = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/presence`,
      headers: { authorization: `Bearer ${writer1Token}` },
      payload: {
        userId: writer1Id,
        displayName: 'Gourav Siddoju',
        color: '#f59e0b',
        role: 'owner',
        activeSceneHeading: 'INT. CONTROL ROOM - NIGHT',
        isTyping: true,
      },
    });

    expect(p1Res.statusCode).toBe(200);
    const p1Data = JSON.parse(p1Res.body);
    expect(p1Data.peers.length).toBeGreaterThanOrEqual(1);

    // Writer 2 pings presence in Scene 2
    const p2Res = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/presence`,
      headers: { authorization: `Bearer ${writer2Token}` },
      payload: {
        userId: writer2Id,
        displayName: 'Poshala Navateja',
        color: '#ec4899',
        role: 'co-writer',
        activeSceneHeading: 'EXT. ROOFTOP - CONTINUOUS',
        isTyping: false,
      },
    });

    expect(p2Res.statusCode).toBe(200);
    const p2Data = JSON.parse(p2Res.body);

    // Writer 2 receives Writer 1's active scene and typing status
    const peer1 = p2Data.peers.find((p: any) => p.userId === writer1Id);
    expect(peer1).toBeDefined();
    expect(peer1.displayName).toBe('Gourav Siddoju');
    expect(peer1.activeSceneHeading).toBe('INT. CONTROL ROOM - NIGHT');
    expect(peer1.isTyping).toBe(true);

    // Verify doc revision is returned for instant zero-lag syncing
    expect(p2Data.docRevision).toBeDefined();
    expect(typeof p2Data.docRevision).toBe('number');
  });

  it('5. Screenplay document contains clean text with ZERO conflict comment artifacts', async () => {
    const getRes = await server.inject({
      method: 'GET',
      url: `/api/v1/documents/${documentId}`,
      headers: { authorization: `Bearer ${writer1Token}` },
    });

    expect(getRes.statusCode).toBe(200);
    const docData = JSON.parse(getRes.body).document;
    const docJsonString = JSON.stringify(docData.contentJson);

    expect(docJsonString).not.toContain('CONFLICT IN SCENE');
    expect(docJsonString).not.toContain('SERVER VERSION');
    expect(docJsonString).not.toContain('YOUR LOCAL DRAFT');
    expect(docJsonString).not.toContain('END SCENE CONFLICT');
  });
});
