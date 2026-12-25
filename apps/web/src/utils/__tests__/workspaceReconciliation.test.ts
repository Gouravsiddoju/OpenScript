import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  canAutosaveDocument,
  getExplicitDocumentTarget,
  isDashboardLocation,
  resolveInitialView,
  buildDashboardUrl,
  buildEditorUrl,
  CURRENT_VIEW_STORAGE_KEY,
} from '../viewNavigation';
import {
  listProjects,
  reconcileAuthenticatedProjects,
  removeProjectFromLocalCache,
  isProjectDeleted,
  clearSessionWorkspaceCache,
  isPlaceholderTitle,
  resolveCanonicalTitle,
  normalizeAuthorName,
  ScreenplayProject,
} from '../projectStore';
import { createDefaultStartingProject } from '../projectStore';

class MockStorage implements Storage {
  private store = new Map<string, string>();
  get length(): number { return this.store.size; }
  key(index: number): string | null { return Array.from(this.store.keys())[index] ?? null; }
  getItem(key: string): string | null { return this.store.has(key) ? this.store.get(key)! : null; }
  setItem(key: string, value: string): void { this.store.set(key, String(value)); }
  removeItem(key: string): void { this.store.delete(key); }
  clear(): void { this.store.clear(); }
  // Support Object.keys() for testing
  keys(): IterableIterator<string> { return this.store.keys(); }
  [Symbol.iterator](): IterableIterator<[string, string]> { return this.store.entries(); }
}

