import crypto from 'crypto';
import { db, sceneLeases, collaborationAuditLogs } from '@openscript/database';
import { eq, and } from 'drizzle-orm';
import { isValidSceneUuid } from '@openscript/screenplay-schema';
import { ResilientStore, memStore } from './store.service';
import { ServiceError } from './sceneRevision.service';

export const DEFAULT_LEASE_TTL_MS = 30_000;

function hashLeaseToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function generateLeaseToken(): string {
  return crypto.randomBytes(24).toString('hex');
}

function sanitizeLease(lease: any) {
  return {
    id: lease.id,
    documentId: lease.documentId,
    sceneId: lease.sceneId,
    holderUserId: lease.holderUserId,
    holderDisplayName: lease.holderDisplayName || 'Collaborator',
    acquiredAt: lease.acquiredAt,
    lastRenewedAt: lease.lastRenewedAt,
    expiresAt: lease.expiresAt,
  };
}

export class SceneLeaseService {
  static async listActiveLeases(documentId: string) {
    const doc = await ResilientStore.getDocument(documentId);
    if (!doc) throw new ServiceError(404, 'Document not found');

    const nowMs = Date.now();
    if (ResilientStore.isDatabaseConnected()) {
      const rows = await db
        .select()
        .from(sceneLeases)
        .where(eq(sceneLeases.documentId, documentId));
      return {
        leases: rows
          .filter((r) => new Date(r.expiresAt).getTime() > nowMs)
          .map(sanitizeLease),
      };
    }

    const leases: any[] = [];
    for (const [key, lease] of memStore.sceneLeases.entries()) {
      if (lease.documentId !== documentId) continue;
      if (new Date(lease.expiresAt).getTime() <= nowMs) {
        memStore.sceneLeases.delete(key);
        continue;
      }
      leases.push(sanitizeLease(lease));
    }
    return { leases };
  }

  static async acquireLease(params: {
    documentId: string;
    sceneId: string;
    userId: string;
    displayName: string;
    ttlMs?: number;
  }) {
    const { documentId, sceneId, userId, displayName, ttlMs = DEFAULT_LEASE_TTL_MS } = params;
    if (!isValidSceneUuid(sceneId)) {
      throw new ServiceError(400, 'Invalid sceneId UUID');
    }

    const doc = await ResilientStore.getDocument(documentId);
    if (!doc) throw new ServiceError(404, 'Document not found');
    if (((doc as any).collabMode || 'revisions') !== 'live') {
      throw new ServiceError(409, 'Scene leases are only available in Live Co-Writing mode');
    }

    const now = new Date();
    const clampedTtl = Math.max(100, Math.min(ttlMs, 120_000));
    const expiresAt = new Date(now.getTime() + clampedTtl);
    const leaseToken = generateLeaseToken();
    const tokenHash = hashLeaseToken(leaseToken);

    if (ResilientStore.isDatabaseConnected()) {
      return await db.transaction(async (tx) => {
        const existing = await tx.query.sceneLeases.findFirst({
          where: and(eq(sceneLeases.documentId, documentId), eq(sceneLeases.sceneId, sceneId)),
        });

        if (existing && new Date(existing.expiresAt).getTime() > now.getTime() && existing.holderUserId !== userId) {
          throw new ServiceError(409, 'Scene is currently locked by another writer', {
            holderUserId: existing.holderUserId,
            holderDisplayName: existing.holderDisplayName,
            expiresAt: existing.expiresAt,
          });
        }

        let saved: any;
        if (existing) {
          const [updated] = await tx
            .update(sceneLeases)
            .set({
              holderUserId: userId,
              holderDisplayName: displayName,
              leaseTokenHash: tokenHash,
              acquiredAt: existing.holderUserId === userId ? existing.acquiredAt : now,
              lastRenewedAt: now,
              expiresAt,
            })
            .where(eq(sceneLeases.id, existing.id))
            .returning();
          saved = updated;
        } else {
          const [inserted] = await tx
            .insert(sceneLeases)
            .values({
              documentId,
              sceneId,
              holderUserId: userId,
              holderDisplayName: displayName,
              leaseTokenHash: tokenHash,
              acquiredAt: now,
              lastRenewedAt: now,
              expiresAt,
            })
            .returning();
          saved = inserted;
        }

        await tx.insert(collaborationAuditLogs).values({
          documentId,
          sceneId,
          actorUserId: userId,
          action: 'lease_acquired',
          targetId: saved.id,
          metadataJson: { expiresAt: expiresAt.toISOString() },
          createdAt: now,
        });

        return { lease: sanitizeLease(saved), leaseToken };
      });
    }

    const key = `${documentId}:${sceneId}`;
    const existing = memStore.sceneLeases.get(key);
    if (existing && new Date(existing.expiresAt).getTime() > now.getTime() && existing.holderUserId !== userId) {
      throw new ServiceError(409, 'Scene is currently locked by another writer', {
        holderUserId: existing.holderUserId,
        holderDisplayName: existing.holderDisplayName,
        expiresAt: existing.expiresAt,
      });
    }

    const record = {
      id: existing?.id || crypto.randomUUID(),
      documentId,
      sceneId,
      holderUserId: userId,
      holderDisplayName: displayName,
      leaseTokenHash: tokenHash,
      acquiredAt: existing && existing.holderUserId === userId ? existing.acquiredAt : now,
      lastRenewedAt: now,
      expiresAt,
    };
    memStore.sceneLeases.set(key, record);
    memStore.collaborationAuditLogs.push({
      id: crypto.randomUUID(),
      documentId,
      sceneId,
      actorUserId: userId,
      action: 'lease_acquired',
      targetId: record.id,
      metadataJson: { expiresAt: expiresAt.toISOString() },
      createdAt: now,
    });
    return { lease: sanitizeLease(record), leaseToken };
  }

