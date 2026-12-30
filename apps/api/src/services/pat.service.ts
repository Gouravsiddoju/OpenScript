import crypto from 'node:crypto';
import { db, userPersonalAccessTokens } from '@openscript/database';
import { eq, and, desc } from 'drizzle-orm';
import { ResilientStore } from './store.service';

export const PAT_SCOPES = ['scripts:read', 'notes:write', 'takes:write', 'scripts:write'] as const;
export type PatScope = (typeof PAT_SCOPES)[number];

export interface PatRecord {
  id: string;
  userId: string;
  name: string;
  tokenPrefix: string;
  scopes: PatScope[];
  allowedProjectIds: string[] | null;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

interface InMemPat extends PatRecord {
  tokenHash: string;
}

const inMemoryPats = new Map<string, InMemPat>();
const rateBuckets = new Map<string, number[]>();

function isDbReadyForPat(): boolean {
  if (process.env.NODE_ENV === 'test' && !process.env.DATABASE_URL) return false;
  return Boolean(db);
}

function hashPat(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function sanitizeScopes(scopes: string[]): PatScope[] {
  const valid = new Set<PatScope>(PAT_SCOPES);
  const filtered = scopes.filter((s): s is PatScope => valid.has(s as PatScope));
  return Array.from(new Set(filtered));
}

function toPublicRecord(row: any): PatRecord {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    tokenPrefix: row.tokenPrefix,
    scopes: sanitizeScopes(Array.isArray(row.scopes) ? row.scopes : []),
    allowedProjectIds: Array.isArray(row.allowedProjectIds) ? row.allowedProjectIds : null,
    expiresAt: row.expiresAt ? new Date(row.expiresAt) : null,
    lastUsedAt: row.lastUsedAt ? new Date(row.lastUsedAt) : null,
    revokedAt: row.revokedAt ? new Date(row.revokedAt) : null,
    createdAt: row.createdAt ? new Date(row.createdAt) : new Date(),
  };
}

export class PatService {
  static async createToken(params: {
    userId: string;
    name: string;
    scopes: PatScope[];
    allowedProjectIds?: string[] | null;
    expiresInDays?: number | null;
  }): Promise<{ token: string; record: PatRecord }> {
    const cleanScopes = sanitizeScopes(params.scopes);
    if (cleanScopes.length === 0) {
      throw new Error('At least one valid scope is required');
    }
    const cleanName = params.name.trim().slice(0, 80) || 'AI Assistant';
    const rawToken = `os_pat_${crypto.randomBytes(24).toString('base64url')}`;
    const tokenPrefix = rawToken.slice(0, 14);
    const tokenHash = hashPat(rawToken);
    const allowedIds =
      Array.isArray(params.allowedProjectIds) && params.allowedProjectIds.length > 0
        ? Array.from(new Set(params.allowedProjectIds))
        : null;
    const expiresAt =
      typeof params.expiresInDays === 'number' && params.expiresInDays > 0
        ? new Date(Date.now() + params.expiresInDays * 86_400_000)
        : null;

    if (isDbReadyForPat()) {
      try {
        const [inserted] = await db
          .insert(userPersonalAccessTokens)
          .values({
            userId: params.userId,
            name: cleanName,
            tokenPrefix,
            tokenHash,
            scopes: cleanScopes,
            allowedProjectIds: allowedIds,
            expiresAt,
          })
          .returning();
        return { token: rawToken, record: toPublicRecord(inserted) };
      } catch (err) {
        if (process.env.NODE_ENV !== 'test') throw err;
      }
    }

    const id = crypto.randomUUID();
    const record: InMemPat = {
      id,
      userId: params.userId,
      name: cleanName,
      tokenPrefix,
      tokenHash,
      scopes: cleanScopes,
      allowedProjectIds: allowedIds,
      expiresAt,
      lastUsedAt: null,
      revokedAt: null,
      createdAt: new Date(),
    };
    inMemoryPats.set(id, record);
    return { token: rawToken, record: toPublicRecord(record) };
  }

