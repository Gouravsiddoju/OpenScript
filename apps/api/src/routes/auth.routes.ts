import { FastifyPluginAsync, FastifyReply } from 'fastify';
import { z } from 'zod';
import { CURRENT_TERMS_VERSION, isPlatformAdminRole, SystemSettingsMap } from '@openscript/screenplay-schema';
import { AuthService } from '../services/auth.service';
import { ResilientStore, InMemUser } from '../services/store.service';
import { EmailService } from '../services/email.service';
import { RateLimiterService } from '../services/rate-limit.service';
import {
  findConfiguredTarget,
  forwardAdminHttpRequest,
  getConfiguredTargets,
  getCurrentEnvName,
} from '../services/adminTargets.service';

function serializeAuthUser(user: InMemUser, extras?: Record<string, any>) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role || 'owner',
    platformRole: user.platformRole || 'user',
    status: user.status || 'active',
    planTier: user.planTier || 'free',
    bonusAiCredits: user.bonusAiCredits ?? 0,
    acceptedTermsVersion: user.acceptedTermsVersion ?? null,
    acceptedTermsAt: user.acceptedTermsAt ? new Date(user.acceptedTermsAt).toISOString() : null,
    ...extras,
  };
}

function isEarlyAccessAllowed(email: string, user: InMemUser | undefined | null, settings: SystemSettingsMap): boolean {
  if (!settings.coming_soon_mode) return true;
  if (user && isPlatformAdminRole(user.platformRole)) return true;
  const cleanEmail = email.toLowerCase().trim();
  return Array.isArray(settings.early_access_emails) &&
    settings.early_access_emails.some((entry) => entry.toLowerCase().trim() === cleanEmail);
}

function isEarlyAccessApproved(email: string, settings: SystemSettingsMap): boolean {
  return Array.isArray(settings.early_access_emails) &&
    settings.early_access_emails.some((entry) => entry.trim().toLowerCase() === email.trim().toLowerCase());
}

function rejectIfEarlyAccessBlocked(
  email: string,
  user: InMemUser | undefined | null,
  settings: SystemSettingsMap,
  reply: FastifyReply
): boolean {
  if (isEarlyAccessAllowed(email, user, settings)) return false;
  reply.status(403).send({
    error: 'OpenScript is coming soon — early access is currently invite-only.',
    code: 'COMING_SOON_EARLY_ACCESS',
  });
  return true;
}

function rejectIfSuspended(user: InMemUser, reply: FastifyReply): boolean {
  if (user.status === 'suspended') {
    reply.status(403).send({
      error: 'Account suspended. Contact OpenScript support.',
      code: 'ACCOUNT_SUSPENDED',
    });
    return true;
  }
  return false;
}

export const StrongPasswordSchema = z.string()
  .min(8, 'Password must be at least 8 characters long')
  .regex(/[A-Za-z]/, 'Password must contain at least one letter')
  .regex(/\d/, 'Password must contain at least one number');

const RegisterSchema = z.object({
  email: z.string().email(),
  password: StrongPasswordSchema,
  displayName: z.string().min(2),
  acceptedTerms: z.boolean().optional(),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1, 'Password is required'),
});

const AdminLoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1, 'Password is required'),
  targetEnv: z.string().trim().max(32).optional(),
});

