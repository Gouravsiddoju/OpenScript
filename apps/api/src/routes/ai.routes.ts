import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { authenticateToken } from '../plugins/auth.middleware';
import { TierGateService } from '../services/tierGate.service';

const CheckAiQuotaSchema = z.object({
  creditsNeeded: z.number().int().min(1).max(1000).default(1),
});

export const aiRoutes: FastifyPluginAsync = async (server) => {
  // Retrieve authenticated user's current AI quota & usage
  server.get('/api/v1/ai/quota', {
    preHandler: [authenticateToken],
  }, async (request, reply) => {
    const gate = await TierGateService.checkAiQuota(request.user!.id, 0);
    if (!gate.allowed) {
      if (gate.status === 403) {
        return reply.status(403).send(gate.payload);
      }
      return {
        allowed: false,
        ...gate.payload,
        remaining: 0,
      };
    }

    const limit = gate.limit ?? 0;
    const currentUsage = gate.currentUsage ?? 0;
    return {
      allowed: true,
      currentPlan: gate.currentPlan,
      limit,
      currentUsage,
      remaining: Math.max(0, limit - currentUsage),
    };
  });

  // Enforce AI tier quota before executing an AI request
  server.post('/api/v1/ai/quota/check', {
    preHandler: [authenticateToken],
  }, async (request, reply) => {
    const parsed = CheckAiQuotaSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }

    const gate = await TierGateService.checkAiQuota(request.user!.id, parsed.data.creditsNeeded);
    if (!gate.allowed) {
      return reply.status(gate.status).send(gate.payload);
    }

    const limit = gate.limit ?? 0;
    const currentUsage = gate.currentUsage ?? 0;
    return {
      allowed: true,
      currentPlan: gate.currentPlan,
      limit,
      currentUsage,
      remaining: Math.max(0, limit - currentUsage),
    };
  });
};
