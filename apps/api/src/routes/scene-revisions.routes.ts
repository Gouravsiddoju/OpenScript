import { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { authenticateToken, requireDocumentAccess } from '../plugins/auth.middleware';
import { ResilientStore } from '../services/store.service';
import { SceneRevisionService, ServiceError } from '../services/sceneRevision.service';
import { TierGateService } from '../services/tierGate.service';

const CreateTakeSchema = z.object({
  sceneId: z.string().uuid(),
  label: z.string().min(1).max(160),
  description: z.string().max(1000).optional(),
  blocksJson: z.array(z.any()).min(1),
  baseSceneVersion: z.number().int().min(1).optional(),
  baseSceneHash: z.string().optional(),
  idempotencyKey: z.string().min(1).max(128).optional(),
});

const UpdateTakeSchema = z.object({
  label: z.string().min(1).max(160).optional(),
  description: z.string().max(1000).optional(),
  blocksJson: z.array(z.any()).min(1).optional(),
  expectedUpdatedAt: z.string().optional(),
});

const ReviewTakeSchema = z.object({
  decision: z.enum(['accepted', 'rejected']),
  comment: z.string().max(1000).optional(),
});

const PromoteTakeSchema = z.object({
  expectedSceneVersion: z.number().int().min(1),
  idempotencyKey: z.string().min(1).max(128),
});

const RollbackSceneSchema = z.object({
  snapshotId: z.string().uuid(),
  expectedSceneVersion: z.number().int().min(1),
  idempotencyKey: z.string().min(1).max(128),
});

const ChangeCollabModeSchema = z.object({
  mode: z.enum(['revisions', 'live']),
  expectedModeVersion: z.number().int().min(1),
});

function handleServiceError(reply: FastifyReply, err: unknown) {
  if (err instanceof ServiceError) {
    return reply.status(err.statusCode).send({
      error: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
  }
  throw err;
}

function requireRevisionAccess(allowedRoles?: string[]) {
  return async (request: FastifyRequest<{ Params: { revisionId: string } }>, reply: FastifyReply) => {
    await authenticateToken(request, reply);
    if (reply.sent) return;
    if (!request.user) {
      return reply.status(401).send({ error: 'Unauthorized' });
    }

    try {
      const take = await SceneRevisionService.getTake(request.params.revisionId);
      const doc = await ResilientStore.getDocument(take.documentId);
      if (!doc) {
        return reply.status(404).send({ error: 'Parent document not found' });
      }
      if (doc.projectId !== '00000000-0000-0000-0000-000000000000') {
        const { hasAccess, role } = await ResilientStore.checkProjectAccess(
          doc.projectId,
          request.user.id,
          request.user.email
        );
        if (!hasAccess) {
          return reply.status(403).send({ error: 'Forbidden: Project membership required' });
        }
        const resolvedRole = role || 'reader';
        if (allowedRoles && !allowedRoles.includes(resolvedRole)) {
          return reply.status(403).send({
            error: `Forbidden: Action requires one of roles: ${allowedRoles.join(', ')}`,
          });
        }
        request.userRole = resolvedRole;
      } else {
        request.userRole = 'owner';
      }
    } catch (err) {
      return handleServiceError(reply, err);
    }
  };
}

export const sceneRevisionRoutes: FastifyPluginAsync = async (server) => {
  // Get collaboration mode for a document
  server.get<{ Params: { documentId: string } }>('/api/v1/documents/:documentId/collab-mode', {
    preHandler: [requireDocumentAccess()],
  }, async (request, reply) => {
    try {
      return await SceneRevisionService.getCollabMode(request.params.documentId);
    } catch (err) {
      return handleServiceError(reply, err);
    }
  });

  // Change collaboration mode (Owner only)
  server.patch<{ Params: { documentId: string } }>('/api/v1/documents/:documentId/collab-mode', {
    preHandler: [requireDocumentAccess(['owner'])],
  }, async (request, reply) => {
    const parsed = ChangeCollabModeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }
    if (parsed.data.mode === 'live') return reply.status(409).send({ error: 'Collaborators edit working copies. Live editing of the main script is disabled.' });
    try {
      return await SceneRevisionService.changeCollabMode(
        request.params.documentId,
        request.user!.id,
        parsed.data.mode,
        parsed.data.expectedModeVersion
      );
    } catch (err) {
      return handleServiceError(reply, err);
    }
  });

  // List Takes for a document
  server.get<{
    Params: { documentId: string };
    Querystring: { sceneId?: string; status?: string; authorId?: string };
  }>('/api/v1/documents/:documentId/scene-revisions', {
    preHandler: [requireDocumentAccess()],
  }, async (request, reply) => {
    try {
      return await SceneRevisionService.listTakes(request.params.documentId, request.query || {});
    } catch (err) {
      return handleServiceError(reply, err);
    }
  });

  // Create a Take for a scene (Owner or Co-Writer)
  server.post<{ Params: { documentId: string } }>('/api/v1/documents/:documentId/scene-revisions', {
    preHandler: [requireDocumentAccess(['owner', 'co-writer'])],
  }, async (request, reply) => {
    const parsed = CreateTakeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }
    try {
      const take = await SceneRevisionService.createTake({
        documentId: request.params.documentId,
        sceneId: parsed.data.sceneId,
        authorId: request.user!.id,
        authorDisplayName: request.user!.displayName || request.user!.email,
        label: parsed.data.label,
        description: parsed.data.description,
        blocksJson: parsed.data.blocksJson,
        baseSceneVersion: parsed.data.baseSceneVersion,
        baseSceneHash: parsed.data.baseSceneHash,
        idempotencyKey: parsed.data.idempotencyKey,
      });
      return reply.status(201).send({ take });
    } catch (err) {
      return handleServiceError(reply, err);
    }
  });

  // Get a single Take with canonical comparison blocks
  server.get<{ Params: { revisionId: string } }>('/api/v1/scene-revisions/:revisionId', {
    preHandler: [requireRevisionAccess()],
  }, async (request, reply) => {
    try {
      const take = await SceneRevisionService.getTake(request.params.revisionId);
      return { take };
    } catch (err) {
      return handleServiceError(reply, err);
    }
  });

  // Update a draft Take (Author or Owner)
  server.patch<{ Params: { revisionId: string } }>('/api/v1/scene-revisions/:revisionId', {
    preHandler: [requireRevisionAccess(['owner', 'co-writer'])],
  }, async (request, reply) => {
    const parsed = UpdateTakeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }
    try {
      const take = await SceneRevisionService.updateTake({
        revisionId: request.params.revisionId,
        actorUserId: request.user!.id,
        actorRole: request.userRole || 'co-writer',
        ...parsed.data,
      });
      return { take };
    } catch (err) {
      return handleServiceError(reply, err);
    }
  });

  // Submit a draft Take for Owner review
  server.post<{ Params: { revisionId: string } }>('/api/v1/scene-revisions/:revisionId/submit', {
    preHandler: [requireRevisionAccess(['owner', 'co-writer'])],
  }, async (request, reply) => {
    try {
      const take = await SceneRevisionService.submitTake(
        request.params.revisionId,
        request.user!.id,
        request.userRole || 'co-writer'
      );
      return { take };
    } catch (err) {
      return handleServiceError(reply, err);
    }
  });

  // Accept or Reject a Take (Owner only)
  server.post<{ Params: { revisionId: string } }>('/api/v1/scene-revisions/:revisionId/review', {
    preHandler: [requireRevisionAccess(['owner'])],
  }, async (request, reply) => {
    const parsed = ReviewTakeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }
    try {
      const existing = await SceneRevisionService.getTake(request.params.revisionId);
      const gate = await TierGateService.checkActiveCoWritingGateByDocument(existing.documentId);
      if (!gate.allowed) {
        return reply.status(gate.status).send(gate.payload);
      }
      const take = await SceneRevisionService.reviewTake(
        request.params.revisionId,
        request.user!.id,
        parsed.data.decision,
        parsed.data.comment
      );
      return { take };
    } catch (err) {
      return handleServiceError(reply, err);
    }
  });

  // Promote a Take into the canonical screenplay (Owner only, atomic + snapshot + idempotent)
  server.post<{ Params: { revisionId: string } }>('/api/v1/scene-revisions/:revisionId/promote', {
    preHandler: [requireRevisionAccess(['owner'])],
  }, async (request, reply) => {
    const parsed = PromoteTakeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }
    try {
      const existing = await SceneRevisionService.getTake(request.params.revisionId);
      const gate = await TierGateService.checkActiveCoWritingGateByDocument(existing.documentId);
      if (!gate.allowed) {
        return reply.status(gate.status).send(gate.payload);
      }
      return await SceneRevisionService.promoteTake({
        revisionId: request.params.revisionId,
        ownerUserId: request.user!.id,
        expectedSceneVersion: parsed.data.expectedSceneVersion,
        idempotencyKey: parsed.data.idempotencyKey,
      });
    } catch (err) {
      return handleServiceError(reply, err);
    }
  });

  // List immutable snapshots for a scene
  server.get<{ Params: { documentId: string; sceneId: string } }>(
    '/api/v1/documents/:documentId/scenes/:sceneId/snapshots',
    { preHandler: [requireDocumentAccess()] },
    async (request, reply) => {
      try {
        const gate = await TierGateService.checkActiveCoWritingGateByDocument(request.params.documentId);
        if (!gate.allowed) {
          return reply.status(gate.status).send(gate.payload);
        }
        return await SceneRevisionService.listSnapshots(request.params.documentId, request.params.sceneId);
      } catch (err) {
        return handleServiceError(reply, err);
      }
    }
  );

  // Rollback a scene to an immutable snapshot (Owner only, idempotent)
  server.post<{ Params: { documentId: string; sceneId: string } }>(
    '/api/v1/documents/:documentId/scenes/:sceneId/rollback',
    { preHandler: [requireDocumentAccess(['owner'])] },
    async (request, reply) => {
      const parsed = RollbackSceneSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      try {
        const gate = await TierGateService.checkActiveCoWritingGateByDocument(request.params.documentId);
        if (!gate.allowed) {
          return reply.status(gate.status).send(gate.payload);
        }
        return await SceneRevisionService.rollbackScene({
          documentId: request.params.documentId,
          sceneId: request.params.sceneId,
          snapshotId: parsed.data.snapshotId,
          ownerUserId: request.user!.id,
          expectedSceneVersion: parsed.data.expectedSceneVersion,
          idempotencyKey: parsed.data.idempotencyKey,
        });
      } catch (err) {
        return handleServiceError(reply, err);
      }
    }
  );
};
