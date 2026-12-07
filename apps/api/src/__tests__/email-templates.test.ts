import { describe, it, expect, vi, afterEach } from 'vitest';
import { EmailService } from '../services/email.service';

describe('Editorial Cream Branded Email Templates', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    EmailService.resetProviderCooldowns();
    delete process.env.RESEND_API_KEY;
    delete process.env.BREVO_API_KEY;
  });

  it('renders broadcast, diagnostic, setup, reset, and invite emails with Archival Cream tokens and HTML-escaped content', async () => {
    const captured: Array<{ subject: string; html: string; text?: string }> = [];
    vi.spyOn(EmailService as any, 'dispatchEmailDetailed').mockImplementation(async (args: any) => {
      captured.push({ subject: args.subject, html: args.html, text: args.text });
      return { sent: true, provider: 'resend' };
    });

    await EmailService.sendAnnouncementEmail(
      'writer@openscript.app',
      'Release <v2> Notes',
      'Line one\nLine two <script>alert(1)</script>\n\nSecond paragraph.',
      'Gourav <Admin>'
    );
    await EmailService.sendAdminTestEmail('ops@openscript.app', 'admin@openscript.app');
    await EmailService.sendAdminAccountSetupEmail('admin@openscript.app', 'tok-123', 'Admin');
    await EmailService.sendPasswordResetEmail('writer@openscript.app', 'rst-456', 'Writer');
    await EmailService.sendInviteEmail('peer@openscript.app', 'Gourav', 'Feature Film', 'co-writer', 'https://openscript.app/?doc=1');
    await EmailService.sendInviteConfirmationEmail('owner@openscript.app', 'peer@openscript.app', 'Feature Film', 'co-writer');

    expect(captured.length).toBe(6);

    for (const item of captured) {
      expect(item.html).toContain('#FAF8F3');
      expect(item.html).toContain('#1B2A3D');
      expect(item.html).toContain('#E4DFD3');
      expect(item.html).toContain('openscript-app-icon-128.png');
      expect(item.html).toContain("'Inter'");
      expect(item.html).toContain("'JetBrains Mono'");
      expect(item.html).not.toContain('<script>');
    }

    const broadcast = captured[0];
    expect(broadcast.html).toContain('Line one<br />Line two &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(broadcast.html).toContain('Second paragraph.</p>');
    expect(broadcast.html).toContain('Hi Gourav &lt;Admin&gt;,');
    expect(broadcast.html).toContain('Release &lt;v2&gt; Notes');
  });

  it('decodes base64 MCP Brevo keys and fails over from Resend to Brevo on quota 429', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.BREVO_API_KEY = Buffer.from(JSON.stringify({ api_key: 'xkeysib-test-decoded-key' })).toString('base64');

    expect(EmailService.getBrevoApiKey()).toBe('xkeysib-test-decoded-key');

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Daily quota exceeded' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ messageId: '<brevo-msg-1>' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ messageId: '<brevo-msg-2>' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        })
      );

    vi.stubGlobal('fetch', fetchMock);

    const first = await EmailService.sendAdminTestEmail('ops@openscript.app', 'admin@openscript.app');
    expect(first).toMatchObject({ sent: true, provider: 'brevo', messageId: '<brevo-msg-1>' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://api.resend.com/emails');
    expect(String(fetchMock.mock.calls[1][0])).toBe('https://api.brevo.com/v3/smtp/email');

    // Next email skips cooled-down Resend and goes straight to Brevo
    const second = await EmailService.sendAdminTestEmail('ops2@openscript.app', 'admin@openscript.app');
    expect(second).toMatchObject({ sent: true, provider: 'brevo', messageId: '<brevo-msg-2>' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[2][0])).toBe('https://api.brevo.com/v3/smtp/email');
  });
});
