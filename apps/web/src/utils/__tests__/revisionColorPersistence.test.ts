import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeRevisionColor } from '@openscript/screenplay-schema';
import { buildCanonicalProjectDocument } from '../projectSync';
import { ScreenplayProject } from '../projectStore';

describe('Revision Draft Color Persistence', () => {
  it('normalizes mixed-case revision colors and falls back safely to white', () => {
    expect(normalizeRevisionColor('Blue')).toBe('blue');
    expect(normalizeRevisionColor('blue')).toBe('blue');
    expect(normalizeRevisionColor('PINK')).toBe('pink');
    expect(normalizeRevisionColor('White')).toBe('white');
    expect(normalizeRevisionColor(undefined)).toBe('white');
    expect(normalizeRevisionColor('unknown-color')).toBe('white');
  });

  it('preserves normalized draftColor in canonical project document payloads', () => {
    const proj: ScreenplayProject = {
      id: '11111111-1111-4111-8111-111111111111',
      title: 'Midnight Express',
      author: 'Writer',
      credit: 'written by',
      draftLabel: 'Blue Production Draft',
      draftColor: 'blue',
      scriptHtml: '<div class="script-scene-heading">INT. STATION - NIGHT</div>',
      fountainText: 'INT. STATION - NIGHT',
      sceneCount: 1,
      wordCount: 4,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    const doc = buildCanonicalProjectDocument(proj);
    expect(doc.metadata.draftColor).toBe('blue');
  });

  it('persists selected draft color in App.tsx without overwriting it with hardcoded white', () => {
    const appSrc = fs.readFileSync(path.resolve(__dirname, '../../App.tsx'), 'utf-8');

    const syncStart = appSrc.indexOf('async function syncDocumentRevision()');
    const syncEnd = appSrc.indexOf('// Debounced API concurrency autosave');
    const syncBody = appSrc.slice(syncStart, syncEnd);
    expect(syncBody).not.toContain("draftColor: 'white'");
    expect(syncBody).toContain('if (!isDirtyRef.current)');
    expect(syncBody).toContain('normalizeRevisionColor');

    const selectStart = appSrc.indexOf('const handleSelectRevision =');
    const selectEnd = appSrc.indexOf('const effectiveSidebarOpen =');
    const selectBody = appSrc.slice(selectStart, selectEnd);
    expect(selectBody).toContain('isDirtyRef.current = true');
    expect(selectBody).toContain('setIsSaved(false)');
    expect(selectBody).toContain('saveProject(');
  });
});
