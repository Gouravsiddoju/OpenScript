import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  PlatformRoleSchema,
  UserAccountStatusSchema,
  PlanTierSchema,
  MaintenanceBannerSchema,
  AiTierLimitsSchema,
  SystemSettingKey,
  SYSTEM_SETTING_KEYS,
  DEFAULT_SYSTEM_SETTINGS,
  isPlatformAdminRole,
} from '@openscript/screenplay-schema';
import { requireAdmin } from '../plugins/auth.middleware';
import { ResilientStore } from '../services/store.service';
import { CloudStorageService } from '../services/cloudStorage.service';
import { EmailService } from '../services/email.service';
import { RateLimiterService } from '../services/rate-limit.service';
import { AuthService } from '../services/auth.service';
import { provisionInternalStaffAccount } from '../services/adminBootstrap.service';
import { getAppVersionManifest } from '../utils/appVersion';
import {
  BRIDGE_HEADERS,
  findConfiguredTarget,
  forwardAdminHttpRequest,
  getBridgeSecret,
  getConfiguredTargets,
  getCurrentEnvName,
  getPublicTargetDescriptors,
} from '../services/adminTargets.service';
import { getCollabTelemetry } from '../collab/server';
import { getPresenceTelemetry } from './collaboration.routes';

async function notifyApprovedBetaRequest(entry: { email: string; name: string }) {
  try {
    let user = await ResilientStore.findUserByEmail(entry.email);
    if (!user) {
      const passwordHash = await AuthService.hashPassword(AuthService.generateSessionToken());
      user = await ResilientStore.createUser(entry.email, passwordHash, entry.name);
    }
    const token = AuthService.generateSessionToken();
    await ResilientStore.createPasswordReset(user.id, AuthService.hashToken(token), new Date(Date.now() + 60 * 60 * 1000));
    const result = await EmailService.sendBetaApprovalEmail(entry.email, token, entry.name);
    return { sent: result.sent };
  } catch (err) {
    console.error('[BetaAccess] Approval notification failed', err);
    return { sent: false };
  }
}

const AuditLogsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  action: z.string().trim().min(1).max(100).optional(),
});

const AdminUsersQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: UserAccountStatusSchema.optional(),
  platformRole: PlatformRoleSchema.optional(),
  planTier: PlanTierSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const AdminProjectsQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const AdminEmailLogsQuerySchema = z.object({
  templateType: z.string().trim().max(64).optional(),
  status: z.enum(['sent', 'failed', 'skipped']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

function escapeCsvCell(value: unknown): string {
  const str = value == null ? '' : String(value);
  // Neutralize spreadsheet formula triggers on export
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export const adminRoutes: FastifyPluginAsync = async (server) => {
  // Transparent one-way bridge hook for multi-environment /api/v1/admin/* operations
  server.addHook('preValidation', async (request, reply) => {
    const reqPath = request.url || '';
    if (!reqPath.startsWith('/api/v1/admin/') || reqPath.startsWith('/api/v1/admin/targets')) {
      return;
    }

    const rawTarget = request.headers['x-admin-target'];
    const requestedTarget = Array.isArray(rawTarget) ? rawTarget[0] : rawTarget;
    if (!requestedTarget || !requestedTarget.trim()) return;

    const currentEnv = getCurrentEnvName();
    if (requestedTarget.trim().toLowerCase() === currentEnv) return;

    const target = findConfiguredTarget(requestedTarget);
    if (!target) {
      return reply.status(400).send({ error: `Unknown admin target environment: ${requestedTarget}` });
    }
    if (target.url === 'self') return;

    // One-way boundary: never forward cross-environment requests INTO Production
    if (target.kind === 'production') {
      return reply.status(403).send({
        error: 'Forbidden: Cross-environment forwarding to Production is disabled.',
        code: 'PROD_BRIDGE_FORBIDDEN',
      });
    }

    if (request.headers[BRIDGE_HEADERS.signature]) {
      return reply.status(400).send({ error: 'Nested admin bridge forwarding is not supported.' });
    }

    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return reply.status(401).send({ error: 'Unauthorized: Missing or invalid Authorization header' });
    }

    const rawToken = authHeader.substring(7);
    const tokenHash = AuthService.hashToken(rawToken);
    const localSession = await ResilientStore.findSession(tokenHash);

    let bridgeActor:
      | {
          id: string;
          email: string;
          displayName: string;
          platformRole: Exclude<import('@openscript/screenplay-schema').PlatformRole, 'user'>;
        }
      | null = null;

    if (localSession && new Date() <= new Date(localSession.expiresAt)) {
      const localUser = await ResilientStore.findUserById(localSession.userId);
      if (!localUser) {
        return reply.status(401).send({ error: 'Unauthorized: User not found' });
      }
      if (localUser.status === 'suspended') {
        return reply.status(403).send({ error: 'Account suspended. Contact OpenScript support.', code: 'ACCOUNT_SUSPENDED' });
      }
      if (localUser.mustChangePassword) {
        return reply.status(403).send({
          error: 'Mandatory password setup required.',
          code: 'PASSWORD_SETUP_REQUIRED',
        });
      }
      if (!isPlatformAdminRole(localUser.platformRole)) {
        return reply.status(403).send({ error: 'Forbidden: Platform administrator privileges required' });
      }

      if (getBridgeSecret().length >= 16) {
        bridgeActor = {
          id: localUser.id,
          email: localUser.email,
          displayName: localUser.displayName,
          platformRole: localUser.platformRole,
        };
      }
    }

    try {
      const upstream = await forwardAdminHttpRequest({
        target,
        method: request.method,
        pathWithQuery: reqPath,
        body: request.body,
        bearerToken: bridgeActor ? null : rawToken,
        bridgeActor,
      });

      reply.header('content-type', upstream.contentType);
      if (upstream.contentDisposition) {
        reply.header('content-disposition', upstream.contentDisposition);
      }
      return reply.status(upstream.status).send(upstream.bodyBuffer);
    } catch (err: any) {
      return reply.status(502).send({
        error: `Target environment '${target.label}' is unreachable: ${err?.message || 'upstream error'}`,
      });
    }
  });

  // Public runtime studio flags & maintenance banner (safe non-sensitive subset)
  server.get('/api/v1/system/public-config', {
    schema: {
      tags: ['System'],
      description: 'Public studio runtime configuration flags, maintenance notice, and admin targets',
    },
  }, async () => {
    const settings = await ResilientStore.getAllSystemSettings();
    const adminTargets = getPublicTargetDescriptors().map(({ id, label, kind, isCurrent }) => ({
      id,
      label,
      kind,
      isCurrent,
    }));
    const versionManifest = getAppVersionManifest();
    return {
      allowPublicSignups: settings.allow_public_signups,
      enableGoogleOauth: settings.enable_google_oauth,
      enableAiCopilot: settings.enable_ai_copilot,
      comingSoonMode: settings.coming_soon_mode,
      maintenanceBanner: settings.maintenance_banner,
      adminTargets,
      appVersion: versionManifest.version,
      minSupportedClientVersion: versionManifest.minSupportedClientVersion,
      termsVersion: versionManifest.termsVersion,
    };
  });

  // Discover authorized target environments for the active Admin Console session
  server.get('/api/v1/admin/targets', {
    schema: {
      tags: ['Admin'],
      description: 'List target environments available to the current admin session',
    },
  }, async (request, reply) => {
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return reply.status(401).send({ error: 'Unauthorized: Missing or invalid Authorization header' });
    }

    const rawToken = authHeader.substring(7);
    const tokenHash = AuthService.hashToken(rawToken);
    const localSession = await ResilientStore.findSession(tokenHash);
    const currentEnv = getCurrentEnvName();

    if (localSession && new Date() <= new Date(localSession.expiresAt)) {
      const localUser = await ResilientStore.findUserById(localSession.userId);
      if (!localUser || localUser.status === 'suspended' || localUser.mustChangePassword) {
        return reply.status(403).send({ error: 'Forbidden: Active admin account required' });
      }
      if (!isPlatformAdminRole(localUser.platformRole)) {
        return reply.status(403).send({ error: 'Forbidden: Platform administrator privileges required' });
      }

      const allDescriptors = getPublicTargetDescriptors();
      const isProdHost = currentEnv === 'production' || currentEnv === 'prod';
      const hasBridge = getBridgeSecret().length >= 16;
      const visibleTargets = isProdHost
        ? allDescriptors.filter((t) => t.isCurrent || hasBridge)
        : allDescriptors.filter((t) => t.isCurrent);

      return {
        currentEnv,
        sessionScope: isProdHost ? 'all' : 'scoped',
        allowedTargets: visibleTargets.map((t) => t.id),
        targets: visibleTargets,
      };
    }

    // Scoped Dev session authenticating through Production's unified portal URL
    const rawTarget = request.headers['x-admin-target'];
    const requestedTarget = Array.isArray(rawTarget) ? rawTarget[0] : rawTarget;
    const remoteTarget = findConfiguredTarget(requestedTarget);
    if (remoteTarget && remoteTarget.url !== 'self' && remoteTarget.kind !== 'production') {
      try {
        const upstream = await forwardAdminHttpRequest({
          target: remoteTarget,
          method: 'GET',
          pathWithQuery: '/api/v1/admin/targets',
          bearerToken: rawToken,
        });
        reply.header('content-type', upstream.contentType);
        return reply.status(upstream.status).send(upstream.bodyBuffer);
      } catch (err: any) {
        return reply.status(502).send({ error: err?.message || 'Unable to verify remote target session' });
      }
    }

    return reply.status(401).send({ error: 'Unauthorized: Session expired or invalid' });
  });

  // Verify current caller holds an active platform administrator role
  server.get('/api/v1/admin/me', {
    preHandler: [requireAdmin()],
    schema: {
      tags: ['Admin'],
      description: 'Verify current user platform administrator identity and role',
    },
  }, async (request) => {
    const user = request.user!;
    return {
      admin: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        platformRole: user.platformRole,
        status: user.status,
        lastLoginAt: user.lastLoginAt ? new Date(user.lastLoginAt).toISOString() : null,
      },
    };
  });

  // Aggregate telemetry overview — strict metadata & health only (no screenplay body text)
  server.get('/api/v1/admin/overview', {
    preHandler: [requireAdmin()],
    schema: {
      tags: ['Admin'],
      description: 'Get platform KPI counts, live collaboration telemetry, and infrastructure health',
    },
  }, async () => {
    const counts = await ResilientStore.getAdminOverviewCounts();
    const collab = getCollabTelemetry();
    const presence = getPresenceTelemetry();
    const storageStatus = CloudStorageService.getStatus();

    return {
      totalUsers: counts.totalUsers,
      activeUsers24h: counts.activeUsers24h,
      suspendedUsers: counts.suspendedUsers,
      adminUsers: counts.adminUsers,
      activeSessions: counts.activeSessions,
      totalProjects: counts.totalProjects,
      totalDocuments: counts.totalDocuments,
      totalRevisions: counts.totalRevisions,
      liveCollabRooms: collab.activeWsRooms,
      liveCollabSockets: collab.activeWsConnections,
      presenceRooms: presence.activePresenceRooms,
      presencePeers: presence.activePresencePeers,
      storage: {
        configured: storageStatus.configured,
        provider: storageStatus.provider,
        ...(storageStatus.bucket ? { bucket: storageStatus.bucket } : {}),
      },
      emailConfigured: Boolean(
        process.env.RESEND_API_KEY || (process.env.SMTP_USER && process.env.SMTP_PASS)
      ),
      dbActive: ResilientStore.isDatabaseConnected(),
      serverUptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  });

  // ---- MODULE 2: USERS & SESSION GOVERNANCE ----
  server.get('/api/v1/admin/users', {
    preHandler: [requireAdmin()],
    schema: {
      tags: ['Admin'],
      description: 'Search and filter platform user accounts with metadata counts',
    },
  }, async (request, reply) => {
    const parsed = AdminUsersQuerySchema.safeParse(request.query || {});
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid query parameters', details: parsed.error.flatten() });
    }
    const { q, status, platformRole, planTier, limit, offset } = parsed.data;
    const result = await ResilientStore.listAdminUsers({
      search: q,
      status,
      platformRole,
      planTier,
      limit,
      offset,
    });
    return {
      users: result.users,
      total: result.total,
      limit,
      offset,
    };
  });

  server.post('/api/v1/admin/users/provision-internal', {
    preHandler: [requireAdmin(['super_admin'])],
    schema: {
      tags: ['Admin'],
      description: 'Provision an internal staff/admin account with sample password and mandatory set-password email link (super_admin only)',
    },
  }, async (request, reply) => {
    const schema = z.object({
      email: z.string().email(),
      displayName: z.string().trim().min(2).max(120).optional(),
      platformRole: z.enum(['support', 'admin', 'super_admin']).default('support'),
      samplePassword: z.string().min(8).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message || 'Validation failed' });
    }

    const result = await provisionInternalStaffAccount({
      email: parsed.data.email,
      displayName: parsed.data.displayName,
      platformRole: parsed.data.platformRole,
      samplePassword: parsed.data.samplePassword,
      actorUserId: request.user!.id,
      actorEmail: request.user!.email,
      ipAddress: request.ip || null,
    });

    if (result.alreadyExists) {
      return reply.status(409).send({ error: 'An account with this email already exists' });
    }

    return reply.status(201).send({
      success: true,
      user: {
        id: result.user.id,
        email: result.user.email,
        displayName: result.user.displayName,
        platformRole: result.user.platformRole,
        mustChangePassword: result.user.mustChangePassword,
      },
      emailSent: result.emailSent,
      provider: result.provider,
    });
  });

  server.patch<{ Params: { id: string } }>('/api/v1/admin/users/:id/status', {
    preHandler: [requireAdmin(['admin', 'super_admin'])],
    schema: {
      tags: ['Admin'],
      description: 'Suspend or reactivate a platform user account (revokes sessions on suspension)',
    },
  }, async (request, reply) => {
    const schema = z.object({
      status: UserAccountStatusSchema,
      reason: z.string().trim().min(3, 'A reason of at least 3 characters is required').max(300),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message || 'Validation failed' });
    }

    const { id } = request.params;
    const { status, reason } = parsed.data;
    const actor = request.user!;

    if (id === actor.id && status === 'suspended') {
      return reply.status(400).send({ error: 'Administrators cannot suspend their own active account.' });
    }

    const target = await ResilientStore.findUserById(id);
    if (!target) {
      return reply.status(404).send({ error: 'User not found' });
    }
    if (target.platformRole === 'super_admin' && actor.platformRole !== 'super_admin') {
      return reply.status(403).send({ error: 'Only a super_admin can change the status of a super_admin.' });
    }

    const updated = await ResilientStore.setUserAccountStatus(id, status, reason);
    await ResilientStore.recordAdminAuditLog({
      actorUserId: actor.id,
      actorEmail: actor.email,
      action: status === 'suspended' ? 'admin.user.suspend' : 'admin.user.reactivate',
      targetType: 'user',
      targetId: id,
      reason,
      metadataJson: { targetEmail: target.email, previousStatus: target.status, nextStatus: status },
      ipAddress: request.ip || null,
    });

    return { success: true, user: updated };
  });

  server.post<{ Params: { id: string } }>('/api/v1/admin/users/:id/revoke-sessions', {
    preHandler: [requireAdmin(['admin', 'super_admin'])],
    schema: {
      tags: ['Admin'],
      description: 'Revoke all active sessions for a user immediately',
    },
  }, async (request, reply) => {
    const schema = z.object({
      reason: z.string().trim().min(3, 'A reason is required').max(300),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message || 'Validation failed' });
    }

    const { id } = request.params;
    const target = await ResilientStore.findUserById(id);
    if (!target) {
      return reply.status(404).send({ error: 'User not found' });
    }

    await ResilientStore.revokeAllUserSessions(id);
    await ResilientStore.recordAdminAuditLog({
      actorUserId: request.user!.id,
      actorEmail: request.user!.email,
      action: 'admin.user.revoke_sessions',
      targetType: 'user',
      targetId: id,
      reason: parsed.data.reason,
      metadataJson: { targetEmail: target.email },
      ipAddress: request.ip || null,
    });

    return { success: true, message: `All active sessions revoked for ${target.email}` };
  });

  server.post<{ Params: { id: string } }>('/api/v1/admin/users/:id/trigger-password-reset', {
    preHandler: [requireAdmin(['support', 'admin', 'super_admin'])],
    schema: {
      tags: ['Admin'],
      description: 'Send a password reset email to a user without exposing the reset token',
    },
  }, async (request, reply) => {
    const schema = z.object({
      reason: z.string().trim().min(3, 'A reason is required').max(300),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message || 'Validation failed' });
    }

    const { id } = request.params;
    const target = await ResilientStore.findUserById(id);
    if (!target) {
      return reply.status(404).send({ error: 'User not found' });
    }

    const rawResetToken = AuthService.generateSessionToken();
    const tokenHash = AuthService.hashToken(rawResetToken);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    await ResilientStore.createPasswordReset(target.id, tokenHash, expiresAt);
    const emailDispatched = await EmailService.sendPasswordResetEmail(
      target.email,
      rawResetToken,
      target.displayName
    );

    await ResilientStore.recordAdminAuditLog({
      actorUserId: request.user!.id,
      actorEmail: request.user!.email,
      action: 'admin.user.trigger_password_reset',
      targetType: 'user',
      targetId: id,
      reason: parsed.data.reason,
      metadataJson: { targetEmail: target.email, emailDispatched },
      ipAddress: request.ip || null,
    });

    return {
      success: true,
      emailDispatched,
      message: `Password reset initiated for ${target.email}`,
    };
  });

  server.patch<{ Params: { id: string } }>('/api/v1/admin/users/:id/role', {
    preHandler: [requireAdmin(['super_admin'])],
    schema: {
      tags: ['Admin'],
      description: 'Update platform role (super_admin only)',
    },
  }, async (request, reply) => {
    const schema = z.object({
      platformRole: PlatformRoleSchema,
      reason: z.string().trim().min(3, 'A reason is required').max(300),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message || 'Validation failed' });
    }

    const { id } = request.params;
    const { platformRole, reason } = parsed.data;
    const actor = request.user!;

    if (id === actor.id && platformRole !== 'super_admin') {
      return reply.status(400).send({ error: 'Super administrators cannot demote their own super_admin role.' });
    }

    const target = await ResilientStore.findUserById(id);
    if (!target) {
      return reply.status(404).send({ error: 'User not found' });
    }

    const updated = await ResilientStore.setUserPlatformRole(id, platformRole);
    await ResilientStore.recordAdminAuditLog({
      actorUserId: actor.id,
      actorEmail: actor.email,
      action: 'admin.user.role_change',
      targetType: 'user',
      targetId: id,
      reason,
      metadataJson: {
        targetEmail: target.email,
        previousRole: target.platformRole,
        nextRole: platformRole,
      },
      ipAddress: request.ip || null,
    });

    return { success: true, user: updated };
  });

  // ---- MODULE 3: PROJECTS & STORAGE GOVERNANCE ----
  server.get('/api/v1/admin/projects', {
    preHandler: [requireAdmin()],
    schema: {
      tags: ['Admin'],
      description: 'List project metadata and backup storage usage without exposing screenplay content',
    },
  }, async (request, reply) => {
    const parsed = AdminProjectsQuerySchema.safeParse(request.query || {});
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid query parameters', details: parsed.error.flatten() });
    }
    const { q, limit, offset } = parsed.data;
    const storageStats = await CloudStorageService.getAllProjectStorageStats();
    const result = await ResilientStore.listAdminProjects({
      search: q,
      limit,
      offset,
      storageStatsByProject: storageStats.byProject,
    });

    return {
      projects: result.projects,
      total: result.total,
      limit,
      offset,
    };
  });

  server.get('/api/v1/admin/storage/summary', {
    preHandler: [requireAdmin()],
    schema: {
      tags: ['Admin'],
      description: 'Inspect global cloud/local backup object usage and orphaned backup prefixes',
    },
  }, async () => {
    const [storageStats, validProjectIds] = await Promise.all([
      CloudStorageService.getAllProjectStorageStats(),
      ResilientStore.listAllProjectIds(),
    ]);

    let orphanProjectFolders = 0;
    let orphanObjects = 0;
    let orphanBytes = 0;
    for (const [projectId, entry] of storageStats.byProject.entries()) {
      if (!validProjectIds.has(projectId)) {
        orphanProjectFolders += 1;
        orphanObjects += entry.objectCount;
        orphanBytes += entry.totalBytes;
      }
    }

    return {
      status: CloudStorageService.getStatus(),
      totalObjects: storageStats.totalObjects,
      totalBytes: storageStats.totalBytes,
      trackedProjectPrefixes: storageStats.byProject.size,
      orphanProjectFolders,
      orphanObjects,
      orphanBytes,
    };
  });

  server.post('/api/v1/admin/storage/cleanup-orphans', {
    preHandler: [requireAdmin(['admin', 'super_admin'])],
    schema: {
      tags: ['Admin'],
      description: 'Delete backup objects whose parent project no longer exists',
    },
  }, async (request, reply) => {
    const schema = z.object({
      reason: z.string().trim().min(3, 'A reason is required').max(300),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message || 'Validation failed' });
    }

    const validProjectIds = await ResilientStore.listAllProjectIds();
    const cleaned = await CloudStorageService.cleanupOrphanBackups(validProjectIds);

    await ResilientStore.recordAdminAuditLog({
      actorUserId: request.user!.id,
      actorEmail: request.user!.email,
      action: 'admin.storage.cleanup_orphans',
      targetType: 'storage',
      targetId: CloudStorageService.getStatus().provider,
      reason: parsed.data.reason,
      metadataJson: cleaned,
      ipAddress: request.ip || null,
    });

    return { success: true, ...cleaned };
  });

  server.post<{ Params: { id: string } }>('/api/v1/admin/projects/:id/transfer-owner', {
    preHandler: [requireAdmin(['admin', 'super_admin'])],
    schema: {
      tags: ['Admin'],
      description: 'Transfer ownership of a project to another registered user',
    },
  }, async (request, reply) => {
    const schema = z.object({
      newOwnerEmail: z.string().email().optional(),
      newOwnerUserId: z.string().min(1).optional(),
      reason: z.string().trim().min(3, 'A reason is required').max(300),
    }).refine((data) => Boolean(data.newOwnerEmail || data.newOwnerUserId), {
      message: 'newOwnerEmail or newOwnerUserId is required',
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message || 'Validation failed' });
    }

    const { id } = request.params;
    const { newOwnerEmail, newOwnerUserId, reason } = parsed.data;

    const targetUser = newOwnerUserId
      ? await ResilientStore.findUserById(newOwnerUserId)
      : await ResilientStore.findUserByEmail(newOwnerEmail!);

    if (!targetUser) {
      return reply.status(404).send({ error: 'Target new owner user account not found' });
    }
    if (targetUser.status === 'suspended') {
      return reply.status(400).send({ error: 'Cannot transfer project ownership to a suspended user' });
    }

    const transferred = await ResilientStore.transferProjectOwnership(id, targetUser.id);
    if (!transferred) {
      return reply.status(404).send({ error: 'Project not found' });
    }

    await ResilientStore.recordAdminAuditLog({
      actorUserId: request.user!.id,
      actorEmail: request.user!.email,
      action: 'admin.project.transfer_owner',
      targetType: 'project',
      targetId: id,
      reason,
      metadataJson: {
        projectName: transferred.project.name,
        previousOwnerId: transferred.previousOwnerId,
        newOwnerId: targetUser.id,
        newOwnerEmail: targetUser.email,
      },
      ipAddress: request.ip || null,
    });

    return {
      success: true,
      project: {
        id: transferred.project.id,
        name: transferred.project.name,
        ownerId: transferred.project.ownerId,
      },
      newOwner: {
        id: targetUser.id,
        email: targetUser.email,
        displayName: targetUser.displayName,
      },
    };
  });

  server.delete<{ Params: { id: string } }>('/api/v1/admin/projects/:id', {
    preHandler: [requireAdmin(['admin', 'super_admin'])],
    schema: {
      tags: ['Admin'],
      description: 'Delete an abusive or orphaned project record',
    },
  }, async (request, reply) => {
    const schema = z.object({
      reason: z.string().trim().min(3, 'A reason is required').max(300),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message || 'Validation failed' });
    }

    const { id } = request.params;
    const project = await ResilientStore.getProject(id);
    if (!project) {
      return reply.status(404).send({ error: 'Project not found' });
    }

    await ResilientStore.deleteProject(id);
    await ResilientStore.recordAdminAuditLog({
      actorUserId: request.user!.id,
      actorEmail: request.user!.email,
      action: 'admin.project.delete',
      targetType: 'project',
      targetId: id,
      reason: parsed.data.reason,
      metadataJson: { projectName: project.name, ownerId: project.ownerId },
      ipAddress: request.ip || null,
    });

    return { success: true, deletedProjectId: id };
  });

  // ---- MODULE 4: OPERATIONS (EMAIL DELIVERY, BROADCAST & RATE LIMITS) ----
  server.get('/api/v1/admin/ops/emails', {
    preHandler: [requireAdmin()],
    schema: {
      tags: ['Admin'],
      description: 'List email transport status and persistent delivery logs',
    },
  }, async (request, reply) => {
    const parsed = AdminEmailLogsQuerySchema.safeParse(request.query || {});
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid query parameters', details: parsed.error.flatten() });
    }

    const { templateType, status, limit, offset } = parsed.data;
    const result = await ResilientStore.listEmailDeliveryLogs({
      templateType,
      status,
      limit,
      offset,
    });

    return {
      health: {
        resendConfigured: Boolean(process.env.RESEND_API_KEY),
        brevoConfigured: Boolean(EmailService.getBrevoApiKey()),
        smtpConfigured: Boolean(process.env.SMTP_USER && process.env.SMTP_PASS),
        sender: process.env.EMAIL_FROM || 'OpenScript Studio <studio@ssnpictures.in>',
      },
      logs: result.logs,
      total: result.total,
      limit,
      offset,
    };
  });

  server.post('/api/v1/admin/ops/emails/test', {
    preHandler: [requireAdmin(['support', 'admin', 'super_admin'])],
    schema: {
      tags: ['Admin'],
      description: 'Trigger a diagnostic test email and log transport result',
    },
  }, async (request, reply) => {
    const schema = z.object({
      toEmail: z.string().email(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Valid toEmail address required' });
    }

    const result = await EmailService.sendAdminTestEmail(parsed.data.toEmail, request.user!.email);
    await ResilientStore.recordAdminAuditLog({
      actorUserId: request.user!.id,
      actorEmail: request.user!.email,
      action: 'admin.ops.email_test',
      targetType: 'email',
      targetId: parsed.data.toEmail,
      reason: 'Operator email transport check',
      metadataJson: result,
      ipAddress: request.ip || null,
    });

    return { success: true, ...result };
  });

  server.post('/api/v1/admin/ops/broadcast', {
    preHandler: [requireAdmin(['super_admin'])],
    schema: {
      tags: ['Admin'],
      description: 'Send a platform announcement email to active non-suspended users',
    },
  }, async (request, reply) => {
    const schema = z.object({
      subject: z.string().trim().min(3).max(160),
      message: z.string().trim().min(5).max(4000),
      dryRun: z.boolean().optional().default(false),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message || 'Validation failed' });
    }

    const { subject, message, dryRun } = parsed.data;
    const { users } = await ResilientStore.listAdminUsers({ status: 'active', limit: 200, offset: 0 });
    const recipients = users.filter((u) => {
      const email = u.email.toLowerCase();
      return (
        !email.endsWith('.placeholder') &&
        !email.endsWith('.test') &&
        !email.endsWith('.local') &&
        !email.endsWith('.invalid') &&
        !email.endsWith('@example.com') &&
        !email.endsWith('@example.org') &&
        !email.endsWith('@example.net')
      );
    });

    let sentCount = 0;
    let failedCount = 0;
    if (!dryRun) {
      for (const recipient of recipients.slice(0, 100)) {
        const res = await EmailService.sendAnnouncementEmail(
          recipient.email,
          subject,
          message,
          recipient.displayName
        );
        if (res.sent) sentCount += 1;
        else failedCount += 1;
      }
    }

    await ResilientStore.recordAdminAuditLog({
      actorUserId: request.user!.id,
      actorEmail: request.user!.email,
      action: 'admin.ops.broadcast',
      targetType: 'broadcast',
      targetId: subject,
      reason: dryRun ? 'Broadcast dry-run preview' : 'Platform announcement broadcast',
      metadataJson: { recipientCount: recipients.length, dryRun, sentCount, failedCount },
      ipAddress: request.ip || null,
    });

    return {
      success: true,
      dryRun,
      recipientCount: recipients.length,
      sentCount,
      failedCount,
    };
  });

  server.get('/api/v1/admin/ops/rate-limits', {
    preHandler: [requireAdmin()],
    schema: {
      tags: ['Admin'],
      description: 'Inspect active authentication rate-limit records and lockouts',
    },
  }, async () => {
    const entries = RateLimiterService.listActive();
    return {
      entries,
      total: entries.length,
      blockedCount: entries.filter((e) => e.isBlocked).length,
    };
  });

  server.delete<{ Params: { key: string } }>('/api/v1/admin/ops/rate-limits/:key', {
    preHandler: [requireAdmin(['support', 'admin', 'super_admin'])],
    schema: {
      tags: ['Admin'],
      description: 'Clear an active auth rate-limit / lockout entry by key',
    },
  }, async (request, reply) => {
    const decodedKey = decodeURIComponent(request.params.key || '');
    if (!decodedKey) {
      return reply.status(400).send({ error: 'Rate-limit key is required' });
    }

    const removed = RateLimiterService.unlock(decodedKey);
    await ResilientStore.recordAdminAuditLog({
      actorUserId: request.user!.id,
      actorEmail: request.user!.email,
      action: 'admin.ops.rate_limit_unlock',
      targetType: 'rate_limit',
      targetId: decodedKey,
      reason: 'Manual operator unlock',
      metadataJson: { removed },
      ipAddress: request.ip || null,
    });

    return { success: true, key: decodedKey, removed };
  });

  // ---- MODULE 4 & 5 (PHASE C): RUNTIME FLAGS, MAINTENANCE & BILLING / AI CONTROLS ----
  server.get('/api/v1/admin/ops/release-status', {
    preHandler: [requireAdmin()],
    schema: {
      tags: ['Admin'],
      description: 'Inspect Production release control status and last manual deploy audit record',
    },
  }, async () => {
    const currentEnv = getCurrentEnvName();
    const isProduction = currentEnv === 'production';
    const renderHookConfigured = Boolean(process.env.PROD_RENDER_DEPLOY_HOOK_URL?.trim());
    const cfPagesHookConfigured = Boolean(process.env.PROD_CF_PAGES_DEPLOY_HOOK_URL?.trim());
    const { logs } = await ResilientStore.listAdminAuditLogs({
      action: 'admin.ops.deploy_production',
      limit: 1,
      offset: 0,
    });
    const lastLog = logs[0] || null;
    return {
      environment: currentEnv,
      isProduction,
      renderHookConfigured,
      cfPagesHookConfigured,
      ready: isProduction && (renderHookConfigured || cfPagesHookConfigured),
      lastDeploy: lastLog
        ? {
            timestamp: lastLog.createdAt,
            actorEmail: lastLog.actorEmail || null,
            metadata: lastLog.metadataJson || null,
          }
        : null,
    };
  });

  server.post('/api/v1/admin/ops/deploy-production', {
    preHandler: [requireAdmin(['super_admin'])],
    schema: {
      tags: ['Admin'],
      description: 'Manually trigger Production Render and Cloudflare Pages deploy hooks (Production Admin only)',
    },
  }, async (request, reply) => {
    const currentEnv = getCurrentEnvName();
    if (currentEnv !== 'production') {
      return reply.status(403).send({
        error: `Production release button is restricted to Production Admin (current env: '${currentEnv}').`,
        code: 'PRODUCTION_ENV_REQUIRED',
      });
    }

    const renderHookUrl = process.env.PROD_RENDER_DEPLOY_HOOK_URL?.trim() || '';
    const cfPagesHookUrl = process.env.PROD_CF_PAGES_DEPLOY_HOOK_URL?.trim() || '';

    if (!renderHookUrl && !cfPagesHookUrl) {
      return reply.status(400).send({
        error: 'No Production deploy hooks configured (set PROD_RENDER_DEPLOY_HOOK_URL and/or PROD_CF_PAGES_DEPLOY_HOOK_URL).',
        code: 'DEPLOY_HOOKS_NOT_CONFIGURED',
      });
    }

    const triggerHook = async (name: string, url: string) => {
      if (!url) return { configured: false, ok: false, status: null as number | null };
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const res = await fetch(url, { method: 'POST', signal: controller.signal });
        return { configured: true, ok: res.ok, status: res.status };
      } catch (err: any) {
        return { configured: true, ok: false, status: null as number | null, error: err?.message || `${name} hook failed` };
      } finally {
        clearTimeout(timeout);
      }
    };

    const [renderResult, cfPagesResult] = await Promise.all([
      triggerHook('render', renderHookUrl),
      triggerHook('cloudflare_pages', cfPagesHookUrl),
    ]);

    const anySucceeded = renderResult.ok || cfPagesResult.ok;
    const timestamp = new Date().toISOString();

    await ResilientStore.recordAdminAuditLog({
      actorUserId: request.user!.id,
      actorEmail: request.user!.email,
      action: 'admin.ops.deploy_production',
      targetType: 'release',
      targetId: 'production',
      reason: 'Manual one-button Production release triggered from Admin Console',
      metadataJson: { render: renderResult, cloudflarePages: cfPagesResult, timestamp },
      ipAddress: request.ip || null,
    });

    if (!anySucceeded) {
      return reply.status(502).send({
        error: 'Failed to trigger Production deploy hooks. Check hook URLs and try again.',
        triggered: { render: renderResult, cloudflarePages: cfPagesResult },
      });
    }

    return {
      success: true,
      timestamp,
      triggered: {
        render: renderResult,
        cloudflarePages: cfPagesResult,
      },
    };
  });

  server.get('/api/v1/admin/settings', {
    preHandler: [requireAdmin()],
    schema: {
      tags: ['Admin'],
      description: 'Retrieve runtime feature flags, maintenance banner, and AI tier limits',
    },
  }, async () => {
    const settings = await ResilientStore.getAllSystemSettings();
    return { settings };
  });

  // Public endpoint: exposes only non-sensitive workspace feature flags and
  // freemium limits. No authentication required. Used by the web client to
  // hide/disable parked modules and tune Free-tier behavior in real time.
  const PUBLIC_SYSTEM_FLAGS = [
    'enable_production_reports',
    'enable_fountain_source_view',
    'enable_cloud_storage_modal',
    'enable_production_revisions',
    'enable_beat_board',
    'enable_writers_room',
    'enable_realtime_collab',
    'enable_mcp_pat',
    'watermark_free_pdf',
    'enable_tier_gates',
  ] as const;

  server.get('/api/v1/system/flags', {
    schema: {
      tags: ['System'],
      description: 'Public system feature flags and freemium limits (no auth)',
      response: {
        200: {
          type: 'object',
          additionalProperties: false,
          properties: {
            flags: {
              type: 'object',
              additionalProperties: false,
              properties: {
                enable_production_reports: { type: 'boolean' },
                enable_fountain_source_view: { type: 'boolean' },
                enable_cloud_storage_modal: { type: 'boolean' },
                enable_production_revisions: { type: 'boolean' },
                enable_beat_board: { type: 'boolean' },
                enable_writers_room: { type: 'boolean' },
                enable_realtime_collab: { type: 'boolean' },
                enable_mcp_pat: { type: 'boolean' },
                watermark_free_pdf: { type: 'boolean' },
                enable_tier_gates: { type: 'boolean' },
                free_project_limit: { type: 'integer' },
              },
              required: [
                'enable_production_reports',
                'enable_fountain_source_view',
                'enable_cloud_storage_modal',
                'enable_production_revisions',
                'enable_beat_board',
                'enable_writers_room',
                'enable_realtime_collab',
                'enable_mcp_pat',
                'watermark_free_pdf',
                'enable_tier_gates',
                'free_project_limit',
              ],
            },
          },
          required: ['flags'],
        },
      },
    },
  }, async () => {
    const allSettings = await ResilientStore.getAllSystemSettings();
    const flags: Record<string, boolean | number> = {};
    for (const key of PUBLIC_SYSTEM_FLAGS) {
      flags[key] = Boolean(allSettings[key]);
    }
    flags.free_project_limit =
      typeof allSettings.free_project_limit === 'number' && Number.isInteger(allSettings.free_project_limit)
        ? allSettings.free_project_limit
        : DEFAULT_SYSTEM_SETTINGS.free_project_limit;
    return { flags };
  });

  server.patch<{ Params: { key: string } }>('/api/v1/admin/settings/:key', {
    preHandler: [requireAdmin(['admin', 'super_admin'])],
    schema: {
      tags: ['Admin'],
      description: 'Update a runtime system feature flag or maintenance setting',
    },
  }, async (request, reply) => {
    const key = request.params.key as SystemSettingKey;
    if (!SYSTEM_SETTING_KEYS.includes(key)) {
      return reply.status(400).send({ error: `Unsupported setting key: ${request.params.key}` });
    }

    const bodySchema = z.object({
      value: z.unknown(),
      reason: z.string().trim().min(2).max(300).optional().default('Updated via Admin Console'),
    });
    const parsedBody = bodySchema.safeParse(request.body);
    if (!parsedBody.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsedBody.error.flatten() });
    }

    // Critical platform settings require super_admin
    if (
      (key === 'maintenance_banner' ||
        key === 'ai_tier_limits' ||
        key === 'coming_soon_mode' ||
        key === 'early_access_emails') &&
      request.user!.platformRole !== 'super_admin'
    ) {
      return reply.status(403).send({
        error: `Updating '${key}' requires super_admin privileges.`,
      });
    }

    let validatedValue: any;
    if (
      key === 'allow_public_signups' ||
      key === 'enable_google_oauth' ||
      key === 'enable_ai_copilot' ||
      key === 'coming_soon_mode' ||
      key === 'enable_production_reports' ||
      key === 'enable_fountain_source_view' ||
      key === 'enable_cloud_storage_modal' ||
      key === 'enable_production_revisions' ||
      key === 'enable_beat_board' ||
      key === 'enable_writers_room' ||
      key === 'enable_realtime_collab' ||
      key === 'enable_mcp_pat' ||
      key === 'watermark_free_pdf' ||
      key === 'enable_tier_gates'
    ) {
      const p = z.boolean().safeParse(parsedBody.data.value);
      if (!p.success) return reply.status(400).send({ error: `'${key}' must be a boolean` });
      validatedValue = p.data;
    } else if (key === 'free_project_limit') {
      const p = z.number().int().min(1).max(1000).safeParse(parsedBody.data.value);
      if (!p.success) {
        return reply.status(400).send({ error: `'${key}' must be an integer between 1 and 1000` });
      }
      validatedValue = p.data;
    } else if (key === 'early_access_emails') {
      const p = z.array(z.string().trim().email()).max(500).safeParse(parsedBody.data.value);
      if (!p.success) return reply.status(400).send({ error: 'early_access_emails must be an array of valid emails' });
      validatedValue = Array.from(new Set(p.data.map((e) => e.toLowerCase().trim())));
    } else if (key === 'maintenance_banner') {
      const p = MaintenanceBannerSchema.safeParse(parsedBody.data.value);
      if (!p.success) return reply.status(400).send({ error: 'Invalid maintenance_banner payload' });
      validatedValue = p.data;
    } else if (key === 'ai_tier_limits') {
      const p = AiTierLimitsSchema.safeParse(parsedBody.data.value);
      if (!p.success) return reply.status(400).send({ error: 'Invalid ai_tier_limits payload' });
      validatedValue = p.data;
    }

    const updatedSettings = await ResilientStore.setSystemSetting(
      key,
      validatedValue,
      request.user!.id
    );

    await ResilientStore.recordAdminAuditLog({
      actorUserId: request.user!.id,
      actorEmail: request.user!.email,
      action: `admin.setting.${key}`,
      targetType: 'system_setting',
      targetId: key,
      reason: parsedBody.data.reason,
      metadataJson: { value: validatedValue },
      ipAddress: request.ip || null,
    });

    return { success: true, settings: updatedSettings };
  });

  server.get('/api/v1/admin/billing', {
    preHandler: [requireAdmin()],
    schema: {
      tags: ['Admin'],
      description: 'Get subscription tier distribution, promo grants, and AI spend metrics',
    },
  }, async () => {
    return await ResilientStore.getAdminBillingAndAiSummary();
  });

  server.patch<{ Params: { id: string } }>('/api/v1/admin/users/:id/plan', {
    preHandler: [requireAdmin(['admin', 'super_admin'])],
    schema: {
      tags: ['Admin'],
      description: 'Grant or override user subscription tier, promo expiry, or bonus AI credits',
    },
  }, async (request, reply) => {
    const schema = z.object({
      planTier: PlanTierSchema.optional(),
      planExpiresAt: z.string().datetime().nullable().optional(),
      bonusAiCreditsDelta: z.number().int().min(-100000).max(100000).optional(),
      reason: z.string().trim().min(3, 'A reason is required').max(300),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message || 'Validation failed' });
    }

    const { id } = request.params;
    const { planTier, planExpiresAt, bonusAiCreditsDelta, reason } = parsed.data;

    const target = await ResilientStore.findUserById(id);
    if (!target) {
      return reply.status(404).send({ error: 'User not found' });
    }

    const parsedExpiry =
      planExpiresAt === undefined ? undefined : planExpiresAt === null ? null : new Date(planExpiresAt);

    const updated = await ResilientStore.updateUserPlanAndCredits(id, {
      planTier,
      planExpiresAt: parsedExpiry,
      bonusAiCreditsDelta,
    });

    await ResilientStore.recordAdminAuditLog({
      actorUserId: request.user!.id,
      actorEmail: request.user!.email,
      action: 'admin.user.plan_grant',
      targetType: 'user',
      targetId: id,
      reason,
      metadataJson: {
        targetEmail: target.email,
        previousPlanTier: target.planTier,
        nextPlanTier: updated?.planTier,
        planExpiresAt: updated?.planExpiresAt ? new Date(updated.planExpiresAt).toISOString() : null,
        bonusAiCreditsDelta: bonusAiCreditsDelta || 0,
        nextBonusAiCredits: updated?.bonusAiCredits ?? 0,
      },
      ipAddress: request.ip || null,
    });

    return { success: true, user: updated };
  });

  // ---- MODULE 6: IMMUTABLE AUDIT LOGS & CSV EXPORT ----
  server.get('/api/v1/admin/audit-logs', {
    preHandler: [requireAdmin()],
    schema: {
      tags: ['Admin'],
      description: 'List platform administration audit trail entries',
    },
  }, async (request, reply) => {
    const parsed = AuditLogsQuerySchema.safeParse(request.query || {});
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'Invalid audit-logs query parameters',
        details: parsed.error.flatten(),
      });
    }

    const { limit, offset, action } = parsed.data;
    const result = await ResilientStore.listAdminAuditLogs({ limit, offset, action });

    return {
      logs: result.logs.map((entry) => ({
        id: entry.id,
        actorUserId: entry.actorUserId ?? null,
        actorEmail: entry.actorEmail ?? null,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId ?? null,
        reason: entry.reason ?? null,
        metadataJson: entry.metadataJson ?? null,
        ipAddress: entry.ipAddress ?? null,
        createdAt: entry.createdAt instanceof Date
          ? entry.createdAt.toISOString()
          : new Date(entry.createdAt).toISOString(),
      })),
      total: result.total,
      limit,
      offset,
    };
  });

  server.get('/api/v1/admin/audit-logs/export', {
    preHandler: [requireAdmin()],
    schema: {
      tags: ['Admin'],
      description: 'Export platform administration audit logs as CSV',
    },
  }, async (request, reply) => {
    const action = typeof (request.query as any)?.action === 'string'
      ? (request.query as any).action.trim() || undefined
      : undefined;
    const result = await ResilientStore.listAdminAuditLogs({ limit: 200, offset: 0, action });

    const header = ['id', 'createdAt', 'actorEmail', 'action', 'targetType', 'targetId', 'reason', 'ipAddress'].join(',');
    const rows = result.logs.map((entry) =>
      [
        escapeCsvCell(entry.id),
        escapeCsvCell(entry.createdAt instanceof Date ? entry.createdAt.toISOString() : entry.createdAt),
        escapeCsvCell(entry.actorEmail || entry.actorUserId || ''),
        escapeCsvCell(entry.action),
        escapeCsvCell(entry.targetType),
        escapeCsvCell(entry.targetId || ''),
        escapeCsvCell(entry.reason || ''),
        escapeCsvCell(entry.ipAddress || ''),
      ].join(',')
    );

    const csv = [header, ...rows].join('\r\n');
    reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="openscript-admin-audit-logs.csv"');
    return csv;
  });

  // Public Beta Access Request submission
  server.post('/api/v1/system/beta-request', {
    schema: {
      tags: ['System'],
      description: 'Submit a beta access request when Coming Soon / Private Early Access is enabled',
    },
  }, async (request, reply) => {
    const BetaReqBody = z.object({
      name: z.string().trim().min(1, 'Name is required').max(120),
      email: z.string().trim().email('Valid email is required').max(200),
      note: z.string().trim().max(400).optional(),
    });
    const parsed = BetaReqBody.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Please provide your name and a valid email address.' });
    }
    const result = await ResilientStore.submitBetaAccessRequest(parsed.data);
    return reply.status(result.status === 'already_approved' ? 200 : 201).send(result);
  });

  // Admin: list pending and reviewed beta access requests
  server.get('/api/v1/admin/beta-requests', {
    preHandler: [requireAdmin()],
    schema: {
      tags: ['Admin'],
      description: 'List beta access requests for the Early Access allowlist',
    },
  }, async () => {
    const requests = await ResilientStore.listBetaAccessRequests();
    return { requests };
  });

  // Admin: approve or decline a beta access request
  server.post<{ Params: { id: string } }>('/api/v1/admin/beta-requests/:id/decision', {
    preHandler: [requireAdmin(['super_admin', 'admin'])],
    schema: {
      tags: ['Admin'],
      description: 'Approve or decline a pending beta access request',
    },
  }, async (request, reply) => {
    const DecisionBody = z.object({
      decision: z.enum(['approved', 'declined']),
    });
    const parsed = DecisionBody.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid decision' });
    }

    const updated = await ResilientStore.reviewBetaAccessRequest(
      request.params.id,
      parsed.data.decision,
      request.user?.id,
      request.user?.email
    );
    if (!updated) {
      return reply.status(404).send({ error: 'Beta access request not found' });
    }

    await ResilientStore.recordAdminAuditLog({
      actorUserId: request.user?.id || null,
      actorEmail: request.user?.email || null,
      action: `admin.beta_request.${parsed.data.decision}`,
      targetType: 'beta_access_request',
      targetId: updated.request.email,
      reason: `Beta access request ${parsed.data.decision} for ${updated.request.email}`,
      metadataJson: { requestId: updated.request.id, decision: parsed.data.decision },
      ipAddress: request.ip,
    });

    const notification = parsed.data.decision === 'approved'
      ? await notifyApprovedBetaRequest(updated.request)
      : undefined;
    return { ...updated, notification };
  });

  server.post<{ Params: { id: string } }>('/api/v1/admin/beta-requests/:id/notify', {
    preHandler: [requireAdmin(['super_admin', 'admin'])],
  }, async (request, reply) => {
    const entry = (await ResilientStore.listBetaAccessRequests()).find((r) => r.id === request.params.id);
    if (!entry || entry.status !== 'approved') return reply.status(404).send({ error: 'Approved request not found' });
    const notification = await notifyApprovedBetaRequest(entry);
    return { notification };
  });
};
