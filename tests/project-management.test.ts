import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const memoryStore: Record<string, string> = {};
(globalThis as any).localStorage = {
  get length() {
    return Object.keys(memoryStore).length;
  },
  key: (i: number) => Object.keys(memoryStore)[i] ?? null,
  getItem: (key: string) => memoryStore[key] || null,
  setItem: (key: string, value: string) => {
    memoryStore[key] = value;
  },
  removeItem: (key: string) => {
    delete memoryStore[key];
  },
  clear: () => {
    for (const k of Object.keys(memoryStore)) delete memoryStore[k];
  },
};

import {
  createProject,
  listProjects,
  getProject,
  saveProject,
  duplicateProject,
  deleteProject,
  clearSessionWorkspaceCache,
} from '../apps/web/src/utils/projectStore';

describe('Project Management, Templates & Cache Isolation', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('openscript_studio_projects', JSON.stringify([]));
  });

  describe('Industry Template Generation', () => {
    it('creates Feature Film spec screenplay template with distinct boilerplate', () => {
      const project = createProject('Feature Sci-Fi', 'Director Nolan', 'feature');

      expect(project.title).toBe('Feature Sci-Fi');
      expect(project.author).toBe('Director Nolan');
      expect(project.draftLabel).toContain('Feature Spec');
      expect(project.scriptHtml).toContain('EXT. LOS ANGELES SKYLINE - DAWN');
      expect(project.fountainText).toContain('EXT. LOS ANGELES SKYLINE - DAWN');
    });

    it('creates TV Drama 1-hour pilot template', () => {
      const project = createProject('Cyber Precinct', 'Showrunner Jane', 'tv_drama');

      expect(project.draftLabel).toContain('Pilot Episode');
      expect(project.scriptHtml).toContain('EXT. ROOFTOP HELIPAD - NIGHT');
      expect(project.scriptHtml).toContain('DETECTIVE REYES');
    });

    it('creates 30-Minute Sitcom comedy pilot template', () => {
      const project = createProject('Coffee Buddies', 'Comedy Writer', 'sitcom');

      expect(project.draftLabel).toContain('Production Draft');
      expect(project.scriptHtml).toContain('INT. COZY APARTMENT KITCHEN - MORNING');
      expect(project.scriptHtml).toContain('SAM');
    });

    it('creates Festival Short Film template', () => {
      const project = createProject('The Lighthouse', 'Indie Creator', 'short');

      expect(project.draftLabel).toContain('Festival Submission');
      expect(project.scriptHtml).toContain('EXT. LONELY HIGHWAY - TWILIGHT');
    });

    it('creates Blank Canvas screenplay', () => {
      const project = createProject('Blank Canvas', 'Novice Writer', 'blank');

      expect(project.scriptHtml).toContain('INT. COFFEE SHOP - DAY');
      expect(project.fountainText).toContain('Every great screenplay begins with a single line.');
    });
  });

  describe('Project CRUD & Storage Isolation', () => {
    it('persists and lists projects uniquely without cross-talk', () => {
      const p1 = createProject('Project One', 'Writer 1', 'blank');
      const p2 = createProject('Project Two', 'Writer 2', 'feature');

      const all = listProjects();
      expect(all.length).toBe(2);
      expect(all.some((p) => p.id === p1.id)).toBe(true);
      expect(all.some((p) => p.id === p2.id)).toBe(true);
    });

    it('saves project modifications and supports duplication', () => {
      const p = createProject('Original Title', 'Writer A', 'blank');
      p.title = 'Renamed Masterpiece';
      p.fountainText = 'INT. NEW LOCATION - NIGHT\n\nSomething happens.';
      saveProject(p);

      const fetched = getProject(p.id);
      expect(fetched?.title).toBe('Renamed Masterpiece');
      expect(fetched?.fountainText).toContain('INT. NEW LOCATION - NIGHT');

      const duplicate = duplicateProject(p.id);
      expect(duplicate.title).toBe('Renamed Masterpiece (Copy)');
      expect(duplicate.id).not.toBe(p.id);
    });

    it('permanently deletes project and wipes associated document-scoped cache', () => {
      const p = createProject('To Be Deleted', 'Temporary Writer', 'blank');

      // Set mock document-scoped cache
      localStorage.setItem(`openscript_draft_html_${p.id}`, 'cached content');
      localStorage.setItem(`openscript_draft_fountain_${p.id}`, 'cached fountain');

      const remainingProjects = deleteProject(p.id);
      expect(Array.isArray(remainingProjects)).toBe(true);
      expect(remainingProjects.some((x) => x.id === p.id)).toBe(false);

      expect(getProject(p.id)).toBeNull();
      expect(listProjects().some((x) => x.id === p.id)).toBe(false);

      // Verify document cache cleaned up
      expect(localStorage.getItem(`openscript_draft_html_${p.id}`)).toBeNull();
      expect(localStorage.getItem(`openscript_draft_fountain_${p.id}`)).toBeNull();
    });

    it('clearSessionWorkspaceCache wipes cross-account projects and document-scoped storage', () => {
      const p = createProject('Private User Script', 'Account A', 'blank');
      localStorage.setItem('openscript_doc_id', p.id);
      localStorage.setItem(`openscript_rev_${p.id}`, '4');

      clearSessionWorkspaceCache();

      expect(localStorage.getItem('openscript_studio_projects')).toBeNull();
      expect(localStorage.getItem('openscript_active_project_id')).toBeNull();
      expect(localStorage.getItem('openscript_doc_id')).toBeNull();
      expect(localStorage.getItem(`openscript_draft_fountain_${p.id}`)).toBeNull();
      expect(localStorage.getItem(`openscript_rev_${p.id}`)).toBeNull();
    });

    it('contains zero hardcoded personal identity or legacy script names in runtime code', () => {
      const appSrc = fs.readFileSync(path.resolve(__dirname, '../apps/web/src/App.tsx'), 'utf-8');
      const storeSrc = fs.readFileSync(path.resolve(__dirname, '../apps/web/src/utils/projectStore.ts'), 'utf-8');

      for (const token of ['Gourav Siddoju', 'gourav.siddu@gmail.com', 'Gourav (SSN)', 'THE LAST DOWNLOAD']) {
        expect(appSrc).not.toContain(token);
        expect(storeSrc).not.toContain(token);
      }
    });
  });
});
