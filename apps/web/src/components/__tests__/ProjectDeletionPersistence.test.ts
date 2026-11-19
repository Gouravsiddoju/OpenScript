import { describe, it, expect, beforeEach } from 'vitest';
import {
  listProjects,
  deleteProject,
  saveProject,
  createProject,
  getActiveProjectId,
  setActiveProjectId,
  isProjectDeleted,
  getDeletedProjectIds,
} from '../../utils/projectStore';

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

describe('Project Deletion Persistence & Tombstoning (Issue #50)', () => {
  beforeEach(() => {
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

  it('deleting a project removes it from listProjects and marks tombstone', () => {
    const proj1 = createProject('My Sci-Fi Screenplay', 'Writer 1');
    const proj2 = createProject('Historical Drama', 'Writer 2');

    expect(listProjects().length).toBeGreaterThanOrEqual(2);
    expect(isProjectDeleted(proj1.id)).toBe(false);

    deleteProject(proj1.id);

    expect(isProjectDeleted(proj1.id)).toBe(true);
    expect(getDeletedProjectIds()).toContain(proj1.id);

    const remaining = listProjects();
    expect(remaining.some((p) => p.id === proj1.id)).toBe(false);
    expect(remaining.some((p) => p.id === proj2.id)).toBe(true);
  });

  it('refreshing/calling listProjects does NOT resurrect THE LAST DOWNLOAD after explicit deletion', () => {
    // Seed initial project list with THE LAST DOWNLOAD
    const tldId = '6fcf7386-76c4-44a8-a24c-c11a1f21f353';
    localStorage.setItem(
      'openscript_studio_projects',
      JSON.stringify([
        {
          id: tldId,
          title: 'THE LAST DOWNLOAD',
          author: 'Gourav Siddarth Siddoju',
          credit: 'written by',
          draftLabel: 'First Draft',
          draftColor: 'white',
          scriptHtml: '',
          fountainText: '',
          sceneCount: 10,
          wordCount: 4252,
          createdAt: '2026-11-02T17:47:44.504Z',
          updatedAt: '2026-11-02T17:47:44.504Z',
        },
      ])
    );

    expect(listProjects().some((p) => p.id === tldId)).toBe(true);

    // Delete THE LAST DOWNLOAD
    deleteProject(tldId);

    expect(isProjectDeleted(tldId)).toBe(true);
    expect(listProjects().some((p) => p.id === tldId)).toBe(false);

    // Simulating page refresh / subsequent list calls
    const afterReload = listProjects();
    expect(afterReload.some((p) => p.id === tldId)).toBe(false);
    expect(afterReload.some((p) => p.title === 'THE LAST DOWNLOAD')).toBe(false);
  });

  it('saveProject ignores attempts to resurrect a tombstoned deleted project', () => {
    const proj = createProject('To Be Deleted', 'Author');
    deleteProject(proj.id);

    expect(isProjectDeleted(proj.id)).toBe(true);

    // Attempting to re-save the deleted project (e.g. from background sync or stale fetch)
    saveProject({
      ...proj,
      title: 'Resurrect Attempt',
    });

    const current = listProjects();
    expect(current.some((p) => p.id === proj.id)).toBe(false);
  });

  it('resets activeProjectId and doc id cleanly when deleted', () => {
    const proj1 = createProject('Project One', 'Author 1');
    const proj2 = createProject('Project Two', 'Author 2');

    setActiveProjectId(proj1.id);
    localStorage.setItem('openscript_doc_id', proj1.id);

    expect(getActiveProjectId()).toBe(proj1.id);

    deleteProject(proj1.id);

    // Should switch to the next available project
    expect(getActiveProjectId()).toBe(proj2.id);
    expect(localStorage.getItem('openscript_doc_id')).toBe(proj2.id);
  });

  it('cleans up all document-scoped keys for deleted project', () => {
    const proj = createProject('Project With Scope', 'Author');
    const id = proj.id;

    localStorage.setItem('openscript_draft_html_' + id, '<p>Draft</p>');
    localStorage.setItem('openscript_draft_fountain_' + id, 'INT. SCENE - DAY');
    localStorage.setItem('openscript_script_notes_' + id, JSON.stringify(['Note']));

    deleteProject(id);

    expect(localStorage.getItem('openscript_draft_html_' + id)).toBeNull();
    expect(localStorage.getItem('openscript_draft_fountain_' + id)).toBeNull();
    expect(localStorage.getItem('openscript_script_notes_' + id)).toBeNull();
  });
});