  static async renewLease(params: {
    documentId: string;
    sceneId: string;
    userId: string;
    leaseToken: string;
    ttlMs?: number;
  }) {
    const { documentId, sceneId, userId, leaseToken, ttlMs = DEFAULT_LEASE_TTL_MS } = params;
    const now = new Date();
    const clampedTtl = Math.max(100, Math.min(ttlMs, 120_000));
    const nextExpiresAt = new Date(now.getTime() + clampedTtl);
    const tokenHash = hashLeaseToken(leaseToken);

    if (ResilientStore.isDatabaseConnected()) {
      const existing = await db.query.sceneLeases.findFirst({
        where: and(eq(sceneLeases.documentId, documentId), eq(sceneLeases.sceneId, sceneId)),
      });
      if (!existing) throw new ServiceError(404, 'Active scene lease not found');
      if (new Date(existing.expiresAt).getTime() <= now.getTime()) {
        throw new ServiceError(409, 'Scene lease has expired');
      }
      if (existing.holderUserId !== userId || existing.leaseTokenHash !== tokenHash) {
        throw new ServiceError(403, 'Forbidden: Invalid or mismatched lease token');
      }

      const [updated] = await db
        .update(sceneLeases)
        .set({ lastRenewedAt: now, expiresAt: nextExpiresAt })
        .where(eq(sceneLeases.id, existing.id))
        .returning();
      return { lease: sanitizeLease(updated) };
    }

    const key = `${documentId}:${sceneId}`;
    const existing = memStore.sceneLeases.get(key);
    if (!existing) throw new ServiceError(404, 'Active scene lease not found');
    if (new Date(existing.expiresAt).getTime() <= now.getTime()) {
      memStore.sceneLeases.delete(key);
      throw new ServiceError(409, 'Scene lease has expired');
    }
    if (existing.holderUserId !== userId || existing.leaseTokenHash !== tokenHash) {
      throw new ServiceError(403, 'Forbidden: Invalid or mismatched lease token');
    }

    existing.lastRenewedAt = now;
    existing.expiresAt = nextExpiresAt;
    return { lease: sanitizeLease(existing) };
  }

