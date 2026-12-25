import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { authenticateToken } from '../plugins/auth.middleware';
import { PAT_SCOPES, PatService } from '../services/pat.service';
import { ResilientStore } from '../services/store.service';

const CreatePatSchema = z.object({
  name: z.string().min(1).max(80),
  scopes: z.array(z.enum(PAT_SCOPES)).min(1),
  allowedProjectIds: z.array(z.string().min(1)).nullable().optional(),
  expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
});

export const patRoutes: FastifyPluginAsync = async (server) => {
  // List current user's Personal Access Tokens (Session JWT only — never PAT)
  server.get('/api/v1/tokens', {
    preHandler: [authenticateToken],
    schema: {
      tags: ['Authentication'],
      description: 'List Personal Access Tokens for the signed-in user',
    },
  }, async (request) => {
    const tokens = await PatService.listTokens(request.user!.id);
    return { tokens };
  });

  // Create a new Personal Access Token (returns raw token ONCE)
  server.post('/api/v1/tokens', {
    preHandler: [authenticateToken],
    schema: {
      tags: ['Authentication'],
      description: 'Create a scoped Personal Access Token for AI / MCP access',
    },
  }, async (request, reply) => {
    const settings = await ResilientStore.getAllSystemSettings();
    if (!settings.enable_mcp_pat) {
      return reply.status(403).send({
        error: 'AI MCP & PAT access is currently disabled by platform administrators.',
        code: 'MCP_PAT_DISABLED',
      });
    }

    const parsed = CreatePatSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid token request', details: parsed.error.flatten() });
    }

    try {
      const { token, record } = await PatService.createToken({
        userId: request.user!.id,
        name: parsed.data.name,
        scopes: parsed.data.scopes,
        allowedProjectIds: parsed.data.allowedProjectIds ?? null,
        expiresInDays: parsed.data.expiresInDays ?? null,
      });
      return reply.status(201).send({ token, record });
    } catch (err: any) {
      return reply.status(400).send({ error: err?.message || 'Failed to create token' });
    }
  });

  // Revoke a Personal Access Token
  server.delete<{ Params: { id: string } }>('/api/v1/tokens/:id', {
    preHandler: [authenticateToken],
    schema: {
      tags: ['Authentication'],
      description: 'Revoke a Personal Access Token',
    },
  }, async (request, reply) => {
    const revoked = await PatService.revokeToken(request.user!.id, request.params.id);
    if (!revoked) {
      return reply.status(404).send({ error: 'Token not found' });
    }
    return { success: true };
  });
};
