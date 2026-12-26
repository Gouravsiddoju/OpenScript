import { db, documents, scriptWorkingCopies, sceneVersions, sceneSnapshots, collaborationAuditLogs } from '@openscript/database';
import { and, eq, sql } from 'drizzle-orm';
import { ScreenplayBlock, ScreenplayBlockSchema, ensureSceneIds, extractCanonicalScenes, computeSceneContentHash } from '@openscript/screenplay-schema';
import { ResilientStore, memStore } from './store.service';
import { ServiceError } from './sceneRevision.service';
import { applyWorkingCopyDecision, captureMerge, refreshWorkingCopy, restoreMerge, workingBlocksEqual, workingCopyChanges } from './workingCopyChanges';
import { syncCanonicalBlocksInActiveCollabRoom, syncSceneBlocksInActiveCollabRoom } from '../collab/server';

function blocksOf(value: unknown): ScreenplayBlock[] {
  const parsed = ScreenplayBlockSchema.array().max(50000).safeParse(value);
  if (!parsed.success) throw new ServiceError(422, 'Invalid screenplay blocks');
  const normalized = ensureSceneIds(parsed.data).blocks;
  const ids = normalized.filter((b) => b.type === 'sceneHeading').map((b) => b.sceneId);
  if (new Set(ids).size !== ids.length) throw new ServiceError(422, 'Duplicate scene IDs');
  return normalized;
}

function describe(copy: any) {
  const { reviewHistory: _history, ...visible } = copy;
  return { ...visible, changes: workingCopyChanges(copy.baseContent, copy.content) };
}

export class WorkingCopyService {
  static async open(documentId: string, authorId: string, authorDisplayName: string) {
    const doc = await ResilientStore.getDocument(documentId);
    if (!doc) throw new ServiceError(404, 'Document not found');
    const base = blocksOf(doc.contentJson?.content || []);
    const key = `${documentId}:${authorId}`;
    const now = new Date();
    const record = { id: crypto.randomUUID(), documentId, authorId, authorDisplayName, baseContent: base, content: base, reviewHistory: [], version: 1, createdAt: now, updatedAt: now };
    if (ResilientStore.isDatabaseConnected()) {
      await db.insert(scriptWorkingCopies).values(record).onConflictDoNothing();
      const copy = await db.query.scriptWorkingCopies.findFirst({ where: and(eq(scriptWorkingCopies.documentId, documentId), eq(scriptWorkingCopies.authorId, authorId)) });
      if (!copy) throw new ServiceError(500, 'Could not open working copy');
      const refreshed = refreshWorkingCopy(copy.baseContent as ScreenplayBlock[], copy.content as ScreenplayBlock[], base);
      if (!workingBlocksEqual(refreshed.base, copy.baseContent as ScreenplayBlock[]) || !workingBlocksEqual(refreshed.working, copy.content as ScreenplayBlock[])) {
        const [updated] = await db.update(scriptWorkingCopies).set({ baseContent: refreshed.base, content: refreshed.working, version: copy.version + 1, updatedAt: now })
          .where(and(eq(scriptWorkingCopies.id, copy.id), eq(scriptWorkingCopies.version, copy.version))).returning();
        if (updated) return describe(updated);
        throw new ServiceError(409, 'Working copy changed. Reopen to refresh.');
      }
      return describe(copy);
    }
    if (!memStore.scriptWorkingCopies.has(key)) memStore.scriptWorkingCopies.set(key, record);
    const copy = memStore.scriptWorkingCopies.get(key);
    const refreshed = refreshWorkingCopy(copy.baseContent, copy.content, base);
    if (!workingBlocksEqual(refreshed.base, copy.baseContent) || !workingBlocksEqual(refreshed.working, copy.content)) {
      Object.assign(copy, { baseContent: refreshed.base, content: refreshed.working, version: copy.version + 1, updatedAt: now });
    }
    return describe(copy);
  }

  static async list(documentId: string) {
    const copies = ResilientStore.isDatabaseConnected()
      ? await db.query.scriptWorkingCopies.findMany({ where: eq(scriptWorkingCopies.documentId, documentId) })
      : Array.from(memStore.scriptWorkingCopies.values()).filter((c) => c.documentId === documentId);
    return copies.map(describe).filter((c) => c.changes.length > 0);
  }

  static async history(documentId: string) {
    const copies = ResilientStore.isDatabaseConnected()
      ? await db.query.scriptWorkingCopies.findMany({ where: eq(scriptWorkingCopies.documentId, documentId) })
      : Array.from(memStore.scriptWorkingCopies.values()).filter((c) => c.documentId === documentId);
    return copies.flatMap((copy) => (Array.isArray(copy.reviewHistory) ? copy.reviewHistory : [])
      .filter((entry: any) => entry.decision === 'accepted' && entry.id && entry.merge)
      .map((entry: any) => ({ id: entry.id, copyId: copy.id, authorDisplayName: copy.authorDisplayName,
        changeId: entry.changeId, reviewedAt: entry.reviewedAt, restoredAt: entry.restoredAt || null,
        scope: entry.merge.scope, before: entry.merge.before, after: entry.merge.after })))
      .sort((a, b) => b.reviewedAt.localeCompare(a.reviewedAt));
  }

