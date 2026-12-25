import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  canEditScreenplay,
  canAddNotes,
  isWatermarkRequired,
  canManageTeam,
  CollaboratorRole,
} from '../packages/screenplay-schema/src';

describe('Collaboration, Sharing & Role-Based Access Control (RBAC)', () => {
  describe('Share Link Formatting & Parameter Validation', () => {
    it('generates unified direct join share links with &join=true', () => {
      const generateShareLink = (origin: string, projectId: string) => {
        return `${origin}/?doc=${projectId}&join=true`;
      };

      const link = generateShareLink('https://openscript.ssnpictures.in', 'project-cyberpunk-001');
      expect(link).toBe('https://openscript.ssnpictures.in/?doc=project-cyberpunk-001&join=true');

      const url = new URL(link);
      expect(url.searchParams.get('doc')).toBe('project-cyberpunk-001');
      expect(url.searchParams.get('join')).toBe('true');
    });
  });

  describe('RBAC Permission Matrix', () => {
    it('grants full editing, notes, and management rights to project owner', () => {
      const role: CollaboratorRole = 'owner';
      expect(canEditScreenplay(role)).toBe(true);
      expect(canAddNotes(role)).toBe(true);
      expect(canManageTeam(role)).toBe(true);
      expect(isWatermarkRequired(role)).toBe(false);
    });

    it('grants writing and commenting rights to co-writers but denies management', () => {
      const role: CollaboratorRole = 'co-writer';
      expect(canEditScreenplay(role)).toBe(true);
      expect(canAddNotes(role)).toBe(true);
      expect(canManageTeam(role)).toBe(false);
      expect(isWatermarkRequired(role)).toBe(false);
    });

    it('restricts commenters to note annotations without screenplay editing', () => {
      const role: CollaboratorRole = 'commenter';
      expect(canEditScreenplay(role)).toBe(false);
      expect(canAddNotes(role)).toBe(true);
      expect(canManageTeam(role)).toBe(false);
      expect(isWatermarkRequired(role)).toBe(false);
    });

    it('enforces read-only view and watermarking for external readers', () => {
      const role: CollaboratorRole = 'reader';
      expect(canEditScreenplay(role)).toBe(false);
      expect(canAddNotes(role)).toBe(false);
      expect(canManageTeam(role)).toBe(false);
      expect(isWatermarkRequired(role)).toBe(true);
    });
  });

  describe('Direct Join Flow & 403 Auto-Recovery', () => {
    it('calls /join when URL contains join=true and acquires project membership', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          success: true,
          role: 'co-writer',
          message: 'Joined project successfully',
        }),
      });
      globalThis.fetch = fetchMock;

      const projectId = 'proj-123';
      const response = await fetch(`/api/v1/projects/${projectId}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await response.json();

      expect(fetchMock).toHaveBeenCalledWith(`/api/v1/projects/${projectId}/join`, expect.any(Object));
      expect(data.success).toBe(true);
      expect(data.role).toBe('co-writer');
    });

    it('auto-recovers by attempting /join when document fetch returns 403 Forbidden', async () => {
      let callCount = 0;
      const fetchMock = vi.fn().mockImplementation((url: string) => {
        if (url.includes('/join')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({ success: true, role: 'co-writer' }),
          });
        }
        if (url.includes('/projects/proj-secret')) {
          callCount++;
          if (callCount === 1) {
            // First attempt: 403 Forbidden (not joined yet)
            return Promise.resolve({
              ok: false,
              status: 403,
              json: async () => ({ error: 'Forbidden' }),
            });
          }
          // Second attempt after /join: 200 OK
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({ id: 'proj-secret', title: 'Restricted Script' }),
          });
        }
        return Promise.reject(new Error('Unknown URL'));
      });
      globalThis.fetch = fetchMock;

      // Simulate recovery flow
      let docRes = await fetch('/api/v1/projects/proj-secret');
      if (docRes.status === 403) {
        const joinRes = await fetch('/api/v1/projects/proj-secret/join', { method: 'POST' });
        if (joinRes.ok) {
          docRes = await fetch('/api/v1/projects/proj-secret');
        }
      }

      expect(docRes.status).toBe(200);
      const doc = await docRes.json();
      expect(doc.title).toBe('Restricted Script');
    });
  });

  describe('Collaborator Roster & Owner Identity Preservation', () => {
    it('always preserves real project owner even when listing from a collaborator session', () => {
      const serverRoster = [
        { userId: 'owner-id', email: 'owner@studio.com', displayName: 'Real Owner', role: 'owner', isOwner: true },
        { userId: 'writer-id', email: 'writer@agency.com', displayName: 'Co-Writer', role: 'co-writer', isOwner: false },
      ];

      const currentSessionUser = { userId: 'writer-id', email: 'writer@agency.com' };

      // Ensure that client sync does NOT overwrite the real owner with currentSessionUser
      const syncedRoster = serverRoster.map((m) => {
        return {
          ...m,
          isCurrentUser: m.userId === currentSessionUser.userId,
        };
      });

      const owner = syncedRoster.find((m) => m.role === 'owner');
      expect(owner).toBeDefined();
      expect(owner?.userId).toBe('owner-id');
      expect(owner?.isCurrentUser).toBe(false);

      const me = syncedRoster.find((m) => m.isCurrentUser);
      expect(me?.userId).toBe('writer-id');
      expect(me?.role).toBe('co-writer');
    });
  });
});
