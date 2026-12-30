import { FastifyPluginAsync, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { requireDocumentAccess } from '../plugins/auth.middleware';
import { WorkingCopyService } from '../services/workingCopy.service';
import { ServiceError } from '../services/sceneRevision.service';
import { TierGateService } from '../services/tierGate.service';

const SaveSchema = z.object({ expectedVersion: z.number().int().min(1), content: z.array(z.unknown()).max(50000) });
const DecisionSchema = z.object({ expectedVersion: z.number().int().min(1), changeId: z.string().min(1).max(100), decision: z.enum(['accepted', 'rejected']) });

function requireVerifiedRole(role: string) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.user || request.userRole !== role) return reply.status(403).send({ error: 'Verified project role required' });
  };
}

export const workingCopyRoutes: FastifyPluginAsync = async (server) => {
  server.setErrorHandler((error, _request, reply) => {
    if (error instanceof ServiceError) return reply.status(error.statusCode).send({ error: error.message, details: error.details });
    throw error;
  });
  server.post<{ Params: { documentId: string } }>('/api/v1/documents/:documentId/working-copy/open', {
    preHandler: [requireDocumentAccess(['co-writer']), requireVerifiedRole('co-writer')],
  }, async (request) => ({ copy: await WorkingCopyService.open(request.params.documentId, request.user!.id, request.user!.displayName || request.user!.email) }));

  server.put<{ Params: { documentId: string } }>('/api/v1/documents/:documentId/working-copy', {
    preHandler: [requireDocumentAccess(['co-writer']), requireVerifiedRole('co-writer')],
  }, async (request, reply) => {
    const parsed = SaveSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Invalid working copy' });
    return { copy: await WorkingCopyService.save(request.params.documentId, request.user!.id, parsed.data.expectedVersion, parsed.data.content) };
  });

  server.get<{ Params: { documentId: string } }>('/api/v1/documents/:documentId/working-copies', {
    preHandler: [requireDocumentAccess(['owner']), requireVerifiedRole('owner')],
  }, async (request) => ({ copies: await WorkingCopyService.list(request.params.documentId) }));

  server.get<{ Params: { documentId: string } }>('/api/v1/documents/:documentId/working-copy-history', {
    preHandler: [requireDocumentAccess(['owner']), requireVerifiedRole('owner')],
  }, async (request) => ({ history: await WorkingCopyService.history(request.params.documentId) }));

  server.post<{ Params: { documentId: string; copyId: string; historyId: string } }>(
    '/api/v1/documents/:documentId/working-copies/:copyId/history/:historyId/restore', {
      preHandler: [requireDocumentAccess(['owner']), requireVerifiedRole('owner')],
    }, async (request, reply) => {
      const gate = await TierGateService.checkActiveCoWritingGateByDocument(request.params.documentId);
      if (!gate.allowed) return reply.status(gate.status).send(gate.payload);
      return WorkingCopyService.restore(request.params.documentId, request.params.copyId, request.params.historyId, request.user!.id);
    });

  server.post<{ Params: { documentId: string; copyId: string } }>('/api/v1/documents/:documentId/working-copies/:copyId/review', {
    preHandler: [requireDocumentAccess(['owner']), requireVerifiedRole('owner')],
  }, async (request, reply) => {
    const parsed = DecisionSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Invalid review' });
    const gate = await TierGateService.checkActiveCoWritingGateByDocument(request.params.documentId);
    if (!gate.allowed) return reply.status(gate.status).send(gate.payload);
    return WorkingCopyService.decide(request.params.documentId, request.params.copyId, request.user!.id, parsed.data.changeId, parsed.data.decision === 'accepted', parsed.data.expectedVersion);
  });
};
