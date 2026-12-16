import crypto from 'crypto';
import {
  db,
  documents,
  sceneRevisions,
  sceneSnapshots,
  sceneVersions,
  scenePromotionOperations,
  collaborationAuditLogs,
} from '@openscript/database';
import { eq, and, desc, sql } from 'drizzle-orm';
import {
  ScreenplayBlock,
  ScreenplayBlockSchema,
  ensureSceneIds,
  extractCanonicalScenes,
  replaceCanonicalScene,
  computeSceneContentHash,
  isValidSceneUuid,
} from '@openscript/screenplay-schema';
import { ResilientStore, memStore } from './store.service';
import { SceneLeaseService } from './sceneLease.service';
import { syncSceneBlocksInActiveCollabRoom } from '../collab/server';

export class ServiceError extends Error {
  constructor(
    public statusCode: number,
    message: string,
    public details?: Record<string, any>
  ) {
    super(message);
    this.name = 'ServiceError';
  }
}

export type TakeStatus = 'draft' | 'submitted' | 'accepted' | 'rejected' | 'superseded';
export type CollabMode = 'revisions' | 'live';

function validateSceneBlocks(sceneId: string, rawBlocks: unknown): ScreenplayBlock[] {
  if (!Array.isArray(rawBlocks) || rawBlocks.length === 0) {
    throw new ServiceError(422, 'Scene revision must contain at least one block');
  }
  const parsed: ScreenplayBlock[] = [];
  for (let i = 0; i < rawBlocks.length; i++) {
    const res = ScreenplayBlockSchema.safeParse(rawBlocks[i]);
    if (!res.success) {
      throw new ServiceError(422, `Invalid screenplay block at index ${i}`, {
        issues: res.error.flatten(),
      });
    }
    parsed.push(res.data);
  }
  if (parsed[0].type !== 'sceneHeading') {
    throw new ServiceError(422, 'Scene revision must start with a sceneHeading block');
  }
  for (let i = 1; i < parsed.length; i++) {
    if (parsed[i].type === 'sceneHeading') {
      throw new ServiceError(422, 'Scene revision cannot contain multiple sceneHeading blocks');
    }
  }
  return [{ ...parsed[0], sceneId }, ...parsed.slice(1)];
}

function getNormalizedDocBlocks(doc: any): ScreenplayBlock[] {
  const raw = Array.isArray(doc?.contentJson?.content) ? doc.contentJson.content : [];
  return ensureSceneIds(raw).blocks;
}

function findSceneSlice(blocks: ScreenplayBlock[], sceneId: string) {
  if (!isValidSceneUuid(sceneId)) {
    throw new ServiceError(400, 'Invalid sceneId UUID');
  }
  const { scenes } = extractCanonicalScenes(blocks);
  const target = scenes.find((s) => s.sceneId === sceneId);
  if (!target) {
    throw new ServiceError(404, 'Scene not found in canonical screenplay');
  }
  return target;
}

export class SceneRevisionService {
  static async getCollabMode(documentId: string) {
    const doc = await ResilientStore.getDocument(documentId);
    if (!doc) throw new ServiceError(404, 'Document not found');
    return {
      documentId: doc.id,
      mode: ((doc as any).collabMode === 'live' ? 'live' : 'revisions') as CollabMode,
      modeVersion: Number((doc as any).collabModeVersion || 1),
      canonicalVersion: Number((doc as any).canonicalVersion || 1),
    };
  }

