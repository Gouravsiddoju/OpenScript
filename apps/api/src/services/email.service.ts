import nodemailer, { Transporter } from 'nodemailer';
import { ResilientStore } from './store.service';

export class EmailService {
  private static transporter: Transporter | null = null;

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
    return process.env.RESEND_API_KEY || null;
  }

  private static getSender(): string {
    return process.env.EMAIL_FROM || 'OpenScript Studio <studio@ssnpictures.in>';
  }

  private static getAppUrl(): string {
    return process.env.APP_URL || 'https://dev-openscript.ssnpictures.in';
  }

  /**
   * Unified email dispatcher: uses Resend HTTPS API (port 443) first,
   * completely bypassing cloud firewall SMTP blocks, then falls back to SMTP if configured.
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
  }): Promise<{ sent: boolean; provider: 'resend' | 'smtp' | 'none'; messageId?: string; errorMessage?: string }> {
    const resendApiKey = this.getResendApiKey();
    let lastErrorMessage: string | undefined;

    if (resendApiKey) {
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
        lastErrorMessage = `Resend HTTP ${response.status}: ${JSON.stringify(errData)}`;
        console.warn(`[EmailService] Resend API error (${response.status}):`, errData);
      } catch (err: any) {
        lastErrorMessage = err?.message || 'Resend request error';
        console.error('[EmailService] Error dispatching email via Resend HTTPS API:', err);
      }
    }

    // Fallback to Nodemailer SMTP
    const transporter = this.getTransporter();
    if (!transporter) {
      const status = lastErrorMessage ? 'failed' : 'skipped';
      const provider = lastErrorMessage ? 'resend' : 'none';
      const errorMessage = lastErrorMessage || 'No email transport configured (RESEND_API_KEY or SMTP_USER/SMTP_PASS missing)';
      await ResilientStore.recordEmailDeliveryLog({
        templateType,
        recipientEmail: to,
        provider,
        status,
        errorMessage,
      });
      return { sent: false, provider, errorMessage };
    }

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
      const errorMessage = err?.message || 'SMTP send error';
      console.error('[EmailService] Failed to send email via SMTP:', err);
      await ResilientStore.recordEmailDeliveryLog({
        templateType,
        recipientEmail: to,
        provider: 'smtp',
        status: 'failed',
        errorMessage,
      });
      return { sent: false, provider: 'smtp', errorMessage };
    }
  }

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
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 26px 0 22px 0;">
                <tr>
                  <td align="center">
                    <table cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td align="center" style="border-radius: 8px; background-color: #1B2A3D;">
                          <a href="${this.escapeHtml(cta.href)}" target="_blank" style="display: inline-block; padding: 13px 28px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 14px; font-weight: 600; color: #FFFFFF; text-decoration: none; border-radius: 8px; line-height: 1.2;">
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
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #FAF8F3; color: #1B2A3D; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased;">
  <div style="display: none; font-size: 1px; color: #FAF8F3; line-height: 1px; max-height: 0px; max-width: 0px; opacity: 0; overflow: hidden;">
    ${safePreheader}
  </div>

  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #FAF8F3; padding: 36px 16px 48px 16px;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 580px; background-color: #FFFFFF; border: 1px solid #E4DFD3; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(27, 42, 61, 0.05);">
          <!-- Top Editorial Accent Bar -->
          <tr>
            <td height="4" style="background: linear-gradient(90deg, #1B2A3D 0%, #B45309 100%); background-color: #1B2A3D; line-height: 4px; font-size: 1px;">&nbsp;</td>
          </tr>

          <!-- Header -->
          <tr>
            <td style="padding: 28px 32px 22px 32px; background-color: #FFFFFF; border-bottom: 1px solid #E4DFD3;">
              <table width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td>
                    <table cellpadding="0" cellspacing="0" border="0" style="margin-bottom: 16px;">
                      <tr>
                        <td valign="middle" style="padding-right: 10px;">
                          <img src="${this.escapeHtml(iconUrl)}" width="28" height="28" alt="OpenScript" style="display: block; width: 28px; height: 28px; border-radius: 6px; border: 1px solid #E4DFD3;" />
                        </td>
                        <td valign="middle">
                          <span style="font-size: 14px; font-weight: 700; color: #1B2A3D; letter-spacing: -0.2px;">OpenScript</span>
                        </td>
                        <td valign="middle" style="padding-left: 10px;">
                          <span style="display: inline-block; background-color: #F3F0E8; border: 1px solid #E4DFD3; border-radius: 6px; padding: 3px 8px; font-family: 'JetBrains Mono', 'Courier New', monospace; font-size: 10px; font-weight: 600; color: #B45309; letter-spacing: 0.6px; text-transform: uppercase;">
                            ${safeEyebrow}
                          </span>
                        </td>
                      </tr>
                    </table>
                    <h1 style="margin: 0; color: #1B2A3D; font-size: 22px; font-weight: 700; letter-spacing: -0.3px; line-height: 1.3;">
                      ${safeHeading}
                    </h1>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding: 28px 32px 28px 32px; background-color: #FFFFFF; color: #1B2A3D; font-size: 14px; line-height: 1.65;">
              ${bodyHtml}
              ${ctaBlock}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding: 20px 32px; background-color: #F3F0E8; border-top: 1px solid #E4DFD3; text-align: center;">
              <p style="margin: 0 0 4px 0; color: #1B2A3D; font-size: 12px; font-weight: 600;">
                SSN Pictures &bull; OpenScript Studio
              </p>
              <p style="margin: 0; color: #5A6778; font-size: 11px; line-height: 1.5;">
                Collaborative Screenwriting &amp; Pre-Production Platform &bull;
                <a href="https://ssnpictures.in" style="color: #B45309; text-decoration: none; font-weight: 600;">ssnpictures.in</a>
              </p>
              ${
                footerNote
                  ? `<p style="margin: 8px 0 0 0; color: #5A6778; font-family: 'JetBrains Mono', 'Courier New', monospace; font-size: 10px;">${this.escapeHtml(footerNote)}</p>`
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
    const safeUrl = this.escapeHtml(resetUrl);

    const bodyHtml = `
              <p style="margin: 0 0 14px 0; font-size: 15px; font-weight: 600; color: #1B2A3D;">
                Hi ${safeName},
              </p>
              <p style="margin: 0 0 18px 0; color: #5A6778;">
                We received a request to reset the password for your OpenScript account associated with
                <span style="font-family: 'JetBrains Mono', 'Courier New', monospace; font-size: 12px; color: #1B2A3D; background-color: #F3F0E8; border: 1px solid #E4DFD3; padding: 2px 6px; border-radius: 4px;">${safeEmail}</span>.
              </p>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #FEF3C7; border: 1px solid #F59E0B; border-radius: 8px; margin-bottom: 18px;">
                <tr>
                  <td style="padding: 12px 16px; font-size: 13px; color: #92400E; line-height: 1.55;">
                    <strong>60-Minute Expiration:</strong> This single-use recovery link expires in 1 hour. If you did not request a reset, you can safely ignore this message.
                  </td>
                </tr>
              </table>
              <p style="margin: 0 0 6px 0; color: #5A6778; font-size: 12px;">
                Having trouble with the button below? Paste this link into your browser:
              </p>
              <div style="background-color: #FAF8F3; border: 1px solid #E4DFD3; border-radius: 8px; padding: 10px 12px; word-break: break-all; font-family: 'JetBrains Mono', 'Courier New', monospace; font-size: 11px; color: #B45309;">
                <a href="${safeUrl}" style="color: #B45309; text-decoration: none;">${safeUrl}</a>
              </div>`;

    const html = this.renderBrandedEmailLayout({
      title: 'Reset Your OpenScript Password',
      preheader: 'Reset your OpenScript password. This single-use link is valid for 60 minutes.',
      eyebrow: 'Security Recovery',
      heading: 'Reset Your Password',
      appUrl,
      bodyHtml,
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
    const safeUrl = this.escapeHtml(setupUrl);

    const bodyHtml = `
              <p style="margin: 0 0 14px 0; font-size: 15px; font-weight: 600; color: #1B2A3D;">
                Hi ${safeName},
              </p>
              <p style="margin: 0 0 18px 0; color: #5A6778;">
                Your internal OpenScript administrator account
                (<span style="font-family: 'JetBrains Mono', 'Courier New', monospace; font-size: 12px; color: #1B2A3D; background-color: #F3F0E8; border: 1px solid #E4DFD3; padding: 2px 6px; border-radius: 4px;">${safeEmail}</span>)
                has been provisioned in the database.
              </p>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #F3F0E8; border: 1px solid #E4DFD3; border-radius: 8px; margin-bottom: 18px;">
                <tr>
                  <td style="padding: 14px 16px; font-size: 13px; color: #1B2A3D; line-height: 1.55;">
                    <strong style="color: #B45309;">Mandatory First Step:</strong> Before signing in at <span style="font-family: 'JetBrains Mono', 'Courier New', monospace;">/admin/login</span>, set your permanent password using the button below (valid for 24 hours).
                  </td>
                </tr>
              </table>
              <p style="margin: 0 0 6px 0; color: #5A6778; font-size: 12px;">
                Direct onboarding link:
              </p>
              <div style="background-color: #FAF8F3; border: 1px solid #E4DFD3; border-radius: 8px; padding: 10px 12px; word-break: break-all; font-family: 'JetBrains Mono', 'Courier New', monospace; font-size: 11px; color: #B45309;">
                <a href="${safeUrl}" style="color: #B45309; text-decoration: none;">${safeUrl}</a>
              </div>`;

    const html = this.renderBrandedEmailLayout({
      title: 'OpenScript Internal Admin Setup',
      preheader: 'Complete your mandatory administrator password setup before signing in to /admin.',
      eyebrow: 'Internal Admin Setup',
      heading: 'Complete Your Admin Setup',
      appUrl,
      bodyHtml,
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
    const safeUrl = this.escapeHtml(targetUrl);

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
              <p style="margin: 0 0 18px 0; color: #5A6778;">
                <strong style="color: #1B2A3D;">${safeInviter}</strong> invited you to collaborate on the following screenplay workspace:
              </p>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #FAF8F3; border: 1px solid #E4DFD3; border-radius: 10px; margin-bottom: 20px;">
                <tr>
                  <td align="center" style="padding: 20px 16px;">
                    <div style="font-family: 'Courier New', Courier, monospace; font-size: 18px; font-weight: 700; color: #1B2A3D; letter-spacing: 0.6px; text-transform: uppercase; margin-bottom: 10px;">
                      &ldquo;${safeProject}&rdquo;
                    </div>
                    <span style="display: inline-block; background-color: ${roleBg}; border: 1px solid ${roleBorder}; color: ${roleColor}; font-family: 'JetBrains Mono', 'Courier New', monospace; font-size: 11px; font-weight: 700; letter-spacing: 0.6px; text-transform: uppercase; padding: 4px 12px; border-radius: 9999px;">
                      Assigned Role: ${safeRole}
                    </span>
                  </td>
                </tr>
              </table>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom: 16px; font-size: 13px; color: #5A6778; line-height: 1.8;">
                <tr><td width="18" valign="top" style="color: #B45309; font-weight: 700;">&bull;</td><td>Realtime simultaneous writing with automatic sync</td></tr>
                <tr><td width="18" valign="top" style="color: #B45309; font-weight: 700;">&bull;</td><td>Scene Navigator, Beat Board, and character dialogue isolation</td></tr>
                <tr><td width="18" valign="top" style="color: #B45309; font-weight: 700;">&bull;</td><td>Anchored screenplay notes, feedback threads, and revisions</td></tr>
              </table>
              <p style="margin: 0 0 6px 0; color: #5A6778; font-size: 12px;">Direct access URL:</p>
              <div style="background-color: #FAF8F3; border: 1px solid #E4DFD3; border-radius: 8px; padding: 10px 12px; word-break: break-all; font-family: 'JetBrains Mono', 'Courier New', monospace; font-size: 11px; color: #B45309;">
                <a href="${safeUrl}" style="color: #B45309; text-decoration: none;">${safeUrl}</a>
              </div>`;

    const html = this.renderBrandedEmailLayout({
      title: 'Screenplay Collaboration Invitation',
      preheader: `${inviterName} invited you to collaborate on "${projectName}" on OpenScript Studio.`,
      eyebrow: 'Collaboration',
      heading: "You're Invited to Collaborate",
      appUrl,
      bodyHtml,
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
              <p style="margin: 0 0 18px 0; color: #5A6778;">
                Your screenplay collaboration invite was dispatched cleanly. Here is a summary for your records:
              </p>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #FAF8F3; border: 1px solid #E4DFD3; border-radius: 10px; margin-bottom: 18px;">
                <tr>
                  <td style="padding: 16px 20px;">
                    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size: 13px; line-height: 2;">
                      <tr>
                        <td width="130" style="color: #5A6778; font-weight: 600;">Screenplay:</td>
                        <td style="color: #1B2A3D; font-weight: 700;">&ldquo;${this.escapeHtml(projectName)}&rdquo;</td>
                      </tr>
                      <tr>
                        <td style="color: #5A6778; font-weight: 600;">Invited Person:</td>
                        <td style="color: #1B2A3D; font-family: 'JetBrains Mono', 'Courier New', monospace; font-size: 12px;">${this.escapeHtml(invitedEmail)}</td>
                      </tr>
                      <tr>
                        <td style="color: #5A6778; font-weight: 600;">Assigned Role:</td>
                        <td>
                          <span style="display: inline-block; background-color: #FEF3C7; border: 1px solid #FDE68A; color: #B45309; font-family: 'JetBrains Mono', 'Courier New', monospace; font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 6px;">
                            ${this.escapeHtml(cleanRole)}
                          </span>
                        </td>
                      </tr>
                      <tr>
                        <td style="color: #5A6778; font-weight: 600;">Status:</td>
                        <td style="color: #15803D; font-weight: 600;">Delivered &bull; Pending Acceptance</td>
                      </tr>
                    </table>
                  </td>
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
              <p style="margin: 0 0 18px 0; color: #5A6778;">
                This diagnostic message confirms your OpenScript outbound email transport is configured and delivering messages cleanly.
              </p>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #FAF8F3; border: 1px solid #E4DFD3; border-radius: 10px;">
                <tr>
                  <td style="padding: 16px 20px;">
                    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size: 13px; line-height: 2;">
                      <tr>
                        <td width="120" style="color: #5A6778; font-weight: 600;">Initiated By:</td>
                        <td style="color: #1B2A3D; font-family: 'JetBrains Mono', 'Courier New', monospace; font-size: 12px;">${this.escapeHtml(initiatedByEmail)}</td>
                      </tr>
                      <tr>
                        <td style="color: #5A6778; font-weight: 600;">Recipient:</td>
                        <td style="color: #1B2A3D; font-family: 'JetBrains Mono', 'Courier New', monospace; font-size: 12px;">${this.escapeHtml(toEmail)}</td>
                      </tr>
                      <tr>
                        <td style="color: #5A6778; font-weight: 600;">Timestamp:</td>
                        <td style="color: #1B2A3D; font-family: 'JetBrains Mono', 'Courier New', monospace; font-size: 12px;">${this.escapeHtml(sentAt)}</td>
                      </tr>
                    </table>
                  </td>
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
              <p style="margin: 0 0 14px 0; font-size: 15px; font-weight: 600; color: #1B2A3D;">
                ${this.escapeHtml(cleanGreeting)}
              </p>
              <div style="background-color: #FAF8F3; border: 1px solid #E4DFD3; border-radius: 10px; padding: 18px 20px; color: #1B2A3D; font-size: 14px; line-height: 1.7;">
                ${this.formatMultilineHtml(message)}
              </div>`;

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
