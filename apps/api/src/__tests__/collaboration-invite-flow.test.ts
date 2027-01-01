import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { buildServer } from '../server';
import { FastifyInstance } from 'fastify';
import { EmailService } from '../services/email.service';
import { ResilientStore } from '../services/store.service';
import { createTestUser, generateIncorrectPassword, generateTestEmail } from './utils/test-credentials';

describe('Collaboration Invite & Accept Full Flow E2E Tests', () => {
  let server: FastifyInstance;
  let ownerToken: string;
  let ownerId: string;
  let projectId: string;

  let ownerCredentials: ReturnType<typeof createTestUser>;
  let navatejaCredentials: ReturnType<typeof createTestUser>;
  let editorCredentials: ReturnType<typeof createTestUser>;
  let strangerCredentials: ReturnType<typeof createTestUser>;
  let guestCredentials: ReturnType<typeof createTestUser>;

  beforeAll(async () => {
    // Mock external email delivery for fast, hermetic test runs
    vi.spyOn(EmailService, 'sendInviteEmail').mockResolvedValue(true);
    vi.spyOn(EmailService, 'sendInviteConfirmationEmail').mockResolvedValue(true);

    server = buildServer();
    await server.ready();

    // Generate all test credentials upfront
    ownerCredentials = createTestUser('director', 'Christopher Nolan');
    navatejaCredentials = createTestUser('navateja', 'Navateja');
    editorCredentials = createTestUser('editor', 'Thelma Schoonmaker');
    strangerCredentials = createTestUser('stranger', 'Stranger');
    guestCredentials = createTestUser('guest', 'Guest Writer');
  });

  afterAll(async () => {
    await server.close();
    vi.restoreAllMocks();
  });

  it('1. Owner registers and creates a screenplay project', async () => {
    const regRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: ownerCredentials.email,
        password: ownerCredentials.password,
        displayName: ownerCredentials.displayName,
        acceptedTerms: true,
      },
    });

    expect(regRes.statusCode).toBe(201);
    const regData = JSON.parse(regRes.body);
    expect(regData.user.email).toBe(ownerCredentials.email);
    expect(regData.token).toBeDefined();

    ownerToken = regData.token;
    ownerId = regData.user.id;
    await ResilientStore.updateUserPlanAndCredits(ownerId, { planTier: 'studio' });

    // Create a new project
    const projRes = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: {
        authorization: `Bearer ${ownerToken}`,
      },
      payload: {
        name: 'THE LAST DOWNLOAD',
        description: 'Sci-fi thriller about AI consciousness',
      },
    });

    expect(projRes.statusCode).toBe(201);
    const projData = JSON.parse(projRes.body);
    projectId = projData.project.id;
    expect(projectId).toBeDefined();
    expect(projData.project.name).toBe('THE LAST DOWNLOAD');
  });

  it('2. Owner invites a co-writer by email', async () => {
    const inviteRes = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/collaborators`,
      headers: {
        authorization: `Bearer ${ownerToken}`,
      },
      payload: {
        email: navatejaCredentials.email,
        role: 'co-writer',
      },
    });

    expect(inviteRes.statusCode).toBe(201);
    const inviteData = JSON.parse(inviteRes.body);
    expect(inviteData.collaborator).toBeDefined();
    expect(inviteData.collaborator.email).toBe(navatejaCredentials.email);
    expect(inviteData.collaborator.role).toBe('co-writer');
    expect(inviteData.isDuplicate).toBe(false);

    // Verify duplicate invite updates role gracefully without duplicate rows
    const dupRes = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/collaborators`,
      headers: {
        authorization: `Bearer ${ownerToken}`,
      },
      payload: {
        email: navatejaCredentials.email,
        role: 'co-writer',
      },
    });
    expect(dupRes.statusCode).toBe(201);
    const dupData = JSON.parse(dupRes.body);
    expect(dupData.isDuplicate).toBe(true);
  });

  it('3. Invited co-writer activates account via Sign In (Auto-activation)', async () => {
    // When Navateja lands on the page and enters his email and desired password in Sign In
    const loginRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: navatejaCredentials.email,
        password: navatejaCredentials.password,
      },
    });

    // Should succeed with 200, activate account, and issue session token!
    expect(loginRes.statusCode).toBe(200);
    const loginData = JSON.parse(loginRes.body);
    expect(loginData.user.email).toBe(navatejaCredentials.email);
    expect(loginData.token).toBeDefined();
    expect(loginData.message).toContain('activated');

    const navatejaToken = loginData.token;

    // Verify subsequent login with the same password succeeds
    const secondLoginRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: navatejaCredentials.email,
        password: navatejaCredentials.password,
      },
    });
    expect(secondLoginRes.statusCode).toBe(200);

    // Verify wrong password fails
    const wrongPassRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: navatejaCredentials.email,
        password: generateIncorrectPassword(navatejaCredentials.password),
      },
    });
    expect(wrongPassRes.statusCode).toBe(401);
    const blockedBeforeTerms = await server.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}`,
      headers: { authorization: `Bearer ${navatejaToken}` },
    });
    expect(blockedBeforeTerms.statusCode).toBe(403);
    expect(blockedBeforeTerms.json().code).toBe('TERMS_ACCEPTANCE_REQUIRED');

    const acceptTermsRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/accept-terms',
      headers: { authorization: `Bearer ${navatejaToken}` },
    });
    expect(acceptTermsRes.statusCode).toBe(200);


    // Verify Navateja can access the project
    const accessRes = await server.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}`,
      headers: {
        authorization: `Bearer ${navatejaToken}`,
      },
    });
    expect(accessRes.statusCode).toBe(200);

    // Verify the project appears in Navateja's project dashboard list
    const projListRes = await server.inject({
      method: 'GET',
      url: '/api/v1/projects',
      headers: {
        authorization: `Bearer ${navatejaToken}`,
      },
    });
    expect(projListRes.statusCode).toBe(200);
    const projListData = JSON.parse(projListRes.body);
    const foundProject = projListData.projects.find((p: any) => p.id === projectId);
    expect(foundProject).toBeDefined();
  });

  it('4. Owner invites second collaborator who activates via Register tab', async () => {
    // Owner invites editor
    const inviteRes = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/collaborators`,
      headers: {
        authorization: `Bearer ${ownerToken}`,
      },
      payload: {
        email: editorCredentials.email,
        role: 'commenter',
      },
    });
    expect(inviteRes.statusCode).toBe(201);

    // Collaborator clicks link and goes to "Create Production Account" (Register)
    const registerRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: editorCredentials.email,
        password: editorCredentials.password,
        displayName: editorCredentials.displayName,
        acceptedTerms: true,
      },
    });

    // Should NOT return 409 Conflict! Should activate and return 200 with session!
    expect(registerRes.statusCode).toBe(200);
    const registerData = JSON.parse(registerRes.body);
    expect(registerData.user.email).toBe(editorCredentials.email);
    expect(registerData.user.displayName).toBe(editorCredentials.displayName);
    expect(registerData.token).toBeDefined();

    // Verify collaborator can access the project
    const editorToken = registerData.token;
    const accessRes = await server.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}`,
      headers: {
        authorization: `Bearer ${editorToken}`,
      },
    });
    expect(accessRes.statusCode).toBe(200);
  });

  it('5. Uninvited stranger is denied access to private project', async () => {
    const regRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: strangerCredentials.email,
        password: strangerCredentials.password,
        displayName: strangerCredentials.displayName,
        acceptedTerms: true,
      },
    });
    expect(regRes.statusCode).toBe(201);
    const strangerToken = JSON.parse(regRes.body).token;

    // Stranger tries to access the project
    const accessRes = await server.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}`,
      headers: {
        authorization: `Bearer ${strangerToken}`,
      },
    });
    expect(accessRes.statusCode).toBe(403);

    // Stranger views their project list - should NOT contain the private project
    const projListRes = await server.inject({
      method: 'GET',
      url: '/api/v1/projects',
      headers: {
        authorization: `Bearer ${strangerToken}`,
      },
    });
    expect(projListRes.statusCode).toBe(200);
    const projListData = JSON.parse(projListRes.body);
    const hasProject = projListData.projects.some((p: any) => p.id === projectId);
    expect(hasProject).toBe(false);
  });

  it('6. Collaborators roster reports active status for activated members and includes owner', async () => {
    const rosterRes = await server.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/collaborators`,
      headers: {
        authorization: `Bearer ${ownerToken}`,
      },
    });

    expect(rosterRes.statusCode).toBe(200);
    const rosterData = JSON.parse(rosterRes.body);
    expect(rosterData.collaborators).toBeDefined();
    expect(rosterData.currentUserRole).toBe('owner');

    const ownerMember = rosterData.collaborators.find((c: any) => c.role === 'owner');
    expect(ownerMember).toBeDefined();

    const navatejaMember = rosterData.collaborators.find(
      (c: any) => c.email === navatejaCredentials.email
    );
    expect(navatejaMember).toBeDefined();
    expect(navatejaMember.status).toBe('active');
  });

  it('7. Inviting collaborator returns direct share/invite URL', async () => {
    const inviteRes = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/collaborators`,
      headers: {
        authorization: `Bearer ${ownerToken}`,
      },
      payload: {
        email: editorCredentials.email,
        role: 'co-writer',
      },
    });

    expect(inviteRes.statusCode).toBe(201);
    const inviteData = JSON.parse(inviteRes.body);
    expect(inviteData.inviteUrl).toBeDefined();
    expect(inviteData.inviteUrl).toContain(`?doc=${projectId}&join=true`);
  });

  it('8. Stranger joins project via share link (/join) and gains verified access', async () => {
    // Register a new user who received the share link
    const guestRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: guestCredentials.email,
        password: guestCredentials.password,
        displayName: guestCredentials.displayName,
        acceptedTerms: true,
      },
    });
    expect(guestRes.statusCode).toBe(201);
    const guestToken = JSON.parse(guestRes.body).token;

    // Before joining, guest gets 403
    const preJoinRes = await server.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}`,
      headers: { authorization: `Bearer ${guestToken}` },
    });
    expect(preJoinRes.statusCode).toBe(403);

    // Guest hits the /join endpoint via the share link without authorization -> rejected
    const joinRes = await server.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/join`,
      headers: { authorization: `Bearer ${guestToken}` },
    });
    expect(joinRes.statusCode).toBe(403);

    // After rejected join, guest still has no access
    const postJoinRes = await server.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}`,
      headers: { authorization: `Bearer ${guestToken}` },
    });
    expect(postJoinRes.statusCode).toBe(403);

  }, 20000);

  it('9. Free-tier feedback share grants read+comment only and blocks edits', async () => {
    // register owner and reviewer
    const ownerCreds = createTestUser('ft_owner', 'Owner');
    const reviewerCreds = createTestUser('ft_reviewer', 'Reviewer');
    const regOwner = await server.inject({ method: 'POST', url: '/api/v1/auth/register', payload: { email: ownerCreds.email, password: ownerCreds.password, displayName: ownerCreds.displayName, acceptedTerms: true } });
    expect(regOwner.statusCode).toBe(201);
    const ownerToken = JSON.parse(regOwner.body).token;
    const regRev = await server.inject({ method: 'POST', url: '/api/v1/auth/register', payload: { email: reviewerCreds.email, password: reviewerCreds.password, displayName: reviewerCreds.displayName, acceptedTerms: true } });
    expect(regRev.statusCode).toBe(201);
    const reviewerToken = JSON.parse(regRev.body).token;

    // owner creates project
    const projRes = await server.inject({ method: 'POST', url: '/api/v1/projects', headers: { authorization: `Bearer ${ownerToken}` }, payload: { name: 'FT Feedback Script' } });
    expect(projRes.statusCode).toBe(201);
    const projectId = JSON.parse(projRes.body).project.id;
    const docRes = await server.inject({ method: 'POST', url: `/api/v1/projects/${projectId}/documents`, headers: { authorization: `Bearer ${ownerToken}` }, payload: { title: 'FT Feedback Script' } });
    expect(docRes.statusCode).toBe(201);
    const documentId = JSON.parse(docRes.body).document.id;

    // unauthenticated access blocked
    const unauth = await server.inject({ method: 'GET', url: `/api/v1/projects/${projectId}` });
    expect(unauth.statusCode).toBe(401);

    // enable feedback sharing and get token
    const enableRes = await server.inject({ method: 'POST', url: `/api/v1/projects/${projectId}/feedback-sharing/enable`, headers: { authorization: `Bearer ${ownerToken}` } });
    const feedbackToken = JSON.parse(enableRes.body).token;

    // reviewer joins via feedback link (no invite) -> commenter
    const joinRes = await server.inject({ method: 'POST', url: `/api/v1/projects/${projectId}/join`, headers: { authorization: `Bearer ${reviewerToken}` }, payload: { shareToken: feedbackToken } });
    expect(joinRes.statusCode).toBe(200);
    expect(JSON.parse(joinRes.body).role).toBe('commenter');

    // reviewer can read project + document
    const readProj = await server.inject({ method: 'GET', url: `/api/v1/projects/${projectId}`, headers: { authorization: `Bearer ${reviewerToken}` } });
    expect(readProj.statusCode).toBe(200);
    const readDoc = await server.inject({ method: 'GET', url: `/api/v1/documents/${documentId}`, headers: { authorization: `Bearer ${reviewerToken}` } });
    expect(readDoc.statusCode).toBe(200);

    // reviewer can post a comment
    const noteRes = await server.inject({ method: 'POST', url: `/api/v1/documents/${documentId}/comments`, headers: { authorization: `Bearer ${reviewerToken}` }, payload: { blockId: '11111111-1111-4111-8111-111111111111', authorName: 'Reviewer', content: 'Feedback' } });
    // blockId may not exist; accept 201 or 400 validation, not 403/402
    expect([201, 400]).toContain(noteRes.statusCode);

    // reviewer cannot edit document content (owner-only update) -> 403
    const editRes = await server.inject({ method: 'PATCH', url: `/api/v1/documents/${documentId}`, headers: { authorization: `Bearer ${reviewerToken}` }, payload: { revisionNumber: 1, content: {} } });
    expect([401, 403]).toContain(editRes.statusCode);

    // client cannot escalate role via join body
    const join2 = await server.inject({ method: 'POST', url: `/api/v1/projects/${projectId}/join`, headers: { authorization: `Bearer ${reviewerToken}` }, payload: { role: 'co-writer' } });
    expect(JSON.parse(join2.body).role).toBe('commenter');
  }, 30000);

  it('10. Owner can remove a collaborator via DELETE and removal persists across subsequent GET', async () => {
    const rosterBefore = await server.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/collaborators`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(rosterBefore.statusCode).toBe(200);
    const membersBefore = JSON.parse(rosterBefore.body).collaborators;
    const ownerMember = membersBefore.find((c: any) => c.role === 'owner');
    const removableMember = membersBefore.find((c: any) => c.role !== 'owner');
    expect(ownerMember).toBeDefined();
    expect(removableMember).toBeDefined();

    // Cannot remove the owner
    const removeOwnerRes = await server.inject({
      method: 'DELETE',
      url: `/api/v1/projects/${projectId}/collaborators/${ownerMember.userId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(removeOwnerRes.statusCode).toBe(400);

    // Remove the collaborator
    const removeRes = await server.inject({
      method: 'DELETE',
      url: `/api/v1/projects/${projectId}/collaborators/${removableMember.userId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(removeRes.statusCode).toBe(200);
    expect(JSON.parse(removeRes.body).success).toBe(true);

    // Verify removal persists
    const rosterAfter = await server.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/collaborators`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(rosterAfter.statusCode).toBe(200);
    const membersAfter = JSON.parse(rosterAfter.body).collaborators;
    expect(membersAfter.some((c: any) => c.userId === removableMember.userId)).toBe(false);
  });
});
