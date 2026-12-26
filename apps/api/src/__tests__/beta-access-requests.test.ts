import { describe, expect, it, vi } from 'vitest';
import { buildServer } from '../server';
import { ResilientStore } from '../services/store.service';
import { AuthService } from '../services/auth.service';
import { EmailService } from '../services/email.service';

describe('Beta Access Request & Admin Approval API', () => {
  it('shows a submitted request to admins and lets an approved writer set a password', async () => {
    const server = await buildServer();
    const mail = vi.spyOn(EmailService, 'sendBetaApprovalEmail').mockResolvedValue({ sent: true, provider: 'resend' });
    try {
      await ResilientStore.setSystemSetting('coming_soon_mode', true);
      const admin = await ResilientStore.createUser('waitlist-admin@example.com', await AuthService.hashPassword('AdminTest123'), 'Admin');
      await ResilientStore.setUserPlatformRole(admin.id, 'super_admin');
      const token = AuthService.generateSessionToken();
      await ResilientStore.createSession(admin.id, AuthService.hashToken(token), new Date(Date.now() + 3600000));
      const headers = { authorization: `Bearer ${token}` };
      const submitted = await server.inject({ method: 'POST', url: '/api/v1/system/beta-request',
        payload: { name: 'New Writer', email: 'waitlist-writer@example.com' } });
      expect(submitted.statusCode).toBe(201);
      const id = submitted.json().request.id;
      const list = await server.inject({ method: 'GET', url: '/api/v1/admin/beta-requests', headers });
      expect(list.json().requests).toEqual(expect.arrayContaining([expect.objectContaining({ id, status: 'pending' })]));
      const approval = await server.inject({ method: 'POST', url: `/api/v1/admin/beta-requests/${id}/decision`, headers,
        payload: { decision: 'approved' } });
      expect(approval.json().notification.sent).toBe(true);
      expect(mail).toHaveBeenCalledOnce();
      const setupToken = mail.mock.calls[0][1];
      const setup = await server.inject({ method: 'POST', url: '/api/v1/auth/reset-password',
        payload: { token: setupToken, newPassword: 'WriterTest123' } });
      expect(setup.statusCode).toBe(200);
      const login = await server.inject({ method: 'POST', url: '/api/v1/auth/login',
        payload: { email: 'waitlist-writer@example.com', password: 'WriterTest123' } });
      expect(login.statusCode).toBe(200);
      expect(login.json().user.earlyAccessWelcome).toBe(true);
    } finally {
      mail.mockRestore();
      await ResilientStore.setSystemSetting('coming_soon_mode', false);
      await server.close();
    }
  });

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
