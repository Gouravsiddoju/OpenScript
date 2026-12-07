import { describe, it, expect, vi, afterEach } from 'vitest';
import { EmailService } from '../services/email.service';

describe('Editorial Cream Branded Email Templates', () => {
  afterEach(() => {
    vi.restoreAllMocks();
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
});
