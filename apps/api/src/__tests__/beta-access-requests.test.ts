import { describe, expect, it } from 'vitest';
import { buildServer } from '../server';
import { ResilientStore } from '../services/store.service';

describe('Beta Access Request & Admin Approval API', () => {
  it('submits a beta access request and approves it into early_access_emails', async () => {
    const server = await buildServer();
    try {
      const submitRes = await server.inject({
        method: 'POST',
        url: '/api/v1/system/beta-request',
        payload: {
          name: 'Beta Writer',
          email: 'betawriter@example.com',
          note: 'Working on a sci-fi feature',
        },
      });
      expect(submitRes.statusCode).toBe(201);
      const submitBody = JSON.parse(submitRes.body);
      expect(submitBody.status).toBe('pending');
      expect(submitBody.request.email).toBe('betawriter@example.com');

      const requests = await ResilientStore.listBetaAccessRequests();
      const target = requests.find((r) => r.email === 'betawriter@example.com');
      expect(target).toBeTruthy();

      const approved = await ResilientStore.reviewBetaAccessRequest(
        target!.id,
        'approved',
        null,
        'admin@openscript.app'
      );
      expect(approved?.request.status).toBe('approved');
      expect(approved?.earlyAccessEmails).toContain('betawriter@example.com');
    } finally {
      await server.close();
    }
  });
});
