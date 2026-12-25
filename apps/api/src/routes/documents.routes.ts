import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { ResilientStore, sanitizeDocumentMetadata, isPlaceholderTitle, cleanAuthorValue } from '../services/store.service';
import { 
  CanonicalScreenplayDocumentSchema, 
  CanonicalScreenplayDocument,
  createScreenplayBlock 
} from '@openscript/screenplay-schema';
import { requireProjectAccess, requireDocumentAccess } from '../plugins/auth.middleware';
import { containsOversizedArray, MAX_SCREENPLAY_ARRAY_ITEMS } from '../utils/requestBounds';

const CreateDocumentSchema = z.object({
  projectId: z.string().uuid(),
  title: z.string().min(1).default('Untitled Screenplay'),
});

export const documentRoutes: FastifyPluginAsync = async (server) => {
  // Create document in a project (Protected: owners and co-writers only)
  server.post('/api/v1/projects/:projectId/documents', {
    preHandler: [requireProjectAccess(['owner', 'co-writer'])],
  }, async (request, reply) => {
    const { projectId } = request.params as { projectId: string };
    const parseResult = CreateDocumentSchema.safeParse({ ...request.body as any, projectId });
    if (!parseResult.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parseResult.error.flatten() });
    }

    const { title } = parseResult.data;
    const documentId = crypto.randomUUID();
    const parentProject = await ResilientStore.getProject(projectId);
    const owner = parentProject?.ownerId ? await ResilientStore.findUserById(parentProject.ownerId) : null;
    const resolvedTitle = !isPlaceholderTitle(title)
      ? title.trim()
      : !isPlaceholderTitle(parentProject?.name)
      ? parentProject!.name.trim()
      : title || 'Untitled Screenplay';
    const resolvedAuthor =
      cleanAuthorValue(owner?.displayName) ||
      cleanAuthorValue(request.user?.displayName) ||
      cleanAuthorValue(parentProject?.description) ||
      '';

    const initialAst: CanonicalScreenplayDocument = {
      schemaVersion: 2,
      id: documentId,
      projectId,
      revisionNumber: 1,
      metadata: {
        title: resolvedTitle,
        credit: 'written by',
        authors: resolvedAuthor ? [resolvedAuthor] : [],
        draftLabel: 'First Draft',
        draftColor: 'White',
        isLocked: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      content: [],
    };

    const res = await ResilientStore.saveDocument(documentId, projectId, resolvedTitle, initialAst, 0, request.user?.id);
    return reply.status(201).send({ document: res.doc });
  });

  // Get document by ID (Protected)
  server.get<{ Params: { id: string } }>('/api/v1/documents/:id', {
    preHandler: [requireDocumentAccess()],
  }, async (request, reply) => {
    const { id } = request.params;
    const doc = await ResilientStore.getDocument(id);

    if (!doc) {
      return reply.status(404).send({ error: 'Document not found' });
    }

    const parentProject = doc.projectId && doc.projectId !== '00000000-0000-0000-0000-000000000000'
      ? await ResilientStore.getProject(doc.projectId)
      : null;
    const owner = parentProject?.ownerId ? await ResilientStore.findUserById(parentProject.ownerId) : null;
    const sanitized = sanitizeDocumentMetadata(doc.contentJson, parentProject?.name || doc.title, owner?.displayName || null);

    return {
      document: {
        ...doc,
        title: sanitized.title,
        contentJson: sanitized.contentJson,
      },
      currentUserRole: request.userRole || 'reader',
    };
  });

  // Patch document with atomic concurrency lock (Protected)
  server.patch<{
    Params: { id: string };
    Body: { revisionNumber: number; content: any; title?: string };
  }>('/api/v1/documents/:id', {
    preHandler: [requireDocumentAccess()],
  }, async (request, reply) => {
    const { id } = request.params;
    const { revisionNumber, content, title } = request.body || {};

    if (typeof revisionNumber !== 'number') {
      return reply.status(400).send({ error: 'Missing revisionNumber for optimistic locking' });
    }

    // Strict RBAC: Read-only collaborators (readers, commenters, guests) cannot modify screenplay content
    if (request.userRole === 'reader' || request.userRole === 'commenter' || request.userRole === 'guest') {
      return reply.status(403).send({ error: 'Forbidden: Read-only collaborators cannot modify screenplay content' });
    }

    const existingDoc = await ResilientStore.getDocument(id);
    if (existingDoc && (existingDoc.collabMode || 'revisions') === 'revisions' && request.userRole !== 'owner') {
      return reply.status(403).send({
        error: 'Forbidden: Canonical screenplay is read-only for co-writers in Revisions Mode. Create a Scene Revision (Take) instead.',
      });
    }

    // Bound untrusted collections before schema validation traverses the payload.
    if (containsOversizedArray(content)) {
      return reply.status(413).send({
        error: 'Screenplay document contains a collection that is too large',
        maxArrayItems: MAX_SCREENPLAY_ARRAY_ITEMS,
      });
    }

    // Validate AST with schema
    const parsedDoc = CanonicalScreenplayDocumentSchema.safeParse(content);
    if (!parsedDoc.success) {
      return reply.status(400).send({ error: 'Invalid screenplay document AST', details: parsedDoc.error.flatten() });
    }

    const projectId = content.projectId || id;
    const docTitle = title || content.metadata?.title || 'Untitled Screenplay';

    const saveResult = await ResilientStore.saveDocument(
      id,
      projectId,
      docTitle,
      parsedDoc.data,
      revisionNumber,
      request.user?.id
    );

    if ((saveResult as any).projectNotFound) {
      return reply.status(404).send({
        error: 'Project not found or was deleted',
      });
    }

    if (saveResult.isConflict) {
      return reply.status(409).send({
        error: 'Conflict: Document was modified by another session or tab',
        serverRevisionNumber: (saveResult as any).serverRevisionNumber,
      });
    }

    return {
      success: true,
      newRevisionNumber: saveResult.newRevisionNumber,
      updatedAt: (saveResult.doc as any)?.updatedAt || new Date(),
    };
  });

  // Delete document (Protected: owner only)
  server.delete<{ Params: { id: string } }>('/api/v1/documents/:id', {
    preHandler: [requireDocumentAccess(['owner'])],
  }, async (request, reply) => {
    const { id } = request.params;
    await ResilientStore.deleteDocument(id);
    return { success: true, message: 'Document deleted successfully' };
  });
};