  static async changeCollabMode(
    documentId: string,
    actorUserId: string,
    mode: CollabMode,
    expectedModeVersion: number
  ) {
    const now = new Date();
    if (ResilientStore.isDatabaseConnected()) {
      return await db.transaction(async (tx) => {
        const rows = await tx.execute(
          sql`SELECT * FROM documents WHERE id = ${documentId} FOR UPDATE`
        );
        const doc: any = (rows as any)?.[0];
        if (!doc) throw new ServiceError(404, 'Document not found');
        const currentVersion = Number(doc.collab_mode_version ?? doc.collabModeVersion ?? 1);
        if (currentVersion !== expectedModeVersion) {
          throw new ServiceError(409, 'Collaboration mode version conflict', {
            currentModeVersion: currentVersion,
            currentMode: doc.collab_mode ?? doc.collabMode ?? 'revisions',
          });
        }
        const nextVersion = currentVersion + 1;
        const [updated] = await tx
          .update(documents)
          .set({ collabMode: mode, collabModeVersion: nextVersion, updatedAt: now })
          .where(eq(documents.id, documentId))
          .returning();

        await tx.insert(collaborationAuditLogs).values({
          documentId,
          actorUserId,
          action: 'collab_mode_changed',
          targetId: documentId,
          metadataJson: { from: doc.collab_mode ?? 'revisions', to: mode, modeVersion: nextVersion },
          createdAt: now,
        });

        const memDoc = memStore.documents.get(documentId);
        if (memDoc) {
          memDoc.collabMode = mode;
          memDoc.collabModeVersion = nextVersion;
          memDoc.updatedAt = now;
        }
        if (mode === 'revisions') {
          await SceneLeaseService.revokeAllLeases(documentId);
        }
        return {
          documentId,
          mode: updated.collabMode as CollabMode,
          modeVersion: updated.collabModeVersion,
        };
      });
    }

    const memDoc = memStore.documents.get(documentId);
    if (!memDoc) throw new ServiceError(404, 'Document not found');
    const currentVersion = memDoc.collabModeVersion || 1;
    if (currentVersion !== expectedModeVersion) {
      throw new ServiceError(409, 'Collaboration mode version conflict', {
        currentModeVersion: currentVersion,
        currentMode: memDoc.collabMode || 'revisions',
      });
    }
    const prevMode = memDoc.collabMode || 'revisions';
    memDoc.collabMode = mode;
    memDoc.collabModeVersion = currentVersion + 1;
    memDoc.updatedAt = now;
    memStore.collaborationAuditLogs.push({
      id: crypto.randomUUID(),
      documentId,
      actorUserId,
      action: 'collab_mode_changed',
      targetId: documentId,
      metadataJson: { from: prevMode, to: mode, modeVersion: memDoc.collabModeVersion },
      createdAt: now,
    });
    if (mode === 'revisions') {
      await SceneLeaseService.revokeAllLeases(documentId);
    }
    return {
      documentId,
      mode: memDoc.collabMode,
      modeVersion: memDoc.collabModeVersion,
    };
  }

  static async getOrInitSceneVersion(documentId: string, sceneId: string, sceneBlocks: ScreenplayBlock[]) {
    const hash = computeSceneContentHash(sceneBlocks);
    if (ResilientStore.isDatabaseConnected()) {
      const existing = await db.query.sceneVersions.findFirst({
        where: and(eq(sceneVersions.documentId, documentId), eq(sceneVersions.sceneId, sceneId)),
      });
      if (existing) {
        return { version: existing.version, contentHash: existing.contentHash };
      }
      const [inserted] = await db
        .insert(sceneVersions)
        .values({ documentId, sceneId, version: 1, contentHash: hash })
        .onConflictDoNothing()
        .returning();
      if (inserted) return { version: inserted.version, contentHash: inserted.contentHash };
      const retry = await db.query.sceneVersions.findFirst({
        where: and(eq(sceneVersions.documentId, documentId), eq(sceneVersions.sceneId, sceneId)),
      });
      return { version: retry?.version || 1, contentHash: retry?.contentHash || hash };
    }

    const key = `${documentId}:${sceneId}`;
    const existing = memStore.sceneVersions.get(key);
    if (existing) return { version: existing.version, contentHash: existing.contentHash };
    const created = { documentId, sceneId, version: 1, contentHash: hash, updatedAt: new Date() };
    memStore.sceneVersions.set(key, created);
    return { version: 1, contentHash: hash };
  }

  static async listTakes(
    documentId: string,
    filters: { sceneId?: string; status?: string; authorId?: string } = {}
  ) {
    const doc = await ResilientStore.getDocument(documentId);
    if (!doc) throw new ServiceError(404, 'Document not found');

    const blocks = getNormalizedDocBlocks(doc);
    const { scenes } = extractCanonicalScenes(blocks);
    const sceneMap = new Map(scenes.map((s) => [s.sceneId, s]));

    let rows: any[] = [];
    if (ResilientStore.isDatabaseConnected()) {
      const conditions = [eq(sceneRevisions.documentId, documentId)];
      if (filters.sceneId) conditions.push(eq(sceneRevisions.sceneId, filters.sceneId));
      if (filters.status) conditions.push(eq(sceneRevisions.status, filters.status));
      if (filters.authorId) conditions.push(eq(sceneRevisions.authorId, filters.authorId));
      rows = await db
        .select()
        .from(sceneRevisions)
        .where(and(...conditions))
        .orderBy(desc(sceneRevisions.createdAt));
    } else {
      rows = Array.from(memStore.sceneRevisions.values())
        .filter((r) => {
          if (r.documentId !== documentId) return false;
          if (filters.sceneId && r.sceneId !== filters.sceneId) return false;
          if (filters.status && r.status !== filters.status) return false;
          if (filters.authorId && r.authorId !== filters.authorId) return false;
          return true;
        })
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }

    const items = await Promise.all(
      rows.map(async (r) => {
        const sceneSlice = sceneMap.get(r.sceneId);
        let isStale = false;
        let currentSceneVersion: number | null = null;
        if (sceneSlice) {
          const ver = await this.getOrInitSceneVersion(documentId, r.sceneId, sceneSlice.blocks);
          currentSceneVersion = ver.version;
          isStale = ver.version !== r.baseSceneVersion || ver.contentHash !== r.baseSceneHash;
        }
        return {
          id: r.id,
          documentId: r.documentId,
          sceneId: r.sceneId,
          sceneHeading: r.sceneHeading,
          sceneDeleted: !sceneSlice,
          label: r.label,
          description: r.description ?? null,
          status: r.status as TakeStatus,
          author: {
            id: r.authorId,
            displayName: r.authorDisplayName || 'Collaborator',
          },
          baseSceneVersion: r.baseSceneVersion,
          currentSceneVersion,
          isStale,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
          submittedAt: r.submittedAt ?? null,
          reviewedAt: r.reviewedAt ?? null,
          promotedAt: r.promotedAt ?? null,
        };
      })
    );

    return { items };
  }

