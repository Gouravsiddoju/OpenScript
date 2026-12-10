import { FastifyPluginAsync, FastifyReply } from 'fastify';
import { z } from 'zod';
import { requireDocumentAccess } from '../plugins/auth.middleware';
import { SceneLeaseService } from '../services/sceneLease.service';
import { ServiceError } from '../services/sceneRevision.service';

const AcquireLeaseSchema = z.object({
  ttlMs: z.number().int().min(100).max(120_000).optional(),
});

const LeaseTokenBodySchema = z.object({
  leaseToken: z.string().min(1),
  ttlMs: z.number().int().min(100).max(120_000).optional(),
});

function handleLeaseError(reply: FastifyReply, err: unknown) {
  if (err instanceof ServiceError) {
    return reply.status(err.statusCode).send({
      error: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
  }
  throw err;
}

export const sceneLeaseRoutes: FastifyPluginAsync = async (server) => {
  server.get<{ Params: { documentId: string } }>(
    '/api/v1/documents/:documentId/leases',
    { preHandler: [requireDocumentAccess()] },
    async (request, reply) => {
      try {
        return await SceneLeaseService.listActiveLeases(request.params.documentId);
      } catch (err) {
        return handleLeaseError(reply, err);
      }
    }
  );

  server.post<{ Params: { documentId: string; sceneId: string } }>(
    '/api/v1/documents/:documentId/scenes/:sceneId/lease',
    { preHandler: [requireDocumentAccess(['owner', 'co-writer'])] },
    async (request, reply) => {
      const parsed = AcquireLeaseSchema.safeParse(request.body || {});
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      try {
        return await SceneLeaseService.acquireLease({
          documentId: request.params.documentId,
          sceneId: request.params.sceneId,
          userId: request.user!.id,
          displayName: request.user!.displayName || request.user!.email,
          ttlMs: parsed.data.ttlMs,
        });
      } catch (err) {
        return handleLeaseError(reply, err);
      }
    }
  );

  server.patch<{ Params: { documentId: string; sceneId: string } }>(
    '/api/v1/documents/:documentId/scenes/:sceneId/lease',
    { preHandler: [requireDocumentAccess(['owner', 'co-writer'])] },
    async (request, reply) => {
      const parsed = LeaseTokenBodySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      try {
        return await SceneLeaseService.renewLease({
          documentId: request.params.documentId,
          sceneId: request.params.sceneId,
          userId: request.user!.id,
          leaseToken: parsed.data.leaseToken,
          ttlMs: parsed.data.ttlMs,
        });
      } catch (err) {
        return handleLeaseError(reply, err);
      }
    }
  );

  server.delete<{ Params: { documentId: string; sceneId: string } }>(
    '/api/v1/documents/:documentId/scenes/:sceneId/lease',
    { preHandler: [requireDocumentAccess(['owner', 'co-writer'])] },
    async (request, reply) => {
      const parsed = LeaseTokenBodySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      try {
        return await SceneLeaseService.releaseLease({
          documentId: request.params.documentId,
          sceneId: request.params.sceneId,
          userId: request.user!.id,
          leaseToken: parsed.data.leaseToken,
        });
      } catch (err) {
        return handleLeaseError(reply, err);
      }
    }
  );

  server.post<{ Params: { documentId: string; sceneId: string } }>(
    '/api/v1/documents/:documentId/scenes/:sceneId/lease/takeover',
    { preHandler: [requireDocumentAccess(['owner'])] },
    async (request, reply) => {
      const parsed = AcquireLeaseSchema.safeParse(request.body || {});
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      try {
        return await SceneLeaseService.takeoverLease({
          documentId: request.params.documentId,
          sceneId: request.params.sceneId,
          ownerUserId: request.user!.id,
          ownerDisplayName: request.user!.displayName || request.user!.email,
          ttlMs: parsed.data.ttlMs,
        });
      } catch (err) {
        return handleLeaseError(reply, err);
      }
    }
  );
};