async function issueUserSession(user: InMemUser) {
  const rawToken = AuthService.generateSessionToken();
  const tokenHash = AuthService.hashToken(rawToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await ResilientStore.createSession(user.id, tokenHash, expiresAt);
  await ResilientStore.updateUserLastLogin(user.id);
  return { rawToken, expiresAt };
}

const UpdateProfileSchema = z.object({
  displayName: z.string().min(2).optional(),
});

export const authRoutes: FastifyPluginAsync = async (server) => {
  // Forgot Password
  server.post('/api/v1/auth/forgot-password', {
    schema: {
      tags: ['Authentication'],
      description: 'Send a secure password reset link to user email',
    },
  }, async (request, reply) => {
    const schema = z.object({
      email: z.string().email(),
      targetEnv: z.string().trim().max(32).optional(),
    });
    const parseResult = schema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({ error: 'Valid email address required' });
    }

    const { email, targetEnv } = parseResult.data;

    // Optional forwarding when resetting a Dev Admin account from the unified portal
    if (targetEnv) {
      const target = findConfiguredTarget(targetEnv);
      if (!target) {
        return reply.status(400).send({ error: 'Unknown target environment' });
      }
      if (target.url !== 'self') {
        if (target.kind === 'production' && getCurrentEnvName() !== 'production') {
          return reply.status(403).send({ error: 'Cross-environment reset to Production is disabled' });
        }
        try {
          const upstream = await forwardAdminHttpRequest({
            target,
            method: 'POST',
            pathWithQuery: '/api/v1/auth/forgot-password',
            body: { email },
          });
          reply.header('content-type', upstream.contentType);
          return reply.status(upstream.status).send(upstream.bodyBuffer);
        } catch (err: any) {
          return reply.status(502).send({ error: err?.message || 'Unable to reach target authentication server' });
        }
      }
    }
    const clientIp = request.ip || '127.0.0.1';
    const rateLimitKey = `forgot:${clientIp}:${email.toLowerCase()}`;
    const limitStatus = RateLimiterService.check(rateLimitKey, 3, 15 * 60 * 1000, 15 * 60 * 1000);
    if (!limitStatus.isAllowed) {
      return reply.status(429).send({
        error: `Too many password reset requests. Please wait ${Math.ceil(limitStatus.retryAfterSeconds / 60)} minutes before trying again.`,
        retryAfterSeconds: limitStatus.retryAfterSeconds,
      });
    }
    RateLimiterService.recordFailure(rateLimitKey, 3, 15 * 60 * 1000, 15 * 60 * 1000);

    const user = await ResilientStore.findUserByEmail(email);

    if (user) {
      const rawResetToken = AuthService.generateSessionToken();
      const tokenHash = AuthService.hashToken(rawResetToken);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

      await ResilientStore.createPasswordReset(user.id, tokenHash, expiresAt);
      if (user.mustChangePassword) {
        await EmailService.sendAdminAccountSetupEmail(user.email, rawResetToken, user.displayName);
      } else {
        await EmailService.sendPasswordResetEmail(user.email, rawResetToken, user.displayName);
      }
    }

    return {
      success: true,
      message: 'If an account exists with this email, a password reset link has been sent.',
    };
  });

  // Safe metadata lookup for setup/reset token onboarding UI (never returns hash or credentials)
  server.get('/api/v1/auth/setup-token-info', {
    schema: {
      tags: ['Authentication'],
      description: 'Inspect target internal account metadata for an active setup/reset token',
    },
  }, async (request, reply) => {
    const rawToken = typeof (request.query as any)?.token === 'string'
      ? (request.query as any).token.trim()
      : '';
    if (!rawToken || rawToken.length < 10) {
      return reply.status(400).send({ valid: false, error: 'Missing token' });
    }

    const tokenHash = AuthService.hashToken(rawToken);
    const resetRecord = await ResilientStore.findPasswordReset(tokenHash);
    if (!resetRecord) {
      return reply.status(404).send({ valid: false, error: 'Token expired or invalid' });
    }

    const user = await ResilientStore.findUserById(resetRecord.userId);
    if (!user) {
      return reply.status(404).send({ valid: false, error: 'User not found' });
    }

    return {
      valid: true,
      email: user.email,
      displayName: user.displayName,
      platformRole: user.platformRole,
      mustChangePassword: Boolean(user.mustChangePassword),
    };
  });

  // Reset Password with Token
  server.post('/api/v1/auth/reset-password', {
    schema: {
      tags: ['Authentication'],
      description: 'Reset password using secure token from email',
    },
  }, async (request, reply) => {
    const schema = z.object({
      token: z.string().min(10, 'Valid reset token required'),
      newPassword: StrongPasswordSchema,
    });
    const parseResult = schema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parseResult.error.flatten() });
    }

    const { token, newPassword } = parseResult.data;
    const tokenHash = AuthService.hashToken(token);

    const resetRecord = await ResilientStore.findPasswordReset(tokenHash);
    if (!resetRecord) {
      return reply.status(400).send({ error: 'Invalid or expired password reset link. Please request a new one.' });
    }

    const user = await ResilientStore.findUserById(resetRecord.userId);
    if (!user) {
      return reply.status(404).send({ error: 'Account not found' });
    }
    if (rejectIfSuspended(user, reply)) return;

    const requireLoginAfterSet = Boolean(user.mustChangePassword || user.platformRole !== 'user');
    const newHash = await AuthService.hashPassword(newPassword);
    await ResilientStore.updateUserPassword(user.id, newHash);
    await ResilientStore.consumePasswordReset(tokenHash);

    if (requireLoginAfterSet) {
      return {
        success: true,
        requireLogin: true,
        message: 'Admin password set successfully! Please sign in with your new password.',
        user: {
          email: user.email,
          platformRole: user.platformRole,
        },
      };
    }

    const rawToken = AuthService.generateSessionToken();
    const sessionHash = AuthService.hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await ResilientStore.createSession(user.id, sessionHash, expiresAt);
    await ResilientStore.updateUserLastLogin(user.id);

    return {
      success: true,
      message: 'Password successfully updated! You are now logged in.',
      user: serializeAuthUser(user),
      token: rawToken,
      expiresAt,
    };
  });

  // Register
  server.post('/api/v1/auth/register', {
    schema: {
      tags: ['Authentication'],
      description: 'Register a new user account',
    },
  }, async (request, reply) => {
    const parseResult = RegisterSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parseResult.error.flatten() });
    }

    const { email, password, displayName, acceptedTerms } = parseResult.data;
    if (acceptedTerms !== true) {
      return reply.status(400).send({
        error: 'You must agree to the Terms of Service and Privacy Policy to create an account.',
        code: 'TERMS_NOT_ACCEPTED',
      });
    }

    if (await ResilientStore.isInternalReservedEmail(email)) {
      return reply.status(403).send({
        error: 'Internal administrator accounts cannot be created via public signup. Use the password setup link sent to your email or sign in.',
        code: 'INTERNAL_ACCOUNT_RESTRICTED',
      });
    }

    const existingUser = await ResilientStore.findUserByEmail(email);
    if (existingUser) {
      // Check if this is an invited collaborator completing their account registration
      const isInvitedPlaceholder = !existingUser.passwordHash || existingUser.passwordHash === 'placeholder' || existingUser.passwordHash.length < 10;

      if (isInvitedPlaceholder) {
        if (rejectIfSuspended(existingUser, reply)) return;
        const passwordHash = await AuthService.hashPassword(password);
        const activatedUser = await ResilientStore.activateInvitedUser(existingUser.id, passwordHash, displayName);
        const finalActivatedUser = acceptedTerms
          ? (await ResilientStore.acceptTerms(existingUser.id, CURRENT_TERMS_VERSION)) || activatedUser
          : activatedUser;

        const rawToken = AuthService.generateSessionToken();
        const tokenHash = AuthService.hashToken(rawToken);
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

        await ResilientStore.createSession(existingUser.id, tokenHash, expiresAt);
        await ResilientStore.updateUserLastLogin(existingUser.id);

        return reply.status(200).send({
          user: serializeAuthUser(finalActivatedUser || existingUser, {
            displayName: finalActivatedUser?.displayName || displayName.trim() || existingUser.displayName,
            role: finalActivatedUser?.role || 'co-writer',
          }),
          token: rawToken,
          expiresAt,
          message: 'Account successfully activated! Welcome to OpenScript Studio.',
        });
      }

      return reply.status(409).send({ error: 'User with this email already exists' });
    }

    const runtimeSettings = await ResilientStore.getAllSystemSettings();
    if (rejectIfEarlyAccessBlocked(email, existingUser, runtimeSettings, reply)) return;
    if (!runtimeSettings.allow_public_signups && !runtimeSettings.coming_soon_mode) {
      return reply.status(403).send({
        error: 'Public registrations are currently invite-only.',
        code: 'SIGNUPS_DISABLED',
      });
    }

    const passwordHash = await AuthService.hashPassword(password);
    const createdUser = await ResilientStore.createUser(email, passwordHash, displayName);
    const newUser = acceptedTerms
      ? (await ResilientStore.acceptTerms(createdUser.id, CURRENT_TERMS_VERSION)) || createdUser
      : createdUser;

    // Create session
    const rawToken = AuthService.generateSessionToken();
    const tokenHash = AuthService.hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

    await ResilientStore.createSession(newUser.id, tokenHash, expiresAt);
    await ResilientStore.updateUserLastLogin(newUser.id);

    return reply.status(201).send({
      user: serializeAuthUser(newUser),
      token: rawToken,
      expiresAt,
    });
  });

  // Login
  server.post('/api/v1/auth/login', {
    schema: {
      tags: ['Authentication'],
      description: 'Sign in with email and password',
    },
  }, async (request, reply) => {
    const parseResult = LoginSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({ error: 'Invalid login request' });
    }

    const { email, password } = parseResult.data;
    const clientIp = request.ip || '127.0.0.1';
    const rateLimitKey = `login:${clientIp}:${email.toLowerCase()}`;
    const limitStatus = RateLimiterService.check(rateLimitKey, 5, 15 * 60 * 1000, 15 * 60 * 1000);
    if (!limitStatus.isAllowed) {
      return reply.status(429).send({
        error: `Too many failed login attempts. Please wait ${Math.ceil(limitStatus.retryAfterSeconds / 60)} minutes before trying again.`,
        retryAfterSeconds: limitStatus.retryAfterSeconds,
      });
    }

    const user = await ResilientStore.findUserByEmail(email);

    if (!user) {
      RateLimiterService.recordFailure(rateLimitKey, 5, 15 * 60 * 1000, 15 * 60 * 1000);
      return reply.status(401).send({ error: 'Invalid email or password' });
    }

    // Check if user was invited and has a placeholder password
    const isInvitedPlaceholder = !user.passwordHash || user.passwordHash === 'placeholder' || user.passwordHash.length < 10;
    if (isInvitedPlaceholder) {
      const runtimeSettings = await ResilientStore.getAllSystemSettings();
      if (rejectIfEarlyAccessBlocked(user.email, user, runtimeSettings, reply) || rejectIfSuspended(user, reply)) return;
      const pwCheck = StrongPasswordSchema.safeParse(password);
      if (pwCheck.success) {
        // Seamlessly activate and set their password!
        const passwordHash = await AuthService.hashPassword(password);
        const activatedUser = await ResilientStore.activateInvitedUser(user.id, passwordHash);

        const rawToken = AuthService.generateSessionToken();
        const tokenHash = AuthService.hashToken(rawToken);
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

        await ResilientStore.createSession(user.id, tokenHash, expiresAt);

        return {
          user: {
            id: user.id,
            email: user.email,
            displayName: activatedUser?.displayName || user.displayName,
            role: activatedUser?.role || 'co-writer',
            earlyAccessWelcome: isEarlyAccessApproved(user.email, runtimeSettings),
          },
          token: rawToken,
          expiresAt,
          message: 'Welcome! Your invited account has been activated and your password set.',
        };
      }

      return reply.status(400).send({
        error: 'You have been invited to collaborate! Please set a strong password (8+ chars, with letters and numbers).',
        isInvited: true,
      });
    }

    // Verify password securely
    const isValid = await AuthService.verifyPassword(password, user.passwordHash);
    const runtimeSettings = isValid ? await ResilientStore.getAllSystemSettings() : null;
    if (runtimeSettings && rejectIfEarlyAccessBlocked(user.email, user, runtimeSettings, reply)) return;

    if (!isValid) {
      RateLimiterService.recordFailure(rateLimitKey, 5, 15 * 60 * 1000, 15 * 60 * 1000);
      return reply.status(401).send({ error: 'Invalid email or password' });
    }

    RateLimiterService.reset(rateLimitKey);

    if (rejectIfSuspended(user, reply)) return;

    if (user.mustChangePassword) {
      return reply.status(403).send({
        error: 'Mandatory step: Please set your permanent password using the setup link sent to your email before logging in.',
        code: 'PASSWORD_SETUP_REQUIRED',
      });
    }

    const { rawToken, expiresAt } = await issueUserSession(user);

    return {
      user: serializeAuthUser(user, { earlyAccessWelcome: Boolean(runtimeSettings && isEarlyAccessApproved(user.email, runtimeSettings)) }),
      token: rawToken,
      expiresAt,
    };
  });

  // Scoped Admin Console Login (Single Portal -> Production or Dev Sandbox)
  server.post('/api/v1/auth/admin-login', {
    schema: {
      tags: ['Authentication'],
      description: 'Authenticate platform admin against current or allowed scoped environment',
    },
  }, async (request, reply) => {
    const parseResult = AdminLoginSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({ error: 'Valid email and password are required' });
    }

    const { email, password, targetEnv } = parseResult.data;
    const currentEnv = getCurrentEnvName();
    const target = findConfiguredTarget(targetEnv);
    if (!target) {
      return reply.status(400).send({ error: 'Unknown target environment' });
    }

    // Strict one-way isolation: non-production servers may never proxy login requests into Production
    if (target.url !== 'self') {
      if (target.kind === 'production' && currentEnv !== 'production') {
        return reply.status(403).send({
          error: 'Forbidden: Cross-environment authentication to Production is disabled from this host.',
        });
      }
      try {
        const upstream = await forwardAdminHttpRequest({
          target,
          method: 'POST',
          pathWithQuery: '/api/v1/auth/admin-login',
          body: { email, password, targetEnv: target.id },
        });
        reply.header('content-type', upstream.contentType);
        return reply.status(upstream.status).send(upstream.bodyBuffer);
      } catch (err: any) {
        return reply.status(502).send({
          error: `Unable to reach ${target.label} API: ${err?.message || 'upstream error'}`,
        });
      }
    }

    const clientIp = request.ip || '127.0.0.1';
    const rateLimitKey = `admin-login:${clientIp}:${email.toLowerCase()}`;
    const limitStatus = RateLimiterService.check(rateLimitKey, 5, 15 * 60 * 1000, 15 * 60 * 1000);
    if (!limitStatus.isAllowed) {
      return reply.status(429).send({
        error: `Too many failed login attempts. Please wait ${Math.ceil(limitStatus.retryAfterSeconds / 60)} minutes before trying again.`,
        retryAfterSeconds: limitStatus.retryAfterSeconds,
      });
    }

    const user = await ResilientStore.findUserByEmail(email);
    if (!user || !user.passwordHash || user.passwordHash === 'placeholder') {
      RateLimiterService.recordFailure(rateLimitKey, 5, 15 * 60 * 1000, 15 * 60 * 1000);
      return reply.status(401).send({ error: 'Invalid email or password' });
    }

    const isValid = await AuthService.verifyPassword(password, user.passwordHash);
    if (!isValid) {
      RateLimiterService.recordFailure(rateLimitKey, 5, 15 * 60 * 1000, 15 * 60 * 1000);
      return reply.status(401).send({ error: 'Invalid email or password' });
    }

    RateLimiterService.reset(rateLimitKey);

    if (rejectIfSuspended(user, reply)) return;

    if (user.mustChangePassword) {
      return reply.status(403).send({
        error: 'Mandatory step: Please set your permanent password using the setup link sent to your email before logging in.',
        code: 'PASSWORD_SETUP_REQUIRED',
      });
    }

    if (!isPlatformAdminRole(user.platformRole)) {
      return reply.status(403).send({
        error: 'Forbidden: Platform administrator privileges required.',
        code: 'ADMIN_ROLE_REQUIRED',
      });
    }

    const { rawToken, expiresAt } = await issueUserSession(user);
    const isProdHost = target.kind === 'production' || currentEnv === 'production';
    const allowedTargets = isProdHost
      ? getConfiguredTargets().map((t) => t.id)
      : [currentEnv];

    return {
      user: serializeAuthUser(user),
      token: rawToken,
      expiresAt,
      sessionScope: isProdHost ? 'all' : 'scoped',
      allowedTargets,
      primaryTarget: currentEnv,
    };
  });

  // Public auth configuration (e.g. Google Client ID for GIS SDK)
  server.get('/api/v1/auth/config', {
    schema: {
      tags: ['Authentication'],
      description: 'Get public authentication provider configuration',
    },
  }, async () => {
    const googleClientId = process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '';
    return {
      googleClientId,
      hasGoogleAuth: Boolean(googleClientId),
    };
  });

  // Google OAuth 2.0 Single Sign-On (SSO)
  server.post('/api/v1/auth/google', {
    schema: {
      tags: ['Authentication'],
      description: 'Sign in or register with Google OAuth 2.0 credential',
    },
  }, async (request, reply) => {
    const runtimeSettings = await ResilientStore.getAllSystemSettings();
    if (!runtimeSettings.enable_google_oauth) {
      return reply.status(403).send({
        error: 'Google OAuth sign-in is temporarily disabled by platform administrators.',
        code: 'GOOGLE_OAUTH_DISABLED',
      });
    }

    const GoogleAuthSchema = z.object({
      credential: z.string().min(1).optional(),
      idToken: z.string().min(1).optional(),
      accessToken: z.string().min(1).optional(),
      token: z.string().min(1).optional(),
      email: z.string().email().optional(),
      displayName: z.string().optional(),
    }).refine((data) => data.credential || data.idToken || data.accessToken || data.token, {
      message: 'Google credential, idToken, or accessToken is required',
    });

    const parseResult = GoogleAuthSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        error: 'Validation failed',
        details: parseResult.error.flatten(),
      });
    }

    const { credential, idToken, accessToken, token, email: fallbackEmail, displayName: fallbackName } = parseResult.data;
    const rawGoogleToken = (credential || idToken || token || accessToken)!.trim();

    let verifiedEmail: string | null = null;
    let verifiedName: string | null = null;
    let verifiedPicture: string | null = null;
    let verifiedSub: string | null = null;

    // 1. Check for mock / testing token
    const isMock = process.env.NODE_ENV === 'test' &&
      (rawGoogleToken.startsWith('mock-google-token') || rawGoogleToken.includes('test'));

    if (isMock) {
      verifiedEmail = fallbackEmail || 'writer.google@studio.local';
      verifiedName = fallbackName || 'Google Screenwriter';
      verifiedSub = 'mock-google-sub-12345';
      verifiedPicture = 'https://lh3.googleusercontent.com/a/mock-pic';
    } else {
      try {
        if (accessToken && !credential && !idToken) {
          // Token is an OAuth2 Access Token: query Google userinfo endpoint
          const googleRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
            headers: { Authorization: `Bearer ${rawGoogleToken}` },
          });
          if (!googleRes.ok) {
            return reply.status(401).send({ error: 'Failed to verify Google access token with Google identity servers' });
          }
          const info = await googleRes.json() as any;
          if (!info.email || !info.sub) {
            return reply.status(401).send({ error: 'Google userinfo did not contain a valid email address' });
          }
          verifiedEmail = info.email;
          verifiedName = info.name || info.given_name || info.email.split('@')[0];
          verifiedPicture = info.picture || null;
          verifiedSub = info.sub;
        } else {
          // Token is a Google ID Token (JWT): query Google tokeninfo endpoint
          const googleRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(rawGoogleToken)}`);
          if (!googleRes.ok) {
            return reply.status(401).send({ error: 'Invalid Google credential token or token expired' });
          }
          const info = await googleRes.json() as any;
          if (!info.email || !info.sub) {
            return reply.status(401).send({ error: 'Google token does not contain a verified email' });
          }
          const expectedClientId = process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID;
          if (expectedClientId && info.aud && info.aud !== expectedClientId) {
            return reply.status(401).send({ error: 'Google token audience mismatch' });
          }
          verifiedEmail = info.email;
          verifiedName = info.name || info.given_name || info.email.split('@')[0];
          verifiedPicture = info.picture || null;
          verifiedSub = info.sub;
        }
      } catch (err: any) {
        return reply.status(502).send({ error: 'Failed to reach Google authentication servers: ' + (err.message || 'Network error') });
      }
    }

    if (!verifiedEmail) {
      return reply.status(400).send({ error: 'Could not resolve verified email from Google' });
    }

    const cleanEmail = verifiedEmail.toLowerCase().trim();
    const cleanName = (verifiedName || cleanEmail.split('@')[0]).trim();

    // 2. User Account Linking / Provisioning
    let user = await ResilientStore.findUserByEmail(cleanEmail);
    let isNewUser = false;

    if (rejectIfEarlyAccessBlocked(cleanEmail, user, runtimeSettings, reply)) return;

    if (!user) {
      if (await ResilientStore.isInternalReservedEmail(cleanEmail)) {
        return reply.status(403).send({
          error: 'Internal administrator accounts cannot be created via public signup. Use the password setup link sent to your email.',
          code: 'INTERNAL_ACCOUNT_RESTRICTED',
        });
      }
      if (!runtimeSettings.allow_public_signups && !runtimeSettings.coming_soon_mode) {
        return reply.status(403).send({
          error: 'Public registrations are currently invite-only.',
          code: 'SIGNUPS_DISABLED',
        });
      }
      // Create new user automatically with Google verified email
      isNewUser = true;
      const randomPassword = crypto.randomUUID() + '-GoogleAuth-' + Date.now();
      const passwordHash = await AuthService.hashPassword(randomPassword);
      user = await ResilientStore.createUser(cleanEmail, passwordHash, cleanName);
    } else {
      // Check if user was an invited placeholder without a full password
      const isInvitedPlaceholder = !user.passwordHash || user.passwordHash === 'placeholder' || user.passwordHash.length < 10;
      if (isInvitedPlaceholder) {
        const randomPassword = crypto.randomUUID() + '-GoogleAuth-' + Date.now();
        const passwordHash = await AuthService.hashPassword(randomPassword);
        const activated = await ResilientStore.activateInvitedUser(user.id, passwordHash, cleanName);
        if (activated) user = activated;
      }
    }

    if (rejectIfSuspended(user, reply)) return;

    if (user.mustChangePassword) {
      return reply.status(403).send({
        error: 'Mandatory step: Complete initial password setup via the link sent to your email before signing in.',
        code: 'PASSWORD_SETUP_REQUIRED',
      });
    }

    // 3. Issue standard OpenScript session bearer token
    const rawToken = AuthService.generateSessionToken();
    const tokenHash = AuthService.hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

    await ResilientStore.createSession(user.id, tokenHash, expiresAt);
    await ResilientStore.updateUserLastLogin(user.id);

    return reply.status(200).send({
      success: true,
      user: serializeAuthUser(user, {
        picture: verifiedPicture,
        earlyAccessWelcome: isEarlyAccessApproved(user.email, runtimeSettings),
      }),
      token: rawToken,
      expiresAt,
      isNewUser,
    });
  });

  // Logout
  server.post('/api/v1/auth/logout', {
    schema: {
      tags: ['Authentication'],
      description: 'Sign out and invalidate session',
    },
  }, async (request) => {
    const authHeader = request.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const rawToken = authHeader.substring(7);
      const tokenHash = AuthService.hashToken(rawToken);
      await ResilientStore.deleteSession(tokenHash);
    }
    return { success: true };
  });

  // Me (current authenticated user)
  server.get('/api/v1/auth/me', {
    schema: {
      tags: ['Authentication'],
      description: 'Retrieve current authenticated profile',
    },
  }, async (request, reply) => {
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return reply.status(401).send({ error: 'Unauthorized' });
    }

    const rawToken = authHeader.substring(7);
    const tokenHash = AuthService.hashToken(rawToken);

    const session = await ResilientStore.findSession(tokenHash);
    if (!session || new Date() > new Date(session.expiresAt)) {
      return reply.status(401).send({ error: 'Session expired or invalid' });
    }

    const user = await ResilientStore.findUserById(session.userId);
    if (!user) {
      return reply.status(404).send({ error: 'User not found' });
    }
    if (rejectIfSuspended(user, reply)) return;

    return {
      user: serializeAuthUser(user),
    };
  });

  // Accept current Terms of Service & Privacy Policy
  server.post('/api/v1/auth/accept-terms', {
    schema: {
      tags: ['Authentication'],
      description: 'Record user acceptance of the current Terms of Service and Privacy Policy',
    },
  }, async (request, reply) => {
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return reply.status(401).send({ error: 'Unauthorized' });
    }

    const rawToken = authHeader.substring(7);
    const tokenHash = AuthService.hashToken(rawToken);

    const session = await ResilientStore.findSession(tokenHash);
    if (!session || new Date() > new Date(session.expiresAt)) {
      return reply.status(401).send({ error: 'Session expired or invalid' });
    }

    const user = await ResilientStore.findUserById(session.userId);
    if (!user) {
      return reply.status(404).send({ error: 'User not found' });
    }
    if (rejectIfSuspended(user, reply)) return;

    const updated = await ResilientStore.acceptTerms(user.id, CURRENT_TERMS_VERSION);
    if (!updated) {
      return reply.status(404).send({ error: 'User not found' });
    }

    await ResilientStore.recordAdminAuditLog({
      actorUserId: updated.id,
      actorEmail: updated.email,
      action: 'TERMS_ACCEPTED',
      targetType: 'user',
      targetId: updated.id,
      metadataJson: { version: CURRENT_TERMS_VERSION },
      ipAddress: request.ip,
    });

    return {
      success: true,
      user: serializeAuthUser(updated),
    };
  });

  // Update profile
  server.patch('/api/v1/auth/profile', {
    schema: {
      tags: ['Authentication'],
      description: 'Update current user profile info',
    },
  }, async (request, reply) => {
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return reply.status(401).send({ error: 'Unauthorized' });
    }

    const rawToken = authHeader.substring(7);
    const tokenHash = AuthService.hashToken(rawToken);

    const session = await ResilientStore.findSession(tokenHash);
    if (!session || new Date() > new Date(session.expiresAt)) {
      return reply.status(401).send({ error: 'Session expired or invalid' });
    }

    const user = await ResilientStore.findUserById(session.userId);
    if (!user) {
      return reply.status(404).send({ error: 'User not found' });
    }
    if (rejectIfSuspended(user, reply)) return;
    if (!isPlatformAdminRole(user.platformRole) && user.acceptedTermsVersion !== CURRENT_TERMS_VERSION) {
      return reply.status(403).send({
        error: 'You must accept the current Terms of Service and Privacy Policy to continue.',
        code: 'TERMS_ACCEPTANCE_REQUIRED',
        requiredVersion: CURRENT_TERMS_VERSION,
      });
    }

    const parseResult = UpdateProfileSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({ error: 'Validation failed' });
    }

    let updatedDisplayName = user.displayName;
    if (parseResult.data.displayName) {
      const updatedUser = await ResilientStore.updateUserDisplayName(user.id, parseResult.data.displayName);
      updatedDisplayName = updatedUser?.displayName || parseResult.data.displayName.trim();
    }

    return {
      user: serializeAuthUser(user, { displayName: updatedDisplayName }),
    };
  });

  // Change password for logged-in user
  server.post('/api/v1/auth/change-password', {
    schema: {
      tags: ['Authentication'],
      description: 'Change password while authenticated',
    },
  }, async (request, reply) => {
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return reply.status(401).send({ error: 'Unauthorized: Sign in required' });
    }

    const rawToken = authHeader.substring(7);
    const currentTokenHash = AuthService.hashToken(rawToken);

    const session = await ResilientStore.findSession(currentTokenHash);
    if (!session || new Date() > new Date(session.expiresAt)) {
      return reply.status(401).send({ error: 'Session expired or invalid. Please sign in again.' });
    }

    const user = await ResilientStore.findUserById(session.userId);
    if (!user) {
      return reply.status(404).send({ error: 'Account not found' });
    }
    if (rejectIfSuspended(user, reply)) return;

    const schema = z.object({
      currentPassword: z.string().min(1, 'Current password is required'),
      newPassword: StrongPasswordSchema,
    });
    const parseResult = schema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({ error: parseResult.error.issues[0]?.message || 'Validation failed' });
    }

    const { currentPassword, newPassword } = parseResult.data;

    // Verify current password with timing-safe scrypt
    const isCurrentValid = await AuthService.verifyPassword(currentPassword, user.passwordHash);
    if (!isCurrentValid) {
      return reply.status(401).send({ error: 'Current password is incorrect. Please re-enter.' });
    }

    const newHash = await AuthService.hashPassword(newPassword);
    await ResilientStore.updateUserPassword(user.id, newHash, currentTokenHash);
    // Keep current session active while revoking all other sessions across devices
    await ResilientStore.revokeAllUserSessions(user.id, currentTokenHash);

    return {
      success: true,
      message: 'Password successfully changed! All other sessions have been signed out for security.',
    };
  });

  // Revoke all sessions except current
  server.post('/api/v1/auth/revoke-all-sessions', {
    schema: {
      tags: ['Authentication'],
      description: 'Sign out all other sessions across devices',
    },
  }, async (request, reply) => {
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return reply.status(401).send({ error: 'Unauthorized: Sign in required' });
    }

    const rawToken = authHeader.substring(7);
    const currentTokenHash = AuthService.hashToken(rawToken);

    const session = await ResilientStore.findSession(currentTokenHash);
    if (!session || new Date() > new Date(session.expiresAt)) {
      return reply.status(401).send({ error: 'Session expired or invalid' });
    }

    const user = await ResilientStore.findUserById(session.userId);
    if (!user) {
      return reply.status(401).send({ error: 'Unauthorized: User not found' });
    }
    if (rejectIfSuspended(user, reply)) return;

    await ResilientStore.revokeAllUserSessions(session.userId, currentTokenHash);
    return {
      success: true,
      message: 'All other active devices and sessions have been signed out successfully.',
    };
  });
};
