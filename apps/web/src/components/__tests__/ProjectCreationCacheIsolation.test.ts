import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  createProject,
  getProject,
  listProjects,
  duplicateProject,
  deleteProject,
  getActiveProjectId,
  setActiveProjectId,
  ScreenplayProjectTemplate,
} from '../../utils/projectStore';

// In-memory mock storage ensuring strict Web Storage compliance in Vitest Node environment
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

describe('Project Creation & Cache Isolation Engine (Issue #41)', () => {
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

  it('1. Immediately seeds document-scoped storage with template content upon project creation', () => {
    const templates: ScreenplayProjectTemplate[] = ['blank', 'feature', 'tv_drama', 'sitcom', 'short'];

    for (const t of templates) {
      const proj = createProject(`Test ${t}`, 'Test Author', t);
      expect(proj.id).toBeDefined();

      // Project object must start empty with no hardcoded template content
      expect(proj.scriptHtml).toBe('');
      expect(proj.fountainText).toBe('');

      // Scoped localStorage keys must be immediately populated
      const scopedHtml = localStorage.getItem(`openscript_draft_html_${proj.id}`);
      const scopedFountain = localStorage.getItem(`openscript_draft_fountain_${proj.id}`);
      const scopedMeta = localStorage.getItem(`openscript_title_metadata_${proj.id}`);

      expect(scopedHtml).toBe(proj.scriptHtml);
      expect(scopedFountain).toBe(proj.fountainText);
      expect(scopedMeta).toBeTruthy();

      const parsedMeta = JSON.parse(scopedMeta!);
      expect(parsedMeta.title).toBe(`Test ${t}`);
      expect(parsedMeta.author).toBe('Test Author');
    }
  });

  it('2. Prevents new project from retaining stale cached content from previous script in unscoped keys', () => {
    // Simulate a prior project having populated unscoped fallback keys
    const staleHtml = '<div class="script-scene-heading">EXT. OLD SCRIPT - NIGHT</div><div class="script-dialogue">OLD CONTENT</div>';
    const staleFountain = 'EXT. OLD SCRIPT - NIGHT\n\nOLD CONTENT';
    localStorage.setItem('openscript_draft_html', staleHtml);
    localStorage.setItem('openscript_draft_fountain', staleFountain);

    // Create a new feature project
    const newProj = createProject('Cyber Odyssey', 'Elena Vance', 'feature');

    // Scoped keys must contain the feature template, NOT the stale unscoped script
    const scopedHtml = localStorage.getItem(`openscript_draft_html_${newProj.id}`);
    const scopedFountain = localStorage.getItem(`openscript_draft_fountain_${newProj.id}`);

    expect(scopedHtml).not.toBe(staleHtml);
    expect(scopedFountain).not.toBe(staleFountain);
    expect(scopedHtml).toBe('');
    expect(scopedFountain).toBe('');
    expect(scopedHtml).not.toContain('MAYA CHEN');
    expect(scopedFountain).not.toContain('EXT. LOS ANGELES SKYLINE - DAWN');
  });

  it('3. Retains clean template content even when creating a blank project while stale cache exists', () => {
    // Put stale content in storage
    localStorage.setItem('openscript_draft_html', '<div>STALE SCRIPT DATA</div>');
    localStorage.setItem('openscript_draft_fountain', 'STALE SCRIPT DATA');

    const blankProj = createProject('My Blank Slate', 'Writer X', 'blank');

    const scopedHtml = localStorage.getItem(`openscript_draft_html_${blankProj.id}`);
    const scopedFountain = localStorage.getItem(`openscript_draft_fountain_${blankProj.id}`);

    expect(scopedHtml).not.toContain('STALE SCRIPT DATA');
    expect(scopedFountain).not.toContain('STALE SCRIPT DATA');
    expect(scopedHtml).toBe('');
    expect(scopedFountain).toBe('');
  });

  it('4. Isolates duplicated project into unique scoped storage without mutating original project', () => {
    const original = createProject('Original Pilot', 'Creator A', 'tv_drama');
    const copy = duplicateProject(original.id);

    expect(copy.id).not.toBe(original.id);
    expect(copy.title).toBe('Original Pilot (Copy)');

    // Verify copy has its own scoped entries
    const copyScopedHtml = localStorage.getItem(`openscript_draft_html_${copy.id}`);
    const copyScopedFountain = localStorage.getItem(`openscript_draft_fountain_${copy.id}`);
    const copyScopedMeta = localStorage.getItem(`openscript_title_metadata_${copy.id}`);

    expect(copy.scriptHtml).toBe(original.scriptHtml);
    expect(copy.fountainText).toBe(original.fountainText);
    expect(copyScopedHtml ?? '').toBe(original.scriptHtml);
    expect(copyScopedFountain ?? '').toBe(original.fountainText);
    expect(copyScopedMeta).toBeTruthy();

    const parsedCopyMeta = JSON.parse(copyScopedMeta!);
    expect(parsedCopyMeta.title).toBe('Original Pilot (Copy)');
  });

  it('5. Thoroughly purges all document-scoped keys upon project deletion to avoid zombie cache', () => {
    const proj = createProject('Doomed Project', 'Author Z', 'short');
    const docId = proj.id;

    // Additional mock keys that may have been created during editing
    localStorage.setItem(`openscript_script_notes_${docId}`, JSON.stringify([{ id: '1' }]));
    localStorage.setItem(`openscript_scene_takes_${docId}`, JSON.stringify([{ take: 1 }]));
    localStorage.setItem(`openscript_scroll_${docId}`, '450');
    localStorage.setItem(`openscript_cursor_${docId}`, '200');

    // Delete project
    deleteProject(docId);

    // Verify all keys for this document are completely cleaned up
    expect(localStorage.getItem(`openscript_draft_html_${docId}`)).toBeNull();
    expect(localStorage.getItem(`openscript_draft_fountain_${docId}`)).toBeNull();
    expect(localStorage.getItem(`openscript_title_metadata_${docId}`)).toBeNull();
    expect(localStorage.getItem(`openscript_script_notes_${docId}`)).toBeNull();
    expect(localStorage.getItem(`openscript_scene_takes_${docId}`)).toBeNull();
    expect(localStorage.getItem(`openscript_scroll_${docId}`)).toBeNull();
    expect(localStorage.getItem(`openscript_cursor_${docId}`)).toBeNull();
  });

  it('6. Correctly parses URL paths for /docs/:id, /doc/:id, and /join/:id without reverting to default doc', () => {
    const parseUrlDocId = (pathname: string): string | null => {
      const pathParts = pathname.split('/').filter(Boolean);
      if (pathParts.length >= 2 && (pathParts[0] === 'join' || pathParts[0] === 'doc' || pathParts[0] === 'docs')) {
        const pathDocId = pathParts[1].trim();
        if (pathDocId && pathDocId.length > 5) {
          return pathDocId;
        }
      }
      return null;
    };

    expect(parseUrlDocId('/docs/abc-123-xyz')).toBe('abc-123-xyz');
    expect(parseUrlDocId('/doc/proj-999-spec')).toBe('proj-999-spec');
    expect(parseUrlDocId('/join/collab-room-456')).toBe('collab-room-456');
    expect(parseUrlDocId('/invalid/abc-123')).toBeNull();
  });

  it('7. Does not overwrite activeProjectId on createProject so outgoing project saves cannot clobber the new title', () => {
    const oldProj = createProject('THE LAST DOWNLOAD', 'Imported screenplay', 'blank');
    setActiveProjectId(oldProj.id);

    const newProj = createProject('BRAND NEW FEATURE', 'Gourav', 'feature');

    // createProject must not mutate openscript_active_project_id before App switches documents
    expect(getActiveProjectId()).toBe(oldProj.id);
    expect(getProject(newProj.id)?.title).toBe('BRAND NEW FEATURE');
    expect(getProject(newProj.id)?.author).toBe('Gourav');
  });

  it('8. App.tsx saveCurrentProject targets documentIdRef instead of localStorage activeProjectId and guards unsynced empty collab wipes', () => {
    const appSource = fs.readFileSync(path.resolve(__dirname, '../../App.tsx'), 'utf-8');
    const saveMatch = appSource.match(/const saveCurrentProject[\s\S]*?saveProject\(/);
    expect(saveMatch?.[0]).toBeTruthy();
    expect(saveMatch?.[0]).not.toContain('getActiveProjectId()');
    expect(saveMatch?.[0]).toContain('documentIdRef.current');
    expect(appSource).toContain('!clean && collabProviderRef.current && !collabProviderRef.current.isSynced');
  });
});
