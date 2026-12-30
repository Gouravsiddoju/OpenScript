import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { ResilientStore } from '../services/store.service';
import { TierGateService } from '../services/tierGate.service';
import { authenticateToken, requireProjectAccess } from '../plugins/auth.middleware';

const CreateProjectSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().min(1, 'Project name is required'),
  description: z.string().optional(),
});

export const projectRoutes: FastifyPluginAsync = async (server) => {
  // List all projects strictly scoped to the authenticated user
  server.get('/api/v1/projects', {
    preHandler: [authenticateToken],
  }, async (request) => {
    const list = await ResilientStore.listProjects(request.user!.id);
    return { projects: list };
  });

  // Create new project (Protected; ownerId strictly derived from authenticated session)
  server.post('/api/v1/projects', {
    preHandler: [authenticateToken],
  }, async (request, reply) => {
    const parseResult = CreateProjectSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parseResult.error.flatten() });
    }

    const { id, name, description } = parseResult.data;
    const gate = await TierGateService.checkProjectCreationLimit(request.user!.id);
    if (!gate.allowed) {
      return reply.status(gate.status).send(gate.payload);
    }

    const newProject = await ResilientStore.createProject(name, description, request.user!.id, id);

    return reply.status(201).send({ project: newProject });
  });

  // Get project by ID (Isolated & Protected)
  server.get<{ Params: { id: string } }>('/api/v1/projects/:id', {
    preHandler: [requireProjectAccess()],
  }, async (request, reply) => {
    const { id } = request.params;
    const project = await ResilientStore.getProject(id);

    if (!project) {
      return reply.status(404).send({ error: 'Project not found' });
    }

    const projectDocs = await ResilientStore.getProjectDocuments(id);
    return { project, documents: projectDocs };
  });

  // Update project metadata (Protected: owners and co-writers only)
  server.patch<{ Params: { id: string }; Body: { name?: string; description?: string } }>('/api/v1/projects/:id', {
    preHandler: [requireProjectAccess(['owner', 'co-writer'])],
  }, async (request, reply) => {
    const { id } = request.params;
    const { name, description } = request.body || {};
    const updated = await ResilientStore.updateProject(id, name || '', description);
    if (!updated) {
      return reply.status(404).send({ error: 'Project not found' });
    }
    return { success: true, project: updated };
  });

  // Delete project and cascading documents (Protected: owner only)
  server.delete<{ Params: { id: string } }>('/api/v1/projects/:id', {
    preHandler: [requireProjectAccess(['owner'])],
  }, async (request) => {
    const { id } = request.params;
    await ResilientStore.deleteProject(id);
    return { success: true, message: 'Project deleted successfully' };
  });
};