  static async getTake(revisionId: string) {
    let take: any = null;
    if (ResilientStore.isDatabaseConnected()) {
      take = await db.query.sceneRevisions.findFirst({ where: eq(sceneRevisions.id, revisionId) });
    } else {
      take = memStore.sceneRevisions.get(revisionId) || null;
    }
    if (!take) throw new ServiceError(404, 'Scene revision not found');

    const doc = await ResilientStore.getDocument(take.documentId);
    if (!doc) throw new ServiceError(404, 'Parent document not found');
    const blocks = getNormalizedDocBlocks(doc);
    const { scenes } = extractCanonicalScenes(blocks);
    const sceneSlice = scenes.find((s) => s.sceneId === take.sceneId);

    let currentSceneVersion: number | null = null;
    let isStale = false;
    if (sceneSlice) {
      const ver = await this.getOrInitSceneVersion(take.documentId, take.sceneId, sceneSlice.blocks);
      currentSceneVersion = ver.version;
      isStale = ver.version !== take.baseSceneVersion || ver.contentHash !== take.baseSceneHash;
    }

    return {
      ...take,
      author: {
        id: take.authorId,
        displayName: take.authorDisplayName || 'Collaborator',
      },
      sceneDeleted: !sceneSlice,
      currentSceneVersion,
      isStale,
      canonicalSceneBlocks: sceneSlice?.blocks || null,
    };
  }

