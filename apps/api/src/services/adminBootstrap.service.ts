import { PlatformRole } from '@openscript/screenplay-schema';
import { AuthService } from './auth.service';
import { EmailService } from './email.service';
import { ResilientStore, getBootstrapAdminEmails } from './store.service';

const DEFAULT_SAMPLE_ADMIN_PASSWORD =
  process.env.ADMIN_SAMPLE_PASSWORD || 'OpenScriptSample#2026';

function deriveDisplayNameFromEmail(email: string): string {
  const localPart = email.split('@')[0] || 'Admin';
  return localPart
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ') || 'Platform Admin';
}

/**
 * Seeds fixed internal super_admin accounts directly into DB/store on startup.
 * Newly created accounts are embedded with a sample initial password hash and
 * `mustChangePassword = true`, and receive an email setup link to set their
 * permanent password before logging in.
 */
export async function seedInternalAdminAccounts(): Promise<void> {
  const emails = Array.from(getBootstrapAdminEmails());
  if (emails.length === 0) return;

  for (const email of emails) {
    const sampleHash = await AuthService.hashPassword(DEFAULT_SAMPLE_ADMIN_PASSWORD);
    const displayName = deriveDisplayNameFromEmail(email);

    const { user, created } = await ResilientStore.provisionInternalAdminAccount({
      email,
      displayName,
      passwordHash: sampleHash,
      platformRole: 'super_admin',
      mustChangePassword: true,
    });

    const needsSetupEmail =
      created || (user.mustChangePassword && !(await ResilientStore.hasActivePasswordReset(user.id)));

    if (needsSetupEmail) {
      const setupToken = AuthService.generateSessionToken();
      const tokenHash = AuthService.hashToken(setupToken);
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
      await ResilientStore.createPasswordReset(user.id, tokenHash, expiresAt);
      await EmailService.sendAdminAccountSetupEmail(user.email, setupToken, user.displayName);
    }
  }
}

/**
 * Provisions a new internal staff account (super_admin initiated), embeds a sample
 * password with `mustChangePassword = true`, and emails a mandatory set-password link.
 */
export async function provisionInternalStaffAccount(params: {
  email: string;
  displayName?: string;
  platformRole: Exclude<PlatformRole, 'user'>;
  samplePassword?: string;
  actorUserId: string;
  actorEmail: string;
  ipAddress?: string | null;
}) {
  const cleanEmail = params.email.toLowerCase().trim();
  const samplePassword = params.samplePassword || DEFAULT_SAMPLE_ADMIN_PASSWORD;
  const sampleHash = await AuthService.hashPassword(samplePassword);
  const displayName = params.displayName?.trim() || deriveDisplayNameFromEmail(cleanEmail);

  const existing = await ResilientStore.findUserByEmail(cleanEmail);
  if (existing) {
    return { alreadyExists: true as const, user: existing };
  }

  const { user } = await ResilientStore.provisionInternalAdminAccount({
    email: cleanEmail,
    displayName,
    passwordHash: sampleHash,
    platformRole: params.platformRole,
    mustChangePassword: true,
  });

  const setupToken = AuthService.generateSessionToken();
  const tokenHash = AuthService.hashToken(setupToken);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await ResilientStore.createPasswordReset(user.id, tokenHash, expiresAt);
  const emailResult = await EmailService.sendAdminAccountSetupEmail(
    user.email,
    setupToken,
    user.displayName
  );

  await ResilientStore.recordAdminAuditLog({
    actorUserId: params.actorUserId,
    actorEmail: params.actorEmail,
    action: 'admin.user.provision_internal',
    targetType: 'user',
    targetId: user.id,
    reason: `Provisioned internal ${params.platformRole} account (mandatory email password setup)`,
    metadataJson: {
      targetEmail: user.email,
      platformRole: params.platformRole,
      emailSent: emailResult.sent,
      provider: emailResult.provider,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return {
    alreadyExists: false as const,
    user,
    emailSent: emailResult.sent,
    provider: emailResult.provider,
  };
}
