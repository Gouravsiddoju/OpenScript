import crypto from 'node:crypto';
import {
  db,
  queryClient,
  projects,
  documents,
  documentRevisions,
  projectMembers,
  scriptNotes,
  scriptNoteReplies,
  users,
  sessions,
  passwordResets,
  adminAuditLogs,
  systemSettings,
  betaAccessRequests,
  emailDeliveryLogs,
  aiUsageLogs,
  sceneRevisions,
  sceneSnapshots,
  sceneVersions,
  scenePromotionOperations,
  collaborationAuditLogs,
  sceneLeases,
} from '@openscript/database';
import { eq, and, ne, desc, asc, gt, gte, count, inArray, sql } from 'drizzle-orm';
import { calculateDocumentMetrics } from './documentMetrics';

import {
  isPlaceholderTitle,
  cleanAuthorValue,
  sanitizeDocumentMetadata,
} from '@openscript/screenplay-schema';

export { isPlaceholderTitle, cleanAuthorValue, sanitizeDocumentMetadata };
import {
  CanonicalScreenplayDocument,
  ensureSceneIds,
  PlatformRole,
  UserAccountStatus,
  PlatformRoleSchema,
  UserAccountStatusSchema,
  PlanTier,
  PlanTierSchema,
  SystemSettingsMap,
  SystemSettingKey,
  DEFAULT_SYSTEM_SETTINGS,
  AdminUserSummary,
  AdminProjectSummary,
  AdminEmailLog,
  AdminBillingSummary,
} from '@openscript/screenplay-schema';

function summarizeDocumentMetrics(doc: any): {
  sceneCount: number;
  wordCount: number;
  pageCount: number;
  draftLabel: string;
  draftColor: string;
  docUpdatedAt?: Date;
} {
  const contentJson = doc?.contentJson as any;
  const { sceneCount, wordCount, pageCount } = calculateDocumentMetrics(doc);
  const meta = contentJson?.metadata || {};
  return {
    sceneCount,
    wordCount,
    pageCount,
    draftLabel: typeof meta.draftLabel === 'string' && meta.draftLabel.trim() ? meta.draftLabel : 'First Draft',
    draftColor: typeof meta.draftColor === 'string' && meta.draftColor.trim() ? meta.draftColor : 'white',
    docUpdatedAt: doc?.updatedAt ? new Date(doc.updatedAt) : undefined,
  };
}

export interface InMemUser {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  role: string;
  platformRole: PlatformRole;
  status: UserAccountStatus;
  suspendedReason?: string | null;
  planTier: PlanTier;
  planExpiresAt?: Date | null;
  bonusAiCredits: number;
  mustChangePassword: boolean;
  acceptedTermsVersion?: string | null;
  acceptedTermsAt?: Date | null;
  lastLoginAt?: Date | null;
  createdAt: Date;
}

export interface InMemEmailDeliveryLog {
  id: string;
  templateType: string;
  recipientEmail: string;
  provider: string;
  status: string;
  providerMessageId?: string | null;
  errorMessage?: string | null;
  createdAt: Date;
}

export interface InMemAiUsageLog {
  id: string;
  userId?: string | null;
  projectId?: string | null;
  feature: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  creditsUsed: number;
  estimatedCostUsdMicros: number;
  createdAt: Date;
}

export interface InMemAdminAuditLog {
  id: string;
  actorUserId?: string | null;
  actorEmail?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  reason?: string | null;
  metadataJson?: Record<string, any> | null;
  ipAddress?: string | null;
  createdAt: Date;
}

export function getBootstrapAdminEmails(): Set<string> {
  const raw = process.env.ADMIN_BOOTSTRAP_EMAILS || '';
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function resolveEffectivePlatformRole(email: string, storedRole?: string | null): PlatformRole {
  const cleanEmail = email.toLowerCase().trim();
  if (cleanEmail && getBootstrapAdminEmails().has(cleanEmail)) {
    return 'super_admin';
  }
  const parsed = PlatformRoleSchema.safeParse(storedRole);
  return parsed.success ? parsed.data : 'user';
}

function normalizeAccountStatus(raw?: string | null): UserAccountStatus {
  const parsed = UserAccountStatusSchema.safeParse(raw);
  return parsed.success ? parsed.data : 'active';
}

function normalizePlanTier(raw?: string | null): PlanTier {
  const parsed = PlanTierSchema.safeParse(raw);
  return parsed.success ? parsed.data : 'free';
}

function mapUserRow(u: any): InMemUser {
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    passwordHash: u.passwordHash,
    role: 'owner',
    platformRole: resolveEffectivePlatformRole(u.email, u.platformRole),
    status: normalizeAccountStatus(u.status),
    suspendedReason: u.suspendedReason ?? null,
    planTier: normalizePlanTier(u.planTier),
    planExpiresAt: u.planExpiresAt ? new Date(u.planExpiresAt) : null,
    bonusAiCredits: typeof u.bonusAiCredits === 'number' ? u.bonusAiCredits : Number(u.bonusAiCredits || 0),
    mustChangePassword: Boolean(u.mustChangePassword),
    acceptedTermsVersion: u.acceptedTermsVersion ?? null,
    acceptedTermsAt: u.acceptedTermsAt ? new Date(u.acceptedTermsAt) : null,
    lastLoginAt: u.lastLoginAt ?? null,
    createdAt: u.createdAt,
  };
}

export interface InMemPasswordReset {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
}

export interface InMemSession {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
}

export interface InMemProject {
  id: string;
  name: string;
  description?: string | null;
  ownerId: string;
  feedbackSharingEnabled: boolean;
  feedbackShareVersion: number;
  feedbackShareEnabledAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface InMemDocument {
  id: string;
  projectId: string;
  title: string;
  schemaVersion: number;
  contentJson: any;
  yjsState?: string | null;
  revisionNumber: number;
  canonicalVersion?: number;
  collabMode?: 'revisions' | 'live';
  collabModeVersion?: number;
  isLocked: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface InMemMember {
  id: string;
  projectId: string;
  userId: string;
  role: string;
  email: string;
  displayName: string;
  invitedBy?: string;
  status?: string;
  invitedAt?: Date;
  createdAt: Date;
}

export interface InMemNote {
  id: string;
  documentId: string;
  blockId: string;
  authorId?: string;
  authorName: string;
  authorColor: string;
  category: string;
  content: string;
  isResolved: boolean;
  resolvedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
  replies?: InMemReply[];
}

export interface InMemReply {
  id: string;
  noteId: string;
  authorId?: string;
  authorName: string;
  authorColor: string;
  content: string;
  createdAt: Date;
}

// In-memory data store for resilient offline/development fallback
class MemoryStore {
  projects = new Map<string, InMemProject>();
  documents = new Map<string, InMemDocument>();
  documentRevisions = new Map<string, any[]>();
  members = new Map<string, InMemMember>();
  notes = new Map<string, InMemNote>();
  replies = new Map<string, InMemReply[]>();
  users = new Map<string, InMemUser>();
  sessions = new Map<string, InMemSession>();
  passwordResets = new Map<string, InMemPasswordReset>();
  adminAuditLogs: InMemAdminAuditLog[] = [];
  systemSettings = new Map<string, any>();
  emailDeliveryLogs: InMemEmailDeliveryLog[] = [];
  aiUsageLogs: InMemAiUsageLog[] = [];
  sceneRevisions = new Map<string, any>();
  scriptWorkingCopies = new Map<string, any>();
  sceneSnapshots = new Map<string, any>();
  sceneVersions = new Map<string, any>();
  scenePromotionOperations = new Map<string, any>();
  collaborationAuditLogs: any[] = [];
  sceneLeases = new Map<string, any>();

  constructor() {
    // Clean production store: no dummy demo seed users or mock collaborators
  }
}

export const memStore = new MemoryStore();

let dbAvailable = true;
let lastDbError = 0;
let dbUnavailablePermanent = false;

function isDbActive(): boolean {
  if (process.env.NODE_ENV === 'test' && !process.env.DATABASE_URL) return false;
  if (dbUnavailablePermanent) return false;
  if (!dbAvailable && Date.now() - lastDbError < 20000) return false;
  return true;
}

function handleDbErr(err: any) {
  const cause = err?.cause ?? err;
  const code = String(cause?.code || err?.code || '');
  const msg = String(cause?.message || err?.message || code);
  const isConfigOrAuthErr =
    code === '28000' ||
    code === '28P01' ||
    code === '3D000' ||
    code === '42P01' ||
    (msg.includes('role ') && msg.includes('does not exist')) ||
    (msg.includes('database ') && msg.includes('does not exist')) ||
    msg.includes('password authentication failed') ||
    msg.includes('no pg_hba.conf entry');

  if (
    isConfigOrAuthErr ||
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'EAI_AGAIN' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNRESET' ||
    msg.includes('ECONNREFUSED') ||
    msg.includes('ENOTFOUND') ||
    err?.name === 'AggregateError'
  ) {
    dbAvailable = false;
    lastDbError = Date.now();
    if (isConfigOrAuthErr && !process.env.DATABASE_URL) {
      dbUnavailablePermanent = true;
    }
  }
}

/**
 * Universal Resilient Store Service that safely queries PostgreSQL,
 * falling back gracefully to memory store if PostgreSQL is unreachable.
 */
export class ResilientStore {
  // ---- PROJECTS ----
  static async listProjects(userId?: string) {
    if (isDbActive()) try {
      let visibleProjects: any[] = [];
      if (userId) {
        const memberRows = await db.query.projectMembers.findMany({
          where: eq(projectMembers.userId, userId),
        });
        const memberProjectIds = new Set(memberRows.map((m) => m.projectId));

        const allProjects = await db.query.projects.findMany({ orderBy: [desc(projects.updatedAt)] });
        visibleProjects = allProjects.filter(
          (p) => p.id !== '00000000-0000-0000-0000-000000000000' && (p.ownerId === userId || memberProjectIds.has(p.id))
        );
      } else {
        const all = await db.query.projects.findMany({ orderBy: [desc(projects.updatedAt)] });
        visibleProjects = all.filter((p) => p.id !== '00000000-0000-0000-0000-000000000000');
      }

      if (visibleProjects.length === 0) return [];
      const projectIds = visibleProjects.map((p) => p.id);
      const peopleByProject = new Map<string, Array<{ id: string; displayName: string }>>();
      const addPerson = (projectId: string, person: { id: string; displayName: string }) => {
        const people = peopleByProject.get(projectId) || [];
        if (!people.some((p) => p.id === person.id)) people.push(person);
        peopleByProject.set(projectId, people);
      };
      const owners = await db.select({ id: users.id, displayName: users.displayName })
        .from(users).where(inArray(users.id, [...new Set(visibleProjects.map((p) => p.ownerId))]));
      const ownerById = new Map(owners.map((owner) => [owner.id, owner]));
      for (const project of visibleProjects) {
        const owner = ownerById.get(project.ownerId);
        if (owner) addPerson(project.id, owner);
      }
      const members = await db.select({
        projectId: projectMembers.projectId,
        id: users.id,
        displayName: users.displayName,
      }).from(projectMembers).innerJoin(users, eq(projectMembers.userId, users.id))
        .where(inArray(projectMembers.projectId, projectIds)).orderBy(asc(projectMembers.createdAt));
      for (const { projectId, id, displayName } of members) addPerson(projectId, { id, displayName });
      const docRows = await db
        .select({
          id: documents.id,
          projectId: documents.projectId,
          contentJson: documents.contentJson,
          yjsState: documents.yjsState,
          updatedAt: documents.updatedAt,
        })
        .from(documents)
        .where(inArray(documents.projectId, projectIds));

      const docByProjectId = new Map<string, any>();
      for (const d of docRows) {
        const pid = d.projectId || d.id;
        const prev = docByProjectId.get(pid);
        if (!prev || new Date(d.updatedAt).getTime() > new Date(prev.updatedAt).getTime()) {
          docByProjectId.set(pid, d);
        }
      }

      return visibleProjects.map((p) => {
        const doc = docByProjectId.get(p.id);
        const owner = ownerById.get(p.ownerId);
        const ownerDisplayName = owner?.displayName || '';
        const cardCollaborators = peopleByProject.get(p.id) || [];
        const docMeta = doc?.contentJson?.metadata;
        const rawDocAuthor = Array.isArray(docMeta?.authors)
          ? docMeta.authors.map((a: unknown) => cleanAuthorValue(typeof a === 'string' ? a : '')).filter(Boolean).join(', ')
          : cleanAuthorValue(docMeta?.author);
        const resolvedAuthor = rawDocAuthor || cleanAuthorValue(p.description) || ownerDisplayName || 'Screenwriter';
        const resolvedName = !isPlaceholderTitle(p.name)
          ? p.name
          : !isPlaceholderTitle(docMeta?.title)
          ? docMeta.title
          : p.name;
        if (!doc) {
        return {
          ...p,
          name: resolvedName,
          author: resolvedAuthor,
          ownerDisplayName,
          cardCollaborators,
          sceneCount: 0,
          wordCount: 0,
          pageCount: 0,
        };
      }
        const summary = summarizeDocumentMetrics(doc);
        const latestUpdated =
          summary.docUpdatedAt && summary.docUpdatedAt.getTime() > new Date(p.updatedAt).getTime()
            ? summary.docUpdatedAt
            : p.updatedAt;
        return {
          ...p,
          name: resolvedName,
          author: resolvedAuthor,
          ownerDisplayName,
          cardCollaborators,
          updatedAt: latestUpdated,
          sceneCount: summary.sceneCount,
          wordCount: summary.wordCount,
          pageCount: summary.pageCount,
          draftLabel: summary.draftLabel,
          draftColor: summary.draftColor,
        };
      });
    } catch (err) { handleDbErr(err); }

    const all = Array.from(memStore.projects.values());
    let visibleMem = all.filter((p) => p.id !== '00000000-0000-0000-0000-000000000000');
    if (userId) {
      const memMemberProjectIds = new Set(
        Array.from(memStore.members.values())
          .filter((m) => m.userId === userId)
          .map((m) => m.projectId)
      );
      visibleMem = visibleMem.filter((p) => p.ownerId === userId || memMemberProjectIds.has(p.id));
    }
    return visibleMem.map((p) => {
      const doc = Array.from(memStore.documents.values()).find((d) => (d.projectId || d.id) === p.id);
      const owner = memStore.users.get(p.ownerId);
      const ownerDisplayName = owner?.displayName || '';
      const cardCollaborators = [
        ...(owner ? [{ id: owner.id, displayName: owner.displayName }] : []),
        ...Array.from(memStore.members.values())
          .filter((m) => m.projectId === p.id && m.userId !== p.ownerId)
          .map((m) => ({ id: m.userId, displayName: m.displayName || 'Collaborator' })),
      ];
      const docMeta = doc?.contentJson?.metadata;
      const rawDocAuthor = Array.isArray(docMeta?.authors)
        ? docMeta.authors.map((a: unknown) => cleanAuthorValue(typeof a === 'string' ? a : '')).filter(Boolean).join(', ')
        : cleanAuthorValue(docMeta?.author);
      const resolvedAuthor = rawDocAuthor || cleanAuthorValue(p.description) || ownerDisplayName || 'Screenwriter';
      const resolvedName = !isPlaceholderTitle(p.name)
        ? p.name
        : !isPlaceholderTitle(docMeta?.title)
        ? docMeta.title
        : p.name;
      if (!doc) {
        return {
          ...p,
          name: resolvedName,
          author: resolvedAuthor,
          ownerDisplayName,
          cardCollaborators,
          sceneCount: 0,
          wordCount: 0,
          pageCount: 0,
        };
      }
      const summary = summarizeDocumentMetrics(doc);
      return {
        ...p,
        name: resolvedName,
        author: resolvedAuthor,
        ownerDisplayName,
        cardCollaborators,
        sceneCount: summary.sceneCount,
        wordCount: summary.wordCount,
        pageCount: summary.pageCount,
        draftLabel: summary.draftLabel,
        draftColor: summary.draftColor,
      };
    });
  }

  static async countOwnedProjects(userId: string): Promise<number> {
    if (isDbActive()) try {
      const rows = await db
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.ownerId, userId));
      return rows.filter((p) => p.id !== '00000000-0000-0000-0000-000000000000').length;
    } catch (err) { handleDbErr(err); }
    return Array.from(memStore.projects.values()).filter(
      (p) => p.ownerId === userId && p.id !== '00000000-0000-0000-0000-000000000000'
    ).length;
  }

