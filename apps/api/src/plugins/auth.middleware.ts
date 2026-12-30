import { FastifyRequest, FastifyReply } from 'fastify';
import { PlatformRole, CURRENT_TERMS_VERSION, isPlatformAdminRole } from '@openscript/screenplay-schema';
import { AuthService } from '../services/auth.service';
import { ResilientStore, InMemUser } from '../services/store.service';
import {
  BRIDGE_HEADERS,
  BridgedActorIdentity,
  verifyBridgeHeaders,
} from '../services/adminTargets.service';

declare module 'fastify' {
  interface FastifyRequest {
    user?: InMemUser;
    userRole?: string;
    noteRecord?: any;
    bridgedActor?: BridgedActorIdentity;
  }
}

async function verifySessionToken(
  request: FastifyRequest,
  reply: FastifyReply,
  skipTermsCheck: boolean
) {
  const authHeader = request.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return reply.status(401).send({ error: 'Unauthorized: Missing or invalid Authorization header' });
  }

  const rawToken = authHeader.substring(7);
  const tokenHash = AuthService.hashToken(rawToken);

  const session = await ResilientStore.findSession(tokenHash);
  if (!session || new Date() > new Date(session.expiresAt)) {
    return reply.status(401).send({ error: 'Unauthorized: Session expired or invalid' });
  }

  const user = await ResilientStore.findUserById(session.userId);
  if (!user) {
    return reply.status(401).send({ error: 'Unauthorized: User not found' });
  }

  if (user.status === 'suspended') {
    return reply.status(403).send({
      error: 'Account suspended. Contact OpenScript support.',
      code: 'ACCOUNT_SUSPENDED',
    });
  }

  if (user.mustChangePassword) {
    return reply.status(403).send({
      error: 'Mandatory step: Please set your permanent password using the setup link sent to your email before accessing OpenScript.',
      code: 'PASSWORD_SETUP_REQUIRED',
    });
  }

  if (!skipTermsCheck && !isPlatformAdminRole(user.platformRole) && user.acceptedTermsVersion !== CURRENT_TERMS_VERSION) {
    return reply.status(403).send({
      error: 'You must accept the current Terms of Service and Privacy Policy to continue.',
      code: 'TERMS_ACCEPTANCE_REQUIRED',
      requiredVersion: CURRENT_TERMS_VERSION,
    });
  }

  request.user = user;
}

export async function authenticateToken(request: FastifyRequest, reply: FastifyReply) {
  return verifySessionToken(request, reply, false);
}

export function requireAdmin(allowedRoles?: Exclude<PlatformRole, 'user'>[]) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const hasBridgeSig = Boolean(request.headers[BRIDGE_HEADERS.signature]);
    if (hasBridgeSig) {
      const verified = verifyBridgeHeaders({
        headers: request.headers as Record<string, string | string[] | undefined>,
        method: request.method,
        pathWithQuery: request.url,
      });
      if (!verified.valid) {
        return reply.status(403).send({
          error: `Forbidden: ${verified.reason}`,
          code: 'ADMIN_BRIDGE_REJECTED',
        });
      }

      if (
        allowedRoles &&
        allowedRoles.length > 0 &&
        !allowedRoles.includes(verified.actor.platformRole)
      ) {
        return reply.status(403).send({ error: 'Forbidden: Insufficient platform administrator role' });
      }

      const localUser = await ResilientStore.findUserByEmail(verified.actor.actorEmail);
      request.bridgedActor = verified.actor;
      request.user = {
        id: localUser?.id || verified.actor.actorId,
        email: verified.actor.actorEmail,
        displayName: localUser?.displayName || verified.actor.actorDisplayName,
        passwordHash: '',
        role: 'owner',
        platformRole: verified.actor.platformRole,
        status: 'active',
        suspendedReason: null,
        planTier: localUser?.planTier || 'studio',
        planExpiresAt: null,
        bonusAiCredits: 0,
        mustChangePassword: false,
        acceptedTermsVersion: localUser?.acceptedTermsVersion ?? CURRENT_TERMS_VERSION,
        acceptedTermsAt: localUser?.acceptedTermsAt ?? null,
        lastLoginAt: null,
        createdAt: new Date(),
      };
      return;
    }

    await verifySessionToken(request, reply, true);
    if (reply.sent || !request.user) return;

    const platformRole = request.user.platformRole || 'user';
    if (!isPlatformAdminRole(platformRole)) {
      return reply.status(403).send({ error: 'Forbidden: Platform administrator privileges required' });
    }

    if (
      allowedRoles &&
      allowedRoles.length > 0 &&
      !allowedRoles.includes(platformRole as Exclude<PlatformRole, 'user'>)
    ) {
      return reply.status(403).send({ error: 'Forbidden: Insufficient platform administrator role' });
    }
  };
}

