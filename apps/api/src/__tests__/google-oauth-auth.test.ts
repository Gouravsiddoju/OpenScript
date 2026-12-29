import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildServer } from '../server';
import { FastifyInstance } from 'fastify';
import { ResilientStore } from '../services/store.service';
import { createTestUser } from './utils/test-credentials';

describe('Google OAuth 2.0 Single Sign-On (SSO) API Tests (Issue #43)', () => {
  let server: FastifyInstance;

  beforeAll(async () => {
    server = buildServer();
    await server.ready();
  });

  afterAll(async () => {
    await server.close();
  });

  it('1. Rejects request when credential/token is missing', async () => {
    const res = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/google',
      payload: {},
    });

    expect(res.statusCode).toBe(400);
    const data = JSON.parse(res.body);
    expect(data.error).toBe('Validation failed');
  });

  it('2. Automatically provisions new account when a new user signs in with Google', async () => {
    const googleEmail = `google-writer-${Date.now()}@gmail.com`;
    const res = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/google',
      payload: {
        credential: 'mock-google-token-new-user',
        email: googleEmail,
        displayName: 'Google New Screenwriter',
      },
    });

    expect(res.statusCode).toBe(200);
    const data = JSON.parse(res.body);
    expect(data.success).toBe(true);
    expect(data.isNewUser).toBe(true);
    expect(data.user.email).toBe(googleEmail);
    expect(data.user.displayName).toBe('Google New Screenwriter');
    expect(data.token).toBeDefined();

    // Verify user can immediately access protected route /api/v1/auth/me
    const meRes = await server.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: {
        authorization: `Bearer ${data.token}`,
      },
    });
    expect(meRes.statusCode).toBe(200);
    const meData = JSON.parse(meRes.body);
    expect(meData.user.email).toBe(googleEmail);
  });

  it('3. Signs in an existing registered user without creating duplicate accounts', async () => {
    const existingUser = createTestUser('existing_author', 'Existing Author');
    const existingEmail = existingUser.email;
    // Register via traditional email/password first
    const regRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: existingEmail,
        password: existingUser.password,
        displayName: existingUser.displayName,
        acceptedTerms: true,
      },
    });
    expect(regRes.statusCode).toBe(201);
    const regData = JSON.parse(regRes.body);
    const originalUserId = regData.user.id;

    // Now authenticate via Google with matching email
    const googleRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/google',
      payload: {
        credential: 'mock-google-token-existing-user',
        email: existingEmail,
        displayName: 'Existing Author (Google SSO)',
      },
    });

    expect(googleRes.statusCode).toBe(200);
    const googleData = JSON.parse(googleRes.body);
    expect(googleData.success).toBe(true);
    expect(googleData.isNewUser).toBe(false);
    expect(googleData.user.id).toBe(originalUserId);
    expect(googleData.user.email).toBe(existingEmail);
    expect(googleData.token).toBeDefined();
  });

  it('4. Activates an invited placeholder collaborator when signing in with Google', async () => {
    const invitedEmail = `invited-collab-${Date.now()}@producer.com`;
    // Provision placeholder user (as happens when an owner invites a collaborator by email)
    const invitedUser = await ResilientStore.createUser(invitedEmail, 'placeholder', 'Pending Collaborator');
    expect(invitedUser.passwordHash).toBe('placeholder');

    // Collaborator clicks "Continue with Google"
    const googleRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/google',
      payload: {
        credential: 'mock-google-token-invited',
        email: invitedEmail,
        displayName: 'Activated Collaborator',
      },
    });

    expect(googleRes.statusCode).toBe(200);
    const googleData = JSON.parse(googleRes.body);
    expect(googleData.success).toBe(true);
    expect(googleData.user.id).toBe(invitedUser.id);
    expect(googleData.user.email).toBe(invitedEmail);
    expect(googleData.token).toBeDefined();

    // Verify session works
    const meRes = await server.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: {
        authorization: `Bearer ${googleData.token}`,
      },
    });
    expect(meRes.statusCode).toBe(200);
  });
});