  static async createTake(params: {
    documentId: string;
    sceneId: string;
    authorId: string;
    authorDisplayName: string;
    label: string;
    description?: string;
    blocksJson: unknown;
    baseSceneVersion?: number;
    baseSceneHash?: string;
    idempotencyKey?: string;
  }) {
    const { documentId, sceneId, authorId, authorDisplayName, label, description, blocksJson, baseSceneVersion, baseSceneHash, idempotencyKey } = params;
    const doc = await ResilientStore.getDocument(documentId);
    if (!doc) throw new ServiceError(404, 'Document not found');

    if (idempotencyKey) {
      if (ResilientStore.isDatabaseConnected()) {
        const existing = await db.query.sceneRevisions.findFirst({
          where: and(eq(sceneRevisions.documentId, documentId), eq(sceneRevisions.idempotencyKey, idempotencyKey)),
        });
        if (existing) return existing;
      } else {
        for (const r of memStore.sceneRevisions.values()) {
          if (r.documentId === documentId && r.idempotencyKey === idempotencyKey) return r;
        }
      }
    }

    const docBlocks = getNormalizedDocBlocks(doc);
    const sceneSlice = findSceneSlice(docBlocks, sceneId);
    const validatedBlocks = validateSceneBlocks(sceneId, blocksJson);
    const sceneVer = await this.getOrInitSceneVersion(documentId, sceneId, sceneSlice.blocks);

    if (typeof baseSceneVersion === 'number' && baseSceneVersion !== sceneVer.version) {
      throw new ServiceError(409, 'Scene changed since Take creation started', {
        currentSceneVersion: sceneVer.version,
        currentSceneHash: sceneVer.contentHash,
      });
    }
    if (baseSceneHash && baseSceneHash !== sceneVer.contentHash) {
      throw new ServiceError(409, 'Scene content hash mismatch', {
        currentSceneVersion: sceneVer.version,
        currentSceneHash: sceneVer.contentHash,
      });
    }

    const now = new Date();
    const record = {
      id: crypto.randomUUID(),
      documentId,
      sceneId,
      sceneHeading: validatedBlocks[0].text || sceneSlice.sceneHeading,
      authorId,
      authorDisplayName,
      label: label.trim() || `Take by ${authorDisplayName}`,
      description: description?.trim() || null,
      blocksJson: validatedBlocks,
      status: 'draft' as TakeStatus,
      baseSceneVersion: sceneVer.version,
      baseSceneHash: sceneVer.contentHash,
      idempotencyKey: idempotencyKey || null,
      reviewedBy: null,
      reviewComment: null,
      submittedAt: null,
      reviewedAt: null,
      promotedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    if (ResilientStore.isDatabaseConnected()) {
      const [inserted] = await db.insert(sceneRevisions).values(record).returning();
      await db.insert(collaborationAuditLogs).values({
        documentId,
        sceneId,
        actorUserId: authorId,
        action: 'take_created',
        targetId: inserted.id,
        metadataJson: { label: inserted.label, baseSceneVersion: inserted.baseSceneVersion },
        createdAt: now,
      });
      return inserted;
    }

    memStore.sceneRevisions.set(record.id, record);
    memStore.collaborationAuditLogs.push({
      id: crypto.randomUUID(),
      documentId,
      sceneId,
      actorUserId: authorId,
      action: 'take_created',
      targetId: record.id,
      metadataJson: { label: record.label, baseSceneVersion: record.baseSceneVersion },
      createdAt: now,
    });
    return record;
  }

  static async updateTake(params: {
    revisionId: string;
    actorUserId: string;
    actorRole: string;
    label?: string;
    description?: string;
    blocksJson?: unknown;
    expectedUpdatedAt?: string;
  }) {
    const { revisionId, actorUserId, actorRole, label, description, blocksJson, expectedUpdatedAt } = params;
    const existing = await this.getTake(revisionId);

    if (existing.authorId !== actorUserId && actorRole !== 'owner') {
      throw new ServiceError(403, 'Forbidden: Only the Take author or project owner can edit this Take');
    }
    if (existing.status !== 'draft') {
      throw new ServiceError(409, `Cannot edit Take in '${existing.status}' status`);
    }
    if (expectedUpdatedAt) {
      const expectedMs = new Date(expectedUpdatedAt).getTime();
      const actualMs = new Date(existing.updatedAt).getTime();
      if (Number.isFinite(expectedMs) && expectedMs !== actualMs) {
        throw new ServiceError(409, 'Take was modified by another request', {
          currentUpdatedAt: existing.updatedAt,
        });
      }
    }

    const nextBlocks = blocksJson !== undefined ? validateSceneBlocks(existing.sceneId, blocksJson) : existing.blocksJson;
    const nextHeading = Array.isArray(nextBlocks) && nextBlocks[0]?.text ? nextBlocks[0].text : existing.sceneHeading;
    const now = new Date();

    if (ResilientStore.isDatabaseConnected()) {
      const [updated] = await db
        .update(sceneRevisions)
        .set({
          label: label !== undefined ? label.trim() : existing.label,
          description: description !== undefined ? description : existing.description,
          blocksJson: nextBlocks,
          sceneHeading: nextHeading,
          updatedAt: now,
        })
        .where(eq(sceneRevisions.id, revisionId))
        .returning();

      await db.insert(collaborationAuditLogs).values({
        documentId: existing.documentId,
        sceneId: existing.sceneId,
        actorUserId,
        action: 'take_updated',
        targetId: revisionId,
        metadataJson: { label: updated.label },
        createdAt: now,
      });
      return updated;
    }

    const memRec = memStore.sceneRevisions.get(revisionId);
    memRec.label = label !== undefined ? label.trim() : memRec.label;
    memRec.description = description !== undefined ? description : memRec.description;
    memRec.blocksJson = nextBlocks;
    memRec.sceneHeading = nextHeading;
    memRec.updatedAt = now;
    return memRec;
  }

  static async submitTake(revisionId: string, actorUserId: string, actorRole: string) {
    const existing = await this.getTake(revisionId);
    if (existing.authorId !== actorUserId && actorRole !== 'owner') {
      throw new ServiceError(403, 'Forbidden: Only the Take author or project owner can submit this Take');
    }
    if (existing.status !== 'draft') {
      throw new ServiceError(409, `Cannot submit Take in '${existing.status}' status`);
    }
    const now = new Date();

    if (ResilientStore.isDatabaseConnected()) {
      const [updated] = await db
        .update(sceneRevisions)
        .set({ status: 'submitted', submittedAt: now, updatedAt: now })
        .where(eq(sceneRevisions.id, revisionId))
        .returning();

      await db.insert(collaborationAuditLogs).values({
        documentId: existing.documentId,
        sceneId: existing.sceneId,
        actorUserId,
        action: 'take_submitted',
        targetId: revisionId,
        metadataJson: null,
        createdAt: now,
      });
      return updated;
    }

    const memRec = memStore.sceneRevisions.get(revisionId);
    memRec.status = 'submitted';
    memRec.submittedAt = now;
    memRec.updatedAt = now;
    return memRec;
  }

  static async reviewTake(
    revisionId: string,
    ownerUserId: string,
    decision: 'accepted' | 'rejected',
    comment?: string
  ) {
    const existing = await this.getTake(revisionId);
    if (existing.status !== 'submitted' && existing.status !== 'draft') {
      throw new ServiceError(409, `Cannot review Take in '${existing.status}' status`);
    }
    const now = new Date();

    if (ResilientStore.isDatabaseConnected()) {
      const [updated] = await db
        .update(sceneRevisions)
        .set({
          status: decision,
          reviewedBy: ownerUserId,
          reviewComment: comment || null,
          reviewedAt: now,
          updatedAt: now,
        })
        .where(eq(sceneRevisions.id, revisionId))
        .returning();

      await db.insert(collaborationAuditLogs).values({
        documentId: existing.documentId,
        sceneId: existing.sceneId,
        actorUserId: ownerUserId,
        action: decision === 'accepted' ? 'take_accepted' : 'take_rejected',
        targetId: revisionId,
        metadataJson: { comment: comment || null },
        createdAt: now,
      });
      return updated;
    }

    const memRec = memStore.sceneRevisions.get(revisionId);
    memRec.status = decision;
    memRec.reviewedBy = ownerUserId;
    memRec.reviewComment = comment || null;
    memRec.reviewedAt = now;
    memRec.updatedAt = now;
    return memRec;
  }

  static async promoteTake(params: {
    revisionId: string;
    ownerUserId: string;
    expectedSceneVersion: number;
    idempotencyKey: string;
  }) {
    const { revisionId, ownerUserId, expectedSceneVersion, idempotencyKey } = params;
    const take = await this.getTake(revisionId);
    if (take.status === 'rejected' || take.status === 'superseded') {
      throw new ServiceError(409, `Cannot promote Take in '${take.status}' status`);
    }
    const validatedTakeBlocks = validateSceneBlocks(take.sceneId, take.blocksJson);
    const now = new Date();

    if (ResilientStore.isDatabaseConnected()) {
      const existingOp = await db.query.scenePromotionOperations.findFirst({
        where: and(
          eq(scenePromotionOperations.documentId, take.documentId),
          eq(scenePromotionOperations.idempotencyKey, idempotencyKey)
        ),
      });
      if (existingOp) {
        return {
          operationId: existingOp.id,
          status: existingOp.status,
          takeId: existingOp.takeId,
          sceneId: existingOp.sceneId,
          previousSceneVersion: existingOp.expectedSceneVersion,
          newSceneVersion: existingOp.resultSceneVersion,
          snapshotId: existingOp.snapshotId,
          syncStatus: existingOp.syncStatus,
          blocks: validatedTakeBlocks,
        };
      }

      return await db.transaction(async (tx) => {
        const rows = await tx.execute(
          sql`SELECT * FROM documents WHERE id = ${take.documentId} FOR UPDATE`
        );
        const doc: any = (rows as any)?.[0];
        if (!doc) throw new ServiceError(404, 'Document not found');

        const rawContentJson = doc.content_json ?? doc.contentJson;
        const blocks = ensureSceneIds(Array.isArray(rawContentJson?.content) ? rawContentJson.content : []).blocks;
        const currentScene = findSceneSlice(blocks, take.sceneId);

        const verRow = await tx.query.sceneVersions.findFirst({
          where: and(eq(sceneVersions.documentId, take.documentId), eq(sceneVersions.sceneId, take.sceneId)),
        });
        const currentSceneVersion = verRow?.version || 1;
        const currentSceneHash = verRow?.contentHash || computeSceneContentHash(currentScene.blocks);

        if (currentSceneVersion !== expectedSceneVersion) {
          throw new ServiceError(409, 'Scene version conflict: canonical scene was modified', {
            currentSceneVersion,
            currentSceneHash,
          });
        }

        const currentCanonicalVersion = Number(doc.canonical_version ?? doc.canonicalVersion ?? 1);
        const nextCanonicalVersion = currentCanonicalVersion + 1;
        const nextRevisionNumber = Number(doc.revision_number ?? doc.revisionNumber ?? 1) + 1;
        const nextSceneVersion = currentSceneVersion + 1;
        const nextSceneHash = computeSceneContentHash(validatedTakeBlocks);

        const [snapshot] = await tx
          .insert(sceneSnapshots)
          .values({
            documentId: take.documentId,
            sceneId: take.sceneId,
            sourceType: 'promotion',
            sourceRevisionId: take.id,
            canonicalVersion: currentCanonicalVersion,
            sceneVersion: currentSceneVersion,
            blocksJson: currentScene.blocks,
            contentHash: currentSceneHash,
            createdBy: ownerUserId,
            createdAt: now,
          })
          .returning();

        const updatedBlocks = replaceCanonicalScene(blocks, take.sceneId, validatedTakeBlocks);
        const nextContentJson = { ...rawContentJson, content: updatedBlocks };

        await tx
          .update(documents)
          .set({
            contentJson: nextContentJson,
            canonicalVersion: nextCanonicalVersion,
            revisionNumber: nextRevisionNumber,
            yjsState: null, // Force clean re-seed from canonical contentJson if no live room overwrites it
            updatedAt: now,
          })
          .where(eq(documents.id, take.documentId));

        if (verRow) {
          await tx
            .update(sceneVersions)
            .set({ version: nextSceneVersion, contentHash: nextSceneHash, updatedAt: now })
            .where(eq(sceneVersions.id, verRow.id));
        } else {
          await tx.insert(sceneVersions).values({
            documentId: take.documentId,
            sceneId: take.sceneId,
            version: nextSceneVersion,
            contentHash: nextSceneHash,
            updatedAt: now,
          });
        }

        await tx
          .update(sceneRevisions)
          .set({
            status: 'accepted',
            reviewedBy: ownerUserId,
            reviewedAt: take.reviewedAt || now,
            promotedAt: now,
            updatedAt: now,
          })
          .where(eq(sceneRevisions.id, take.id));

        const [op] = await tx
          .insert(scenePromotionOperations)
          .values({
            documentId: take.documentId,
            sceneId: take.sceneId,
            takeId: take.id,
            snapshotId: snapshot.id,
            operationType: 'promote',
            status: 'committed',
            expectedSceneVersion: currentSceneVersion,
            resultSceneVersion: nextSceneVersion,
            syncStatus: 'synced',
            idempotencyKey,
            createdBy: ownerUserId,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        await tx.insert(collaborationAuditLogs).values({
          documentId: take.documentId,
          sceneId: take.sceneId,
          actorUserId: ownerUserId,
          action: 'take_promoted',
          targetId: take.id,
          metadataJson: { snapshotId: snapshot.id, fromVersion: currentSceneVersion, toVersion: nextSceneVersion },
          createdAt: now,
        });

        const memDoc = memStore.documents.get(take.documentId);
        if (memDoc) {
          memDoc.contentJson = nextContentJson;
          memDoc.canonicalVersion = nextCanonicalVersion;
          memDoc.revisionNumber = nextRevisionNumber;
          memDoc.yjsState = null;
          memDoc.updatedAt = now;
        }

        return {
          operationId: op.id,
          status: op.status,
          takeId: take.id,
          sceneId: take.sceneId,
          previousSceneVersion: currentSceneVersion,
          newSceneVersion: nextSceneVersion,
          snapshotId: snapshot.id,
          syncStatus: op.syncStatus,
          blocks: validatedTakeBlocks,
        };
      });
    }

    // In-memory store path
    const opKey = `${take.documentId}:${idempotencyKey}`;
    const existingOp = memStore.scenePromotionOperations.get(opKey);
    if (existingOp) {
      return { ...existingOp, blocks: validatedTakeBlocks };
    }

    const memDoc = memStore.documents.get(take.documentId);
    if (!memDoc) throw new ServiceError(404, 'Document not found');
    const blocks = getNormalizedDocBlocks(memDoc);
    const currentScene = findSceneSlice(blocks, take.sceneId);
    const ver = await this.getOrInitSceneVersion(take.documentId, take.sceneId, currentScene.blocks);
    if (ver.version !== expectedSceneVersion) {
      throw new ServiceError(409, 'Scene version conflict: canonical scene was modified', {
        currentSceneVersion: ver.version,
        currentSceneHash: ver.contentHash,
      });
    }

    const currentCanonicalVersion = memDoc.canonicalVersion || 1;
    const nextCanonicalVersion = currentCanonicalVersion + 1;
    const nextSceneVersion = ver.version + 1;
    const nextSceneHash = computeSceneContentHash(validatedTakeBlocks);

    const snapshot = {
      id: crypto.randomUUID(),
      documentId: take.documentId,
      sceneId: take.sceneId,
      sourceType: 'promotion',
      sourceRevisionId: take.id,
      canonicalVersion: currentCanonicalVersion,
      sceneVersion: ver.version,
      blocksJson: currentScene.blocks,
      contentHash: ver.contentHash,
      createdBy: ownerUserId,
      createdAt: now,
    };
    memStore.sceneSnapshots.set(snapshot.id, snapshot);

    const updatedBlocks = replaceCanonicalScene(blocks, take.sceneId, validatedTakeBlocks);
    memDoc.contentJson = { ...memDoc.contentJson, content: updatedBlocks };
    memDoc.canonicalVersion = nextCanonicalVersion;
    memDoc.revisionNumber = (memDoc.revisionNumber || 1) + 1;
    memDoc.yjsState = null;
    memDoc.updatedAt = now;

    memStore.sceneVersions.set(`${take.documentId}:${take.sceneId}`, {
      documentId: take.documentId,
      sceneId: take.sceneId,
      version: nextSceneVersion,
      contentHash: nextSceneHash,
      updatedAt: now,
    });

    const memTake = memStore.sceneRevisions.get(take.id);
    if (memTake) {
      memTake.status = 'accepted';
      memTake.reviewedBy = ownerUserId;
      memTake.reviewedAt = memTake.reviewedAt || now;
      memTake.promotedAt = now;
      memTake.updatedAt = now;
    }

    const result = {
      operationId: crypto.randomUUID(),
      status: 'committed',
      takeId: take.id,
      sceneId: take.sceneId,
      previousSceneVersion: ver.version,
      newSceneVersion: nextSceneVersion,
      snapshotId: snapshot.id,
      syncStatus: 'synced',
    };
    memStore.scenePromotionOperations.set(opKey, result);
    try {
      await syncSceneBlocksInActiveCollabRoom(take.documentId, take.sceneId, validatedTakeBlocks);
    } catch {}
    return { ...result, blocks: validatedTakeBlocks };
  }

  static async listSnapshots(documentId: string, sceneId: string) {
    const doc = await ResilientStore.getDocument(documentId);
    if (!doc) throw new ServiceError(404, 'Document not found');

    if (ResilientStore.isDatabaseConnected()) {
      const items = await db
        .select()
        .from(sceneSnapshots)
        .where(and(eq(sceneSnapshots.documentId, documentId), eq(sceneSnapshots.sceneId, sceneId)))
        .orderBy(desc(sceneSnapshots.createdAt));
      return { items };
    }

    const items = Array.from(memStore.sceneSnapshots.values())
      .filter((s) => s.documentId === documentId && s.sceneId === sceneId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return { items };
  }

  static async rollbackScene(params: {
    documentId: string;
    sceneId: string;
    snapshotId: string;
    ownerUserId: string;
    expectedSceneVersion: number;
    idempotencyKey: string;
  }) {
    const { documentId, sceneId, snapshotId, ownerUserId, expectedSceneVersion, idempotencyKey } = params;
    const now = new Date();

    if (ResilientStore.isDatabaseConnected()) {
      const existingOp = await db.query.scenePromotionOperations.findFirst({
        where: and(
          eq(scenePromotionOperations.documentId, documentId),
          eq(scenePromotionOperations.idempotencyKey, idempotencyKey)
        ),
      });
      const snap = await db.query.sceneSnapshots.findFirst({ where: eq(sceneSnapshots.id, snapshotId) });
      if (!snap || snap.documentId !== documentId || snap.sceneId !== sceneId) {
        throw new ServiceError(404, 'Snapshot not found for this document and scene');
      }
      const restoredBlocks = validateSceneBlocks(sceneId, snap.blocksJson);

      if (existingOp) {
        return {
          operationId: existingOp.id,
          status: existingOp.status,
          sceneId,
          restoredFromSnapshotId: snapshotId,
          snapshotId: existingOp.snapshotId,
          previousSceneVersion: existingOp.expectedSceneVersion,
          newSceneVersion: existingOp.resultSceneVersion,
          syncStatus: existingOp.syncStatus,
          blocks: restoredBlocks,
        };
      }

      return await db.transaction(async (tx) => {
        const rows = await tx.execute(sql`SELECT * FROM documents WHERE id = ${documentId} FOR UPDATE`);
        const doc: any = (rows as any)?.[0];
        if (!doc) throw new ServiceError(404, 'Document not found');

        const rawContentJson = doc.content_json ?? doc.contentJson;
        const blocks = ensureSceneIds(Array.isArray(rawContentJson?.content) ? rawContentJson.content : []).blocks;
        const currentScene = findSceneSlice(blocks, sceneId);

        const verRow = await tx.query.sceneVersions.findFirst({
          where: and(eq(sceneVersions.documentId, documentId), eq(sceneVersions.sceneId, sceneId)),
        });
        const currentSceneVersion = verRow?.version || 1;
        const currentSceneHash = verRow?.contentHash || computeSceneContentHash(currentScene.blocks);
        if (currentSceneVersion !== expectedSceneVersion) {
          throw new ServiceError(409, 'Scene version conflict during rollback', {
            currentSceneVersion,
            currentSceneHash,
          });
        }

        const currentCanonicalVersion = Number(doc.canonical_version ?? doc.canonicalVersion ?? 1);
        const nextCanonicalVersion = currentCanonicalVersion + 1;
        const nextRevisionNumber = Number(doc.revision_number ?? doc.revisionNumber ?? 1) + 1;
        const nextSceneVersion = currentSceneVersion + 1;
        const nextSceneHash = computeSceneContentHash(restoredBlocks);

        const [backupSnapshot] = await tx
          .insert(sceneSnapshots)
          .values({
            documentId,
            sceneId,
            sourceType: 'rollback',
            sourceRevisionId: snap.sourceRevisionId,
            canonicalVersion: currentCanonicalVersion,
            sceneVersion: currentSceneVersion,
            blocksJson: currentScene.blocks,
            contentHash: currentSceneHash,
            createdBy: ownerUserId,
            createdAt: now,
          })
          .returning();

        const updatedBlocks = replaceCanonicalScene(blocks, sceneId, restoredBlocks);
        const nextContentJson = { ...rawContentJson, content: updatedBlocks };

        await tx
          .update(documents)
          .set({
            contentJson: nextContentJson,
            canonicalVersion: nextCanonicalVersion,
            revisionNumber: nextRevisionNumber,
            yjsState: null,
            updatedAt: now,
          })
          .where(eq(documents.id, documentId));

        if (verRow) {
          await tx
            .update(sceneVersions)
            .set({ version: nextSceneVersion, contentHash: nextSceneHash, updatedAt: now })
            .where(eq(sceneVersions.id, verRow.id));
        }

        const [op] = await tx
          .insert(scenePromotionOperations)
          .values({
            documentId,
            sceneId,
            takeId: snap.sourceRevisionId,
            snapshotId: backupSnapshot.id,
            operationType: 'rollback',
            status: 'committed',
            expectedSceneVersion: currentSceneVersion,
            resultSceneVersion: nextSceneVersion,
            syncStatus: 'synced',
            idempotencyKey,
            createdBy: ownerUserId,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        await tx.insert(collaborationAuditLogs).values({
          documentId,
          sceneId,
          actorUserId: ownerUserId,
          action: 'scene_rolled_back',
          targetId: snapshotId,
          metadataJson: { backupSnapshotId: backupSnapshot.id, fromVersion: currentSceneVersion, toVersion: nextSceneVersion },
          createdAt: now,
        });

        const memDoc = memStore.documents.get(documentId);
        if (memDoc) {
          memDoc.contentJson = nextContentJson;
          memDoc.canonicalVersion = nextCanonicalVersion;
          memDoc.revisionNumber = nextRevisionNumber;
          memDoc.yjsState = null;
          memDoc.updatedAt = now;
        }

        return {
          operationId: op.id,
          status: op.status,
          sceneId,
          restoredFromSnapshotId: snapshotId,
          snapshotId: backupSnapshot.id,
          previousSceneVersion: currentSceneVersion,
          newSceneVersion: nextSceneVersion,
          syncStatus: op.syncStatus,
          blocks: restoredBlocks,
        };
      });
    }

    const snap = memStore.sceneSnapshots.get(snapshotId);
    if (!snap || snap.documentId !== documentId || snap.sceneId !== sceneId) {
      throw new ServiceError(404, 'Snapshot not found for this document and scene');
    }
    const restoredBlocks = validateSceneBlocks(sceneId, snap.blocksJson);
    const opKey = `${documentId}:${idempotencyKey}`;
    const existingOp = memStore.scenePromotionOperations.get(opKey);
    if (existingOp) return { ...existingOp, blocks: restoredBlocks };

    const memDoc = memStore.documents.get(documentId);
    if (!memDoc) throw new ServiceError(404, 'Document not found');
    const blocks = getNormalizedDocBlocks(memDoc);
    const currentScene = findSceneSlice(blocks, sceneId);
    const ver = await this.getOrInitSceneVersion(documentId, sceneId, currentScene.blocks);
    if (ver.version !== expectedSceneVersion) {
      throw new ServiceError(409, 'Scene version conflict during rollback', {
        currentSceneVersion: ver.version,
        currentSceneHash: ver.contentHash,
      });
    }

    const backupSnapshot = {
      id: crypto.randomUUID(),
      documentId,
      sceneId,
      sourceType: 'rollback',
      sourceRevisionId: snap.sourceRevisionId,
      canonicalVersion: memDoc.canonicalVersion || 1,
      sceneVersion: ver.version,
      blocksJson: currentScene.blocks,
      contentHash: ver.contentHash,
      createdBy: ownerUserId,
      createdAt: now,
    };
    memStore.sceneSnapshots.set(backupSnapshot.id, backupSnapshot);

    const updatedBlocks = replaceCanonicalScene(blocks, sceneId, restoredBlocks);
    memDoc.contentJson = { ...memDoc.contentJson, content: updatedBlocks };
    memDoc.canonicalVersion = (memDoc.canonicalVersion || 1) + 1;
    memDoc.revisionNumber = (memDoc.revisionNumber || 1) + 1;
    memDoc.yjsState = null;
    memDoc.updatedAt = now;

    const nextSceneVersion = ver.version + 1;
    memStore.sceneVersions.set(`${documentId}:${sceneId}`, {
      documentId,
      sceneId,
      version: nextSceneVersion,
      contentHash: computeSceneContentHash(restoredBlocks),
      updatedAt: now,
    });

    const result = {
      operationId: crypto.randomUUID(),
      status: 'committed',
      sceneId,
      restoredFromSnapshotId: snapshotId,
      snapshotId: backupSnapshot.id,
      previousSceneVersion: ver.version,
      newSceneVersion: nextSceneVersion,
      syncStatus: 'synced',
    };
    memStore.scenePromotionOperations.set(opKey, result);
    try {
      await syncSceneBlocksInActiveCollabRoom(documentId, sceneId, restoredBlocks);
    } catch {}
    return { ...result, blocks: restoredBlocks };
  }
}
