import { db, projects, documents, documentRevisions, projectMembers, scriptNotes, scriptNoteReplies, users, sessions, passwordResets } from '@openscript/database';
import { eq, and, ne, desc, asc } from 'drizzle-orm';
import { CanonicalScreenplayDocument } from '@openscript/screenplay-schema';

export interface InMemUser {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  role: string;
  createdAt: Date;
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

  constructor() {
    // Clean production store: no dummy demo seed users or mock collaborators
  }
}

export const memStore = new MemoryStore();

let dbAvailable = true;
let lastDbError = 0;

function isDbActive(): boolean {
  if (process.env.NODE_ENV === 'test' && !process.env.DATABASE_URL) return false;
  if (!dbAvailable && Date.now() - lastDbError < 20000) return false;
  return true;
}

function handleDbErr(err: any) {
  const msg = String(err?.message || err?.code || '');
  if (err?.code === 'ECONNREFUSED' || msg.includes('ECONNREFUSED') || err?.name === 'AggregateError') {
    dbAvailable = false;
    lastDbError = Date.now();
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
      if (userId) {
        const memberRows = await db.query.projectMembers.findMany({
          where: eq(projectMembers.userId, userId),
        });
        const memberProjectIds = new Set(memberRows.map((m) => m.projectId));

        const allProjects = await db.query.projects.findMany({ orderBy: [desc(projects.updatedAt)] });
        return allProjects.filter((p) => p.id !== "00000000-0000-0000-0000-000000000000" && (p.ownerId === userId || memberProjectIds.has(p.id)));
      }
      const all = await db.query.projects.findMany({ orderBy: [desc(projects.updatedAt)] });
      return all.filter((p) => p.id !== "00000000-0000-0000-0000-000000000000");
    } catch (err) { handleDbErr(err); }

    const all = Array.from(memStore.projects.values());
    if (userId) {
      const memMemberProjectIds = new Set(
        Array.from(memStore.members.values())
          .filter((m) => m.userId === userId)
          .map((m) => m.projectId)
      );
      return all.filter((p) => p.id !== "00000000-0000-0000-0000-000000000000" && (p.ownerId === userId || memMemberProjectIds.has(p.id)));
    }
    return all.filter((p) => p.id !== "00000000-0000-0000-0000-000000000000");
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
      if (doc.projectId === id) memStore.documents.delete(docId);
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
        return { hasAccess: true, role: m.role };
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
      return { hasAccess: true, role: memMem.role };
    }

    if (cleanEmail) {
      for (const [key, existing] of memStore.members.entries()) {
        if (existing.projectId === projectId && existing.email.toLowerCase() === cleanEmail) {
          existing.userId = userId;
          existing.status = 'active';
          memStore.members.set(`${projectId}_${userId}`, existing);
          return { hasAccess: true, role: existing.role };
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
    defaultRole = 'co-writer'
  ): Promise<{ success: boolean; project?: any; role?: string; isNewJoin?: boolean; error?: string }> {
    const cleanEmail = userEmail.trim().toLowerCase();
    const project = await this.getProject(projectId);
    if (!project) {
      return { success: false, error: 'Project not found' };
    }

    const access = await this.checkProjectAccess(projectId, userId, cleanEmail);
    if (access.hasAccess) {
      return { success: true, project, role: access.role || 'co-writer', isNewJoin: false };
    }

    // Check if there was a pending invitation for this email
    for (const [key, existing] of memStore.members.entries()) {
      if (existing.projectId === projectId && existing.email.toLowerCase() === cleanEmail) {
        existing.userId = userId;
        existing.status = 'active';
        if (displayName) existing.displayName = displayName;
        memStore.members.set(`${projectId}_${userId}`, existing);
        return { success: true, project, role: existing.role, isNewJoin: true };
      }
    }

    // Add as new collaborator with defaultRole
    const { collaborator } = await this.addCollaborator(projectId, cleanEmail, defaultRole);
    collaborator.userId = userId;
    collaborator.status = 'active';
    if (displayName) collaborator.displayName = displayName;
    memStore.members.set(`${projectId}_${userId}`, collaborator);

    return { success: true, project, role: defaultRole, isNewJoin: true };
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
    if (isDbActive()) {
      try {
        // 1. Ensure parent project row exists in PostgreSQL to guarantee foreign key integrity
        if (projectId && projectId !== '00000000-0000-0000-0000-000000000000') {
          const proj = await db.query.projects.findFirst({ where: eq(projects.id, projectId) });
          if (!proj) {
            if (!resolvedOwnerId) {
              throw new Error(`Cannot auto-create missing parent project ${projectId} without an authenticated ownerId`);
            }
            const projName = title || 'Untitled Screenplay';
            const projDesc = `Screenplay: ${title || 'Untitled'}`;
            await db.insert(projects).values({
              id: projectId,
              name: projName,
              ownerId: resolvedOwnerId,
              description: projDesc,
              createdAt: now,
              updatedAt: now,
            }).onConflictDoNothing();
            memStore.projects.set(projectId, {
              id: projectId,
              name: projName,
              description: projDesc,
              ownerId: resolvedOwnerId,
              createdAt: now,
              updatedAt: now,
            });
          }
        }

        const existing = await db.query.documents.findFirst({ where: eq(documents.id, id) });
        if (!existing) {
          const [doc] = await db.insert(documents).values({
            id,
            projectId,
            title,
            schemaVersion: 2,
            contentJson,
            revisionNumber: 1,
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
          contentJson,
          revisionNumber: targetRevision,
          title,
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

    // Memory store fallback
    if (
      projectId &&
      projectId !== '00000000-0000-0000-0000-000000000000' &&
      !memStore.projects.has(projectId)
    ) {
      if (!resolvedOwnerId) {
        throw new Error(`Cannot auto-create missing parent project ${projectId} without an authenticated ownerId`);
      }
      memStore.projects.set(projectId, {
        id: projectId,
        name: title || 'Untitled Screenplay',
        description: `Screenplay: ${title || 'Untitled'}`,
        ownerId: resolvedOwnerId,
        createdAt: now,
        updatedAt: now,
      });
    }
    const existing = memStore.documents.get(id);
    if (!existing) {
      const doc: InMemDocument = {
        id,
        projectId,
        title,
        schemaVersion: 2,
        contentJson,
        revisionNumber: 1,
        isLocked: false,
        createdAt: now,
        updatedAt: now,
      };
      memStore.documents.set(id, doc);
      return { doc, newRevisionNumber: 1, isConflict: false };
    }

    const targetRevision = Math.max(existing.revisionNumber || 1, revisionNumber || 1) + 1;
    existing.contentJson = contentJson;
    existing.revisionNumber = targetRevision;
    existing.title = title;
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
          if (!proj) {
            const u = await db.query.users.findFirst();
            const ownerId = u?.id || crypto.randomUUID();
            await db.insert(projects).values({
              id,
              name: 'Untitled Screenplay',
              ownerId,
              createdAt: now,
              updatedAt: now,
            }).onConflictDoNothing();
          }
          await db.insert(documents).values({
            id,
            projectId: id,
            title: 'Untitled Screenplay',
            schemaVersion: 2,
            contentJson: contentJson || { content: [] },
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
      memStore.documents.set(id, {
        id,
        projectId: id,
        title: 'Untitled Screenplay',
        schemaVersion: 2,
        contentJson: contentJson || { content: [] },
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
            role: m.role,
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
          role: m.role,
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
  static async findUserByEmail(email: string): Promise<InMemUser | null> {
    const cleanEmail = email.toLowerCase().trim();
    if (isDbActive()) try {
      const u = await db.query.users.findFirst({
        where: eq(users.email, cleanEmail),
      });
      if (u) {
        return {
          id: u.id,
          email: u.email,
          displayName: u.displayName,
          passwordHash: u.passwordHash,
          role: 'owner',
          createdAt: u.createdAt,
        };
      }
    } catch (err) { handleDbErr(err); }

    for (const u of memStore.users.values()) {
      if (u.email.toLowerCase().trim() === cleanEmail) {
        return u;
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
        return {
          id: u.id,
          email: u.email,
          displayName: u.displayName,
          passwordHash: u.passwordHash,
          role: 'owner',
          createdAt: u.createdAt,
        };
      }
    } catch (err) { handleDbErr(err); }

    return memStore.users.get(id) || null;
  }

  static async createUser(email: string, passwordHash: string, displayName: string): Promise<InMemUser> {
    const cleanEmail = email.toLowerCase().trim();
    if (isDbActive()) try {
      const [u] = await db.insert(users).values({
        email: cleanEmail,
        passwordHash,
        displayName,
      }).returning();
      if (u) {
        const userObj: InMemUser = {
          id: u.id,
          email: u.email,
          displayName: u.displayName,
          passwordHash: u.passwordHash,
          role: 'owner',
          createdAt: u.createdAt,
        };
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
      createdAt: new Date(),
    };
    memStore.users.set(id, userObj);
    return userObj;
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
      await db.update(users).set({ passwordHash: newPasswordHash }).where(eq(users.id, userId));
    } catch (err) { handleDbErr(err); }

    const memUser = memStore.users.get(userId);
    if (memUser) {
      memUser.passwordHash = newPasswordHash;
    }
    // Automatically revoke all prior sessions upon password reset/update for security
    await this.revokeAllUserSessions(userId, keepTokenHash);
    return true;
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
}