  static async releaseLease(params: {
    documentId: string;
    sceneId: string;
    userId: string;
    leaseToken: string;
  }) {
    const { documentId, sceneId, userId, leaseToken } = params;
    const tokenHash = hashLeaseToken(leaseToken);
    const now = new Date();

    if (ResilientStore.isDatabaseConnected()) {
      const existing = await db.query.sceneLeases.findFirst({
        where: and(eq(sceneLeases.documentId, documentId), eq(sceneLeases.sceneId, sceneId)),
      });
      if (!existing) return { success: true };
      if (existing.holderUserId !== userId || existing.leaseTokenHash !== tokenHash) {
        throw new ServiceError(403, 'Forbidden: Cannot release another writer’s lease');
      }
      await db.delete(sceneLeases).where(eq(sceneLeases.id, existing.id));
      await db.insert(collaborationAuditLogs).values({
        documentId,
        sceneId,
        actorUserId: userId,
        action: 'lease_released',
        targetId: existing.id,
        metadataJson: null,
        createdAt: now,
      });
      return { success: true };
    }

    const key = `${documentId}:${sceneId}`;
    const existing = memStore.sceneLeases.get(key);
    if (!existing) return { success: true };
    if (existing.holderUserId !== userId || existing.leaseTokenHash !== tokenHash) {
      throw new ServiceError(403, 'Forbidden: Cannot release another writer’s lease');
    }
    memStore.sceneLeases.delete(key);
    memStore.collaborationAuditLogs.push({
      id: crypto.randomUUID(),
      documentId,
      sceneId,
      actorUserId: userId,
      action: 'lease_released',
      targetId: existing.id,
      metadataJson: null,
      createdAt: now,
    });
    return { success: true };
  }

  static async takeoverLease(params: {
    documentId: string;
    sceneId: string;
    ownerUserId: string;
    ownerDisplayName: string;
    ttlMs?: number;
  }) {
    const { documentId, sceneId, ownerUserId, ownerDisplayName, ttlMs = DEFAULT_LEASE_TTL_MS } = params;
    if (!isValidSceneUuid(sceneId)) {
      throw new ServiceError(400, 'Invalid sceneId UUID');
    }

    const doc = await ResilientStore.getDocument(documentId);
    if (!doc) throw new ServiceError(404, 'Document not found');

    const now = new Date();
    const clampedTtl = Math.max(100, Math.min(ttlMs, 120_000));
    const expiresAt = new Date(now.getTime() + clampedTtl);
    const leaseToken = generateLeaseToken();
    const tokenHash = hashLeaseToken(leaseToken);

    if (ResilientStore.isDatabaseConnected()) {
      return await db.transaction(async (tx) => {
        const existing = await tx.query.sceneLeases.findFirst({
          where: and(eq(sceneLeases.documentId, documentId), eq(sceneLeases.sceneId, sceneId)),
        });

        let saved: any;
        if (existing) {
          const [updated] = await tx
            .update(sceneLeases)
            .set({
              holderUserId: ownerUserId,
              holderDisplayName: ownerDisplayName,
              leaseTokenHash: tokenHash,
              acquiredAt: now,
              lastRenewedAt: now,
              expiresAt,
            })
            .where(eq(sceneLeases.id, existing.id))
            .returning();
          saved = updated;
        } else {
          const [inserted] = await tx
            .insert(sceneLeases)
            .values({
              documentId,
              sceneId,
              holderUserId: ownerUserId,
              holderDisplayName: ownerDisplayName,
              leaseTokenHash: tokenHash,
              acquiredAt: now,
              lastRenewedAt: now,
              expiresAt,
            })
            .returning();
          saved = inserted;
        }

        await tx.insert(collaborationAuditLogs).values({
          documentId,
          sceneId,
          actorUserId: ownerUserId,
          action: 'lease_takeover',
          targetId: saved.id,
          metadataJson: { previousHolderUserId: existing?.holderUserId || null },
          createdAt: now,
        });

        return { lease: sanitizeLease(saved), leaseToken };
      });
    }

    const key = `${documentId}:${sceneId}`;
    const existing = memStore.sceneLeases.get(key);
    const record = {
      id: existing?.id || crypto.randomUUID(),
      documentId,
      sceneId,
      holderUserId: ownerUserId,
      holderDisplayName: ownerDisplayName,
      leaseTokenHash: tokenHash,
      acquiredAt: now,
      lastRenewedAt: now,
      expiresAt,
    };
    memStore.sceneLeases.set(key, record);
    memStore.collaborationAuditLogs.push({
      id: crypto.randomUUID(),
      documentId,
      sceneId,
      actorUserId: ownerUserId,
      action: 'lease_takeover',
      targetId: record.id,
      metadataJson: { previousHolderUserId: existing?.holderUserId || null },
      createdAt: now,
    });
    return { lease: sanitizeLease(record), leaseToken };
  }

  static async revokeAllLeases(documentId: string) {
    if (ResilientStore.isDatabaseConnected()) {
      await db.delete(sceneLeases).where(eq(sceneLeases.documentId, documentId));
    }
    for (const [key, lease] of memStore.sceneLeases.entries()) {
      if (lease.documentId === documentId) {
        memStore.sceneLeases.delete(key);
      }
    }
  }
}
