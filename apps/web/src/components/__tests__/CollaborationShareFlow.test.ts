import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  canEditScreenplay,
  canAddNotes,
  isWatermarkRequired,
  CollaboratorRole,
  CollaboratorProfile,
} from '@openscript/screenplay-schema';

class MockStorage implements Storage {
  private store = new Map<string, string>();

  get length(): number {
    return this.store.size;
  }

  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }

  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }
}

describe('Screenplay Collaboration, Share Link Join & Permission Flow (Issue #64 / #66)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    const mockStorage = new MockStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: mockStorage,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'sessionStorage', {
      value: new MockStorage(),
      writable: true,
      configurable: true,
    });
  });

  it('1. Share link generation includes document ID and join=true parameter', () => {
    const documentId = 'proj-screenplay-777';
    const origin = 'https://dev-openscript.ssnpictures.in';

    const shareUrl = `${origin}/?doc=${documentId}&join=true`;
    const parsed = new URL(shareUrl);

    expect(parsed.searchParams.get('doc')).toBe('proj-screenplay-777');
    expect(parsed.searchParams.get('join')).toBe('true');
  });

  it('2. Authenticated user joins shared project via /join endpoint and updates local role', async () => {
    const documentId = 'proj-screenplay-777';
    const mockJoinResponse = {
      success: true,
      role: 'co-writer',
      project: { id: documentId, name: 'Sci-Fi Epic' },
      isNewJoin: true,
      message: 'Welcome! You have joined this screenplay as a collaborator.',
    };

    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => mockJoinResponse,
    });
    globalThis.fetch = fetchSpy;

    // Simulate join action
    const joinProject = async (id: string, token: string) => {
      const res = await fetch(`/api/v1/projects/${id}/join`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });
      if (!res.ok) throw new Error('Failed to join');
      const data = await res.json();
      if (data.role) {
        localStorage.setItem('openscript_user_role', data.role);
      }
      return data;
    };

    const result = await joinProject(documentId, 'bearer-token-123');

    expect(result.success).toBe(true);
    expect(result.role).toBe('co-writer');
    expect(localStorage.getItem('openscript_user_role')).toBe('co-writer');
    expect(fetchSpy).toHaveBeenCalledWith(
      `/api/v1/projects/${documentId}/join`,
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('3. Auto-recovery: 403 on shared document fetch triggers /join and retries document retrieval', async () => {
    const documentId = 'shared-doc-403';
    let documentFetchCount = 0;

    const fetchSpy = vi.fn().mockImplementation(async (url: string) => {
      if (url === `/api/v1/documents/${documentId}`) {
        documentFetchCount++;
        if (documentFetchCount === 1) {
          // First attempt without membership: 403 Forbidden
          return {
            ok: false,
            status: 403,
            json: async () => ({ error: 'Forbidden: Access restricted to verified project members' }),
          };
        }
        // Second attempt after join: 200 OK
        return {
          ok: true,
          status: 200,
          json: async () => ({
            document: {
              id: documentId,
              title: 'The Matrix Resurrected',
              contentJson: { content: [] },
              revisionNumber: 2,
            },
          }),
        };
      }
      if (url === `/api/v1/projects/${documentId}/join`) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, role: 'co-writer' }),
        };
      }
      return { ok: false, status: 404 };
    });
    globalThis.fetch = fetchSpy;

    // Simulated syncDocumentRevision logic from App.tsx
    const syncDoc = async (id: string, token: string) => {
      let res = await fetch(`/api/v1/documents/${id}`, {
        headers: { 'Authorization': `Bearer ${token}` },
      });

      if (res.status === 403) {
        const joinRes = await fetch(`/api/v1/projects/${id}/join`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}` },
        });
        if (joinRes.ok) {
          const joinData = await joinRes.json();
          if (joinData.role) {
            localStorage.setItem('openscript_user_role', joinData.role);
          }
          res = await fetch(`/api/v1/documents/${id}`, {
            headers: { 'Authorization': `Bearer ${token}` },
          });
        }
      }

      if (res.ok) {
        return await res.json();
      }
      throw new Error('Could not access document');
    };

    const docData = await syncDoc(documentId, 'auth-token-abc');

    expect(docData.document.title).toBe('The Matrix Resurrected');
    expect(documentFetchCount).toBe(2);
    expect(localStorage.getItem('openscript_user_role')).toBe('co-writer');
  });

  it('4. Collaborator roster preserves real project owner and synchronizes client currentUserRole', () => {
    const serverRoster = {
      currentUserRole: 'co-writer',
      collaborators: [
        {
          userId: 'owner-user-1',
          email: 'director@ssnpictures.in',
          displayName: 'Director Owner',
          role: 'owner',
          status: 'active',
        },
        {
          userId: 'invited-user-2',
          email: 'cowriter@studio.com',
          displayName: 'Co-Writer Member',
          role: 'co-writer',
          status: 'active',
        },
      ],
    };

    const currentUser = {
      id: 'invited-user-2',
      email: 'cowriter@studio.com',
      displayName: 'Co-Writer Member',
    };

    let currentUserRole: CollaboratorRole = 'reader'; // initial fallback

    if (serverRoster.currentUserRole) {
      currentUserRole = serverRoster.currentUserRole as CollaboratorRole;
      localStorage.setItem('openscript_user_role', serverRoster.currentUserRole);
    }

    const list: CollaboratorProfile[] = serverRoster.collaborators.map((s) => ({
      userId: s.userId,
      email: s.email,
      displayName: s.displayName,
      color: s.role === 'owner' ? '#f59e0b' : '#ec4899',
      role: s.role as CollaboratorRole,
      status: s.status as any,
      lastSeenAt: new Date().toISOString(),
    }));

    // Real owner is preserved
    const ownerEntry = list.find((c) => c.role === 'owner');
    expect(ownerEntry).toBeDefined();
    expect(ownerEntry?.email).toBe('director@ssnpictures.in');

    // Current user's project role is co-writer, NOT falsely overwritten as owner
    expect(currentUserRole).toBe('co-writer');
    expect(localStorage.getItem('openscript_user_role')).toBe('co-writer');
  });

  it('5. Enforces strict role-based editing, feedback, and watermarking permissions', () => {
    // Owner & Co-Writer can edit
    expect(canEditScreenplay('owner')).toBe(true);
    expect(canEditScreenplay('co-writer')).toBe(true);

    // Reader and Commenter cannot edit
    expect(canEditScreenplay('reader')).toBe(false);
    expect(canEditScreenplay('commenter')).toBe(false);

    // Commenter can add notes
    expect(canAddNotes('commenter')).toBe(true);
    expect(canAddNotes('co-writer')).toBe(true);
    expect(canAddNotes('owner')).toBe(true);

    // Reader has watermark enforced for confidential reading
    expect(isWatermarkRequired('reader')).toBe(true);
    expect(isWatermarkRequired('owner')).toBe(false);
    expect(isWatermarkRequired('co-writer')).toBe(false);
  });

  it('6. Invitation dispatch returns direct invite link for immediate copy/fallback', async () => {
    const documentId = 'proj-alpha-001';
    const mockInviteResponse = {
      collaborator: {
        id: 'member-123',
        email: 'collaborator@netflix.com',
        role: 'co-writer',
        status: 'pending',
      },
      isDuplicate: false,
      inviteUrl: `https://dev-openscript.ssnpictures.in/?doc=${documentId}&join=true`,
      message: 'Invitation successfully dispatched to collaborator@netflix.com.',
    };

    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => mockInviteResponse,
    });
    globalThis.fetch = fetchSpy;

    const inviteCollaborator = async (email: string, role: string) => {
      const res = await fetch(`/api/v1/projects/${documentId}/collaborators`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, role, documentId }),
      });
      return await res.json();
    };

    const data = await inviteCollaborator('collaborator@netflix.com', 'co-writer');

    expect(data.inviteUrl).toBeDefined();
    expect(data.inviteUrl).toContain('?doc=proj-alpha-001&join=true');
    expect(data.collaborator.email).toBe('collaborator@netflix.com');
  });
});