  static async listTokens(userId: string): Promise<PatRecord[]> {
    if (isDbReadyForPat()) {
      try {
        const rows = await db
          .select()
          .from(userPersonalAccessTokens)
          .where(eq(userPersonalAccessTokens.userId, userId))
          .orderBy(desc(userPersonalAccessTokens.createdAt));
        return rows.map(toPublicRecord);
      } catch (err) {
        if (process.env.NODE_ENV !== 'test') throw err;
      }
    }

    return Array.from(inMemoryPats.values())
      .filter((t) => t.userId === userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map(toPublicRecord);
  }

  static async revokeToken(userId: string, tokenId: string): Promise<boolean> {
    const now = new Date();
    if (isDbReadyForPat()) {
      try {
        const updated = await db
          .update(userPersonalAccessTokens)
          .set({ revokedAt: now })
          .where(and(eq(userPersonalAccessTokens.id, tokenId), eq(userPersonalAccessTokens.userId, userId)))
          .returning({ id: userPersonalAccessTokens.id });
        return updated.length > 0;
      } catch (err) {
        if (process.env.NODE_ENV !== 'test') throw err;
      }
    }

    const existing = inMemoryPats.get(tokenId);
    if (!existing || existing.userId !== userId) return false;
    existing.revokedAt = now;
    return true;
  }

  static async verifyToken(rawToken: string): Promise<{
    pat: PatRecord;
    user: { id: string; email: string; displayName: string; role: string; platformRole: string; status: string; acceptedTermsVersion: string | null };
  } | null> {
    if (!rawToken || !rawToken.startsWith('os_pat_')) return null;
    const tokenHash = hashPat(rawToken);
    let matched: PatRecord | null = null;

    if (isDbReadyForPat()) {
      try {
        const [row] = await db
          .select()
          .from(userPersonalAccessTokens)
          .where(eq(userPersonalAccessTokens.tokenHash, tokenHash))
          .limit(1);
        if (row) {
          matched = toPublicRecord(row);
        }
      } catch (err) {
        if (process.env.NODE_ENV !== 'test') throw err;
      }
    }

    if (!matched) {
      for (const item of inMemoryPats.values()) {
        if (item.tokenHash === tokenHash) {
          matched = toPublicRecord(item);
          break;
        }
      }
    }

    if (!matched) return null;
    if (matched.revokedAt) return null;
    if (matched.expiresAt && matched.expiresAt.getTime() <= Date.now()) return null;

    const user = await ResilientStore.findUserById(matched.userId);
    if (!user || user.status !== 'active') return null;

    const now = new Date();
    matched.lastUsedAt = now;
    if (isDbReadyForPat()) {
      db.update(userPersonalAccessTokens)
        .set({ lastUsedAt: now })
        .where(eq(userPersonalAccessTokens.id, matched.id))
        .catch(() => {});
    } else {
      const mem = inMemoryPats.get(matched.id);
      if (mem) mem.lastUsedAt = now;
    }

    return {
      pat: matched,
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
        platformRole: user.platformRole ?? 'user',
        status: user.status,
        acceptedTermsVersion: user.acceptedTermsVersion ?? null,
      },
    };
  }

  static checkRateLimit(tokenId: string, isWrite: boolean): boolean {
    const key = `${tokenId}:${isWrite ? 'w' : 'r'}`;
    const limit = isWrite ? 20 : 60;
    const now = Date.now();
    const windowMs = 60_000;
    const timestamps = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (timestamps.length >= limit) {
      rateBuckets.set(key, timestamps);
      return false;
    }
    timestamps.push(now);
    rateBuckets.set(key, timestamps);
    return true;
  }

  static isProjectAllowed(pat: PatRecord, projectId: string): boolean {
    if (!pat.allowedProjectIds || pat.allowedProjectIds.length === 0) return true;
    return pat.allowedProjectIds.includes(projectId);
  }
}
