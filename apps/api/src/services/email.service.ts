import nodemailer, { Transporter } from 'nodemailer';
import { ResilientStore } from './store.service';

export class EmailService {
  private static transporter: Transporter | null = null;
  private static providerCooldownUntil: Partial<Record<'resend' | 'brevo', number>> = {};
  private static readonly QUOTA_COOLDOWN_MS = 15 * 60 * 1000;

  static resetProviderCooldowns(): void {
    this.providerCooldownUntil = {};
  }

  private static getTransporter(): Transporter | null {
    if (this.transporter) return this.transporter;

    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;

    if (!user || !pass) {
      console.warn('[EmailService] SMTP_USER/SMTP_PASS not set. SMTP fallback disabled.');
      return null;
    }

    this.transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user, pass },
    });

    return this.transporter;
  }

  private static getResendApiKey(): string | null {
    return process.env.RESEND_API_KEY?.trim() || null;
  }

  static getBrevoApiKey(): string | null {
    const raw = process.env.BREVO_API_KEY?.trim();
    if (!raw) return null;
    if (raw.startsWith('xkeysib-')) return raw;
    try {
      const decoded = Buffer.from(raw, 'base64').toString('utf8');
      const parsed = JSON.parse(decoded);
      if (parsed && typeof parsed.api_key === 'string' && parsed.api_key.trim()) {
        return parsed.api_key.trim();
      }
    } catch {
      // Not base64 JSON; use raw value as-is
    }
    return raw;
  }

  private static getSender(): string {
    return process.env.EMAIL_FROM || 'OpenScript Studio <studio@ssnpictures.in>';
  }

  private static parseSenderAddress(sender: string): { name?: string; email: string } {
    const match = sender.match(/^(.*?)\s*<([^<>]+)>$/);
    if (match) {
      const name = match[1].replace(/^["']|["']$/g, '').trim();
      const email = match[2].trim();
      return name ? { name, email } : { email };
    }
    return { email: sender.trim() };
  }

  private static isQuotaOrRateLimitError(status: number, bodyText: string): boolean {
    if (status === 429 || status === 402) return true;
    const lower = bodyText.toLowerCase();
    return (
      lower.includes('quota') ||
      lower.includes('rate_limit') ||
      lower.includes('rate limit') ||
      lower.includes('daily') ||
      lower.includes('credit') ||
      lower.includes('limit exceeded')
    );
  }

  private static getProviderOrder(): Array<'resend' | 'brevo' | 'smtp'> {
    const raw = process.env.EMAIL_PROVIDER_ORDER;
    if (raw) {
      const parsed = raw
        .split(',')
        .map((p) => p.trim().toLowerCase())
        .filter((p): p is 'resend' | 'brevo' | 'smtp' => p === 'resend' || p === 'brevo' || p === 'smtp');
      if (parsed.length > 0) return Array.from(new Set(parsed));
    }
    return ['resend', 'brevo', 'smtp'];
  }

  private static getAppUrl(): string {
    return (process.env.APP_URL || (process.env.NODE_ENV === 'production'
      ? 'https://openscript.ssnpictures.in' : 'https://dev-openscript.ssnpictures.in')).replace(/\/$/, '');
  }

  static async sendBetaApprovalEmail(toEmail: string, resetToken: string, displayName: string) {
    const appUrl = this.getAppUrl();
    const setupUrl = `${appUrl}/?resetToken=${encodeURIComponent(resetToken)}`;
    const safeName = this.escapeHtml(displayName);
    const html = this.renderBrandedEmailLayout({
      title: 'Your OpenScript early access is approved',
      preheader: 'Set your password or sign in with Google to open Studio.',
      eyebrow: 'OpenScript Early Access',
      heading: 'You have early access',
      appUrl,
      bodyHtml: `<p>Hi ${safeName},</p><p>Your request to join OpenScript Studio has been approved. Set your password using the link below, or sign in with Google using this email address.</p><p>This single-use setup link expires in one hour.</p>${this.renderFallbackLink('Direct setup link:', setupUrl)}`,
      cta: { label: 'Set your password', href: setupUrl },
      footerNote: 'OpenScript Studio early access',
    });
    return this.dispatchEmailDetailed({
      to: toEmail, subject: 'Your OpenScript early access is approved', html,
      text: `Hi ${displayName},\n\nYour OpenScript early access is approved. Set your password within one hour: ${setupUrl}\n\nYou can also sign in with Google using this email address.`,
      templateType: 'beta_access_approved',
    });
  }

  /**
   * Unified email dispatcher: uses Resend HTTPS API (port 443) and Brevo HTTPS API (port 443)
   * with automatic failover on quota exhaustion or transport error, then falls back to SMTP if configured.
   */
  private static async sendEmail({
    to,
    subject,
    html,
    text,
    templateType = 'other',
  }: {
    to: string;
    subject: string;
    html: string;
    text?: string;
    templateType?: string;
  }): Promise<boolean> {
    const result = await this.dispatchEmailDetailed({ to, subject, html, text, templateType });
    return result.sent;
  }

  private static async dispatchEmailDetailed({
    to,
    subject,
    html,
    text,
    templateType = 'other',
  }: {
    to: string;
    subject: string;
    html: string;
    text?: string;
    templateType?: string;
  }): Promise<{ sent: boolean; provider: 'resend' | 'brevo' | 'smtp' | 'none'; messageId?: string; errorMessage?: string }> {
    const now = Date.now();
    const order = this.getProviderOrder();
    let lastErrorMessage: string | undefined;
    let lastAttemptedProvider: 'resend' | 'brevo' | 'smtp' | 'none' = 'none';

    for (const provider of order) {
      if (provider === 'resend') {
        const resendApiKey = this.getResendApiKey();
        if (!resendApiKey) continue;
        if ((this.providerCooldownUntil.resend ?? 0) > now) {
          lastErrorMessage = lastErrorMessage || 'Resend temporarily skipped (quota cooldown active)';
          continue;
        }

        lastAttemptedProvider = 'resend';
        try {
          const from = this.getSender();
          const payload: { from: string; to: string[]; subject: string; html: string; text?: string } = {
            from,
            to: [to],
            subject,
            html,
          };
          if (text) payload.text = text;

          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 12000);

          const response = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${resendApiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
            signal: controller.signal,
          });

          clearTimeout(timeout);

          if (response.ok) {
            const result = await response.json();
            const messageId = result?.id ? String(result.id) : undefined;
            console.log(`[EmailService] Email dispatched successfully via Resend to ${to} (id: ${messageId})`);
            await ResilientStore.recordEmailDeliveryLog({
              templateType,
              recipientEmail: to,
              provider: 'resend',
              status: 'sent',
              providerMessageId: messageId ?? null,
            });
            return { sent: true, provider: 'resend', messageId };
          }

          const errData = await response.json().catch(() => ({}));
          const errStr = JSON.stringify(errData);
          lastErrorMessage = `Resend HTTP ${response.status}: ${errStr}`;
          console.warn(`[EmailService] Resend API error (${response.status}):`, errData);
          if (this.isQuotaOrRateLimitError(response.status, errStr)) {
            this.providerCooldownUntil.resend = now + this.QUOTA_COOLDOWN_MS;
            console.warn('[EmailService] Resend quota/rate limit reached; failing over to next provider.');
          }
        } catch (err: any) {
          lastErrorMessage = err?.message || 'Resend request error';
          console.error('[EmailService] Error dispatching email via Resend HTTPS API:', err);
        }
      } else if (provider === 'brevo') {
        const brevoApiKey = this.getBrevoApiKey();
        if (!brevoApiKey) continue;
        if ((this.providerCooldownUntil.brevo ?? 0) > now) {
          lastErrorMessage = lastErrorMessage || 'Brevo temporarily skipped (quota cooldown active)';
          continue;
        }

        lastAttemptedProvider = 'brevo';
        try {
          const sender = this.parseSenderAddress(this.getSender());
          const payload: {
            sender: { name?: string; email: string };
            to: Array<{ email: string }>;
            subject: string;
            htmlContent: string;
            textContent?: string;
          } = {
            sender,
            to: [{ email: to }],
            subject,
            htmlContent: html,
          };
          if (text) payload.textContent = text;

          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 12000);

          const response = await fetch('https://api.brevo.com/v3/smtp/email', {
            method: 'POST',
            headers: {
              'api-key': brevoApiKey,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify(payload),
            signal: controller.signal,
          });

          clearTimeout(timeout);

          if (response.ok) {
            const result = await response.json();
            const messageId = result?.messageId ? String(result.messageId) : undefined;
            console.log(`[EmailService] Email dispatched successfully via Brevo to ${to} (id: ${messageId})`);
            await ResilientStore.recordEmailDeliveryLog({
              templateType,
              recipientEmail: to,
              provider: 'brevo',
              status: 'sent',
              providerMessageId: messageId ?? null,
            });
            return { sent: true, provider: 'brevo', messageId };
          }

          const errData = await response.json().catch(() => ({}));
          const errStr = JSON.stringify(errData);
          lastErrorMessage = `Brevo HTTP ${response.status}: ${errStr}`;
          console.warn(`[EmailService] Brevo API error (${response.status}):`, errData);
          if (this.isQuotaOrRateLimitError(response.status, errStr)) {
            this.providerCooldownUntil.brevo = now + this.QUOTA_COOLDOWN_MS;
            console.warn('[EmailService] Brevo quota/rate limit reached; failing over to next provider.');
          }
        } catch (err: any) {
          lastErrorMessage = err?.message || 'Brevo request error';
          console.error('[EmailService] Error dispatching email via Brevo HTTPS API:', err);
        }
      } else if (provider === 'smtp') {
        const transporter = this.getTransporter();
        if (!transporter) continue;

        lastAttemptedProvider = 'smtp';
        try {
          const info = await transporter.sendMail({
            from: this.getSender(),
            to,
            subject,
            text,
            html,
          });
          const messageId = info?.messageId ? String(info.messageId) : undefined;
          console.log(`[EmailService] Email dispatched successfully via SMTP to ${to}`);
          await ResilientStore.recordEmailDeliveryLog({
            templateType,
            recipientEmail: to,
            provider: 'smtp',
            status: 'sent',
            providerMessageId: messageId ?? null,
          });
          return { sent: true, provider: 'smtp', messageId };
        } catch (err: any) {
          lastErrorMessage = err?.message || 'SMTP send error';
          console.error('[EmailService] Failed to send email via SMTP:', err);
        }
      }
    }

    const status = lastErrorMessage ? 'failed' : 'skipped';
    const errorMessage =
      lastErrorMessage || 'No email transport configured (RESEND_API_KEY, BREVO_API_KEY, or SMTP_USER/SMTP_PASS missing)';
    await ResilientStore.recordEmailDeliveryLog({
      templateType,
      recipientEmail: to,
      provider: lastAttemptedProvider,
      status,
      errorMessage,
    });
    return { sent: false, provider: lastAttemptedProvider, errorMessage };
  }

  private static readonly FONT_SANS =
    "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
  private static readonly FONT_MONO =
    "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Courier New', monospace";
  private static readonly FONT_SCREENPLAY =
    "'Courier Prime', 'Courier New', Courier, monospace";

  private static escapeHtml(value: string): string {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  private static formatMultilineHtml(value: string): string {
    return this.escapeHtml(value).replace(/\r?\n/g, '<br />');
  }

  private static formatParagraphsHtml(value: string): string {
    const paragraphs = String(value)
      .trim()
      .split(/\r?\n\s*\r?\n/)
      .map((part) => part.trim())
      .filter(Boolean);

    if (paragraphs.length === 0) {
      return '';
    }

    return paragraphs
      .map(
        (paragraph, index) =>
          `<p style="margin: ${index === 0 ? '0' : '14px'} 0 0 0; font-family: ${this.FONT_SANS}; font-size: 15px; line-height: 1.7; color: #334155;">${this.formatMultilineHtml(paragraph)}</p>`
      )
      .join('\n');
  }

  private static renderFallbackLink(label: string, url: string): string {
    const safeUrl = this.escapeHtml(url);
    return `
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top: 24px; border-top: 1px solid #E4DFD3;">
                <tr>
                  <td style="padding-top: 16px; font-family: ${this.FONT_SANS}; font-size: 12px; line-height: 1.6; color: #5A6778;">
                    ${this.escapeHtml(label)}<br />
                    <a href="${safeUrl}" target="_blank" style="font-family: ${this.FONT_MONO}; font-size: 11px; color: #B45309; text-decoration: underline; word-break: break-all;">${safeUrl}</a>
                  </td>
                </tr>
              </table>`;
  }

  private static renderBrandedEmailLayout({
    title,
    preheader,
    eyebrow,
    heading,
    appUrl,
    bodyHtml,
    cta,
    footerNote,
  }: {
    title: string;
    preheader: string;
    eyebrow: string;
    heading: string;
    appUrl: string;
    bodyHtml: string;
    cta?: { label: string; href: string };
    footerNote?: string;
  }): string {
    const safeTitle = this.escapeHtml(title);
    const safePreheader = this.escapeHtml(preheader);
    const safeEyebrow = this.escapeHtml(eyebrow);
    const safeHeading = this.escapeHtml(heading);
    const cleanBaseUrl = appUrl.replace(/\/+$/, '');
    const iconUrl = `${cleanBaseUrl}/openscript-app-icon-128.png`;

    const ctaBlock = cta
      ? `
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 26px 0 4px 0;">
                <tr>
                  <td align="left">
                    <table cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td align="center" style="border-radius: 8px; background-color: #1B2A3D;">
                          <a href="${this.escapeHtml(cta.href)}" target="_blank" style="display: inline-block; padding: 13px 26px; font-family: ${this.FONT_SANS}; font-size: 14px; font-weight: 600; color: #FFFFFF; text-decoration: none; border-radius: 8px; line-height: 1.25; letter-spacing: -0.01em;">
                            ${this.escapeHtml(cta.label)}
                          </a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>`
      : '';

    return `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" lang="en">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light" />
  <meta name="supported-color-schemes" content="light" />
  <title>${safeTitle}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="anonymous" />
  <link href="https://fonts.googleapis.com/css2?family=Courier+Prime:wght@400;700&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet" />
  <style type="text/css">
    body, table, td, p, a, span {
      font-family: ${this.FONT_SANS};
    }
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #FAF8F3; color: #1B2A3D; font-family: ${this.FONT_SANS}; -webkit-font-smoothing: antialiased;">
  <div style="display: none; font-size: 1px; color: #FAF8F3; line-height: 1px; max-height: 0px; max-width: 0px; opacity: 0; overflow: hidden;">
    ${safePreheader}
  </div>

  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #FAF8F3; padding: 36px 16px 48px 16px;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 580px; background-color: #FFFFFF; border: 1px solid #E4DFD3; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(27, 42, 61, 0.04);">
          <!-- Top Editorial Accent Bar -->
          <tr>
            <td height="4" style="background: linear-gradient(90deg, #1B2A3D 0%, #B45309 100%); background-color: #1B2A3D; line-height: 4px; font-size: 1px;">&nbsp;</td>
          </tr>

          <!-- Header -->
          <tr>
            <td style="padding: 28px 32px 22px 32px; background-color: #FFFFFF; border-bottom: 1px solid #E4DFD3; font-family: ${this.FONT_SANS};">
              <table width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td>
                    <table cellpadding="0" cellspacing="0" border="0" style="margin-bottom: 16px;">
                      <tr>
                        <td valign="middle" style="padding-right: 10px;">
                          <img src="${this.escapeHtml(iconUrl)}" width="28" height="28" alt="OpenScript" style="display: block; width: 28px; height: 28px; border-radius: 6px; border: 1px solid #E4DFD3;" />
                        </td>
                        <td valign="middle">
                          <span style="font-family: ${this.FONT_SANS}; font-size: 15px; font-weight: 700; color: #1B2A3D; letter-spacing: -0.02em;">OpenScript</span>
                        </td>
                        <td valign="middle" style="padding-left: 10px;">
                          <span style="display: inline-block; background-color: #F3F0E8; border: 1px solid #E4DFD3; border-radius: 6px; padding: 3px 8px; font-family: ${this.FONT_MONO}; font-size: 10px; font-weight: 600; color: #B45309; letter-spacing: 0.6px; text-transform: uppercase;">
                            ${safeEyebrow}
                          </span>
                        </td>
                      </tr>
                    </table>
                    <h1 style="margin: 0; font-family: ${this.FONT_SANS}; color: #1B2A3D; font-size: 22px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.3;">
                      ${safeHeading}
                    </h1>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding: 28px 32px 30px 32px; background-color: #FFFFFF; color: #334155; font-family: ${this.FONT_SANS}; font-size: 15px; line-height: 1.7;">
              ${bodyHtml}
              ${ctaBlock}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding: 20px 32px; background-color: #F3F0E8; border-top: 1px solid #E4DFD3; text-align: center; font-family: ${this.FONT_SANS};">
              <p style="margin: 0 0 4px 0; font-family: ${this.FONT_SANS}; color: #1B2A3D; font-size: 12px; font-weight: 600;">
                SSN Pictures &bull; OpenScript Studio
              </p>
              <p style="margin: 0; font-family: ${this.FONT_SANS}; color: #5A6778; font-size: 11px; line-height: 1.5;">
                Collaborative Screenwriting &amp; Pre-Production Platform &bull;
                <a href="https://ssnpictures.in" style="color: #B45309; text-decoration: none; font-weight: 600;">ssnpictures.in</a>
              </p>
              ${
                footerNote
                  ? `<p style="margin: 8px 0 0 0; color: #5A6778; font-family: ${this.FONT_MONO}; font-size: 10px;">${this.escapeHtml(footerNote)}</p>`
                  : ''
              }
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
  }

  /**
   * Send Secure Password Reset Email with Editorial Cream Styling
   */
  static async sendPasswordResetEmail(toEmail: string, resetToken: string, displayName?: string): Promise<boolean> {
    const appUrl = this.getAppUrl();
    const resetUrl = `${appUrl}/?resetToken=${encodeURIComponent(resetToken)}`;
    const recipientName = displayName ? displayName : toEmail.split('@')[0];
    const safeEmail = this.escapeHtml(toEmail);
    const safeName = this.escapeHtml(recipientName);

    const bodyHtml = `
              <p style="margin: 0 0 14px 0; font-family: ${this.FONT_SANS}; font-size: 15px; font-weight: 600; color: #1B2A3D;">
                Hi ${safeName},
              </p>
              <p style="margin: 0 0 18px 0; font-family: ${this.FONT_SANS}; font-size: 15px; line-height: 1.7; color: #334155;">
                We received a request to reset the password for your OpenScript account (<span style="font-family: ${this.FONT_MONO}; font-size: 13px; color: #1B2A3D; font-weight: 600;">${safeEmail}</span>).
              </p>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 0 0 4px 0;">
                <tr>
                  <td style="border-left: 3px solid #B45309; padding: 2px 0 2px 14px; font-family: ${this.FONT_SANS}; font-size: 13px; line-height: 1.6; color: #5A6778;">
                    <strong style="color: #1B2A3D;">60-Minute Expiration:</strong> This single-use recovery link expires in 1 hour. If you did not request a reset, you can safely ignore this message.
                  </td>
                </tr>
              </table>`;

    const html = this.renderBrandedEmailLayout({
      title: 'Reset Your OpenScript Password',
      preheader: 'Reset your OpenScript password. This single-use link is valid for 60 minutes.',
      eyebrow: 'Security Recovery',
      heading: 'Reset Your Password',
      appUrl,
      bodyHtml: `${bodyHtml}${this.renderFallbackLink('Having trouble with the button? Paste this link into your browser:', resetUrl)}`,
      cta: { label: 'Set New Password →', href: resetUrl },
      footerNote: `Automated security notification sent to ${toEmail}`,
    });

    return this.sendEmail({
      to: toEmail,
      subject: 'Reset your OpenScript password',
      text: `Hi ${recipientName},\n\nWe received a request to reset the password for your OpenScript account (${toEmail}).\n\nClick the link below to set your new password (valid for 60 minutes):\n${resetUrl}\n\nIf you did not request this, you can safely ignore this email. Your password remains secure.\n\n— SSN Pictures • OpenScript Studio`,
      html,
      templateType: 'password_reset',
    });
  }

  /**
   * Send Mandatory Initial Password Setup Link for Pre-Seeded Internal Admin Accounts
   */
  static async sendAdminAccountSetupEmail(
    toEmail: string,
    setupToken: string,
    displayName?: string
  ): Promise<{ sent: boolean; provider: string; errorMessage?: string }> {
    const appUrl = this.getAppUrl();
    const setupUrl = `${appUrl}/?setupToken=${encodeURIComponent(setupToken)}`;
    const recipientName = displayName || toEmail.split('@')[0];
    const safeName = this.escapeHtml(recipientName);
    const safeEmail = this.escapeHtml(toEmail);

    const bodyHtml = `
              <p style="margin: 0 0 14px 0; font-family: ${this.FONT_SANS}; font-size: 15px; font-weight: 600; color: #1B2A3D;">
                Hi ${safeName},
              </p>
              <p style="margin: 0 0 18px 0; font-family: ${this.FONT_SANS}; font-size: 15px; line-height: 1.7; color: #334155;">
                Your internal OpenScript administrator account (<span style="font-family: ${this.FONT_MONO}; font-size: 13px; color: #1B2A3D; font-weight: 600;">${safeEmail}</span>) has been provisioned in the database.
              </p>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 0 0 4px 0;">
                <tr>
                  <td style="border-left: 3px solid #B45309; padding: 2px 0 2px 14px; font-family: ${this.FONT_SANS}; font-size: 13px; line-height: 1.6; color: #5A6778;">
                    <strong style="color: #B45309;">Mandatory First Step:</strong> Before signing in at <span style="font-family: ${this.FONT_MONO}; color: #1B2A3D;">/admin/login</span>, set your permanent password using the button below (valid for 24 hours).
                  </td>
                </tr>
              </table>`;

    const html = this.renderBrandedEmailLayout({
      title: 'OpenScript Internal Admin Setup',
      preheader: 'Complete your mandatory administrator password setup before signing in to /admin.',
      eyebrow: 'Internal Admin Setup',
      heading: 'Complete Your Admin Setup',
      appUrl,
      bodyHtml: `${bodyHtml}${this.renderFallbackLink('Direct onboarding link:', setupUrl)}`,
      cta: { label: 'Set Admin Password →', href: setupUrl },
      footerNote: 'After setting your password, sign in manually at /admin/login',
    });

    const dispatch = await this.dispatchEmailDetailed({
      to: toEmail,
      subject: 'Mandatory Step: Set your OpenScript Admin password',
      text: `Hi ${recipientName},\n\nYour internal OpenScript admin account (${toEmail}) is provisioned.\n\nSet your permanent password here (valid for 24 hours):\n${setupUrl}\n\nAfter setting your password, sign in manually to access /admin.\n\n— SSN Pictures • OpenScript Studio`,
      html,
      templateType: 'admin_account_setup',
    });

    if (!dispatch.sent && process.env.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'test') {
      console.log(`[EmailService][DEV] Admin password setup link for ${toEmail}: ${setupUrl}`);
    }

    return dispatch;
  }

  /**
   * Send Screenplay Collaboration Invitation Email with Editorial Cream Styling
   */
  static async sendInviteEmail(
    toEmail: string,
    inviterName: string,
    projectName: string,
    role: string,
    inviteUrl?: string
  ): Promise<boolean> {
    const appUrl = this.getAppUrl();
    const targetUrl = inviteUrl || appUrl;
    const cleanRole = role.toUpperCase();
    const safeInviter = this.escapeHtml(inviterName);
    const safeProject = this.escapeHtml(projectName);
    const safeRole = this.escapeHtml(cleanRole);

    let roleBg = '#E0F2FE';
    let roleBorder = '#BAE6FD';
    let roleColor = '#0369A1';
    if (role.toLowerCase().includes('writer')) {
      roleBg = '#FEF3C7';
      roleBorder = '#FDE68A';
      roleColor = '#B45309';
    } else if (role.toLowerCase().includes('read')) {
      roleBg = '#DCFCE7';
      roleBorder = '#BBF7D0';
      roleColor = '#15803D';
    }

    const bodyHtml = `
              <p style="margin: 0 0 18px 0; font-family: ${this.FONT_SANS}; font-size: 15px; line-height: 1.7; color: #334155;">
                <strong style="color: #1B2A3D;">${safeInviter}</strong> invited you to collaborate on the following screenplay workspace:
              </p>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top: 1px solid #E4DFD3; border-bottom: 1px solid #E4DFD3; margin: 0 0 20px 0;">
                <tr>
                  <td style="padding: 18px 0;">
                    <div style="font-family: ${this.FONT_SCREENPLAY}; font-size: 20px; font-weight: 700; color: #1B2A3D; letter-spacing: 0.4px; text-transform: uppercase; margin-bottom: 10px;">
                      &ldquo;${safeProject}&rdquo;
                    </div>
                    <span style="display: inline-block; background-color: ${roleBg}; border: 1px solid ${roleBorder}; color: ${roleColor}; font-family: ${this.FONT_MONO}; font-size: 11px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; padding: 3px 10px; border-radius: 9999px;">
                      Role: ${safeRole}
                    </span>
                  </td>
                </tr>
              </table>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom: 4px; font-family: ${this.FONT_SANS}; font-size: 14px; color: #5A6778; line-height: 1.8;">
                <tr><td width="18" valign="top" style="color: #B45309; font-weight: 700;">&bull;</td><td style="font-family: ${this.FONT_SANS};">Realtime simultaneous writing with automatic sync</td></tr>
                <tr><td width="18" valign="top" style="color: #B45309; font-weight: 700;">&bull;</td><td style="font-family: ${this.FONT_SANS};">Scene Navigator, Beat Board, and character dialogue isolation</td></tr>
                <tr><td width="18" valign="top" style="color: #B45309; font-weight: 700;">&bull;</td><td style="font-family: ${this.FONT_SANS};">Anchored screenplay notes, feedback threads, and revisions</td></tr>
              </table>`;

    const html = this.renderBrandedEmailLayout({
      title: 'Screenplay Collaboration Invitation',
      preheader: `${inviterName} invited you to collaborate on "${projectName}" on OpenScript Studio.`,
      eyebrow: 'Collaboration',
      heading: "You're Invited to Collaborate",
      appUrl,
      bodyHtml: `${bodyHtml}${this.renderFallbackLink('Direct access URL:', targetUrl)}`,
      cta: { label: 'Open Screenplay →', href: targetUrl },
    });

    return this.sendEmail({
      to: toEmail,
      subject: `Invitation: ${inviterName} invited you to "${projectName}" on OpenScript`,
      text: `Hi,\n\n${inviterName} has invited you to collaborate on the screenplay "${projectName}" as a ${cleanRole}.\n\nOpen the screenplay here:\n${targetUrl}\n\n— SSN Pictures • OpenScript Studio`,
      html,
      templateType: 'collaborator_invite',
    });
  }

  /**
   * Send Invitation Confirmation Email to the Inviter (Two-Way Notification)
   */
  static async sendInviteConfirmationEmail(
    inviterEmail: string,
    invitedEmail: string,
    projectName: string,
    role: string
  ): Promise<boolean> {
    const appUrl = this.getAppUrl();
    const cleanRole = role.toUpperCase();

    const bodyHtml = `
              <p style="margin: 0 0 18px 0; font-family: ${this.FONT_SANS}; font-size: 15px; line-height: 1.7; color: #334155;">
                Your screenplay collaboration invite was dispatched cleanly. Here is a summary for your records:
              </p>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top: 1px solid #E4DFD3; font-family: ${this.FONT_SANS}; font-size: 13px;">
                <tr>
                  <td width="130" style="padding: 11px 0; border-bottom: 1px solid #E4DFD3; color: #5A6778; font-weight: 600;">Screenplay</td>
                  <td style="padding: 11px 0; border-bottom: 1px solid #E4DFD3; color: #1B2A3D; font-family: ${this.FONT_SCREENPLAY}; font-size: 14px; font-weight: 700;">&ldquo;${this.escapeHtml(projectName)}&rdquo;</td>
                </tr>
                <tr>
                  <td style="padding: 11px 0; border-bottom: 1px solid #E4DFD3; color: #5A6778; font-weight: 600;">Invited Person</td>
                  <td style="padding: 11px 0; border-bottom: 1px solid #E4DFD3; color: #1B2A3D; font-family: ${this.FONT_MONO}; font-size: 12px;">${this.escapeHtml(invitedEmail)}</td>
                </tr>
                <tr>
                  <td style="padding: 11px 0; border-bottom: 1px solid #E4DFD3; color: #5A6778; font-weight: 600;">Assigned Role</td>
                  <td style="padding: 11px 0; border-bottom: 1px solid #E4DFD3;">
                    <span style="display: inline-block; background-color: #FEF3C7; border: 1px solid #FDE68A; color: #B45309; font-family: ${this.FONT_MONO}; font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 6px;">
                      ${this.escapeHtml(cleanRole)}
                    </span>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 11px 0; border-bottom: 1px solid #E4DFD3; color: #5A6778; font-weight: 600;">Status</td>
                  <td style="padding: 11px 0; border-bottom: 1px solid #E4DFD3; color: #15803D; font-weight: 600;">Delivered &bull; Pending Acceptance</td>
                </tr>
              </table>`;

    const html = this.renderBrandedEmailLayout({
      title: 'Collaborator Invitation Dispatched',
      preheader: `Your invitation to ${invitedEmail} for "${projectName}" has been delivered.`,
      eyebrow: 'Invite Dispatched',
      heading: 'Collaborator Invite Sent',
      appUrl,
      bodyHtml,
      cta: { label: 'Open Screenplay Workspace →', href: appUrl },
      footerNote: 'Two-Way Team Activity Record',
    });

    return this.sendEmail({
      to: inviterEmail,
      subject: `Invitation Sent: ${invitedEmail} invited to "${projectName}"`,
      text: `You invited ${invitedEmail} to collaborate on "${projectName}" as ${cleanRole}. A secure join link was delivered to their inbox.`,
      html,
      templateType: 'collaborator_invite_confirmation',
    });
  }

  static async sendAdminTestEmail(toEmail: string, initiatedByEmail: string) {
    const appUrl = this.getAppUrl();
    const sentAt = new Date().toISOString();
    const bodyHtml = `
              <p style="margin: 0 0 18px 0; font-family: ${this.FONT_SANS}; font-size: 15px; line-height: 1.7; color: #334155;">
                This diagnostic message confirms your OpenScript outbound email transport is configured and delivering messages cleanly.
              </p>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top: 1px solid #E4DFD3; font-family: ${this.FONT_SANS}; font-size: 13px;">
                <tr>
                  <td width="120" style="padding: 11px 0; border-bottom: 1px solid #E4DFD3; color: #5A6778; font-weight: 600;">Initiated By</td>
                  <td style="padding: 11px 0; border-bottom: 1px solid #E4DFD3; color: #1B2A3D; font-family: ${this.FONT_MONO}; font-size: 12px;">${this.escapeHtml(initiatedByEmail)}</td>
                </tr>
                <tr>
                  <td style="padding: 11px 0; border-bottom: 1px solid #E4DFD3; color: #5A6778; font-weight: 600;">Recipient</td>
                  <td style="padding: 11px 0; border-bottom: 1px solid #E4DFD3; color: #1B2A3D; font-family: ${this.FONT_MONO}; font-size: 12px;">${this.escapeHtml(toEmail)}</td>
                </tr>
                <tr>
                  <td style="padding: 11px 0; border-bottom: 1px solid #E4DFD3; color: #5A6778; font-weight: 600;">Timestamp</td>
                  <td style="padding: 11px 0; border-bottom: 1px solid #E4DFD3; color: #1B2A3D; font-family: ${this.FONT_MONO}; font-size: 12px;">${this.escapeHtml(sentAt)}</td>
                </tr>
              </table>`;

    const html = this.renderBrandedEmailLayout({
      title: 'OpenScript Email Transport Verification',
      preheader: 'Diagnostic email confirming OpenScript outbound transport health.',
      eyebrow: 'Transport Diagnostic',
      heading: 'Email Transport Verified',
      appUrl,
      bodyHtml,
      footerNote: 'Sent from OpenScript Platform Admin Console',
    });

    return this.dispatchEmailDetailed({
      to: toEmail,
      subject: '[OpenScript Admin] Email Transport Verification',
      text: `OpenScript Admin transport test initiated by ${initiatedByEmail} at ${sentAt}.`,
      html,
      templateType: 'admin_test',
    });
  }

  static async sendAnnouncementEmail(toEmail: string, subject: string, message: string, displayName?: string) {
    const appUrl = this.getAppUrl();
    const cleanGreeting = displayName ? `Hi ${displayName},` : 'Hello,';
    const bodyHtml = `
              <p style="margin: 0 0 14px 0; font-family: ${this.FONT_SANS}; font-size: 15px; font-weight: 600; color: #1B2A3D;">
                ${this.escapeHtml(cleanGreeting)}
              </p>
              ${this.formatParagraphsHtml(message)}`;

    const html = this.renderBrandedEmailLayout({
      title: subject,
      preheader: message.slice(0, 140),
      eyebrow: 'Announcement',
      heading: subject,
      appUrl,
      bodyHtml,
      cta: { label: 'Open OpenScript Studio →', href: appUrl },
      footerNote: `Platform broadcast delivered to ${toEmail}`,
    });

    return this.dispatchEmailDetailed({
      to: toEmail,
      subject: `[OpenScript Studio] ${subject}`,
      text: `${cleanGreeting}\n\n${message}\n\n— SSN Pictures • OpenScript Studio`,
      html,
      templateType: 'broadcast',
    });
  }

}
