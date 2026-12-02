import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Regression suite for Issue #106:
 * Ensures long-lived editor/window listeners in ScreenplayEditor and App
 * read fresh React state via synced refs and never bypass isScriptLocked.
 */
describe('Editor and Global Shortcut Closure Syncing (Issue #106)', () => {
  const screenplayEditorSrc = readFileSync(
    resolve(__dirname, '../ScreenplayEditor.tsx'),
    'utf-8'
  );
  const appSrc = readFileSync(
    resolve(__dirname, '../../App.tsx'),
    'utf-8'
  );

  it('ScreenplayEditor useEditor reads mutable keys, user awareness, mobile flag, and callbacks via refs', () => {
    expect(screenplayEditorSrc).toContain('cursorStorageKeyRef.current');
    expect(screenplayEditorSrc).toContain('isMobileRef.current');
    expect(screenplayEditorSrc).toContain('currentUserRef.current');
    expect(screenplayEditorSrc).toContain('currentUserRoleRef.current');
    expect(screenplayEditorSrc).toContain('onUpdateRef.current');
    expect(screenplayEditorSrc).toContain('onShowHeaderRef.current');
    expect(screenplayEditorSrc).toContain('onCursorPositionChangeRef.current');
  });

  it('ScreenplayEditor routes resize, font-ready, and editor update pagination through updatePaginationRef', () => {
    expect(screenplayEditorSrc).toContain('updatePaginationRef.current = updatePagination');
    const matches = screenplayEditorSrc.match(/updatePaginationRef\.current\(\)/g) ?? [];
    expect(matches.length).toBeGreaterThanOrEqual(5);
  });

  it('ScreenplayEditor enforces isScriptLocked via isEditable without a duplicate setEditable override', () => {
    const setEditableCalls = screenplayEditorSrc.match(/editor\.setEditable\(/g) ?? [];
    expect(setEditableCalls).toHaveLength(1);
    expect(screenplayEditorSrc).toContain('editor.setEditable(isEditable)');
  });

  it('App global keyboard shortcuts and onShowHeader read fresh state via refs', () => {
    expect(appSrc).toContain('handleSaveToLocalDiskRef.current()');
    expect(appSrc).toContain('globalKeyDownRef.current(e)');
    expect(appSrc).toContain('if (focusModeRef.current) return;');
  });

  it('ref-backed listener wrapper observes updated closure state without re-binding window listeners', () => {
    let activeMode: 'screenplay' | 'fountain' = 'screenplay';
    const switchedFrom: string[] = [];

    const latestHandler = () => {
      switchedFrom.push(activeMode);
    };
    const handlerRef = { current: latestHandler };
    const stableListener = vi.fn(() => handlerRef.current());

    // Initial mount registers listener once
    stableListener();
    expect(switchedFrom).toEqual(['screenplay']);

    // Simulate React re-render updating state + ref without re-attaching listener
    activeMode = 'fountain';
    handlerRef.current = () => {
      switchedFrom.push(activeMode);
    };

    stableListener();
    expect(switchedFrom).toEqual(['screenplay', 'fountain']);
  });
});
