import { describe, it, expect, beforeEach } from 'vitest';
import {
  computeProjectCardMetrics,
  formatEstimatedRuntime,
  inferProjectCategory,
} from '../projectCardMetrics';
import { ScreenplayProject } from '../projectStore';

class MockStorage implements Storage {
  private store = new Map<string, string>();
  get length() { return this.store.size; }
  key(index: number) { return Array.from(this.store.keys())[index] ?? null; }
  getItem(key: string) { return this.store.has(key) ? this.store.get(key)! : null; }
  setItem(key: string, value: string) { this.store.set(key, String(value)); }
  removeItem(key: string) { this.store.delete(key); }
  clear() { this.store.clear(); }
}

function makeProject(overrides: Partial<ScreenplayProject> = {}): ScreenplayProject {
  return {
    id: 'proj-card-1',
    title: 'His Girl Friday',
    author: 'Charles Lederer',
    credit: 'written by',
    draftLabel: 'Blue (Revision 1)',
    draftColor: 'blue',
    scriptHtml: '<div class="script-scene-heading">INT. NEWSROOM - DAY</div><div class="script-action">Phones ring.</div>',
    fountainText: 'INT. NEWSROOM - DAY\n\nPhones ring.',
    sceneCount: 1,
    wordCount: 5,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    isLocked: false,
    notes: [],
    metadata: {},
    ...overrides,
  };
}

describe('Project Card Screenwriter Metrics', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: new MockStorage(),
      writable: true,
      configurable: true,
    });
  });

  it('uses server counts for synced projects even when cached script content is stale', () => {
    const metrics = computeProjectCardMetrics(makeProject({
      syncedToServer: true,
      pageCount: 12,
      sceneCount: 9,
    }));
    expect(metrics.pageCount).toBe(12);
    expect(metrics.sceneCount).toBe(9);
    expect(metrics.pageRuntimeLabel).toBe('12 pages · ~12m');
  });

  it('computes page count, estimated runtime, draft color, lock state, and format', () => {
    const metrics = computeProjectCardMetrics(
      makeProject({
        isLocked: true,
        draftColor: 'pink',
        metadata: {
          writersRoom: {
            pitch: {
              logline: 'Two rival reporters race to break the biggest story.',
              genreTags: ['Comedy', 'TV Pilot'],
            },
          },
        },
      })
    );

    expect(metrics.pageCount).toBe(1);
    expect(metrics.runtimeLabel).toBe('~1m');
    expect(metrics.pageRuntimeLabel).toBe('1 page · ~1m');
    expect(metrics.draftInfo.color).toBe('pink');
    expect(metrics.draftInfo.hex).toBe('#f472b6');
    expect(metrics.isLocked).toBe(true);
    expect(metrics.formatCategory).toBe('TV');
    expect(metrics.logline).toBe('Two rival reporters race to break the biggest story.');
  });

  it('counts only unresolved notes from document-scoped storage', () => {
    localStorage.setItem(
      'openscript_script_notes_proj-card-1',
      JSON.stringify([
        { id: 'n1', isResolved: false },
        { id: 'n2', isResolved: true },
        { id: 'n3', isResolved: false },
      ])
    );

    const metrics = computeProjectCardMetrics(makeProject());
    expect(metrics.openNotesCount).toBe(2);
  });

  it('formats multi-hour runtimes and infers short/feature categories cleanly', () => {
    expect(formatEstimatedRuntime(0)).toBe('');
    expect(formatEstimatedRuntime(45)).toBe('~45m');
    expect(formatEstimatedRuntime(60)).toBe('~1h');
    expect(formatEstimatedRuntime(108)).toBe('~1h 48m');
    expect(inferProjectCategory(makeProject({ draftLabel: 'Festival Short' }))).toBe('Short');
    expect(inferProjectCategory(makeProject({ draftLabel: 'Shooting Draft' }))).toBe('Feature');
    expect(inferProjectCategory(makeProject({
      metadata: { writersRoom: { pitch: { genreTags: ['Drama'] } } },
    }))).toBe('Feature');
  });
});