  static async getProject(id: string) {
    if (isDbActive()) try {
      const p = await db.query.projects.findFirst({ where: eq(projects.id, id) });
      if (p) return p;
    } catch (err) { handleDbErr(err); }
    return memStore.projects.get(id) || null;
  }

  static async createProject(name: string, description?: string, ownerId?: string, customId?: string) {
    const id = customId || crypto.randomUUID();
    const now = new Date();
    if (isDbActive()) {
      try {
        const [p] = await db.insert(projects).values({
          id,
          name,
          description,
          ownerId: ownerId || crypto.randomUUID(),
        }).returning();
        if (p) {
          memStore.projects.set(p.id, {
            id: p.id,
            name: p.name,
            description: p.description,
            ownerId: p.ownerId,
            feedbackSharingEnabled: p.feedbackSharingEnabled ?? false,
            feedbackShareVersion: p.feedbackShareVersion ?? 0,
            feedbackShareEnabledAt: p.feedbackShareEnabledAt ?? null,
            createdAt: p.createdAt,
            updatedAt: p.updatedAt,
          });
          return p;
        }
      } catch (e) {
        handleDbErr(e);
      }
    }

    const p: InMemProject = {
      id,
      name,
      description: description || null,
      ownerId: ownerId || crypto.randomUUID(),
      feedbackSharingEnabled: false,
      feedbackShareVersion: 0,
      feedbackShareEnabledAt: null,
      createdAt: now,
      updatedAt: now,
    };
    memStore.projects.set(id, p);
    return p;
  }

  static async updateProject(id: string, name: string, description?: string) {
    const now = new Date();
    if (isDbActive()) {
      try {
        const updateFields: any = { updatedAt: now };
        if (name) updateFields.name = name;
        if (description !== undefined) updateFields.description = description;
        const [updated] = await db.update(projects).set(updateFields).where(eq(projects.id, id)).returning();
        if (updated) {
          const mem = memStore.projects.get(id);
          if (mem) {
            if (name) mem.name = name;
            if (description !== undefined) mem.description = description;
            mem.updatedAt = now;
          }
          // Keep child document titles synchronized with renamed project
          if (name && !isPlaceholderTitle(name)) {
            const childDocs = await db.query.documents.findMany({ where: eq(documents.projectId, id) });
            for (const d of childDocs) {
              const nextMeta = d.contentJson && typeof d.contentJson === 'object'
                ? { ...(d.contentJson as any), metadata: { ...((d.contentJson as any).metadata || {}), title: name } }
                : d.contentJson;
              await db.update(documents).set({ title: name, contentJson: nextMeta, updatedAt: now }).where(eq(documents.id, d.id));
              const memDoc = memStore.documents.get(d.id);
              if (memDoc) {
                memDoc.title = name;
                memDoc.contentJson = nextMeta;
                memDoc.updatedAt = now;
              }
            }
          }
          return updated;
        }
      } catch (e) {
        handleDbErr(e);
      }
    }
    const mem = memStore.projects.get(id);
    if (mem) {
      if (name) mem.name = name;
      if (description !== undefined) mem.description = description;
      mem.updatedAt = now;
      if (name && !isPlaceholderTitle(name)) {
        for (const memDoc of memStore.documents.values()) {
          if (memDoc.projectId === id) {
            memDoc.title = name;
            if (memDoc.contentJson && typeof memDoc.contentJson === 'object') {
              memDoc.contentJson = {
                ...memDoc.contentJson,
                metadata: { ...(memDoc.contentJson.metadata || {}), title: name },
              };
            }
            memDoc.updatedAt = now;
          }
        }
      }
      return mem;
    }
    return null;
  }

  static async deleteProject(id: string) {
    if (isDbActive()) {
      try {
        await db.delete(documents).where(eq(documents.projectId, id));
        await db.delete(projectMembers).where(eq(projectMembers.projectId, id));
        await db.delete(projects).where(eq(projects.id, id));
      } catch (e) {
        handleDbErr(e);
      }
    }
    memStore.projects.delete(id);
    for (const [docId, doc] of memStore.documents.entries()) {
      if (doc.projectId === id) {
        memStore.documents.delete(docId);
        memStore.documentRevisions.delete(docId);
      }
    }
    for (const [key, mem] of memStore.members.entries()) {
      if (mem.projectId === id) memStore.members.delete(key);
    }
    return true;
  }

  static async deleteDocument(id: string) {
    if (isDbActive()) {
      try {
        await db.delete(documents).where(eq(documents.id, id));
      } catch (e) {
        handleDbErr(e);
      }
    }
    memStore.documents.delete(id);
    return true;
  }

  static async checkProjectAccess(projectId: string, userId: string, userEmail?: string): Promise<{ hasAccess: boolean; role: string | null }> {
    const cleanEmail = userEmail?.trim().toLowerCase();
    if (isDbActive()) try {
      const p = await db.query.projects.findFirst({ where: eq(projects.id, projectId) });
      if (p) {
        if (p.ownerId === userId) {
          return { hasAccess: true, role: 'owner' };
        }
        if (cleanEmail) {
          const ownerUser = await db.query.users.findFirst({ where: eq(users.id, p.ownerId) });
          if (ownerUser && ownerUser.email.toLowerCase() === cleanEmail) {
            return { hasAccess: true, role: 'owner' };
          }
        }
      }

      let m = await db.query.projectMembers.findFirst({
        where: and(
          eq(projectMembers.projectId, projectId),
          eq(projectMembers.userId, userId)
        ),
      });
      if (!m && cleanEmail) {
        const u = await db.query.users.findFirst({ where: eq(users.email, cleanEmail) });
        if (u) {
          m = await db.query.projectMembers.findFirst({
            where: and(
              eq(projectMembers.projectId, projectId),
              eq(projectMembers.userId, u.id)
            ),
          });
        }
      }
      if (m) {
        return { hasAccess: true, role: m.role === 'owner' ? 'co-writer' : m.role };
      }
    } catch (err) { handleDbErr(err); }

    const memProj = memStore.projects.get(projectId);
    if (memProj) {
      if (memProj.ownerId === userId) {
        return { hasAccess: true, role: 'owner' };
      }
      if (cleanEmail) {
        const ownerUser = memStore.users.get(memProj.ownerId);
        if (ownerUser && ownerUser.email.toLowerCase() === cleanEmail) {
          return { hasAccess: true, role: 'owner' };
        }
      }
    }

    const memMem = memStore.members.get(`${projectId}_${userId}`);
    if (memMem) {
      return { hasAccess: true, role: memMem.role === 'owner' ? 'co-writer' : memMem.role };
    }

    if (cleanEmail) {
      for (const [key, existing] of memStore.members.entries()) {
        if (existing.projectId === projectId && existing.email.toLowerCase() === cleanEmail) {
          existing.userId = userId;
          existing.status = 'active';
          memStore.members.set(`${projectId}_${userId}`, existing);
          return { hasAccess: true, role: existing.role === 'owner' ? 'co-writer' : existing.role };
        }
      }
    }

    return { hasAccess: false, role: null };
  }