describe('Issue #202: Post-login workspace reconciliation prevents blank duplicate screenplay creation', () => {
  beforeEach(() => {
    vi.resetModules();
    Object.defineProperty(globalThis, 'localStorage', {
      value: new MockStorage(),
      writable: true,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'sessionStorage', {
      value: new MockStorage(),
      writable: true,
      configurable: true,
    });
  });

  describe('canAutosaveDocument gates autosave until workspace reconciled and document hydrated', () => {
    it('allows autosave when not authenticated (local-only mode)', () => {
      expect(canAutosaveDocument({ isAuthenticated: false, workspaceReconciled: false, documentHydrated: false })).toBe(true);
    });

    it('allows autosave when authenticated and workspace reconciled and document hydrated', () => {
      expect(canAutosaveDocument({ isAuthenticated: true, workspaceReconciled: true, documentHydrated: true })).toBe(true);
    });

    it('blocks autosave when authenticated but workspace not yet reconciled', () => {
      expect(canAutosaveDocument({ isAuthenticated: true, workspaceReconciled: false, documentHydrated: true })).toBe(false);
    });

    it('blocks autosave when authenticated but document not yet hydrated', () => {
      expect(canAutosaveDocument({ isAuthenticated: true, workspaceReconciled: true, documentHydrated: false })).toBe(false);
    });

    it('blocks autosave when both workspace and document not ready', () => {
      expect(canAutosaveDocument({ isAuthenticated: true, workspaceReconciled: false, documentHydrated: false })).toBe(false);
    });
  });

  describe('getExplicitDocumentTarget extracts explicit document targets from URL', () => {
    it('extracts document ID from ?doc= query parameter', () => {
      expect(getExplicitDocumentTarget('/', '?doc=project-abc-123')).toBe('project-abc-123');
    });

    it('extracts document ID from ?documentId= query parameter', () => {
      expect(getExplicitDocumentTarget('/', '?documentId=project-xyz-789')).toBe('project-xyz-789');
    });

    it('extracts document ID from ?id= query parameter', () => {
      expect(getExplicitDocumentTarget('/', '?id=project-id-456')).toBe('project-id-456');
    });

    it('extracts document ID from ?docId= query parameter', () => {
      expect(getExplicitDocumentTarget('/', '?docId=project-docid-999')).toBe('project-docid-999');
    });

    it('extracts document ID from /join/<id> path', () => {
      expect(getExplicitDocumentTarget('/join/project-join-123', '')).toBe('project-join-123');
    });

    it('extracts document ID from /doc/<id> path', () => {
      expect(getExplicitDocumentTarget('/doc/project-doc-456', '')).toBe('project-doc-456');
    });

    it('extracts document ID from /docs/<id> path', () => {
      expect(getExplicitDocumentTarget('/docs/project-docs-789', '')).toBe('project-docs-789');
    });

    it('returns null for dashboard location without explicit document target', () => {
      expect(getExplicitDocumentTarget('/projects', '')).toBeNull();
      expect(getExplicitDocumentTarget('/', '?view=dashboard')).toBeNull();
    });

    it('returns null when no document target present', () => {
      expect(getExplicitDocumentTarget('/', '')).toBeNull();
      expect(getExplicitDocumentTarget('/projects', '')).toBeNull();
    });
  });

  describe('reconcileAuthenticatedProjects merges server projects with local cache', () => {
    it('returns server projects when no local cache exists for different user', () => {
      const serverProjects = [
        { id: 'proj-1', name: 'Server Project 1', description: 'Desc 1', createdAt: '2024-01-01', updatedAt: '2024-01-02' },
        { id: 'proj-2', name: 'Server Project 2', description: 'Desc 2', createdAt: '2024-01-03', updatedAt: '2024-01-04' },
      ];
      const userId = 'user-new';
      localStorage.setItem('openscript_workspace_user_id', 'user-old');

      const reconciled = reconcileAuthenticatedProjects(userId, serverProjects);

      expect(reconciled).toHaveLength(2);
      expect(reconciled[0].id).toBe('proj-1');
      expect(reconciled[0].title).toBe('Server Project 1');
      expect(reconciled[1].id).toBe('proj-2');
      expect(reconciled[1].title).toBe('Server Project 2');
      expect(localStorage.getItem('openscript_workspace_user_id')).toBe('user-new');
    });

    it('preserves local-only projects when same user logs in', () => {
      const serverProjects = [
        { id: 'proj-1', name: 'Server Project 1', description: 'Desc 1', createdAt: '2024-01-01', updatedAt: '2024-01-02' },
      ];
      const userId = 'user-same';
      const localProject: ScreenplayProject = {
        ...createDefaultStartingProject(),
        id: 'local-only-proj',
        title: 'Local Only Project',
        author: 'Local Author',
        createdAt: '2024-01-05',
        updatedAt: '2024-01-05',
      };
      localStorage.setItem('openscript_studio_projects', JSON.stringify([localProject]));
      localStorage.setItem('openscript_workspace_user_id', userId);

      const reconciled = reconcileAuthenticatedProjects(userId, serverProjects);

      expect(reconciled).toHaveLength(2);
      const serverProj = reconciled.find(p => p.id === 'proj-1');
      const localProj = reconciled.find(p => p.id === 'local-only-proj');
      expect(serverProj).toBeDefined();
      expect(localProj).toBeDefined();
      expect(localProj?.title).toBe('Local Only Project');
    });

    it('archives local projects when different user logs in', () => {
      const serverProjects = [
        { id: 'proj-1', name: 'Server Project 1', description: 'Desc 1', createdAt: '2024-01-01', updatedAt: '2024-01-02' },
      ];
      const userId = 'user-new';
      const localProject: ScreenplayProject = {
        ...createDefaultStartingProject(),
        id: 'local-only-proj',
        title: 'Local Only Project',
        author: 'Local Author',
        createdAt: '2024-01-05',
        updatedAt: '2024-01-05',
      };
      localStorage.setItem('openscript_studio_projects', JSON.stringify([localProject]));
      localStorage.setItem('openscript_workspace_user_id', 'user-old');

      const reconciled = reconcileAuthenticatedProjects(userId, serverProjects);

      expect(reconciled).toHaveLength(1);
      expect(reconciled[0].id).toBe('proj-1');
      // Local project should be archived
      let archiveFound = false;
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('openscript_unclaimed_projects_')) {
          archiveFound = true;
          break;
        }
      }
      expect(archiveFound).toBe(true);
    });

    it('clears active workspace selection after reconciliation', () => {
      const serverProjects = [{ id: 'proj-1', name: 'Server Project 1', description: 'Desc 1' }];
      localStorage.setItem('openscript_active_project_id', 'some-old-id');
      localStorage.setItem('openscript_doc_id', 'some-old-doc-id');

      reconcileAuthenticatedProjects('user-new', serverProjects);

      expect(localStorage.getItem('openscript_active_project_id')).toBeNull();
      expect(localStorage.getItem('openscript_doc_id')).toBeNull();
    });
  });

  describe('resolveInitialView routes to dashboard by default after login', () => {
    it('returns dashboard when no explicit document target and no stored view', () => {
      expect(resolveInitialView({ pathname: '/', search: '', storedView: null })).toBe('dashboard');
    });

    it('returns dashboard when stored view is dashboard', () => {
      expect(resolveInitialView({ pathname: '/', search: '', storedView: 'dashboard' })).toBe('dashboard');
    });

    it('returns editor for explicit document query parameter', () => {
      expect(resolveInitialView({ pathname: '/', search: '?doc=abc-123', storedView: 'dashboard' })).toBe('editor');
    });

    it('returns editor for /join/ invite path', () => {
      expect(resolveInitialView({ pathname: '/join/abc-123', search: '', storedView: 'dashboard' })).toBe('editor');
    });

    it('returns editor for password reset token', () => {
      expect(resolveInitialView({ pathname: '/', search: '?resetToken=xyz', storedView: 'dashboard' })).toBe('editor');
    });
  });

  describe('clearSessionWorkspaceCache removes unauthenticated session state', () => {
    it('clears project list, active project, and document ID', () => {
      localStorage.setItem('openscript_studio_projects', JSON.stringify([createDefaultStartingProject()]));
      localStorage.setItem('openscript_active_project_id', 'proj-1');
      localStorage.setItem('openscript_doc_id', 'doc-1');

      clearSessionWorkspaceCache();

      expect(localStorage.getItem('openscript_studio_projects')).toBeNull();
      expect(localStorage.getItem('openscript_active_project_id')).toBeNull();
      expect(localStorage.getItem('openscript_doc_id')).toBeNull();
    });

    it('clears document-scoped keys (draft, metadata, revision, etc.)', () => {
      localStorage.setItem('openscript_draft_html_proj-1', '<html>');
      localStorage.setItem('openscript_draft_fountain_proj-1', 'fountain');
      localStorage.setItem('openscript_rev_proj-1', '5');
      localStorage.setItem('openscript_title_metadata_proj-1', '{}');
      localStorage.setItem('openscript_writers_room_proj-1', '{}');
      localStorage.setItem('openscript_scene_folders_proj-1', '[]');
      localStorage.setItem('openscript_scene_folder_map_proj-1', '{}');
      localStorage.setItem('openscript_beat_summaries_proj-1', '{}');
      localStorage.setItem('openscript_beat_graph_pos_proj-1', '{}');
      localStorage.setItem('openscript_beat_graph_edges_proj-1', '[]');
      localStorage.setItem('openscript_scene_takes_proj-1', '[]');
      localStorage.setItem('openscript_script_notes_proj-1', '[]');
      localStorage.setItem('openscript_collaborators_proj-1', '[]');
      localStorage.setItem('openscript_loaded_doc_proj-1', 'true');

      clearSessionWorkspaceCache();

      expect(localStorage.getItem('openscript_draft_html_proj-1')).toBeNull();
      expect(localStorage.getItem('openscript_draft_fountain_proj-1')).toBeNull();
      expect(localStorage.getItem('openscript_rev_proj-1')).toBeNull();
      expect(localStorage.getItem('openscript_title_metadata_proj-1')).toBeNull();
      expect(localStorage.getItem('openscript_writers_room_proj-1')).toBeNull();
      expect(localStorage.getItem('openscript_scene_folders_proj-1')).toBeNull();
      expect(localStorage.getItem('openscript_scene_folder_map_proj-1')).toBeNull();
      expect(localStorage.getItem('openscript_beat_summaries_proj-1')).toBeNull();
      expect(localStorage.getItem('openscript_beat_graph_pos_proj-1')).toBeNull();
      expect(localStorage.getItem('openscript_beat_graph_edges_proj-1')).toBeNull();
      expect(localStorage.getItem('openscript_scene_takes_proj-1')).toBeNull();
      expect(localStorage.getItem('openscript_script_notes_proj-1')).toBeNull();
      expect(localStorage.getItem('openscript_collaborators_proj-1')).toBeNull();
      expect(localStorage.getItem('openscript_loaded_doc_proj-1')).toBeNull();
    });

    it('never seeds hardcoded classic starter scripts when cache is empty (authenticated or unauthenticated)', () => {
      localStorage.removeItem('openscript_auth_token');
      localStorage.removeItem('openscript_studio_projects');
      expect(listProjects()).toEqual([]);
      expect(localStorage.getItem('openscript_studio_projects')).toBeNull();

      localStorage.setItem('openscript_auth_token', 'test-jwt-token');
      expect(listProjects()).toEqual([]);
      expect(localStorage.getItem('openscript_studio_projects')).toBeNull();
    });

    it('purges previously server-synced projects that were deleted from the server', () => {
      const userId = 'user-123';
      const deletedServerProj: ScreenplayProject = {
        ...createDefaultStartingProject(),
        id: 'deleted-server-proj',
        title: 'Deleted On Server',
        syncedToServer: true,
      };
      const offlineLocalProj: ScreenplayProject = {
        ...createDefaultStartingProject(),
        id: 'offline-local-proj',
        title: 'Offline Draft',
      };
      localStorage.setItem('openscript_workspace_user_id', userId);
      localStorage.setItem('openscript_studio_projects', JSON.stringify([deletedServerProj, offlineLocalProj]));

      const reconciled = reconcileAuthenticatedProjects(userId, []);
      expect(reconciled.map((p) => p.id)).toEqual(['offline-local-proj']);
    });

    it('removes DB-synced projects from localStorage on reconcile and removeProjectFromLocalCache does not tombstone', () => {
      const userId = 'user-123';
      const syncedProj: ScreenplayProject = {
        ...createDefaultStartingProject(),
        id: 'proj-db-1',
        title: 'DB Project',
      };
      localStorage.setItem('openscript_workspace_user_id', userId);
      localStorage.setItem('openscript_studio_projects', JSON.stringify([syncedProj]));
      localStorage.setItem('openscript_draft_fountain_proj-db-1', 'INT. LAB - DAY');

      const reconciled = reconcileAuthenticatedProjects(userId, [
        { id: 'proj-db-1', name: 'DB Project', description: 'Desc', createdAt: '2024-01-01', updatedAt: '2024-01-02' },
      ]);
      expect(reconciled).toHaveLength(1);
      // DB-synced project must NOT remain in localStorage cache
      expect(localStorage.getItem('openscript_studio_projects')).toBeNull();

      localStorage.setItem('openscript_studio_projects', JSON.stringify([syncedProj]));
      removeProjectFromLocalCache('proj-db-1');
      expect(localStorage.getItem('openscript_studio_projects')).toBeNull();
      expect(localStorage.getItem('openscript_draft_fountain_proj-db-1')).toBeNull();
      expect(isProjectDeleted('proj-db-1')).toBe(false);
    });

    it('preserves server sceneCount, pageCount, wordCount, draftLabel, and draftColor when not cached locally', () => {
      const reconciled = reconcileAuthenticatedProjects('user-123', [
        {
          id: 'proj-imported-1',
          name: 'THE LAST DOWNLOAD - ORIGINAL',
          description: 'Screenplay by Gourav Siddarth Siddoju',
          sceneCount: 20,
          wordCount: 2400,
          pageCount: 15,
          draftLabel: 'Pink Production Draft',
          draftColor: 'pink',
        },
      ]);
      expect(reconciled).toHaveLength(1);
      expect(reconciled[0].sceneCount).toBe(20);
      expect(reconciled[0].wordCount).toBe(2400);
      expect(reconciled[0].pageCount).toBe(15);
      expect(reconciled[0].draftLabel).toBe('Pink Production Draft');
      expect(reconciled[0].draftColor).toBe('pink');
    });

    it('ProjectDashboard handleDelete filters state instead of calling refreshProjects() so server-synced projects remain visible', () => {
      const dashboardSrc = readFileSync(
        resolve(__dirname, '../../components/ProjectDashboard.tsx'),
        'utf-8'
      );
      const handleDeleteMatch = dashboardSrc.match(/const handleDelete =[\s\S]*?^\s{2}\};/m);
      expect(handleDeleteMatch).not.toBeNull();
      const handleDeleteBody = handleDeleteMatch![0];
      expect(handleDeleteBody).toContain('deleteProject(id);');
      expect(handleDeleteBody).toContain('setProjects((prev) => prev.filter((p) => p.id !== id));');
      expect(handleDeleteBody).not.toContain('refreshProjects()');
    });

    it('normalizes double-prefixed authors and rejects import/sync description placeholders', () => {
      expect(normalizeAuthorName('Screenplay by Gourav Siddarth Siddoju')).toBe('Gourav Siddarth Siddoju');
      expect(normalizeAuthorName('Screenplay by Screenplay by Gourav Siddarth Siddoju (feature)')).toBe('Gourav Siddarth Siddoju');
      expect(normalizeAuthorName('Written by by Alice Writer (short)')).toBe('Alice Writer');
      expect(normalizeAuthorName('Imported screenplay (Fountain / Highland)')).toBe('');
      expect(normalizeAuthorName('Synchronized screenplay project')).toBe('');
      expect(normalizeAuthorName('Collaborative Screenplay')).toBe('');
      expect(normalizeAuthorName('Unknown Author')).toBe('');
      expect(normalizeAuthorName('Scrivener Import')).toBe('');
      expect(normalizeAuthorName('Screenplay Import')).toBe('');
      expect(normalizeAuthorName('Author Name')).toBe('');
    });

    it('resolves canonical titles without letting placeholders override real project names', () => {
      expect(isPlaceholderTitle('Untitled Screenplay')).toBe(true);
      expect(isPlaceholderTitle('untitled')).toBe(true);
      expect(isPlaceholderTitle('chai & chapters')).toBe(false);
      expect(resolveCanonicalTitle('Untitled Screenplay', 'chai & chapters')).toBe('chai & chapters');
      expect(resolveCanonicalTitle('CITY OF STARS', 'Untitled Screenplay')).toBe('CITY OF STARS');
      expect(resolveCanonicalTitle('', '')).toBe('Untitled Screenplay');
    });

    it('reconciles server projects with clean author, ownerDisplayName fallback, and canonical title', () => {
      const reconciled = reconcileAuthenticatedProjects('user-clean-1', [
        {
          id: 'proj-chai',
          name: 'chai & chapters',
          description: 'Screenplay by Gourav Siddarth Siddoju',
          author: 'Screenplay by Gourav Siddarth Siddoju',
          ownerDisplayName: 'Gourav Siddarth Siddoju',
        },
        {
          id: 'proj-city',
          name: 'CITY OF STARS',
          description: 'Imported screenplay (Fountain / Highland)',
          ownerDisplayName: 'Sreethan',
        },
      ]);

      expect(reconciled).toHaveLength(2);
      const chai = reconciled.find((p) => p.id === 'proj-chai')!;
      const city = reconciled.find((p) => p.id === 'proj-city')!;
      expect(chai.title).toBe('chai & chapters');
      expect(chai.author).toBe('Gourav Siddarth Siddoju');
      expect(city.title).toBe('CITY OF STARS');
      expect(city.author).toBe('Sreethan');
      expect(city.sceneCount).toBe(0);
    });
  });
});