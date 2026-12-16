import { describe, it, expect, beforeEach } from 'vitest';

const memoryStore: Record<string, string> = {};
(globalThis as any).localStorage = {
  getItem: (key: string) => memoryStore[key] || null,
  setItem: (key: string, value: string) => { memoryStore[key] = value; },
  removeItem: (key: string) => { delete memoryStore[key]; },
  clear: () => {
    for (const k of Object.keys(memoryStore)) delete memoryStore[k];
  },
};

import {
  createProject,
  createDefaultStartingProject,
  listProjects,
  getProject,
  deleteProject,
  LEGACY_UNTITLED_PLACEHOLDER_LINE,
} from '../projectStore';

describe('Screenplay Project Templates & Store', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('creates distinct content for each project template type without cross-contamination', () => {
    const blank = createProject('My Blank Project', 'Writer A', 'blank');
    expect(blank.title).toBe('My Blank Project');
    expect(blank.scriptHtml).toContain('INT. COFFEE SHOP - DAY');
    expect(blank.fountainText).toContain('Every great screenplay begins with a single line.');

    const feature = createProject('Cyber Heist', 'Writer B', 'feature');
    expect(feature.title).toBe('Cyber Heist');
    expect(feature.draftLabel).toContain('Feature Spec');
    expect(feature.scriptHtml).toContain('EXT. LOS ANGELES SKYLINE - DAWN');
    expect(feature.scriptHtml).not.toContain('INT. COFFEE SHOP - DAY');

    const tvDrama = createProject('Neon Precinct', 'Writer C', 'tv_drama');
    expect(tvDrama.draftLabel).toContain('Pilot Episode');
    expect(tvDrama.scriptHtml).toContain('EXT. ROOFTOP HELIPAD - NIGHT');
    expect(tvDrama.scriptHtml).toContain('DETECTIVE REYES');

    const sitcom = createProject('Roommates', 'Writer D', 'sitcom');
    expect(sitcom.draftLabel).toContain('Production Draft');
    expect(sitcom.scriptHtml).toContain('INT. COZY APARTMENT KITCHEN - MORNING');
    expect(sitcom.scriptHtml).toContain('SAM');

    const shortProj = createProject('The Lighthouse', 'Writer E', 'short');
    expect(shortProj.draftLabel).toContain('Festival Submission');
    expect(shortProj.scriptHtml).toContain('EXT. LONELY HIGHWAY - TWILIGHT');

    // Verify all created projects persist in projectStore with unique UUIDs
    const all = listProjects();
    expect(all.length).toBeGreaterThanOrEqual(5);
    const ids = new Set([blank.id, feature.id, tvDrama.id, sitcom.id, shortProj.id]);
    expect(ids.size).toBe(5);
    ids.forEach((id) => {
      expect(all.some((p) => p.id === id)).toBe(true);
    });
  });

  it('retrieves distinct project by id without falling back to a hardcoded script', () => {
    const shortProj = createProject('Midnight Station', 'Author X', 'short');
    const fetched = getProject(shortProj.id);

    expect(fetched).not.toBeNull();
    expect(fetched?.title).toBe('Midnight Station');
    expect(fetched?.scriptHtml).toContain('EXT. LONELY HIGHWAY - TWILIGHT');
    expect(fetched?.scriptHtml).not.toContain('THE LAST DOWNLOAD');
  });

  it('seeds real classic scripts instead of UNTITLED SCREENPLAY on initial load and upgrades untouched placeholders', () => {
    const starter = createDefaultStartingProject();
    expect(starter.title).toBe('HIS GIRL FRIDAY');
    expect(starter.title).not.toContain('UNTITLED');
    expect(starter.scriptHtml).toContain('INT. MORNING POST ANTEROOM - DAY');
    expect(starter.sceneCount).toBeGreaterThanOrEqual(3);

    const initialLibrary = listProjects();
    expect(initialLibrary.map((p) => p.title)).toEqual([
      'HIS GIRL FRIDAY',
      'NIGHT OF THE LIVING DEAD',
      'CHARADE',
    ]);

    localStorage.setItem(
      'openscript_studio_projects',
      JSON.stringify([
        {
          id: 'legacy-untitled-1',
          title: 'UNTITLED SCREENPLAY',
          author: 'Screenwriter',
          credit: 'written by',
          draftLabel: 'First Draft',
          draftColor: 'white',
          scriptHtml: '<div class="script-scene-heading">EXT. CITY STREET - DAY</div>',
          fountainText: `EXT. CITY STREET - DAY\n\nWRITER\n${LEGACY_UNTITLED_PLACEHOLDER_LINE}`,
          sceneCount: 1,
          wordCount: 12,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          id: 'user-edited-1',
          title: 'UNTITLED SCREENPLAY',
          author: 'Screenwriter',
          credit: 'written by',
          draftLabel: 'First Draft',
          draftColor: 'white',
          scriptHtml: '<div class="script-scene-heading">INT. LAB - NIGHT</div>',
          fountainText: 'INT. LAB - NIGHT\n\nCustom user scene.',
          sceneCount: 1,
          wordCount: 8,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ])
    );

    const migrated = listProjects();
    expect(migrated[0].id).toBe('legacy-untitled-1');
    expect(migrated[0].title).toBe('HIS GIRL FRIDAY');
    expect(migrated[1].id).toBe('user-edited-1');
    expect(migrated[1].fountainText).toContain('Custom user scene.');
  });
});
