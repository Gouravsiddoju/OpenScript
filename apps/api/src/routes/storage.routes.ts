import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { CloudStorageService } from '../services/cloudStorage.service';
import { authenticateToken, requireProjectAccess } from '../plugins/auth.middleware';
import { ResilientStore } from '../services/store.service';

const BackupPayloadSchema = z.object({
  projectId: z.string().min(1),
  filename: z.string().min(1),
  content: z.string(),
  contentType: z.string().optional().default('application/json'),
  metadata: z.record(z.string(), z.string()).optional(),
});

export const storageRoutes: FastifyPluginAsync = async (server) => {
  // 1. Storage Status
  server.get('/api/v1/storage/status', {
    schema: {
      tags: ['Cloud Storage'],
      description: 'Get public storage provider status without exposing infrastructure details',
      response: {
        200: {
          type: 'object',
          additionalProperties: false,
          properties: {
            configured: { type: 'boolean' },
            provider: { type: 'string', enum: ['s3', 'r2', 'minio', 'local'] },
          },
          required: ['configured', 'provider'],
        },
      },
    },
  }, async (_request, reply) => {
    const { configured, provider } = CloudStorageService.getStatus();
    return reply.send({ configured, provider });
  });

  // 2. Upload / Save Backup (Isolated & Protected)
  server.post('/api/v1/storage/backup', {
    schema: {
      tags: ['Cloud Storage'],
      description: 'Upload screenplay backup or snapshot to cloud storage',
    },
    preHandler: [authenticateToken],
  }, async (request, reply) => {
    const parseResult = BackupPayloadSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parseResult.error.flatten() });
    }

    const { projectId, filename, content, contentType, metadata } = parseResult.data;

    if (projectId !== '00000000-0000-0000-0000-000000000000' && request.user) {
      const { hasAccess, role } = await ResilientStore.checkProjectAccess(projectId, request.user.id, request.user.email);
      if (!hasAccess) {
        return reply.status(403).send({ error: 'Forbidden: Access to this project storage is restricted to members' });
      }
      if (role === 'reader' || role === 'commenter' || role === 'guest') {
        return reply.status(403).send({ error: 'Forbidden: Read-only collaborators cannot create backups' });
      }
    }

    try {
      const backupItem = await CloudStorageService.saveBackup(
        projectId,
        filename,
        content,
        contentType,
        metadata
      );
      return reply.status(201).send({ success: true, backup: backupItem });
    } catch (err: any) {
      server.log.error(err);
      return reply.status(500).send({ error: 'Failed to save cloud backup', message: err.message });
    }
  });

  // 3. List Backups for Project (Protected)
  server.get('/api/v1/storage/backups/:projectId', {
    schema: {
      tags: ['Cloud Storage'],
      description: 'List all cloud backups for a specific screenplay project',
    },
    preHandler: [requireProjectAccess()],
  }, async (request, reply) => {
    const { projectId } = request.params as { projectId: string };
    try {
      const backups = await CloudStorageService.listBackups(projectId);
      return reply.send({ backups });
    } catch (err: any) {
      server.log.error(err);
      return reply.status(500).send({ error: 'Failed to list backups', message: err.message });
    }
  });

  // 4. Download / Fetch Backup Content (Protected & Path-Traversal Guarded)
  server.get('/api/v1/storage/content/*', {
    schema: {
      tags: ['Cloud Storage'],
      description: 'Fetch snapshot file content directly',
    },
    preHandler: [authenticateToken],
  }, async (request, reply) => {
    const rawKey = (request.params as any)['*'];
    if (!rawKey) {
      return reply.status(400).send({ error: 'Missing object key' });
    }

    let key = rawKey;
    try {
      key = decodeURIComponent(rawKey);
    } catch {
      return reply.status(400).send({ error: 'Invalid object key' });
    }

    const safePath = CloudStorageService.resolveSafeLocalPath(key);
    if (!safePath) {
      return reply.status(400).send({ error: 'Invalid object key' });
    }

    // Derive owning projectId from key ("projects/<projectId>/..." or "<projectId>/...")
    const segments = key.replace(/\\/g, '/').replace(/^\/+/, '').split('/').filter(Boolean);
    const projectId = segments[0] === 'projects' ? segments[1] : segments[0];
    if (projectId && projectId !== '00000000-0000-0000-0000-000000000000' && request.user) {
      const { hasAccess } = await ResilientStore.checkProjectAccess(projectId, request.user.id, request.user.email);
      if (!hasAccess) {
        return reply.status(403).send({ error: 'Forbidden: Access to this backup file is restricted to project members' });
      }
    }

    try {
      const content = await CloudStorageService.getBackupContent(key);
      if (!content) {
        return reply.status(404).send({ error: 'Backup not found' });
      }

      if (key.endsWith('.pdf')) {
        reply.header('Content-Type', 'application/pdf');
      } else if (key.endsWith('.fdx')) {
        reply.header('Content-Type', 'application/xml');
      } else if (key.endsWith('.fountain')) {
        reply.header('Content-Type', 'text/plain');
      } else {
        reply.header('Content-Type', 'application/json');
      }

      const rawBasename = segments[segments.length - 1] || 'backup';
      const safeBasename = rawBasename.replace(/[^a-zA-Z0-9._-]/g, '_');
      reply.header('Content-Disposition', `attachment; filename="${safeBasename}"`);
      return reply.send(content);
    } catch (err: any) {
      server.log.error(err);
      return reply.status(500).send({ error: 'Failed to download backup' });
    }
  });
};