  static async joinProject(
    projectId: string,
    userId: string,
    userEmail: string,
    displayName?: string,
    defaultRole = 'co-writer',
    shareToken?: string
  ): Promise<{ success: boolean; project?: any; role?: string; isNewJoin?: boolean; error?: string; code?: string }> {
    const cleanEmail = userEmail.trim().toLowerCase();
    const project = await this.getProject(projectId);
    if (!project) {
      return { success: false, error: 'Project not found' };
    }

    const access = await this.checkProjectAccess(projectId, userId, cleanEmail);
    if (access.hasAccess) {
      return { success: true, project, role: access.role || 'co-writer', isNewJoin: false };
    }

    // Pending invitation
    let pendingInvite: any = null;
    for (const [, existing] of memStore.members.entries()) {
      if (existing.projectId === projectId && existing.email.toLowerCase() === cleanEmail && (existing.status === 'pending' || !existing.userId)) {
        pendingInvite = existing; break;
      }
    }

    let requestedRole = 'commenter';
    if (pendingInvite) {
      requestedRole = (pendingInvite.role === 'co-writer' || pendingInvite.role === 'commenter' || pendingInvite.role === 'reader') ? pendingInvite.role : 'commenter';
    } else {
      // feedback share path
      if (!shareToken || !project.feedbackSharingEnabled) {
        return { success: false, error: 'Feedback sharing is not enabled for this project', code: 'FEEDBACK_SHARING_DISABLED' };
      }
      if (!this.validateFeedbackToken(shareToken, projectId, project.feedbackShareVersion ?? 0, project.feedbackSharingEnabled)) {
        return { success: false, error: 'Invalid feedback authorization', code: 'FEEDBACK_TOKEN_INVALID' };
      }
      requestedRole = 'commenter';
    }

    // add member
    if (pendingInvite) {
      pendingInvite.userId = userId;
      pendingInvite.status = 'active';
      if (displayName) pendingInvite.displayName = displayName;
      memStore.members.set(`${projectId}_${userId}`, pendingInvite);
      if (isDbActive()) try {
        await db.update(projectMembers)
          .set({ userId })
          .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.id, pendingInvite.id)));
      } catch (err) { handleDbErr(err); }
      return { success: true, project, role: requestedRole, isNewJoin: true };
    }

    const { collaborator } = await this.addCollaborator(projectId, cleanEmail, requestedRole);
    collaborator.userId = userId;
    collaborator.status = 'active';
    if (displayName) collaborator.displayName = displayName;
    memStore.members.set(`${projectId}_${userId}`, collaborator);
    return { success: true, project, role: requestedRole, isNewJoin: true };
  }

  // ---- FEEDBACK SHARING ----
  static getFeedbackSigningSecret(): string {
    const secret = process.env.FEEDBACK_LINK_SIGNING_SECRET;
    if (secret && secret.length >= 32) return secret;
    if (process.env.NODE_ENV === 'test') return 'test_feedback_signing_secret_at_least_32_chars_long';
    throw new Error('FEEDBACK_LINK_SIGNING_SECRET is not configured');
  }

  static generateFeedbackToken(projectId: string, version: number): string {
    const secret = this.getFeedbackSigningSecret();
    const payload = `${projectId}:${version}:feedback`;
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    return `${Buffer.from(payload).toString('base64url')}.${sig}`;
  }

  static validateFeedbackToken(token: string, projectId: string, version: number, enabled: boolean): boolean {
    if (!enabled) return false;
    if (typeof token !== 'string' || token.length < 10 || token.length > 512) return false;
    const parts = token.split('.');
    if (parts.length !== 2) return false;
    let payload: string;
    try { payload = Buffer.from(parts[0], 'base64url').toString('utf8'); } catch { return false; }
    if (payload !== `${projectId}:${version}:feedback`) return false;
    const expected = crypto.createHmac('sha256', this.getFeedbackSigningSecret()).update(payload).digest('base64url');
    const a = Buffer.from(expected);
    const b = Buffer.from(parts[1]);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  static async enableFeedbackSharing(projectId: string, ownerId: string) {
    const project = await this.getProject(projectId);
    if (!project || project.ownerId !== ownerId) return { success: false, error: 'Forbidden' };
    if (project.feedbackSharingEnabled) {
      const token = this.generateFeedbackToken(projectId, project.feedbackShareVersion);
      return { success: true, enabled: true, shareUrl: this.buildShareUrl(projectId, token), token, version: project.feedbackShareVersion };
    }
    const now = new Date();
    if (isDbActive()) {
      try {
        await db.update(projects).set({ feedbackSharingEnabled: true, feedbackShareEnabledAt: now }).where(eq(projects.id, projectId));
      } catch (err) { handleDbErr(err); }
    }
    const mem = memStore.projects.get(projectId);
    if (mem) { mem.feedbackSharingEnabled = true; mem.feedbackShareEnabledAt = now; memStore.projects.set(projectId, mem); }
    const updated = await this.getProject(projectId);
    const v = updated?.feedbackShareVersion ?? 0;
    const token = this.generateFeedbackToken(projectId, v);
    return { success: true, enabled: true, shareUrl: this.buildShareUrl(projectId, token), token, version: v };
  }

  static buildShareUrl(projectId: string, token: string): string {
    const appUrl = process.env.APP_URL || 'https://dev-openscript.ssnpictures.in';
    return `${appUrl}/?doc=${projectId}&join=true&feedbackToken=${encodeURIComponent(token)}`;
  }

  static async getFeedbackSharingStatus(projectId: string, ownerId: string) {
    const project = await this.getProject(projectId);
    if (!project || project.ownerId !== ownerId) return { success: false, error: 'Forbidden' };
    return { success: true, enabled: project.feedbackSharingEnabled, version: project.feedbackShareVersion, enabledAt: project.feedbackShareEnabledAt ?? null };
  }

  static async getFeedbackLink(projectId: string, ownerId: string) {
    const project = await this.getProject(projectId);
    if (!project || project.ownerId !== ownerId) return { success: false, error: 'Forbidden' };
    if (!project.feedbackSharingEnabled) return { success: false, error: 'Disabled' };
    const token = this.generateFeedbackToken(projectId, project.feedbackShareVersion);
    return { success: true, shareUrl: this.buildShareUrl(projectId, token), token };
  }

  static async rotateFeedbackSharing(projectId: string, ownerId: string) {
    const project = await this.getProject(projectId);
    if (!project || project.ownerId !== ownerId) return { success: false, error: 'Forbidden' };
    const newVersion = (project.feedbackShareVersion ?? 0) + 1;
    const now = new Date();
    if (isDbActive()) {
      try {
        await db.update(projects).set({ feedbackShareVersion: newVersion, feedbackSharingEnabled: true, feedbackShareEnabledAt: now }).where(eq(projects.id, projectId));
      } catch (err) { handleDbErr(err); }
    }
    const mem = memStore.projects.get(projectId);
    if (mem) { mem.feedbackShareVersion = newVersion; mem.feedbackSharingEnabled = true; mem.feedbackShareEnabledAt = now; memStore.projects.set(projectId, mem); }
    const token = this.generateFeedbackToken(projectId, newVersion);
    return { success: true, enabled: true, shareUrl: this.buildShareUrl(projectId, token), token, version: newVersion };
  }

  static async disableFeedbackSharing(projectId: string, ownerId: string) {
    const project = await this.getProject(projectId);
    if (!project || project.ownerId !== ownerId) return { success: false, error: 'Forbidden' };
    const newVersion = (project.feedbackShareVersion ?? 0) + 1;
    if (isDbActive()) {
      try {
        await db.update(projects).set({ feedbackSharingEnabled: false, feedbackShareVersion: newVersion }).where(eq(projects.id, projectId));
      } catch (err) { handleDbErr(err); }
    }
    const mem = memStore.projects.get(projectId);
    if (mem) { mem.feedbackSharingEnabled = false; mem.feedbackShareVersion = newVersion; memStore.projects.set(projectId, mem); }
    return { success: true, enabled: false, version: newVersion };
  }

  static async redeemFeedbackAuthorization(projectId: string, token: string): Promise<boolean> {
    const project = await this.getProject(projectId);
    if (!project || !project.feedbackSharingEnabled) return false;
    return this.validateFeedbackToken(token, projectId, project.feedbackShareVersion ?? 0, project.feedbackSharingEnabled);
  }

  // ---- DOCUMENTS ----
  static async getDocument(id: string) {
    if (isDbActive()) {
      try {
        const doc = await db.query.documents.findFirst({ where: eq(documents.id, id) });
        if (doc) {
          memStore.documents.set(doc.id, {
            id: doc.id,
            projectId: doc.projectId,
            title: doc.title,
            schemaVersion: doc.schemaVersion,
            contentJson: doc.contentJson,
            yjsState: doc.yjsState,
            revisionNumber: doc.revisionNumber,
            isLocked: doc.isLocked,
            createdAt: doc.createdAt,
            updatedAt: doc.updatedAt,
          });
          return doc;
        }
      } catch (err) { handleDbErr(err); }
    }
    return memStore.documents.get(id) || null;
  }

  static async getProjectDocument(projectId: string) {
    if (isDbActive()) {
      try {
        const doc = await db.query.documents.findFirst({ where: eq(documents.projectId, projectId) });
        if (doc) return doc;
      } catch (err) { handleDbErr(err); }
    }
    for (const doc of memStore.documents.values()) {
      if (doc.projectId === projectId) return doc;
    }
    return null;
  }

  static async getProjectDocuments(projectId: string) {
    const byId = new Map<string, any>();
    if (isDbActive()) {
      try {
        const dbDocs = await db.query.documents.findMany({
          where: eq(documents.projectId, projectId),
          orderBy: [desc(documents.updatedAt)],
        });
        for (const d of dbDocs) {
          byId.set(d.id, d);
        }
      } catch (err) { handleDbErr(err); }
    }
    for (const doc of memStore.documents.values()) {
      if (doc.projectId === projectId && !byId.has(doc.id)) {
        byId.set(doc.id, doc);
      }
    }
    return Array.from(byId.values());
  }

  static async saveDocument(
    id: string,
    projectId: string,
    title: string,
    contentJson: any,
    revisionNumber: number,
    requesterUserId?: string
  ) {
    const now = new Date();
    const resolvedOwnerId = requesterUserId || contentJson?.metadata?.ownerId;
    const normalizedContentJson = Array.isArray(contentJson?.content)
      ? { ...contentJson, content: ensureSceneIds(contentJson.content).blocks }
      : contentJson;
    if (isDbActive()) {
      try {
        // 1. Verify parent project exists in PostgreSQL (never resurrect a deleted project on autosave)
        let parentProjectName: string | null = null;
        let ownerDisplayName: string | null = null;
        if (projectId && projectId !== '00000000-0000-0000-0000-000000000000') {
          const proj = await db.query.projects.findFirst({ where: eq(projects.id, projectId) });
          if (!proj) {
            return { doc: null, newRevisionNumber: revisionNumber, isConflict: false, projectNotFound: true };
          }
          parentProjectName = proj.name;
          const owner = proj.ownerId ? await db.query.users.findFirst({ where: eq(users.id, proj.ownerId) }) : null;
          ownerDisplayName = owner?.displayName || null;
        }

        const effectiveIncomingTitle = !isPlaceholderTitle(title)
          ? title
          : !isPlaceholderTitle(parentProjectName)
          ? parentProjectName!
          : title;
        const sanitized = sanitizeDocumentMetadata(normalizedContentJson, effectiveIncomingTitle, ownerDisplayName);
        const resolvedTitle = sanitized.title;
        const resolvedContentJson = sanitized.contentJson;

        const existing = await db.query.documents.findFirst({ where: eq(documents.id, id) });
        if (!existing) {
          const [doc] = await db.insert(documents).values({
            id,
            projectId,
            title: resolvedTitle,
            schemaVersion: 2,
            contentJson: resolvedContentJson,
            revisionNumber: 1,
            canonicalVersion: 1,
            collabMode: 'revisions',
            collabModeVersion: 1,
            isLocked: false,
          }).returning();
          if (doc) {
            memStore.documents.set(doc.id, {
              id: doc.id,
              projectId: doc.projectId,
              title: doc.title,
              schemaVersion: doc.schemaVersion,
              contentJson: doc.contentJson,
              yjsState: doc.yjsState,
              revisionNumber: doc.revisionNumber,
              isLocked: doc.isLocked,
              createdAt: doc.createdAt,
              updatedAt: doc.updatedAt,
            });
            return { doc, newRevisionNumber: 1, isConflict: false };
          }
          throw new Error(`Failed to insert document ${id}`);
        }

        // Graceful concurrent document saving: monotonically advance revision without 409 deadlock
        const targetRevision = Math.max(existing.revisionNumber || 1, revisionNumber || 1) + 1;

        const updateFields: any = {
          contentJson: resolvedContentJson,
          revisionNumber: targetRevision,
          title: resolvedTitle,
          yjsState: null, // Force clean Yjs re-seed from canonical contentJson on next room load
          updatedAt: now,
        };
        if (projectId && projectId !== '00000000-0000-0000-0000-000000000000' && existing.projectId !== projectId) {
          updateFields.projectId = projectId;
        }

        const [updated] = await db.update(documents)
          .set(updateFields)
          .where(eq(documents.id, id))
          .returning();

        if (updated) {
          memStore.documents.set(updated.id, {
            id: updated.id,
            projectId: updated.projectId,
            title: updated.title,
            schemaVersion: updated.schemaVersion,
            contentJson: updated.contentJson,
            yjsState: updated.yjsState,
            revisionNumber: updated.revisionNumber,
            isLocked: updated.isLocked,
            createdAt: updated.createdAt,
            updatedAt: updated.updatedAt,
          });
          return { doc: updated, newRevisionNumber: targetRevision, isConflict: false };
        }
      } catch (err) {
        handleDbErr(err);
      }
    }

    // Memory store fallback: never auto-create missing/deleted projects on document save
    const memProj =
      projectId && projectId !== '00000000-0000-0000-0000-000000000000'
        ? memStore.projects.get(projectId)
        : undefined;
    if (
      projectId &&
      projectId !== '00000000-0000-0000-0000-000000000000' &&
      !memProj
    ) {
      return { doc: null, newRevisionNumber: revisionNumber, isConflict: false, projectNotFound: true };
    }
    const memOwner = memProj?.ownerId ? memStore.users.get(memProj.ownerId) : undefined;
    const memEffectiveTitle = !isPlaceholderTitle(title)
      ? title
      : !isPlaceholderTitle(memProj?.name)
      ? memProj!.name
      : title;
    const memSanitized = sanitizeDocumentMetadata(
      normalizedContentJson,
      memEffectiveTitle,
      memOwner?.displayName || null
    );
    const existing = memStore.documents.get(id);
    if (!existing) {
      const doc: InMemDocument = {
        id,
        projectId,
        title: memSanitized.title,
        schemaVersion: 2,
        contentJson: memSanitized.contentJson,
        revisionNumber: 1,
        canonicalVersion: 1,
        collabMode: 'revisions',
        collabModeVersion: 1,
        isLocked: false,
        createdAt: now,
        updatedAt: now,
      };
      memStore.documents.set(id, doc);
      return { doc, newRevisionNumber: 1, isConflict: false };
    }

    const targetRevision = Math.max(existing.revisionNumber || 1, revisionNumber || 1) + 1;
    existing.contentJson = memSanitized.contentJson;
    existing.title = memSanitized.title;
    existing.revisionNumber = targetRevision;
    existing.yjsState = null;
    if (projectId && projectId !== '00000000-0000-0000-0000-000000000000') {
      existing.projectId = projectId;
    }
    existing.updatedAt = now;
    return { doc: existing, newRevisionNumber: targetRevision, isConflict: false };
  }

  static async saveYjsState(id: string, yjsStateBase64: string, contentJson?: any) {
    const now = new Date();
    if (isDbActive()) {
      try {
        const updateData: any = {
          yjsState: yjsStateBase64,
          updatedAt: now,
        };
        if (contentJson) {
          updateData.contentJson = contentJson;
        }
        const updated = await db.update(documents).set(updateData).where(eq(documents.id, id)).returning();
        if (updated.length === 0) {
          // If document does not exist yet in DB, guarantee parent project & document exist
          const proj = await db.query.projects.findFirst({ where: eq(projects.id, id) });
          let ownerDisplayName: string | null = null;
          let resolvedProjectName = !isPlaceholderTitle(proj?.name)
            ? proj!.name
            : !isPlaceholderTitle(contentJson?.metadata?.title)
            ? contentJson.metadata.title
            : 'Untitled Screenplay';
          if (!proj) {
            const u = await db.query.users.findFirst();
            const ownerId = u?.id || crypto.randomUUID();
            ownerDisplayName = u?.displayName || null;
            await db.insert(projects).values({
              id,
              name: resolvedProjectName,
              ownerId,
              createdAt: now,
              updatedAt: now,
            }).onConflictDoNothing();
          } else {
            const owner = proj.ownerId ? await db.query.users.findFirst({ where: eq(users.id, proj.ownerId) }) : null;
            ownerDisplayName = owner?.displayName || null;
          }
          const sanitizedYjs = sanitizeDocumentMetadata(contentJson || { content: [] }, resolvedProjectName, ownerDisplayName);
          await db.insert(documents).values({
            id,
            projectId: id,
            title: sanitizedYjs.title,
            schemaVersion: 2,
            contentJson: sanitizedYjs.contentJson,
            yjsState: yjsStateBase64,
            revisionNumber: 1,
            isLocked: false,
            createdAt: now,
            updatedAt: now,
          }).onConflictDoNothing();
        }

        const memDoc = memStore.documents.get(id);
        if (memDoc) {
          memDoc.yjsState = yjsStateBase64;
          if (contentJson) memDoc.contentJson = contentJson;
          memDoc.updatedAt = now;
        }
        return true;
      } catch (err) {
        handleDbErr(err);
      }
    }
    const memDoc = memStore.documents.get(id);
    if (memDoc) {
      memDoc.yjsState = yjsStateBase64;
      if (contentJson) memDoc.contentJson = contentJson;
      memDoc.updatedAt = now;
    } else {
      const memProj = memStore.projects.get(id);
      const memOwner = memProj?.ownerId ? memStore.users.get(memProj.ownerId) : undefined;
      const resolvedMemTitle = !isPlaceholderTitle(memProj?.name)
        ? memProj!.name
        : !isPlaceholderTitle(contentJson?.metadata?.title)
        ? contentJson.metadata.title
        : 'Untitled Screenplay';
      const sanitizedMemYjs = sanitizeDocumentMetadata(
        contentJson || { content: [] },
        resolvedMemTitle,
        memOwner?.displayName || null
      );
      memStore.documents.set(id, {
        id,
        projectId: id,
        title: sanitizedMemYjs.title,
        schemaVersion: 2,
        contentJson: sanitizedMemYjs.contentJson,
        yjsState: yjsStateBase64,
        revisionNumber: 1,
        isLocked: false,
        createdAt: now,
        updatedAt: now,
      });
    }
    return true;
  }

  // ---- COLLABORATORS ----
  static async listCollaborators(projectId: string) {
    const result: Array<{
      id: string;
      userId: string;
      projectId: string;
      role: string;
      email: string;
      displayName: string;
      status: string;
      lastSeenAt: any;
      createdAt: any;
    }> = [];

    // Always fetch project to include the verified project owner
    const proj = await this.getProject(projectId);
    if (proj?.ownerId) {
      const ownerUser = await this.findUserById(proj.ownerId);
      if (ownerUser) {
        result.push({
          id: `owner_${proj.id}`,
          userId: ownerUser.id,
          projectId,
          role: 'owner',
          email: ownerUser.email,
          displayName: ownerUser.displayName || 'Project Owner',
          status: 'active',
          lastSeenAt: proj.updatedAt || proj.createdAt,
          createdAt: proj.createdAt,
        });
      }
    }

    if (isDbActive()) try {
      const members = await db.query.projectMembers.findMany({
        where: eq(projectMembers.projectId, projectId),
      });
      if (members.length > 0) {
        for (const m of members) {
          if (m.userId === proj?.ownerId) continue;
          const u = await db.query.users.findFirst({ where: eq(users.id, m.userId) });
          result.push({
            id: m.id,
            userId: m.userId,
            projectId: m.projectId,
            role: m.role === 'owner' ? 'co-writer' : m.role,
            email: u?.email || 'collaborator@studio.com',
            displayName: u?.displayName || 'Collaborator',
            status: 'active',
            lastSeenAt: m.createdAt,
            createdAt: m.createdAt,
          });
        }
        return result;
      }
    } catch (err) { handleDbErr(err); }

    for (const m of memStore.members.values()) {
      if (m.projectId === projectId) {
        if (m.userId === proj?.ownerId) continue;
        result.push({
          id: m.id,
          userId: m.userId,
          projectId: m.projectId,
          role: m.role === 'owner' ? 'co-writer' : m.role,
          email: m.email,
          displayName: m.displayName || m.email.split('@')[0],
          status: m.status || 'active',
          lastSeenAt: m.invitedAt || m.createdAt,
          createdAt: m.createdAt,
        });
      }
    }

    return result;
  }

  static async addCollaborator(projectId: string, email: string, role: string, invitedBy?: string) {
    const cleanEmail = email.trim().toLowerCase();

    // Check for duplicate in-memory members
    for (const [, existing] of memStore.members.entries()) {
      if (existing.projectId === projectId && existing.email.toLowerCase() === cleanEmail) {
        existing.role = role;
        if (isDbActive()) try {
          await db.update(projectMembers)
            .set({ role })
            .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, existing.userId)));
        } catch (err) { handleDbErr(err); }
        return { collaborator: existing, isDuplicate: true };
      }
    }

    // Reuse existing user ID if user already exists in DB or memory store
    let existingUser = await this.findUserByEmail(cleanEmail);
    const userId = existingUser?.id || crypto.randomUUID();
    const displayName = existingUser?.displayName || cleanEmail.split('@')[0];
    const now = new Date();
    const isActivated = Boolean(
      existingUser && existingUser.passwordHash && existingUser.passwordHash !== 'placeholder' && existingUser.passwordHash.length >= 10
    );

    if (isDbActive()) try {
      let u = await db.query.users.findFirst({ where: eq(users.email, cleanEmail) });
      if (!u) {
        const [newUser] = await db.insert(users).values({ id: userId, email: cleanEmail, passwordHash: 'placeholder', displayName }).returning();
        u = newUser;
      }
      if (u) {
        const existingDbMember = await db.query.projectMembers.findFirst({
          where: and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, u.id)),
        });
        if (existingDbMember) {
          await db.update(projectMembers)
            .set({ role })
            .where(eq(projectMembers.id, existingDbMember.id));
          const dupMember: InMemMember = {
            id: existingDbMember.id,
            projectId,
            userId: u.id,
            role,
            email: cleanEmail,
            displayName: u.displayName || displayName,
            invitedBy,
            status: isActivated ? 'active' : 'pending',
            invitedAt: now,
            createdAt: existingDbMember.createdAt,
          };
          memStore.members.set(`${projectId}_${u.id}`, dupMember);
          return { collaborator: dupMember, isDuplicate: true };
        }
        const newMemberId = crypto.randomUUID();
        await db.insert(projectMembers).values({
          id: newMemberId,
          projectId,
          userId: u.id,
          role,
          invitedBy: invitedBy && invitedBy !== 'default-owner' ? invitedBy : undefined,
        }).onConflictDoNothing();
      }
    } catch (e) { handleDbErr(e); console.warn('[Store] DB insert projectMembers skipped/failed:', e); }

    const id = crypto.randomUUID();
    const member: InMemMember = {
      id,
      projectId,
      userId,
      role,
      email: cleanEmail,
      displayName,
      invitedBy,
      status: isActivated ? 'active' : 'pending',
      invitedAt: now,
      createdAt: now,
    };
    memStore.members.set(`${projectId}_${userId}`, member);
    // Also record invited user with placeholder in memory store if not yet present
    if (!memStore.users.has(userId)) {
      memStore.users.set(userId, existingUser || {
        id: userId,
        email: cleanEmail,
        displayName,
        passwordHash: 'placeholder',
        role,
        platformRole: resolveEffectivePlatformRole(cleanEmail),
        status: 'active',
        suspendedReason: null,
        planTier: 'free',
        planExpiresAt: null,
        bonusAiCredits: 0,
        mustChangePassword: false,
        lastLoginAt: null,
        createdAt: now,
      });
    }
    return { collaborator: member, isDuplicate: false };
  }

  static async updateCollaboratorRole(projectId: string, userId: string, role: string) {
    let dbUpdated: any = null;
    if (isDbActive()) try {
      const [row] = await db.update(projectMembers)
        .set({ role })
        .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)))
        .returning();
      if (row) dbUpdated = row;
    } catch (err) { handleDbErr(err); }

    const key = `${projectId}_${userId}`;
    const member = memStore.members.get(key);
    if (member) {
      member.role = role;
      return member;
    }
    if (dbUpdated) {
      const u = await this.findUserById(userId);
      const restored: InMemMember = {
        id: dbUpdated.id,
        projectId: dbUpdated.projectId,
        userId: dbUpdated.userId,
        role: dbUpdated.role,
        email: u?.email || '',
        displayName: u?.displayName || 'Collaborator',
        createdAt: dbUpdated.createdAt,
      };
      memStore.members.set(key, restored);
      return restored;
    }
    return null;
  }

  static async removeCollaborator(projectId: string, userId: string) {
    let removedFromDb = false;
    if (isDbActive()) try {
      const deleted = await db.delete(projectMembers)
        .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)))
        .returning();
      removedFromDb = deleted.length > 0;
    } catch (err) { handleDbErr(err); }

    const key = `${projectId}_${userId}`;
    const removedFromMem = memStore.members.delete(key);
    return removedFromDb || removedFromMem;
  }

  // ---- SCRIPTNOTES ----
  static async getNoteById(noteId: string) {
    if (isDbActive()) try {
      const n = await db.query.scriptNotes.findFirst({ where: eq(scriptNotes.id, noteId) });
      if (n) {
        const dbReplies = await db.query.scriptNoteReplies.findMany({
          where: eq(scriptNoteReplies.noteId, n.id),
          orderBy: [asc(scriptNoteReplies.createdAt)],
        });
        return { ...n, replies: dbReplies };
      }
    } catch (err) { handleDbErr(err); }

    const mem = memStore.notes.get(noteId);
    if (!mem) return null;
    return {
      ...mem,
      replies: memStore.replies.get(noteId) || [],
    };
  }

  static async listNotes(documentId: string) {
    if (isDbActive()) try {
      const list = await db.query.scriptNotes.findMany({
        where: eq(scriptNotes.documentId, documentId),
        orderBy: [desc(scriptNotes.createdAt)],
      });
      if (list.length > 0) {
        const hydrated = await Promise.all(list.map(async (n) => {
          const replies = await db.query.scriptNoteReplies.findMany({
            where: eq(scriptNoteReplies.noteId, n.id),
            orderBy: [asc(scriptNoteReplies.createdAt)],
          });
          return { ...n, replies };
        }));
        return hydrated;
      }
    } catch (err) { handleDbErr(err); }

    const notesList = Array.from(memStore.notes.values())
      .filter((n) => n.documentId === documentId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    return notesList.map((n) => ({
      ...n,
      replies: memStore.replies.get(n.id) || [],
    }));
  }

  static async createNote(
    documentId: string,
    blockId: string,
    authorName: string,
    authorColor: string,
    category: string,
    content: string,
    authorId?: string
  ) {
    const id = crypto.randomUUID();
    const now = new Date();
    if (isDbActive()) try {
      const [inserted] = await db.insert(scriptNotes).values({
        id,
        documentId,
        blockId,
        authorId: authorId || null,
        authorName,
        authorColor,
        category,
        content,
        isResolved: false,
        createdAt: now,
        updatedAt: now,
      }).returning();
      if (inserted) {
        const noteObj = { ...inserted, authorId: inserted.authorId || undefined, replies: [] };
        memStore.notes.set(inserted.id, noteObj);
        memStore.replies.set(inserted.id, []);
        return noteObj;
      }
    } catch (err) { handleDbErr(err); }

    const note: InMemNote = {
      id,
      documentId,
      blockId,
      authorId,
      authorName,
      authorColor,
      category,
      content,
      isResolved: false,
      createdAt: now,
      updatedAt: now,
      replies: [],
    };
    memStore.notes.set(id, note);
    memStore.replies.set(id, []);
    return note;
  }

  static async addReply(noteId: string, authorName: string, authorColor: string, content: string, authorId?: string) {
    const id = crypto.randomUUID();
    const now = new Date();
    if (isDbActive()) try {
      const [inserted] = await db.insert(scriptNoteReplies).values({
        id,
        noteId,
        authorId: authorId || null,
        authorName,
        authorColor,
        content,
        createdAt: now,
      }).returning();
      if (inserted) {
        const replyObj: InMemReply = {
          id: inserted.id,
          noteId: inserted.noteId,
          authorId: inserted.authorId || undefined,
          authorName: inserted.authorName,
          authorColor: inserted.authorColor,
          content: inserted.content,
          createdAt: inserted.createdAt,
        };
        if (!memStore.replies.has(noteId)) memStore.replies.set(noteId, []);
        memStore.replies.get(noteId)!.push(replyObj);
        return replyObj;
      }
    } catch (err) { handleDbErr(err); }

    const replyItem: InMemReply = {
      id,
      noteId,
      authorId,
      authorName,
      authorColor,
      content,
      createdAt: now,
    };
    if (!memStore.replies.has(noteId)) {
      memStore.replies.set(noteId, []);
    }
    memStore.replies.get(noteId)!.push(replyItem);
    return replyItem;
  }

  static async toggleResolve(noteId: string, isResolved: boolean) {
    const now = new Date();
    const resolvedAt = isResolved ? now : null;
    let dbNote: any = null;
    if (isDbActive()) try {
      const [updated] = await db.update(scriptNotes)
        .set({ isResolved, resolvedAt, updatedAt: now })
        .where(eq(scriptNotes.id, noteId))
        .returning();
      if (updated) dbNote = updated;
    } catch (err) { handleDbErr(err); }

    const note = memStore.notes.get(noteId);
    if (note) {
      note.isResolved = isResolved;
      note.resolvedAt = resolvedAt;
      note.updatedAt = now;
      return note;
    }
    if (dbNote) {
      const hydrated: InMemNote = {
        ...dbNote,
        authorId: dbNote.authorId || undefined,
        replies: memStore.replies.get(noteId) || [],
      };
      memStore.notes.set(noteId, hydrated);
      return hydrated;
    }
    return null;
  }

  static async deleteNote(noteId: string) {
    if (isDbActive()) try {
      await db.delete(scriptNotes).where(eq(scriptNotes.id, noteId));
    } catch (err) { handleDbErr(err); }

    memStore.notes.delete(noteId);
    memStore.replies.delete(noteId);
    return true;
  }

  // ---- USERS & AUTH ----
  static async ensureAdminSchema(): Promise<void> {
    if (!isDbActive()) return;
    try {
      await queryClient`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "platform_role" text DEFAULT 'user' NOT NULL`;
      await queryClient`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "status" text DEFAULT 'active' NOT NULL`;
      await queryClient`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "suspended_reason" text`;
      await queryClient`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "last_login_at" timestamp`;
      await queryClient`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "plan_tier" text DEFAULT 'free' NOT NULL`;
      await queryClient`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "plan_expires_at" timestamp`;
      await queryClient`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "bonus_ai_credits" integer DEFAULT 0 NOT NULL`;
      await queryClient`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "must_change_password" boolean DEFAULT false NOT NULL`;
      await queryClient`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "accepted_terms_version" text`;
      await queryClient`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "accepted_terms_at" timestamp`;
      await queryClient`ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "feedback_sharing_enabled" boolean DEFAULT false NOT NULL`;
      await queryClient`ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "feedback_share_version" integer DEFAULT 0 NOT NULL`;
      await queryClient`ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "feedback_share_enabled_at" timestamp`;
      await queryClient`
        CREATE TABLE IF NOT EXISTS "password_resets" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "user_id" uuid REFERENCES "users"("id") ON DELETE CASCADE NOT NULL,
          "token_hash" text UNIQUE NOT NULL,
          "expires_at" timestamp NOT NULL,
          "created_at" timestamp DEFAULT now() NOT NULL
        )
      `;
      await queryClient`
        CREATE TABLE IF NOT EXISTS "admin_audit_logs" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "actor_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
          "actor_email" text,
          "action" text NOT NULL,
          "target_type" text NOT NULL,
          "target_id" text,
          "reason" text,
          "metadata_json" jsonb,
          "ip_address" text,
          "created_at" timestamp DEFAULT now() NOT NULL
        )
      `;
      await queryClient`
        CREATE TABLE IF NOT EXISTS "system_settings" (
          "key" text PRIMARY KEY NOT NULL,
          "value_json" jsonb NOT NULL,
          "updated_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
          "updated_at" timestamp DEFAULT now() NOT NULL
        )
      `;
      await queryClient`
        CREATE TABLE IF NOT EXISTS "beta_access_requests" (
          "id" text PRIMARY KEY,
          "email" text UNIQUE NOT NULL,
          "name" text NOT NULL,
          "note" text NOT NULL DEFAULT '',
          "status" text NOT NULL DEFAULT 'pending',
          "created_at" text NOT NULL,
          "reviewed_at" text,
          "reviewed_by" text
        )
      `;
      // Preserve requests stored in the original system setting.
      await queryClient`
        INSERT INTO beta_access_requests (id, email, name, note, status, created_at, reviewed_at, reviewed_by)
        SELECT item->>'id', lower(trim(item->>'email')), coalesce(item->>'name', ''),
          coalesce(item->>'note', ''),
          CASE WHEN item->>'status' IN ('approved', 'declined') THEN item->>'status' ELSE 'pending' END,
          coalesce(item->>'createdAt', now()::text), item->>'reviewedAt', item->>'reviewedBy'
        FROM system_settings s
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(s.value_json) = 'array' THEN s.value_json ELSE '[]'::jsonb END
        ) AS item
        WHERE s.key = 'beta_access_requests' AND nullif(item->>'id', '') IS NOT NULL
          AND nullif(trim(item->>'email'), '') IS NOT NULL
        ON CONFLICT DO NOTHING
      `;
      await queryClient`
        CREATE TABLE IF NOT EXISTS "email_delivery_logs" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "template_type" text NOT NULL,
          "recipient_email" text NOT NULL,
          "provider" text NOT NULL,
          "status" text NOT NULL,
          "provider_message_id" text,
          "error_message" text,
          "created_at" timestamp DEFAULT now() NOT NULL
        )
      `;
      await queryClient`
        CREATE TABLE IF NOT EXISTS "ai_usage_logs" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
          "project_id" uuid REFERENCES "projects"("id") ON DELETE SET NULL,
          "feature" text NOT NULL,
          "model" text NOT NULL,
          "input_tokens" integer DEFAULT 0 NOT NULL,
          "output_tokens" integer DEFAULT 0 NOT NULL,
          "credits_used" integer DEFAULT 0 NOT NULL,
          "estimated_cost_usd_micros" integer DEFAULT 0 NOT NULL,
          "created_at" timestamp DEFAULT now() NOT NULL
        )
      `;
      await queryClient`ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "yjs_state" text`;
      await queryClient`ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "canonical_version" integer DEFAULT 1 NOT NULL`;
      await queryClient`ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "collab_mode" text DEFAULT 'revisions' NOT NULL`;
      await queryClient`ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "collab_mode_version" integer DEFAULT 1 NOT NULL`;
      await queryClient`
        CREATE TABLE IF NOT EXISTS "script_working_copies" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "document_id" uuid REFERENCES "documents"("id") ON DELETE CASCADE NOT NULL,
          "author_id" uuid REFERENCES "users"("id") ON DELETE CASCADE NOT NULL,
          "author_display_name" text NOT NULL,
          "base_content" jsonb NOT NULL,
          "content" jsonb NOT NULL,
          "review_history" jsonb DEFAULT '[]'::jsonb NOT NULL,
          "version" integer DEFAULT 1 NOT NULL,
          "created_at" timestamp DEFAULT now() NOT NULL,
          "updated_at" timestamp DEFAULT now() NOT NULL
        )
      `;
      await queryClient`CREATE UNIQUE INDEX IF NOT EXISTS "script_working_copy_document_author_idx" ON "script_working_copies" ("document_id", "author_id")`;
      await queryClient`
        CREATE TABLE IF NOT EXISTS "scene_revisions" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "document_id" uuid REFERENCES "documents"("id") ON DELETE CASCADE NOT NULL,
          "scene_id" uuid NOT NULL,
          "scene_heading" text NOT NULL,
          "author_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
          "author_display_name" text,
          "label" text NOT NULL,
          "description" text,
          "blocks_json" jsonb NOT NULL,
          "status" text DEFAULT 'draft' NOT NULL,
          "base_scene_version" integer NOT NULL,
          "base_scene_hash" text NOT NULL,
          "idempotency_key" text,
          "reviewed_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
          "review_comment" text,
          "submitted_at" timestamp,
          "reviewed_at" timestamp,
          "promoted_at" timestamp,
          "created_at" timestamp DEFAULT now() NOT NULL,
          "updated_at" timestamp DEFAULT now() NOT NULL
        )
      `;
      await queryClient`CREATE INDEX IF NOT EXISTS "scene_rev_doc_scene_created_idx" ON "scene_revisions" ("document_id", "scene_id", "created_at")`;
      await queryClient`CREATE INDEX IF NOT EXISTS "scene_rev_doc_status_created_idx" ON "scene_revisions" ("document_id", "status", "created_at")`;
      await queryClient`CREATE INDEX IF NOT EXISTS "scene_rev_author_created_idx" ON "scene_revisions" ("author_id", "created_at")`;
      await queryClient`CREATE UNIQUE INDEX IF NOT EXISTS "scene_rev_doc_idempotency_idx" ON "scene_revisions" ("document_id", "idempotency_key")`;
      await queryClient`
        CREATE TABLE IF NOT EXISTS "scene_snapshots" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "document_id" uuid REFERENCES "documents"("id") ON DELETE CASCADE NOT NULL,
          "scene_id" uuid NOT NULL,
          "source_type" text NOT NULL,
          "source_revision_id" uuid,
          "canonical_version" integer NOT NULL,
          "scene_version" integer NOT NULL,
          "blocks_json" jsonb NOT NULL,
          "content_hash" text NOT NULL,
          "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
          "created_at" timestamp DEFAULT now() NOT NULL
        )
      `;
      await queryClient`CREATE INDEX IF NOT EXISTS "scene_snap_doc_scene_created_idx" ON "scene_snapshots" ("document_id", "scene_id", "created_at")`;
      await queryClient`
        CREATE TABLE IF NOT EXISTS "scene_versions" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "document_id" uuid REFERENCES "documents"("id") ON DELETE CASCADE NOT NULL,
          "scene_id" uuid NOT NULL,
          "version" integer DEFAULT 1 NOT NULL,
          "content_hash" text NOT NULL,
          "updated_at" timestamp DEFAULT now() NOT NULL
        )
      `;
      await queryClient`CREATE UNIQUE INDEX IF NOT EXISTS "scene_ver_doc_scene_unique_idx" ON "scene_versions" ("document_id", "scene_id")`;
      await queryClient`
        CREATE TABLE IF NOT EXISTS "scene_promotion_operations" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "document_id" uuid REFERENCES "documents"("id") ON DELETE CASCADE NOT NULL,
          "scene_id" uuid NOT NULL,
          "take_id" uuid,
          "snapshot_id" uuid,
          "operation_type" text NOT NULL,
          "status" text NOT NULL,
          "expected_scene_version" integer NOT NULL,
          "result_scene_version" integer,
          "sync_status" text DEFAULT 'pending' NOT NULL,
          "idempotency_key" text NOT NULL,
          "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
          "error_code" text,
          "created_at" timestamp DEFAULT now() NOT NULL,
          "updated_at" timestamp DEFAULT now() NOT NULL
        )
      `;
      await queryClient`CREATE UNIQUE INDEX IF NOT EXISTS "scene_promo_doc_idempotency_idx" ON "scene_promotion_operations" ("document_id", "idempotency_key")`;
      await queryClient`
        CREATE TABLE IF NOT EXISTS "collaboration_audit_logs" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "document_id" uuid REFERENCES "documents"("id") ON DELETE CASCADE NOT NULL,
          "scene_id" uuid,
          "actor_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
          "action" text NOT NULL,
          "target_id" uuid,
          "metadata_json" jsonb,
          "created_at" timestamp DEFAULT now() NOT NULL
        )
      `;
      await queryClient`CREATE INDEX IF NOT EXISTS "collab_audit_doc_created_idx" ON "collaboration_audit_logs" ("document_id", "created_at")`;
      await queryClient`
        CREATE TABLE IF NOT EXISTS "scene_leases" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "document_id" uuid REFERENCES "documents"("id") ON DELETE CASCADE NOT NULL,
          "scene_id" uuid NOT NULL,
          "holder_user_id" uuid REFERENCES "users"("id") ON DELETE CASCADE NOT NULL,
          "holder_display_name" text,
          "lease_token_hash" text NOT NULL,
          "acquired_at" timestamp DEFAULT now() NOT NULL,
          "last_renewed_at" timestamp DEFAULT now() NOT NULL,
          "expires_at" timestamp NOT NULL
        )
      `;
      await queryClient`CREATE UNIQUE INDEX IF NOT EXISTS "scene_lease_doc_scene_unique_idx" ON "scene_leases" ("document_id", "scene_id")`;
      await queryClient`
        CREATE TABLE IF NOT EXISTS "user_personal_access_tokens" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "user_id" uuid REFERENCES "users"("id") ON DELETE CASCADE NOT NULL,
          "name" text NOT NULL,
          "token_prefix" text NOT NULL,
          "token_hash" text UNIQUE NOT NULL,
          "scopes" jsonb NOT NULL,
          "allowed_project_ids" jsonb,
          "expires_at" timestamp,
          "last_used_at" timestamp,
          "revoked_at" timestamp,
          "created_at" timestamp DEFAULT now() NOT NULL
        )
      `;
      await queryClient`CREATE INDEX IF NOT EXISTS "pat_user_created_idx" ON "user_personal_access_tokens" ("user_id", "created_at")`;
      console.log('[Database] PostgreSQL connected and admin/platform schema verified.');
    } catch (err: any) {
      handleDbErr(err);
      console.warn('[Database] PostgreSQL unavailable, using In-Memory Store:', err?.message || err?.code || err);
    }
  }

  static isDatabaseConnected(): boolean {
    return isDbActive();
  }

  static async findUserByEmail(email: string): Promise<InMemUser | null> {
    const cleanEmail = email.toLowerCase().trim();
    if (isDbActive()) try {
      const u = await db.query.users.findFirst({
        where: eq(users.email, cleanEmail),
      });
      if (u) {
        return mapUserRow(u);
      }
    } catch (err) { handleDbErr(err); }

    for (const u of memStore.users.values()) {
      if (u.email.toLowerCase().trim() === cleanEmail) {
        return {
          ...u,
          platformRole: resolveEffectivePlatformRole(u.email, u.platformRole),
        };
      }
    }
    return null;
  }

  static async findUserById(id: string): Promise<InMemUser | null> {
    if (isDbActive()) try {
      const u = await db.query.users.findFirst({
        where: eq(users.id, id),
      });
      if (u) {
        return mapUserRow(u);
      }
    } catch (err) { handleDbErr(err); }

    const memUser = memStore.users.get(id);
    if (!memUser) return null;
    return {
      ...memUser,
      platformRole: resolveEffectivePlatformRole(memUser.email, memUser.platformRole),
    };
  }

  static async createUser(email: string, passwordHash: string, displayName: string): Promise<InMemUser> {
    const cleanEmail = email.toLowerCase().trim();
    const initialRole = resolveEffectivePlatformRole(cleanEmail, 'user');
    if (isDbActive()) try {
      const [u] = await db.insert(users).values({
        email: cleanEmail,
        passwordHash,
        displayName,
        platformRole: initialRole,
        status: 'active',
      }).returning();
      if (u) {
        const userObj = mapUserRow(u);
        memStore.users.set(u.id, userObj);
        return userObj;
      }
    } catch (err) { handleDbErr(err); }

    const id = crypto.randomUUID();
    const userObj: InMemUser = {
      id,
      email: cleanEmail,
      displayName,
      passwordHash,
      role: 'owner',
      platformRole: initialRole,
      status: 'active',
      suspendedReason: null,
      planTier: 'free',
      planExpiresAt: null,
      bonusAiCredits: 0,
      mustChangePassword: false,
      acceptedTermsVersion: null,
      acceptedTermsAt: null,
      lastLoginAt: null,
      createdAt: new Date(),
    };
    memStore.users.set(id, userObj);
    return userObj;
  }

  static async acceptTerms(userId: string, version: string): Promise<InMemUser | null> {
    const now = new Date();
    if (isDbActive()) try {
      const [u] = await db.update(users)
        .set({ acceptedTermsVersion: version, acceptedTermsAt: now, updatedAt: now })
        .where(eq(users.id, userId))
        .returning();
      if (u) {
        const mapped = mapUserRow(u);
        memStore.users.set(u.id, mapped);
        return mapped;
      }
    } catch (err) { handleDbErr(err); }

    const memUser = memStore.users.get(userId);
    if (!memUser) return null;
    memUser.acceptedTermsVersion = version;
    memUser.acceptedTermsAt = now;
    return memUser;
  }

  static async createSession(userId: string, tokenHash: string, expiresAt: Date) {
    if (isDbActive()) try {
      await db.insert(sessions).values({
        userId,
        tokenHash,
        expiresAt,
      });
    } catch (err) { handleDbErr(err); }

    memStore.sessions.set(tokenHash, {
      userId,
      tokenHash,
      expiresAt,
    });
  }

  static async findSession(tokenHash: string): Promise<InMemSession | null> {
    if (isDbActive()) try {
      const s = await db.query.sessions.findFirst({
        where: eq(sessions.tokenHash, tokenHash),
      });
      if (s) return s as InMemSession;
    } catch (err) { handleDbErr(err); }

    return memStore.sessions.get(tokenHash) || null;
  }

  static async createPasswordReset(userId: string, tokenHash: string, expiresAt: Date) {
    if (isDbActive()) try {
      await db.insert(passwordResets).values({
        userId,
        tokenHash,
        expiresAt,
      });
    } catch (err) { handleDbErr(err); }

    memStore.passwordResets.set(tokenHash, {
      userId,
      tokenHash,
      expiresAt,
    });
  }

  static async findPasswordReset(tokenHash: string): Promise<InMemPasswordReset | null> {
    if (isDbActive()) try {
      const pr = await db.query.passwordResets.findFirst({
        where: eq(passwordResets.tokenHash, tokenHash),
      });
      if (pr) {
        if (new Date() > new Date(pr.expiresAt)) {
          await this.consumePasswordReset(tokenHash);
          return null;
        }
        return {
          userId: pr.userId,
          tokenHash: pr.tokenHash,
          expiresAt: pr.expiresAt,
        };
      }
    } catch (err) { handleDbErr(err); }

    const pr = memStore.passwordResets.get(tokenHash);
    if (!pr) return null;
    if (new Date() > new Date(pr.expiresAt)) {
      memStore.passwordResets.delete(tokenHash);
      return null;
    }
    return pr;
  }

  static async consumePasswordReset(tokenHash: string) {
    if (isDbActive()) try {
      await db.delete(passwordResets).where(eq(passwordResets.tokenHash, tokenHash));
    } catch (err) { handleDbErr(err); }

    memStore.passwordResets.delete(tokenHash);
  }

  static async hasActivePasswordReset(userId: string): Promise<boolean> {
    const now = new Date();
    if (isDbActive()) try {
      const existing = await db.query.passwordResets.findFirst({
        where: and(eq(passwordResets.userId, userId), gt(passwordResets.expiresAt, now)),
      });
      if (existing) return true;
    } catch (err) { handleDbErr(err); }

    for (const pr of memStore.passwordResets.values()) {
      if (pr.userId === userId && new Date(pr.expiresAt) > now) {
        return true;
      }
    }
    return false;
  }

  static async updateUserDisplayName(userId: string, displayName: string): Promise<InMemUser | null> {
    const cleanName = displayName.trim();
    if (isDbActive()) try {
      await db.update(users)
        .set({ displayName: cleanName, updatedAt: new Date() })
        .where(eq(users.id, userId));
    } catch (err) { handleDbErr(err); }

    const memUser = memStore.users.get(userId);
    if (memUser) {
      memUser.displayName = cleanName;
      return memUser;
    }
    return await this.findUserById(userId);
  }

  static async updateUserPassword(userId: string, newPasswordHash: string, keepTokenHash?: string): Promise<boolean> {
    if (isDbActive()) try {
      await db.update(users)
        .set({ passwordHash: newPasswordHash, mustChangePassword: false, updatedAt: new Date() })
        .where(eq(users.id, userId));
    } catch (err) { handleDbErr(err); }

    const memUser = memStore.users.get(userId);
    if (memUser) {
      memUser.passwordHash = newPasswordHash;
      memUser.mustChangePassword = false;
    }
    // Automatically revoke all prior sessions upon password reset/update for security
    await this.revokeAllUserSessions(userId, keepTokenHash);
    return true;
  }

  static async isInternalReservedEmail(email: string): Promise<boolean> {
    const cleanEmail = email.toLowerCase().trim();
    if (!cleanEmail) return false;
    if (getBootstrapAdminEmails().has(cleanEmail)) return true;
    const existing = await this.findUserByEmail(cleanEmail);
    return Boolean(existing && existing.platformRole !== 'user');
  }

  static async provisionInternalAdminAccount(params: {
    email: string;
    displayName: string;
    passwordHash: string;
    platformRole?: PlatformRole;
    mustChangePassword?: boolean;
  }): Promise<{ user: InMemUser; created: boolean }> {
    const cleanEmail = params.email.toLowerCase().trim();
    const targetRole = params.platformRole || 'super_admin';
    const existing = await this.findUserByEmail(cleanEmail);
    if (existing) {
      if (existing.platformRole !== targetRole && targetRole !== 'user') {
        const updated = await this.setUserPlatformRole(existing.id, targetRole);
        return { user: updated || existing, created: false };
      }
      return { user: existing, created: false };
    }

    const mustChangePassword = params.mustChangePassword ?? true;
    if (isDbActive()) try {
      const [u] = await db.insert(users).values({
        email: cleanEmail,
        passwordHash: params.passwordHash,
        displayName: params.displayName,
        platformRole: targetRole,
        status: 'active',
        mustChangePassword,
      }).returning();
      if (u) {
        const userObj = mapUserRow(u);
        memStore.users.set(u.id, userObj);
        return { user: userObj, created: true };
      }
    } catch (err) { handleDbErr(err); }

    const id = crypto.randomUUID();
    const userObj: InMemUser = {
      id,
      email: cleanEmail,
      displayName: params.displayName,
      passwordHash: params.passwordHash,
      role: 'owner',
      platformRole: targetRole,
      status: 'active',
      suspendedReason: null,
      planTier: 'free',
      planExpiresAt: null,
      bonusAiCredits: 0,
      mustChangePassword,
      lastLoginAt: null,
      createdAt: new Date(),
    };
    memStore.users.set(id, userObj);
    return { user: userObj, created: true };
  }

  static async revokeAllUserSessions(userId: string, keepTokenHash?: string): Promise<boolean> {
    if (isDbActive()) try {
      if (keepTokenHash) {
        await db.delete(sessions).where(and(eq(sessions.userId, userId), ne(sessions.tokenHash, keepTokenHash)));
      } else {
        await db.delete(sessions).where(eq(sessions.userId, userId));
      }
    } catch (err) { handleDbErr(err); }

    for (const [tokenHash, session] of memStore.sessions.entries()) {
      if (session.userId === userId && tokenHash !== keepTokenHash) {
        memStore.sessions.delete(tokenHash);
      }
    }
    return true;
  }

  static async deleteSession(tokenHash: string) {
    if (isDbActive()) try {
      await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
    } catch (err) { handleDbErr(err); }

    memStore.sessions.delete(tokenHash);
  }

  static async activateInvitedUser(userId: string, newPasswordHash: string, displayName?: string): Promise<InMemUser | null> {
    const cleanName = displayName?.trim();
    if (isDbActive()) try {
      const updateData: any = { 
        passwordHash: newPasswordHash,
        updatedAt: new Date()
      };
      if (cleanName) {
        updateData.displayName = cleanName;
      }
      await db.update(users).set(updateData).where(eq(users.id, userId));
    } catch (e) { handleDbErr(e); console.warn('[Store] DB update user activation failed:', e); }

    // Update in-memory members status to active
    const targetUser = memStore.users.get(userId);
    const targetEmail = targetUser?.email?.toLowerCase();
    for (const member of memStore.members.values()) {
      if (member.userId === userId || (targetEmail && member.email.toLowerCase() === targetEmail)) {
        member.status = 'active';
        if (cleanName) member.displayName = cleanName;
      }
    }

    const memUser = memStore.users.get(userId);
    if (memUser) {
      memUser.passwordHash = newPasswordHash;
      if (cleanName) memUser.displayName = cleanName;
      return memUser;
    }

    return await this.findUserById(userId);
  }

  // ---- ADMIN GOVERNANCE, AUDIT LOGS & TELEMETRY ----
  static async updateUserLastLogin(userId: string): Promise<void> {
    const now = new Date();
    if (isDbActive()) try {
      await db.update(users).set({ lastLoginAt: now, updatedAt: now }).where(eq(users.id, userId));
    } catch (err) { handleDbErr(err); }

    const memUser = memStore.users.get(userId);
    if (memUser) {
      memUser.lastLoginAt = now;
    }
  }

  static async setUserAccountStatus(
    userId: string,
    status: UserAccountStatus,
    reason?: string | null
  ): Promise<InMemUser | null> {
    const now = new Date();
    const suspendedReason = status === 'suspended' ? (reason || 'Suspended by administrator') : null;
    if (isDbActive()) try {
      await db.update(users)
        .set({ status, suspendedReason, updatedAt: now })
        .where(eq(users.id, userId));
    } catch (err) { handleDbErr(err); }

    const memUser = memStore.users.get(userId);
    if (memUser) {
      memUser.status = status;
      memUser.suspendedReason = suspendedReason;
    }

    if (status === 'suspended') {
      await this.revokeAllUserSessions(userId);
    }

    return await this.findUserById(userId);
  }

  static async setUserPlatformRole(userId: string, platformRole: PlatformRole): Promise<InMemUser | null> {
    const now = new Date();
    if (isDbActive()) try {
      await db.update(users)
        .set({ platformRole, updatedAt: now })
        .where(eq(users.id, userId));
    } catch (err) { handleDbErr(err); }

    const memUser = memStore.users.get(userId);
    if (memUser) {
      memUser.platformRole = platformRole;
    }

    return await this.findUserById(userId);
  }

  static async recordAdminAuditLog(entry: {
    actorUserId?: string | null;
    actorEmail?: string | null;
    action: string;
    targetType: string;
    targetId?: string | null;
    reason?: string | null;
    metadataJson?: Record<string, any> | null;
    ipAddress?: string | null;
  }): Promise<InMemAdminAuditLog> {
    const now = new Date();
    if (isDbActive()) {
      const insertAuditRow = async (actorId: string | null) => {
        const [inserted] = await db.insert(adminAuditLogs).values({
          actorUserId: actorId,
          actorEmail: entry.actorEmail ?? null,
          action: entry.action,
          targetType: entry.targetType,
          targetId: entry.targetId ?? null,
          reason: entry.reason ?? null,
          metadataJson: entry.metadataJson ?? null,
          ipAddress: entry.ipAddress ?? null,
        }).returning();
        return inserted;
      };
      try {
        let inserted = null as any;
        try {
          inserted = await insertAuditRow(entry.actorUserId ?? null);
        } catch (err: any) {
          if (err?.code === '23503' && entry.actorUserId) {
            inserted = await insertAuditRow(null);
          } else {
            throw err;
          }
        }
        if (inserted) {
          return {
            id: inserted.id,
            actorUserId: inserted.actorUserId,
            actorEmail: inserted.actorEmail,
            action: inserted.action,
            targetType: inserted.targetType,
            targetId: inserted.targetId,
            reason: inserted.reason,
            metadataJson: (inserted.metadataJson as Record<string, any> | null) ?? null,
            ipAddress: inserted.ipAddress,
            createdAt: inserted.createdAt,
          };
        }
      } catch (err) { handleDbErr(err); }
    }

    const record: InMemAdminAuditLog = {
      id: crypto.randomUUID(),
      actorUserId: entry.actorUserId ?? null,
      actorEmail: entry.actorEmail ?? null,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId ?? null,
      reason: entry.reason ?? null,
      metadataJson: entry.metadataJson ?? null,
      ipAddress: entry.ipAddress ?? null,
      createdAt: now,
    };
    memStore.adminAuditLogs.unshift(record);
    return record;
  }

  static async listAdminAuditLogs(options?: {
    limit?: number;
    offset?: number;
    action?: string;
  }): Promise<{ logs: InMemAdminAuditLog[]; total: number }> {
    const limit = Math.min(Math.max(options?.limit ?? 50, 1), 200);
    const offset = Math.max(options?.offset ?? 0, 0);
    const actionFilter = options?.action?.trim();

    if (isDbActive()) try {
      const whereClause = actionFilter ? eq(adminAuditLogs.action, actionFilter) : undefined;
      const rows = whereClause
        ? await db.select().from(adminAuditLogs).where(whereClause).orderBy(desc(adminAuditLogs.createdAt)).limit(limit).offset(offset)
        : await db.select().from(adminAuditLogs).orderBy(desc(adminAuditLogs.createdAt)).limit(limit).offset(offset);
      const [{ total }] = whereClause
        ? await db.select({ total: count() }).from(adminAuditLogs).where(whereClause)
        : await db.select({ total: count() }).from(adminAuditLogs);

      return {
        logs: rows.map((r) => ({
          id: r.id,
          actorUserId: r.actorUserId,
          actorEmail: r.actorEmail,
          action: r.action,
          targetType: r.targetType,
          targetId: r.targetId,
          reason: r.reason,
          metadataJson: (r.metadataJson as Record<string, any> | null) ?? null,
          ipAddress: r.ipAddress,
          createdAt: r.createdAt,
        })),
        total: Number(total || 0),
      };
    } catch (err) { handleDbErr(err); }

    const filtered = actionFilter
      ? memStore.adminAuditLogs.filter((l) => l.action === actionFilter)
      : memStore.adminAuditLogs;
    return {
      logs: filtered.slice(offset, offset + limit),
      total: filtered.length,
    };
  }

  static async getAdminOverviewCounts(): Promise<{
    totalUsers: number;
    activeUsers24h: number;
    suspendedUsers: number;
    adminUsers: number;
    activeSessions: number;
    totalProjects: number;
    totalDocuments: number;
    totalRevisions: number;
  }> {
    const now = new Date();
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    if (isDbActive()) try {
      const [allUsers, activeSessionsRes, projRes, docRes, revRes] = await Promise.all([
        db.select({
          email: users.email,
          platformRole: users.platformRole,
          status: users.status,
          lastLoginAt: users.lastLoginAt,
        }).from(users),
        db.select({ total: count() }).from(sessions).where(gt(sessions.expiresAt, now)),
        db.select({ total: count() }).from(projects),
        db.select({ total: count() }).from(documents),
        db.select({ total: count() }).from(documentRevisions),
      ]);

      let suspendedUsers = 0;
      let adminUsers = 0;
      let activeUsers24h = 0;
      for (const u of allUsers) {
        if (u.status === 'suspended') suspendedUsers++;
        const effectiveRole = resolveEffectivePlatformRole(u.email, u.platformRole);
        if (effectiveRole !== 'user') adminUsers++;
        if (u.lastLoginAt && new Date(u.lastLoginAt) >= yesterday) activeUsers24h++;
      }

      return {
        totalUsers: allUsers.length,
        activeUsers24h,
        suspendedUsers,
        adminUsers,
        activeSessions: Number(activeSessionsRes[0]?.total || 0),
        totalProjects: Number(projRes[0]?.total || 0),
        totalDocuments: Number(docRes[0]?.total || 0),
        totalRevisions: Number(revRes[0]?.total || 0),
      };
    } catch (err) { handleDbErr(err); }

    const allMemUsers = Array.from(memStore.users.values());
    let suspendedUsers = 0;
    let adminUsers = 0;
    let activeUsers24h = 0;
    for (const u of allMemUsers) {
      if (u.status === 'suspended') suspendedUsers++;
      if (resolveEffectivePlatformRole(u.email, u.platformRole) !== 'user') adminUsers++;
      if (u.lastLoginAt && new Date(u.lastLoginAt) >= yesterday) activeUsers24h++;
    }
    let activeSessions = 0;
    for (const s of memStore.sessions.values()) {
      if (new Date(s.expiresAt) > now) activeSessions++;
    }
    let totalRevisions = 0;
    for (const revs of memStore.documentRevisions.values()) {
      totalRevisions += revs.length;
    }

    return {
      totalUsers: allMemUsers.length,
      activeUsers24h,
      suspendedUsers,
      adminUsers,
      activeSessions,
      totalProjects: memStore.projects.size,
      totalDocuments: memStore.documents.size,
      totalRevisions,
    };
  }

  // ---- PHASE B & C: USERS, PROJECTS, OPS, SYSTEM SETTINGS & BILLING/AI ----
  static async listAdminUsers(options?: {
    search?: string;
    status?: UserAccountStatus;
    platformRole?: PlatformRole;
    planTier?: PlanTier;
    limit?: number;
    offset?: number;
  }): Promise<{ users: AdminUserSummary[]; total: number }> {
    const limit = Math.min(Math.max(options?.limit ?? 50, 1), 200);
    const offset = Math.max(options?.offset ?? 0, 0);
    const search = options?.search?.trim().toLowerCase() || '';
    const now = new Date();

    let baseUsers: InMemUser[] = [];
    const projectCounts = new Map<string, number>();
    const sessionCounts = new Map<string, number>();

    if (isDbActive()) try {
      const [dbUsers, dbProjects, dbActiveSessions] = await Promise.all([
        db.select().from(users).orderBy(desc(users.createdAt)),
        db.select({ ownerId: projects.ownerId }).from(projects),
        db.select({ userId: sessions.userId }).from(sessions).where(gt(sessions.expiresAt, now)),
      ]);
      baseUsers = dbUsers.map(mapUserRow);
      for (const p of dbProjects) {
        projectCounts.set(p.ownerId, (projectCounts.get(p.ownerId) || 0) + 1);
      }
      for (const s of dbActiveSessions) {
        sessionCounts.set(s.userId, (sessionCounts.get(s.userId) || 0) + 1);
      }
    } catch (err) {
      handleDbErr(err);
      baseUsers = [];
    }

    if (baseUsers.length === 0 && !isDbActive()) {
      baseUsers = Array.from(memStore.users.values())
        .map((u) => ({
          ...u,
          platformRole: resolveEffectivePlatformRole(u.email, u.platformRole),
          planTier: normalizePlanTier(u.planTier),
          bonusAiCredits: u.bonusAiCredits ?? 0,
        }))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      for (const p of memStore.projects.values()) {
        projectCounts.set(p.ownerId, (projectCounts.get(p.ownerId) || 0) + 1);
      }
      for (const s of memStore.sessions.values()) {
        if (new Date(s.expiresAt) > now) {
          sessionCounts.set(s.userId, (sessionCounts.get(s.userId) || 0) + 1);
        }
      }
    }

    const filtered = baseUsers.filter((u) => {
      if (options?.status && u.status !== options.status) return false;
      if (options?.platformRole && u.platformRole !== options.platformRole) return false;
      if (options?.planTier && u.planTier !== options.planTier) return false;
      if (search) {
        const hay = `${u.id} ${u.email} ${u.displayName}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const page = filtered.slice(offset, offset + limit).map<AdminUserSummary>((u) => ({
      id: u.id,
      email: u.email,
      displayName: u.displayName,
      platformRole: u.platformRole,
      status: u.status,
      suspendedReason: u.suspendedReason ?? null,
      mustChangePassword: Boolean(u.mustChangePassword),
      planTier: u.planTier || 'free',
      planExpiresAt: u.planExpiresAt ? new Date(u.planExpiresAt).toISOString() : null,
      bonusAiCredits: u.bonusAiCredits ?? 0,
      lastLoginAt: u.lastLoginAt ? new Date(u.lastLoginAt).toISOString() : null,
      createdAt: new Date(u.createdAt).toISOString(),
      projectCount: projectCounts.get(u.id) || 0,
      activeSessionCount: sessionCounts.get(u.id) || 0,
    }));

    return { users: page, total: filtered.length };
  }

  static async updateUserPlanAndCredits(
    userId: string,
    updates: {
      planTier?: PlanTier;
      planExpiresAt?: Date | null;
      bonusAiCreditsDelta?: number;
    }
  ): Promise<InMemUser | null> {
    const existing = await this.findUserById(userId);
    if (!existing) return null;

    const now = new Date();
    const nextPlanTier = updates.planTier ?? existing.planTier ?? 'free';
    const nextExpiresAt =
      updates.planExpiresAt !== undefined ? updates.planExpiresAt : (existing.planExpiresAt ?? null);
    const nextCredits = Math.max(0, (existing.bonusAiCredits || 0) + (updates.bonusAiCreditsDelta || 0));

    if (isDbActive()) try {
      await db.update(users)
        .set({
          planTier: nextPlanTier,
          planExpiresAt: nextExpiresAt,
          bonusAiCredits: nextCredits,
          updatedAt: now,
        })
        .where(eq(users.id, userId));
    } catch (err) { handleDbErr(err); }

    const memUser = memStore.users.get(userId);
    if (memUser) {
      memUser.planTier = nextPlanTier;
      memUser.planExpiresAt = nextExpiresAt;
      memUser.bonusAiCredits = nextCredits;
    }

    return await this.findUserById(userId);
  }

  static async listAllProjectIds(): Promise<Set<string>> {
    if (isDbActive()) try {
      const rows = await db.select({ id: projects.id }).from(projects);
      return new Set(rows.map((r) => r.id));
    } catch (err) { handleDbErr(err); }

    return new Set(memStore.projects.keys());
  }

  static async listAdminProjects(options?: {
    search?: string;
    limit?: number;
    offset?: number;
    storageStatsByProject?: Map<string, { objectCount: number; totalBytes: number }>;
  }): Promise<{ projects: AdminProjectSummary[]; total: number }> {
    const limit = Math.min(Math.max(options?.limit ?? 50, 1), 200);
    const offset = Math.max(options?.offset ?? 0, 0);
    const search = options?.search?.trim().toLowerCase() || '';

    const userMap = new Map<string, { email: string; displayName: string }>();
    const collabCountMap = new Map<string, number>();
    const docCountMap = new Map<string, number>();
    const revCountMap = new Map<string, number>();
    let projectRows: Array<{
      id: string;
      name: string;
      description: string | null;
      ownerId: string;
      createdAt: Date;
      updatedAt: Date;
    }> = [];

    if (isDbActive()) try {
      // Strictly select metadata columns only — never read documents.contentJson or documents.yjsState
      const [dbProjects, dbUsers, dbMembers, dbDocs, dbRevs] = await Promise.all([
        db.select({
          id: projects.id,
          name: projects.name,
          description: projects.description,
          ownerId: projects.ownerId,
          createdAt: projects.createdAt,
          updatedAt: projects.updatedAt,
        }).from(projects).orderBy(desc(projects.updatedAt)),
        db.select({ id: users.id, email: users.email, displayName: users.displayName }).from(users),
        db.select({ projectId: projectMembers.projectId }).from(projectMembers),
        db.select({ id: documents.id, projectId: documents.projectId }).from(documents),
        db.select({ documentId: documentRevisions.documentId }).from(documentRevisions),
      ]);

      projectRows = dbProjects;
      for (const u of dbUsers) userMap.set(u.id, { email: u.email, displayName: u.displayName });
      for (const m of dbMembers) {
        collabCountMap.set(m.projectId, (collabCountMap.get(m.projectId) || 0) + 1);
      }
      const docToProj = new Map<string, string>();
      for (const d of dbDocs) {
        docToProj.set(d.id, d.projectId);
        docCountMap.set(d.projectId, (docCountMap.get(d.projectId) || 0) + 1);
      }
      for (const r of dbRevs) {
        const pid = docToProj.get(r.documentId);
        if (pid) revCountMap.set(pid, (revCountMap.get(pid) || 0) + 1);
      }
    } catch (err) {
      handleDbErr(err);
      projectRows = [];
    }

    if (projectRows.length === 0 && !isDbActive()) {
      projectRows = Array.from(memStore.projects.values())
        .map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description ?? null,
          ownerId: p.ownerId,
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
        }))
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

      for (const u of memStore.users.values()) {
        userMap.set(u.id, { email: u.email, displayName: u.displayName });
      }
      for (const m of memStore.members.values()) {
        collabCountMap.set(m.projectId, (collabCountMap.get(m.projectId) || 0) + 1);
      }
      for (const d of memStore.documents.values()) {
        docCountMap.set(d.projectId, (docCountMap.get(d.projectId) || 0) + 1);
        const revs = memStore.documentRevisions.get(d.id) || [];
        revCountMap.set(d.projectId, (revCountMap.get(d.projectId) || 0) + revs.length);
      }
    }

    const enriched: AdminProjectSummary[] = projectRows.map((p) => {
      const ownerInfo = userMap.get(p.ownerId);
      const storage = options?.storageStatsByProject?.get(p.id);
      return {
        id: p.id,
        name: p.name,
        description: p.description ?? null,
        ownerId: p.ownerId,
        ownerEmail: ownerInfo?.email ?? null,
        ownerDisplayName: ownerInfo?.displayName ?? null,
        collaboratorCount: collabCountMap.get(p.id) || 0,
        documentCount: docCountMap.get(p.id) || 0,
        revisionCount: revCountMap.get(p.id) || 0,
        backupObjectCount: storage?.objectCount || 0,
        backupTotalBytes: storage?.totalBytes || 0,
        createdAt: new Date(p.createdAt).toISOString(),
        updatedAt: new Date(p.updatedAt).toISOString(),
      };
    });

    const filtered = search
      ? enriched.filter((p) =>
          `${p.id} ${p.name} ${p.ownerEmail || ''} ${p.ownerDisplayName || ''}`
            .toLowerCase()
            .includes(search)
        )
      : enriched;

    return {
      projects: filtered.slice(offset, offset + limit),
      total: filtered.length,
    };
  }

  static async transferProjectOwnership(
    projectId: string,
    newOwnerUserId: string
  ): Promise<{ project: InMemProject; previousOwnerId: string; newOwner: InMemUser } | null> {
    const project = await this.getProject(projectId);
    const newOwner = await this.findUserById(newOwnerUserId);
    if (!project || !newOwner) return null;

    const previousOwnerId = project.ownerId;
    const now = new Date();

    if (isDbActive()) try {
      await db.update(projects)
        .set({ ownerId: newOwnerUserId, updatedAt: now })
        .where(eq(projects.id, projectId));

      if (previousOwnerId && previousOwnerId !== newOwnerUserId) {
        await db.update(projectMembers)
          .set({ role: 'co-writer' })
          .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, previousOwnerId)));
      }

      const existingMember = await db.query.projectMembers.findFirst({
        where: and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, newOwnerUserId)),
      });
      if (existingMember) {
        await db.update(projectMembers)
          .set({ role: 'owner' })
          .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, newOwnerUserId)));
      } else {
        await db.insert(projectMembers).values({
          projectId,
          userId: newOwnerUserId,
          role: 'owner',
        });
      }
    } catch (err) { handleDbErr(err); }

    const memProj = memStore.projects.get(projectId);
    if (memProj) {
      memProj.ownerId = newOwnerUserId;
      memProj.updatedAt = now;
    }

    if (previousOwnerId && previousOwnerId !== newOwnerUserId) {
      const prevKey = `${projectId}_${previousOwnerId}`;
      const prevMember = memStore.members.get(prevKey);
      if (prevMember) prevMember.role = 'co-writer';
    }

    const newKey = `${projectId}_${newOwnerUserId}`;
    const existingMemMember = memStore.members.get(newKey);
    if (existingMemMember) {
      existingMemMember.role = 'owner';
    } else {
      memStore.members.set(newKey, {
        id: crypto.randomUUID(),
        projectId,
        userId: newOwnerUserId,
        role: 'owner',
        email: newOwner.email,
        displayName: newOwner.displayName,
        status: 'active',
        createdAt: now,
      });
    }

    const updatedProject = (await this.getProject(projectId)) || memProj!;
    return {
      project: updatedProject,
      previousOwnerId,
      newOwner,
    };
  }

  static async recordEmailDeliveryLog(entry: {
    templateType: string;
    recipientEmail: string;
    provider: string;
    status: string;
    providerMessageId?: string | null;
    errorMessage?: string | null;
  }): Promise<InMemEmailDeliveryLog> {
    const now = new Date();
    if (isDbActive()) try {
      const [inserted] = await db.insert(emailDeliveryLogs).values({
        templateType: entry.templateType,
        recipientEmail: entry.recipientEmail,
        provider: entry.provider,
        status: entry.status,
        providerMessageId: entry.providerMessageId ?? null,
        errorMessage: entry.errorMessage ?? null,
      }).returning();
      if (inserted) {
        return {
          id: inserted.id,
          templateType: inserted.templateType,
          recipientEmail: inserted.recipientEmail,
          provider: inserted.provider,
          status: inserted.status,
          providerMessageId: inserted.providerMessageId,
          errorMessage: inserted.errorMessage,
          createdAt: inserted.createdAt,
        };
      }
    } catch (err) { handleDbErr(err); }

    const record: InMemEmailDeliveryLog = {
      id: crypto.randomUUID(),
      templateType: entry.templateType,
      recipientEmail: entry.recipientEmail,
      provider: entry.provider,
      status: entry.status,
      providerMessageId: entry.providerMessageId ?? null,
      errorMessage: entry.errorMessage ?? null,
      createdAt: now,
    };
    memStore.emailDeliveryLogs.unshift(record);
    if (memStore.emailDeliveryLogs.length > 500) {
      memStore.emailDeliveryLogs.length = 500;
    }
    return record;
  }

  static async listEmailDeliveryLogs(options?: {
    limit?: number;
    offset?: number;
    templateType?: string;
    status?: string;
  }): Promise<{ logs: AdminEmailLog[]; total: number }> {
    const limit = Math.min(Math.max(options?.limit ?? 50, 1), 200);
    const offset = Math.max(options?.offset ?? 0, 0);

    let allRows: InMemEmailDeliveryLog[] = [];
    if (isDbActive()) try {
      const rows = await db.select().from(emailDeliveryLogs).orderBy(desc(emailDeliveryLogs.createdAt));
      allRows = rows.map((r) => ({
        id: r.id,
        templateType: r.templateType,
        recipientEmail: r.recipientEmail,
        provider: r.provider,
        status: r.status,
        providerMessageId: r.providerMessageId,
        errorMessage: r.errorMessage,
        createdAt: r.createdAt,
      }));
    } catch (err) {
      handleDbErr(err);
      allRows = [];
    }

    if (allRows.length === 0 && !isDbActive()) {
      allRows = memStore.emailDeliveryLogs;
    }

    const filtered = allRows.filter((row) => {
      if (options?.templateType && row.templateType !== options.templateType) return false;
      if (options?.status && row.status !== options.status) return false;
      return true;
    });

    return {
      logs: filtered.slice(offset, offset + limit).map((row) => ({
        id: row.id,
        templateType: row.templateType,
        recipientEmail: row.recipientEmail,
        provider: row.provider,
        status: row.status,
        providerMessageId: row.providerMessageId ?? null,
        errorMessage: row.errorMessage ?? null,
        createdAt: new Date(row.createdAt).toISOString(),
      })),
      total: filtered.length,
    };
  }

  static async getRawSettingJson<T = unknown>(key: string): Promise<T | null> {
    if (isDbActive()) try {
      const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, key)).limit(1);
      if (row) return row.valueJson as T;
    } catch (err) { handleDbErr(err); }
    return (memStore.systemSettings.get(key) as T) ?? null;
  }

  static async setRawSettingJson(key: string, valueJson: unknown, updatedBy?: string | null): Promise<void> {
    const now = new Date();
    if (isDbActive()) {
      const upsertSetting = async (actorId: string | null) => {
        await db.insert(systemSettings)
          .values({ key, valueJson: valueJson as any, updatedBy: actorId, updatedAt: now })
          .onConflictDoUpdate({
            target: systemSettings.key,
            set: { valueJson: valueJson as any, updatedBy: actorId, updatedAt: now },
          });
      };
      try {
        await upsertSetting(updatedBy ?? null);
        return;
      } catch (err: any) {
        const errCode = err?.code || err?.cause?.code;
        if (errCode === '23503' && updatedBy) {
          try { await upsertSetting(null); return; } catch (retryErr) { handleDbErr(retryErr); }
        } else {
          handleDbErr(err);
        }
      }
    }
    memStore.systemSettings.set(key, valueJson);
  }

  private static async withBetaRequestDatabase<T>(operation: () => Promise<T>): Promise<T | null> {
    if (isDbActive()) {
      try {
        return await operation();
      } catch (err) {
        handleDbErr(err);
        if (process.env.DATABASE_URL || process.env.NODE_ENV === 'production') throw err;
      }
    } else if (process.env.DATABASE_URL || process.env.NODE_ENV === 'production') {
      throw new Error('The waitlist database is unavailable.');
    }
    return null;
  }

  static async listBetaAccessRequests(): Promise<Array<{
    id: string;
    name: string;
    email: string;
    note: string;
    status: 'pending' | 'approved' | 'declined';
    createdAt: string;
    reviewedAt: string | null;
    reviewedBy: string | null;
  }>> {
    const rows = await this.withBetaRequestDatabase(() => db.select().from(betaAccessRequests));
    const raw = rows ?? memStore.systemSettings.get('beta_access_requests');
    if (!Array.isArray(raw)) return [];
    const statusOrder = { pending: 0, approved: 1, declined: 2 };
    return [...raw].sort((a, b) => {
      const sDiff = (statusOrder[a.status as keyof typeof statusOrder] ?? 9) - (statusOrder[b.status as keyof typeof statusOrder] ?? 9);
      if (sDiff !== 0) return sDiff;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    }) as Array<{
      id: string; name: string; email: string; note: string;
      status: 'pending' | 'approved' | 'declined'; createdAt: string;
      reviewedAt: string | null; reviewedBy: string | null;
    }>;
  }

  static async submitBetaAccessRequest(input: {
    name: string;
    email: string;
    note?: string;
  }): Promise<{ status: 'already_approved' | 'pending'; request: any }> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const settings = await this.getAllSystemSettings();
    const allowlist = (settings.early_access_emails || []).map((e) => e.trim().toLowerCase());
    if (allowlist.includes(normalizedEmail)) {
      return {
        status: 'already_approved',
        request: {
          id: 'approved',
          name: input.name.trim(),
          email: normalizedEmail,
          note: (input.note || '').trim(),
          status: 'approved',
          createdAt: new Date().toISOString(),
          reviewedAt: null,
          reviewedBy: null,
        },
      };
    }

    const saved = await this.withBetaRequestDatabase(async () => {
      const [row] = await db.insert(betaAccessRequests).values({
        id: crypto.randomUUID(), email: normalizedEmail, name: input.name.trim(),
        note: (input.note || '').trim(), status: 'pending', createdAt: new Date().toISOString(),
      }).onConflictDoUpdate({
        target: betaAccessRequests.email,
        set: {
          name: input.name.trim(),
          ...(input.note !== undefined ? { note: input.note.trim() } : {}),
          status: sql`case when ${betaAccessRequests.status} = 'approved' then 'approved' else 'pending' end`,
          reviewedAt: sql`case when ${betaAccessRequests.status} = 'approved' then ${betaAccessRequests.reviewedAt} else null end`,
          reviewedBy: sql`case when ${betaAccessRequests.status} = 'approved' then ${betaAccessRequests.reviewedBy} else null end`,
        },
      }).returning();
      return row;
    });
    if (saved) return { status: saved.status === 'approved' ? 'already_approved' : 'pending', request: saved };

    const existing = await this.listBetaAccessRequests();
    const now = new Date().toISOString();
    const idx = existing.findIndex((r) => r.email.toLowerCase() === normalizedEmail);
    let record: any;
    if (idx >= 0) {
      record = {
        ...existing[idx],
        name: input.name.trim() || existing[idx].name,
        note: (input.note ?? existing[idx].note ?? '').trim(),
        status: existing[idx].status === 'approved' ? 'approved' : 'pending',
      };
      existing[idx] = record;
    } else {
      record = {
        id: crypto.randomUUID(),
        name: input.name.trim(),
        email: normalizedEmail,
        note: (input.note || '').trim(),
        status: 'pending',
        createdAt: now,
        reviewedAt: null,
        reviewedBy: null,
      };
      existing.unshift(record);
    }

    memStore.systemSettings.set('beta_access_requests', existing);
    return { status: record.status === 'approved' ? 'already_approved' : 'pending', request: record };
  }

  static async reviewBetaAccessRequest(
    id: string,
    decision: 'approved' | 'declined',
    reviewerUserId?: string | null,
    reviewerEmail?: string | null
  ): Promise<{ request: any; earlyAccessEmails: string[] } | null> {
    const stored = await this.withBetaRequestDatabase(() => db.transaction(async (tx) => {
      const [row] = await tx.update(betaAccessRequests).set({
        status: decision, reviewedAt: new Date().toISOString(),
        reviewedBy: reviewerEmail || reviewerUserId || null,
      }).where(eq(betaAccessRequests.id, id)).returning();
      if (!row) return false;
      if (decision === 'approved') {
        await tx.insert(systemSettings).values({ key: 'early_access_emails', valueJson: [row.email] })
          .onConflictDoUpdate({ target: systemSettings.key, set: {
            valueJson: sql`case when ${systemSettings.valueJson} @> ${JSON.stringify([row.email])}::jsonb
              then ${systemSettings.valueJson} else ${systemSettings.valueJson} || ${JSON.stringify([row.email])}::jsonb end`,
            updatedAt: new Date(),
          } });
      }
      const [setting] = await tx.select().from(systemSettings).where(eq(systemSettings.key, 'early_access_emails'));
      return { request: row, earlyAccessEmails: Array.isArray(setting?.valueJson) ? setting.valueJson as string[] : [] };
    }));
    if (stored === false) return null;
    if (stored) return stored;
    const existing = await this.listBetaAccessRequests();
    const idx = existing.findIndex((r) => r.id === id);
    if (idx < 0) return null;

    const now = new Date().toISOString();
    existing[idx] = {
      ...existing[idx],
      status: decision,
      reviewedAt: now,
      reviewedBy: reviewerEmail || reviewerUserId || null,
    };
    memStore.systemSettings.set('beta_access_requests', existing);

    const settings = await this.getAllSystemSettings();
    let earlyAccessEmails = [...(settings.early_access_emails || [])];
    if (decision === 'approved') {
      const targetEmail = existing[idx].email.trim().toLowerCase();
      if (!earlyAccessEmails.some((e) => e.trim().toLowerCase() === targetEmail)) {
        earlyAccessEmails.push(targetEmail);
        await this.setSystemSetting('early_access_emails', earlyAccessEmails, reviewerUserId);
      }
    }

    return { request: existing[idx], earlyAccessEmails };
  }

  static async getAllSystemSettings(): Promise<SystemSettingsMap> {
    const defaultComingSoon = process.env.DEFAULT_COMING_SOON_MODE === 'true';
    const merged: SystemSettingsMap = {
      allow_public_signups: DEFAULT_SYSTEM_SETTINGS.allow_public_signups,
      enable_google_oauth: DEFAULT_SYSTEM_SETTINGS.enable_google_oauth,
      enable_ai_copilot: DEFAULT_SYSTEM_SETTINGS.enable_ai_copilot,
      coming_soon_mode: defaultComingSoon,
      enable_production_reports: DEFAULT_SYSTEM_SETTINGS.enable_production_reports,
      enable_fountain_source_view: DEFAULT_SYSTEM_SETTINGS.enable_fountain_source_view,
      enable_cloud_storage_modal: DEFAULT_SYSTEM_SETTINGS.enable_cloud_storage_modal,
      enable_production_revisions: DEFAULT_SYSTEM_SETTINGS.enable_production_revisions,
      enable_beat_board: DEFAULT_SYSTEM_SETTINGS.enable_beat_board,
      enable_writers_room: DEFAULT_SYSTEM_SETTINGS.enable_writers_room,
      enable_realtime_collab: DEFAULT_SYSTEM_SETTINGS.enable_realtime_collab,
      enable_mcp_pat: DEFAULT_SYSTEM_SETTINGS.enable_mcp_pat,
      free_project_limit: DEFAULT_SYSTEM_SETTINGS.free_project_limit,
      watermark_free_pdf: DEFAULT_SYSTEM_SETTINGS.watermark_free_pdf,
      enable_tier_gates: DEFAULT_SYSTEM_SETTINGS.enable_tier_gates,
      early_access_emails: [...DEFAULT_SYSTEM_SETTINGS.early_access_emails],
      maintenance_banner: { ...DEFAULT_SYSTEM_SETTINGS.maintenance_banner },
      ai_tier_limits: { ...DEFAULT_SYSTEM_SETTINGS.ai_tier_limits },
    };

    if (isDbActive()) try {
      const rows = await db.select().from(systemSettings);
      for (const row of rows) {
        if (row.key in merged) {
          (merged as any)[row.key] = row.valueJson;
        }
      }
      return merged;
    } catch (err) { handleDbErr(err); }

    for (const [key, val] of memStore.systemSettings.entries()) {
      if (key in merged) {
        (merged as any)[key] = val;
      }
    }
    return merged;
  }

  static async setSystemSetting<K extends SystemSettingKey>(
    key: K,
    valueJson: SystemSettingsMap[K],
    updatedBy?: string | null
  ): Promise<SystemSettingsMap> {
    const now = new Date();
    if (isDbActive()) {
      const upsertSetting = async (actorId: string | null) => {
        await db.insert(systemSettings)
          .values({
            key,
            valueJson: valueJson as any,
            updatedBy: actorId,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: systemSettings.key,
            set: {
              valueJson: valueJson as any,
              updatedBy: actorId,
              updatedAt: now,
            },
          });
      };
      try {
        try {
          await upsertSetting(updatedBy ?? null);
        } catch (err: any) {
          if (err?.code === '23503' && updatedBy) {
            await upsertSetting(null);
          } else {
            throw err;
          }
        }
      } catch (err) { handleDbErr(err); }
    }

    memStore.systemSettings.set(key, valueJson);
    return await this.getAllSystemSettings();
  }

  static async recordAiUsageLog(entry: {
    userId?: string | null;
    projectId?: string | null;
    feature: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    creditsUsed: number;
    estimatedCostUsdMicros: number;
  }): Promise<InMemAiUsageLog> {
    const now = new Date();
    if (isDbActive()) try {
      const [inserted] = await db.insert(aiUsageLogs).values({
        userId: entry.userId ?? null,
        projectId: entry.projectId ?? null,
        feature: entry.feature,
        model: entry.model,
        inputTokens: entry.inputTokens,
        outputTokens: entry.outputTokens,
        creditsUsed: entry.creditsUsed,
        estimatedCostUsdMicros: entry.estimatedCostUsdMicros,
      }).returning();
      if (inserted) {
        return {
          id: inserted.id,
          userId: inserted.userId,
          projectId: inserted.projectId,
          feature: inserted.feature,
          model: inserted.model,
          inputTokens: inserted.inputTokens,
          outputTokens: inserted.outputTokens,
          creditsUsed: inserted.creditsUsed,
          estimatedCostUsdMicros: inserted.estimatedCostUsdMicros,
          createdAt: inserted.createdAt,
        };
      }
    } catch (err) { handleDbErr(err); }

    const record: InMemAiUsageLog = {
      id: crypto.randomUUID(),
      userId: entry.userId ?? null,
      projectId: entry.projectId ?? null,
      feature: entry.feature,
      model: entry.model,
      inputTokens: entry.inputTokens,
      outputTokens: entry.outputTokens,
      creditsUsed: entry.creditsUsed,
      estimatedCostUsdMicros: entry.estimatedCostUsdMicros,
      createdAt: now,
    };
    memStore.aiUsageLogs.unshift(record);
    return record;
  }

  static async getUserMonthlyAiCreditsUsed(userId: string): Promise<number> {
    const monthDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    if (isDbActive()) try {
      const rows = await db
        .select({ creditsUsed: aiUsageLogs.creditsUsed })
        .from(aiUsageLogs)
        .where(and(eq(aiUsageLogs.userId, userId), gte(aiUsageLogs.createdAt, monthDate)));
      return rows.reduce((sum, r) => sum + (Number(r.creditsUsed) || 0), 0);
    } catch (err) { handleDbErr(err); }
    return memStore.aiUsageLogs
      .filter((l) => l.userId === userId && new Date(l.createdAt).getTime() >= monthDate.getTime())
      .reduce((sum, l) => sum + (Number(l.creditsUsed) || 0), 0);
  }

  static async getAdminBillingAndAiSummary(): Promise<AdminBillingSummary> {
    const settings = await this.getAllSystemSettings();
    const { users: allUsers } = await this.listAdminUsers({ limit: 200, offset: 0 });
    const now = Date.now();
    const dayAgo = now - 24 * 60 * 60 * 1000;
    const monthAgo = now - 30 * 24 * 60 * 60 * 1000;

    const tierCounts = { free: 0, pro: 0, studio: 0 };
    let activePromoGrants = 0;
    let totalBonusCredits = 0;
    const recentGrants: AdminUserSummary[] = [];

    for (const u of allUsers) {
      tierCounts[u.planTier || 'free'] += 1;
      totalBonusCredits += u.bonusAiCredits || 0;
      const hasValidExpiry = u.planExpiresAt && new Date(u.planExpiresAt).getTime() > now;
      if (hasValidExpiry || u.planTier !== 'free' || u.bonusAiCredits > 0) {
        if (hasValidExpiry) activePromoGrants += 1;
        if (recentGrants.length < 25) recentGrants.push(u);
      }
    }

    let usageRows: InMemAiUsageLog[] = [];
    if (isDbActive()) try {
      const monthDate = new Date(monthAgo);
      const rows = await db.select().from(aiUsageLogs).where(gte(aiUsageLogs.createdAt, monthDate));
      usageRows = rows.map((r) => ({
        id: r.id,
        userId: r.userId,
        projectId: r.projectId,
        feature: r.feature,
        model: r.model,
        inputTokens: r.inputTokens,
        outputTokens: r.outputTokens,
        creditsUsed: r.creditsUsed,
        estimatedCostUsdMicros: r.estimatedCostUsdMicros,
        createdAt: r.createdAt,
      }));
    } catch (err) {
      handleDbErr(err);
      usageRows = [];
    }

    if (usageRows.length === 0 && !isDbActive()) {
      usageRows = memStore.aiUsageLogs.filter((l) => new Date(l.createdAt).getTime() >= monthAgo);
    }

    const aiSpendLast24h = { requests: 0, creditsUsed: 0, estimatedCostUsdMicros: 0 };
    const aiSpendLast30d = { requests: 0, creditsUsed: 0, estimatedCostUsdMicros: 0 };
    const featureAgg = new Map<string, {
      feature: string;
      requests: number;
      inputTokens: number;
      outputTokens: number;
      creditsUsed: number;
      estimatedCostUsdMicros: number;
    }>();

    for (const row of usageRows) {
      const ts = new Date(row.createdAt).getTime();
      if (ts < monthAgo) continue;

      aiSpendLast30d.requests += 1;
      aiSpendLast30d.creditsUsed += row.creditsUsed;
      aiSpendLast30d.estimatedCostUsdMicros += row.estimatedCostUsdMicros;

      if (ts >= dayAgo) {
        aiSpendLast24h.requests += 1;
        aiSpendLast24h.creditsUsed += row.creditsUsed;
        aiSpendLast24h.estimatedCostUsdMicros += row.estimatedCostUsdMicros;
      }

      const f = featureAgg.get(row.feature) || {
        feature: row.feature,
        requests: 0,
        inputTokens: 0,
        outputTokens: 0,
        creditsUsed: 0,
        estimatedCostUsdMicros: 0,
      };
      f.requests += 1;
      f.inputTokens += row.inputTokens;
      f.outputTokens += row.outputTokens;
      f.creditsUsed += row.creditsUsed;
      f.estimatedCostUsdMicros += row.estimatedCostUsdMicros;
      featureAgg.set(row.feature, f);
    }

    return {
      tierCounts,
      activePromoGrants,
      totalBonusCredits,
      aiTierLimits: settings.ai_tier_limits,
      aiCopilotEnabled: settings.enable_ai_copilot,
      aiSpendLast24h,
      aiSpendLast30d,
      byFeature: Array.from(featureAgg.values()).sort((a, b) => b.creditsUsed - a.creditsUsed),
      recentGrants,
    };
  }
}