export function requireProjectAccess(allowedRoles?: string[]) {
  return async (request: FastifyRequest<{ Params: { id?: string; projectId?: string } }>, reply: FastifyReply) => {
    const targetProjectId = request.params.projectId || request.params.id;

    // Default sandbox workspace
    if (!targetProjectId || targetProjectId === '00000000-0000-0000-0000-000000000000') {
      return;
    }

    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return reply.status(401).send({ error: 'Unauthorized: Authorization header required to access this screenplay project' });
    }

    await authenticateToken(request, reply);
    if (reply.sent) return;

    if (request.user) {
      const { hasAccess, role } = await ResilientStore.checkProjectAccess(targetProjectId, request.user.id, request.user.email);
      if (!hasAccess) {
        return reply.status(403).send({ error: 'Forbidden: Access to this screenplay is restricted to verified project members' });
      }
      const resolvedRole = role || 'reader';
      if (allowedRoles && !allowedRoles.includes(resolvedRole)) {
        return reply.status(403).send({ error: `Forbidden: Action requires one of roles: ${allowedRoles.join(', ')}` });
      }
      request.userRole = resolvedRole;
    }
  };
}

export function requireDocumentAccess(allowedRoles?: string[]) {
  return async (request: FastifyRequest<{ Params: { id?: string; documentId?: string } }>, reply: FastifyReply) => {
    const docId = request.params.documentId || request.params.id;
    if (!docId) return;

    const doc = await ResilientStore.getDocument(docId);
    if (!doc) {
      // Require valid session even before 404 to prevent unauthenticated enumeration
      const authHeader = request.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return reply.status(401).send({ error: 'Unauthorized: Authorization header required to access this screenplay document' });
      }
      await authenticateToken(request, reply);
      if (reply.sent) return;
      return; // Let the downstream route handler return 404
    }

    if (doc.projectId === '00000000-0000-0000-0000-000000000000') {
      return;
    }

    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return reply.status(401).send({ error: 'Unauthorized: Authorization header required to access this screenplay document' });
    }

    await authenticateToken(request, reply);
    if (reply.sent) return;

    if (request.user) {
      const { hasAccess, role } = await ResilientStore.checkProjectAccess(doc.projectId, request.user.id, request.user.email);
      if (!hasAccess) {
        return reply.status(403).send({ error: 'Forbidden: Access to this screenplay document is restricted to verified project members' });
      }
      const resolvedRole = role || 'reader';
      if (allowedRoles && !allowedRoles.includes(resolvedRole)) {
        return reply.status(403).send({ error: `Forbidden: Action requires one of roles: ${allowedRoles.join(', ')}` });
      }
      request.userRole = resolvedRole;
    }
  };
}

export function requireNoteAccess(allowedRoles?: string[]) {
  return async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    await authenticateToken(request, reply);
    if (reply.sent) return;

    const note = await ResilientStore.getNoteById(request.params.id);
    if (!note) {
      return reply.status(404).send({ error: 'Note not found' });
    }
    request.noteRecord = note;

    const doc = await ResilientStore.getDocument(note.documentId);
    if (!doc) {
      return reply.status(404).send({ error: 'Document not found' });
    }

    if (doc.projectId === '00000000-0000-0000-0000-000000000000') {
      request.userRole = 'owner';
      return;
    }

    if (request.user) {
      const { hasAccess, role } = await ResilientStore.checkProjectAccess(doc.projectId, request.user.id, request.user.email);
      if (!hasAccess) {
        return reply.status(403).send({ error: 'Forbidden: Access to this note is restricted to verified project members' });
      }
      const resolvedRole = role || 'reader';
      if (allowedRoles && !allowedRoles.includes(resolvedRole)) {
        return reply.status(403).send({ error: `Forbidden: Role '${resolvedRole}' cannot perform this note action` });
      }
      request.userRole = resolvedRole;
    }
  };
}
