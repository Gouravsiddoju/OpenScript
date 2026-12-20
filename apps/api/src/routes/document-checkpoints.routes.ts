import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { ResilientStore, memStore } from '../services/store.service';
import { requireDocumentAccess } from '../plugins/auth.middleware';
import { documentRevisions, documents, db } from '@openscript/database';
import { eq, desc, and } from 'drizzle-orm';
import { PlanTier } from '@openscript/screenplay-schema';

const CreateCheckpointSchema = z.object({
  name: z.string().min(1).max(100).default('Checkpoint'),
});

export const documentCheckpointsRoutes: FastifyPluginAsync = async (server) => {
  // List checkpoints for a document (Protected)
  server.get<{ Params: { id: string } }>('/api/v1/documents/:id/checkpoints', {
    preHandler: [requireDocumentAccess()],
  }, async (request, reply) => {
    const { id } = request.params;
    const doc = await ResilientStore.getDocument(id);
    if (!doc) {
      return reply.status(404).send({ error: 'Document not found' });
    }

    let rows: any[] = [];
    if (ResilientStore.isDatabaseConnected()) {
      try {
        rows = await db.query.documentRevisions.findMany({
          where: eq(documentRevisions.documentId, id),
          orderBy: [desc(documentRevisions.createdAt)],
        });
      } catch { /* fall through to memory store */ }
    }
    if (rows.length === 0) {
      rows = (memStore.documentRevisions.get(id) || []).slice().sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }

    return { checkpoints: rows.map((r) => ({
      id: r.id,
      documentId: r.documentId,
      revisionNumber: r.revisionNumber,
      name: (r.reason || `Revision ${r.revisionNumber}`).replace(/^Checkpoint:\s*/, ''),
      reason: r.reason || null,
      createdBy: r.createdBy,
      createdAt: r.createdAt,
      contentSnapshot: r.contentSnapshot,
    }))};
  });

  // Create a named checkpoint (Protected: Pro/Studio only)
  server.post<{ Params: { id: string }; Body: { name?: string } }>('/api/v1/documents/:id/checkpoints', {
    preHandler: [requireDocumentAccess()],
  }, async (request, reply) => {
    const { id } = request.params;
    const user = request.user;
    const planTier = (user?.planTier as PlanTier | undefined) || 'free';

    if (planTier !== 'pro' && planTier !== 'studio') {
      return reply.status(403).send({
        error: 'Forbidden: Draft Checkpoints require a Pro Writer or Co-Write Room plan.',
        code: 'CHECKPOINT_PLAN_REQUIRED',
      });
    }

    const doc = await ResilientStore.getDocument(id);
    if (!doc) {
      return reply.status(404).send({ error: 'Document not found' });
    }

    const parseResult = CreateCheckpointSchema.safeParse(request.body || {});
    if (!parseResult.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parseResult.error.flatten() });
    }

    const { name } = parseResult.data;
    const now = new Date();
    const checkpointReason = `Checkpoint: ${name}`;

    let checkpoint: any;
    if (ResilientStore.isDatabaseConnected()) {
      try {
        const [inserted] = await db.insert(documentRevisions).values({
          documentId: id,
          revisionNumber: doc.revisionNumber,
          contentSnapshot: doc.contentJson,
          createdBy: user?.id || null,
          createdAt: now,
          reason: checkpointReason,
        }).returning();
        checkpoint = inserted;
      } catch (err: any) {
        server.log.error(err);
        return reply.status(500).send({ error: 'Failed to create checkpoint' });
      }
    } else {
      const memRevisions = memStore.documentRevisions.get(id) || [];
      checkpoint = {
        id: crypto.randomUUID(),
        documentId: id,
        revisionNumber: doc.revisionNumber,
        contentSnapshot: doc.contentJson,
        createdBy: user?.id || null,
        createdAt: now,
        reason: checkpointReason,
      };
      memRevisions.push(checkpoint);
      memStore.documentRevisions.set(id, memRevisions);
    }

    return reply.status(201).send({
      checkpoint: {
        id: checkpoint.id,
        documentId: checkpoint.documentId,
        revisionNumber: checkpoint.revisionNumber,
        name: name,
        reason: checkpoint.reason,
        createdBy: checkpoint.createdBy,
        createdAt: checkpoint.createdAt,
      },
    });
  });

  // Get a specific checkpoint for preview (Protected)
  server.get<{ Params: { id: string; checkpointId: string } }>('/api/v1/documents/:id/checkpoints/:checkpointId', {
    preHandler: [requireDocumentAccess()],
  }, async (request, reply) => {
    const { id, checkpointId } = request.params;
    const doc = await ResilientStore.getDocument(id);
    if (!doc) {
      return reply.status(404).send({ error: 'Document not found' });
    }

    let row: any = null;
    if (ResilientStore.isDatabaseConnected()) {
      try {
        row = await db.query.documentRevisions.findFirst({
          where: eq(documentRevisions.id, checkpointId),
        });
      } catch { /* fall through */ }
    }
    if (!row) {
      const memRevisions = memStore.documentRevisions.get(id) || [];
      row = memRevisions.find((r) => r.id === checkpointId) || null;
    }

    if (!row || row.documentId !== id) {
      return reply.status(404).send({ error: 'Checkpoint not found' });
    }

    const displayName = row.reason?.replace(/^Checkpoint:\s*/, '') || `Revision ${row.revisionNumber}`;

    return {
      checkpoint: {
        id: row.id,
        documentId: row.documentId,
        revisionNumber: row.revisionNumber,
        name: displayName,
        reason: row.reason || null,
        createdBy: row.createdBy,
        createdAt: row.createdAt,
        contentSnapshot: row.contentSnapshot,
      },
    };
  });

  // Restore a checkpoint (Protected: Pro/Studio only)
  server.post<{ Params: { id: string; checkpointId: string }; Body: { expectedRevision?: number; currentContent?: unknown } }>('/api/v1/documents/:id/checkpoints/:checkpointId/restore', {
    preHandler: [requireDocumentAccess()],
  }, async (request, reply) => {
    const { id, checkpointId } = request.params;
    const user = request.user;
    const planTier = (user?.planTier as PlanTier | undefined) || 'free';

    if (planTier !== 'pro' && planTier !== 'studio') {
      return reply.status(403).send({
        error: 'Forbidden: Draft Checkpoints require a Pro Writer or Co-Write Room plan.',
        code: 'CHECKPOINT_PLAN_REQUIRED',
      });
    }

    const doc = await ResilientStore.getDocument(id);
    if (!doc) {
      return reply.status(404).send({ error: 'Document not found' });
    }

    // Find the checkpoint
    let row: any = null;
    if (ResilientStore.isDatabaseConnected()) {
      try {
        row = await db.query.documentRevisions.findFirst({
          where: eq(documentRevisions.id, checkpointId),
        });
      } catch { /* fall through */ }
    }
    if (!row) {
      const memRevisions = memStore.documentRevisions.get(id) || [];
      row = memRevisions.find((r) => r.id === checkpointId) || null;
    }

    if (!row || row.documentId !== id) {
      return reply.status(404).send({ error: 'Checkpoint not found' });
    }

    const body = (request.body || {}) as { expectedRevision?: number; currentContent?: unknown };
    const expectedRevision = body.expectedRevision;

    // Optimistic concurrency: refuse to restore over a document that moved since the
    // client last observed it, so concurrent edits/autosave cannot be silently clobbered.
    if (typeof expectedRevision === 'number') {
      if (expectedRevision !== doc.revisionNumber) {
        return reply.status(409).send({
          error: 'Conflict: Document was modified by another session or tab since this checkpoint list was loaded. Reload and try again; your current work is intact.',
          code: 'REVISION_CONFLICT',
          serverRevisionNumber: doc.revisionNumber,
        });
      }
    }

    // Preserve the TRUE current content (including any unsaved client edits the client
    // is holding) as a recoverable snapshot before restoration. When the client does not
    // supply currentContent we fall back to the last-persisted document content.
    const preRestoreContent = body.currentContent !== undefined ? body.currentContent : doc.contentJson;
    const preRestoreRevision = typeof expectedRevision === 'number' ? expectedRevision : doc.revisionNumber;

    const preRestoreSnapshot = {
      documentId: id,
      revisionNumber: preRestoreRevision,
      contentSnapshot: preRestoreContent,
      title: doc.title,
      createdBy: user?.id || null,
      createdAt: new Date(),
      reason: `Pre-restore snapshot before restoring checkpoint ${checkpointId}`,
    };

    let preRestoreId: string;
    if (ResilientStore.isDatabaseConnected()) {
      try {
        const [inserted] = await db.insert(documentRevisions).values({
          documentId: id,
          revisionNumber: preRestoreRevision,
          contentSnapshot: preRestoreContent,
          createdBy: user?.id || null,
          createdAt: preRestoreSnapshot.createdAt,
          reason: preRestoreSnapshot.reason,
        }).returning();
        preRestoreId = inserted.id;
      } catch (err: any) {
        server.log.error(err);
        return reply.status(500).send({ error: 'Failed to create pre-restore snapshot' });
      }
    } else {
      preRestoreId = crypto.randomUUID();
      const memRevisions = memStore.documentRevisions.get(id) || [];
      memRevisions.push({ ...preRestoreSnapshot, id: preRestoreId });
      memStore.documentRevisions.set(id, memRevisions);
    }

    // Restore the checkpoint content to the document with a compare-and-swap on the
    // expected revision so a concurrent write between our check and update cannot win.
    const targetRevision = preRestoreRevision + 1;
    const now = new Date();
    let restored: any;
    if (ResilientStore.isDatabaseConnected()) {
      try {
        // Compare-and-swap: only overwrite when the document is still at the revision
        // the client based its restore on, preventing concurrent-edit clobbering.
        const [result] = await db.update(documents)
          .set({
            contentJson: row.contentSnapshot,
            revisionNumber: targetRevision,
            title: doc.title,
            updatedAt: now,
          })
          .where(
            expectedRevision !== undefined
              ? and(eq(documents.id, id), eq(documents.revisionNumber, preRestoreRevision))
              : eq(documents.id, id)
          )
          .returning();
        if (!result) {
          return reply.status(409).send({
            error: 'Conflict: Document was modified concurrently. Reload and try again; your current work is intact.',
            code: 'REVISION_CONFLICT',
            serverRevisionNumber: doc.revisionNumber,
          });
        }
        restored = result;
      } catch (err: any) {
        server.log.error(err);
        return reply.status(500).send({ error: 'Failed to restore checkpoint' });
      }
    } else {
      const memDoc = memStore.documents.get(id);
      if (!memDoc) {
        return reply.status(404).send({ error: 'Document not found' });
      }
      if (expectedRevision !== undefined && memDoc.revisionNumber !== expectedRevision) {
        return reply.status(409).send({
          error: 'Conflict: Document was modified concurrently. Reload and try again; your current work is intact.',
          code: 'REVISION_CONFLICT',
          serverRevisionNumber: memDoc.revisionNumber,
        });
      }
      memDoc.contentJson = row.contentSnapshot;
      memDoc.revisionNumber = targetRevision;
      memDoc.title = doc.title;
      memDoc.updatedAt = now;
      restored = memDoc;
    }

    return {
      success: true,
      restored: {
        id: restored.id,
        documentId: id,
        revisionNumber: targetRevision,
        title: restored.title,
        restoredFrom: checkpointId,
        preRestoreSnapshotId: preRestoreId,
        restoredAt: now,
      },
    };
  });
};