  static async save(documentId: string, authorId: string, expectedVersion: number, input: unknown) {
    const content = blocksOf(input);
    const now = new Date();
    const key = `${documentId}:${authorId}`;
    if (ResilientStore.isDatabaseConnected()) {
      const [updated] = await db.update(scriptWorkingCopies).set({ content, version: expectedVersion + 1, updatedAt: now })
        .where(and(eq(scriptWorkingCopies.documentId, documentId), eq(scriptWorkingCopies.authorId, authorId), eq(scriptWorkingCopies.version, expectedVersion))).returning();
      if (!updated) throw new ServiceError(409, 'Working copy changed in another session. Reload before saving.');
      return describe(updated);
    }
    const copy = memStore.scriptWorkingCopies.get(key);
    if (!copy || copy.version !== expectedVersion) throw new ServiceError(409, 'Working copy changed in another session. Reload before saving.');
    Object.assign(copy, { content, version: expectedVersion + 1, updatedAt: now });
    return describe(copy);
  }

  static async decide(documentId: string, copyId: string, ownerId: string, changeId: string, accept: boolean, expectedVersion: number) {
    const now = new Date();
    let syncWhole = changeId === 'script';
    const calculate = (copy: any, doc: any) => {
      if (!copy || copy.documentId !== documentId || !doc) throw new ServiceError(404, 'Working copy or document not found');
      if (copy.version !== expectedVersion) throw new ServiceError(409, 'Working copy changed. Refresh before reviewing.');
      const main = blocksOf(doc.contentJson?.content || []);
      const result = applyWorkingCopyDecision(copy.baseContent, copy.content, main, changeId, accept);
      if ('error' in result) throw new ServiceError(409, result.error || 'Change could not be reviewed');
      if (accept && result.main) {
        const hasScene = (blocks: ScreenplayBlock[]) => extractCanonicalScenes(blocks).scenes.some((s) => s.sceneId === changeId);
        syncWhole = syncWhole || hasScene(main) !== hasScene(result.main);
      }
      const reviewedContent = changeId === 'script' ? copy.content
        : extractCanonicalScenes(copy.content).scenes.find((s) => s.sceneId === changeId)?.blocks || [];
      return { main, result, history: [...(Array.isArray(copy.reviewHistory) ? copy.reviewHistory : []), {
        id: crypto.randomUUID(), changeId, decision: accept ? 'accepted' : 'rejected', reviewedBy: ownerId,
        reviewedAt: now.toISOString(), content: reviewedContent,
        ...(accept ? { merge: captureMerge(main, result.main, changeId) } : {})
      }] };
    };
    let merged: ScreenplayBlock[] | null = null;
    let updatedCopy: any;
    if (ResilientStore.isDatabaseConnected()) {
      updatedCopy = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM documents WHERE id = ${documentId} FOR UPDATE`);
        await tx.execute(sql`SELECT id FROM script_working_copies WHERE id = ${copyId} FOR UPDATE`);
        const doc = await tx.query.documents.findFirst({ where: eq(documents.id, documentId) });
        const copy = await tx.query.scriptWorkingCopies.findFirst({ where: eq(scriptWorkingCopies.id, copyId) });
        const { main, result, history } = calculate(copy, doc);
        if (accept) {
          merged = result.main;
          await this.recordSceneVersions(tx, documentId, ownerId, main, result.main, doc!.canonicalVersion, now);
          await tx.update(documents).set({ contentJson: { ...doc!.contentJson as object, content: result.main }, yjsState: null,
            canonicalVersion: doc!.canonicalVersion + 1, revisionNumber: doc!.revisionNumber + 1, updatedAt: now }).where(eq(documents.id, documentId));
        }
        const [updated] = await tx.update(scriptWorkingCopies).set({ baseContent: result.base, content: result.working, reviewHistory: history, version: expectedVersion + 1, updatedAt: now }).where(eq(scriptWorkingCopies.id, copyId)).returning();
        await tx.insert(collaborationAuditLogs).values({ documentId, actorUserId: ownerId, action: accept ? 'working_copy_accepted' : 'working_copy_rejected', targetId: copyId, metadataJson: { changeId }, createdAt: now });
        return updated;
      });
    } else {
      const copy = Array.from(memStore.scriptWorkingCopies.values()).find((c) => c.id === copyId);
      const doc = memStore.documents.get(documentId);
      if (!doc) throw new ServiceError(404, 'Document not found');
      const { result, history } = calculate(copy, doc);
      if (accept) {
        merged = result.main;
        doc.contentJson = { ...doc.contentJson, content: result.main };
        doc.canonicalVersion = (doc.canonicalVersion || 1) + 1;
        doc.revisionNumber = (doc.revisionNumber || 1) + 1;
        doc.yjsState = null;
      }
      Object.assign(copy, { baseContent: result.base, content: result.working, reviewHistory: history, version: expectedVersion + 1, updatedAt: now });
      updatedCopy = copy;
    }
    if (merged) {
      const blocks = merged as ScreenplayBlock[];
      if (syncWhole) await syncCanonicalBlocksInActiveCollabRoom(documentId, blocks);
      else {
        const scene = extractCanonicalScenes(blocks).scenes.find((s) => s.sceneId === changeId);
        if (scene) await syncSceneBlocksInActiveCollabRoom(documentId, changeId, scene.blocks);
      }
    }
    return { copy: describe(updatedCopy), ...(merged ? { main: merged } : {}) };
  }

  static async restore(documentId: string, copyId: string, historyId: string, ownerId: string) {
    const now = new Date();
    const calculate = (copy: any, doc: any) => {
      if (!copy || copy.documentId !== documentId || !doc) throw new ServiceError(404, 'Change history not found');
      const history = Array.isArray(copy.reviewHistory) ? copy.reviewHistory : [];
      const entry = history.find((item: any) => item.id === historyId && item.decision === 'accepted' && item.merge);
      if (!entry) throw new ServiceError(404, 'Change history not found');
      if (entry.restoredAt) throw new ServiceError(409, 'This change has already been restored');
      const result = restoreMerge(blocksOf(doc.contentJson?.content || []), entry.changeId, entry.merge);
      if ('error' in result) throw new ServiceError(409, result.error);
      return { blocks: result.blocks, history: history.map((item: any) => item.id === historyId ? { ...item, restoredAt: now.toISOString(), restoredBy: ownerId } : item) };
    };
    let blocks: ScreenplayBlock[];
    if (ResilientStore.isDatabaseConnected()) {
      blocks = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM documents WHERE id = ${documentId} FOR UPDATE`);
        await tx.execute(sql`SELECT id FROM script_working_copies WHERE id = ${copyId} FOR UPDATE`);
        const doc = await tx.query.documents.findFirst({ where: eq(documents.id, documentId) });
        const copy = await tx.query.scriptWorkingCopies.findFirst({ where: eq(scriptWorkingCopies.id, copyId) });
        const result = calculate(copy, doc);
        await this.recordSceneVersions(tx, documentId, ownerId, blocksOf((doc!.contentJson as { content?: unknown } | null)?.content || []), result.blocks, doc!.canonicalVersion, now);
        await tx.update(documents).set({ contentJson: { ...doc!.contentJson as object, content: result.blocks }, yjsState: null,
          canonicalVersion: doc!.canonicalVersion + 1, revisionNumber: doc!.revisionNumber + 1, updatedAt: now }).where(eq(documents.id, documentId));
        await tx.update(scriptWorkingCopies).set({ reviewHistory: result.history, updatedAt: now }).where(eq(scriptWorkingCopies.id, copyId));
        await tx.insert(collaborationAuditLogs).values({ documentId, actorUserId: ownerId, action: 'working_copy_restored', targetId: copyId, metadataJson: { historyId }, createdAt: now });
        return result.blocks;
      });
    } else {
      const copy = Array.from(memStore.scriptWorkingCopies.values()).find((c) => c.id === copyId);
      const doc = memStore.documents.get(documentId);
      if (!copy || !doc) throw new ServiceError(404, 'Change history not found');
      const result = calculate(copy, doc);
      blocks = result.blocks;
      doc.contentJson = { ...doc.contentJson, content: blocks };
      doc.canonicalVersion = (doc.canonicalVersion || 1) + 1;
      doc.revisionNumber = (doc.revisionNumber || 1) + 1;
      doc.yjsState = null;
      copy.reviewHistory = result.history;
    }
    await syncCanonicalBlocksInActiveCollabRoom(documentId, blocks);
    return { main: blocks };
  }

  private static async recordSceneVersions(tx: any, documentId: string, ownerId: string, before: ScreenplayBlock[], after: ScreenplayBlock[], canonicalVersion: number, now: Date) {
    const oldScenes = extractCanonicalScenes(before).scenes;
    const newScenes = extractCanonicalScenes(after).scenes;
    for (const scene of oldScenes) {
      const next = newScenes.find((s) => s.sceneId === scene.sceneId);
      const oldHash = computeSceneContentHash(scene.blocks);
      const nextHash = computeSceneContentHash(next?.blocks || []);
      if (oldHash === nextHash) continue;
      const version = await tx.query.sceneVersions.findFirst({ where: and(eq(sceneVersions.documentId, documentId), eq(sceneVersions.sceneId, scene.sceneId)) });
      await tx.insert(sceneSnapshots).values({ documentId, sceneId: scene.sceneId, sourceType: 'working-copy', canonicalVersion, sceneVersion: version?.version || 1, blocksJson: scene.blocks, contentHash: oldHash, createdBy: ownerId, createdAt: now });
      if (version) await tx.update(sceneVersions).set({ version: version.version + 1, contentHash: nextHash, updatedAt: now }).where(eq(sceneVersions.id, version.id));
      else await tx.insert(sceneVersions).values({ documentId, sceneId: scene.sceneId, version: 2, contentHash: nextHash, updatedAt: now });
    }
  }
}
