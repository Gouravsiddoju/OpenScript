import { describe, it, expect, vi } from 'vitest';
import * as Y from 'yjs';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  seedCollaborativeYdocIfEmpty,
  canApplyRestContentToEditor,
} from '../../utils/collabHydration';

/**
 * Regression suite for Issue #110:
 * Ensures hard refreshes and slow WebSocket handshakes never seed `initialContent`
 * or apply REST `setContent` into an unsynced collaborative `Y.Doc`.
 */
describe('Refresh Script Duplication Prevention (Issue #110)', () => {
  it('never calls setContent before collabProvider.isSynced becomes true', () => {
    const ydoc = new Y.Doc();
    const setContent = vi.fn();
    const hasSeededRef = { current: false };

    const didSeed = seedCollaborativeYdocIfEmpty({
      editor: { isDestroyed: false, commands: { setContent } },
      ydoc,
      collabProvider: { isSynced: false },
      initialContent: '<div class="script-scene-heading">INT. MORNING - TEA STALL</div>',
      hasSeededRef,
    });

    expect(didSeed).toBe(false);
    expect(setContent).not.toHaveBeenCalled();
    expect(hasSeededRef.current).toBe(false);
  });

  it('skips seeding and preserves single copy when SyncStep2 populates Y.XmlFragment before synced event', () => {
    // Simulate server Y.Doc already holding 2 screenplay blocks
    const serverDoc = new Y.Doc();
    const serverFrag = serverDoc.getXmlFragment('default');
    const h1 = new Y.XmlElement('sceneHeading');
    h1.insert(0, [new Y.XmlText('INT. MORNING - TEA STALL')]);
    const h2 = new Y.XmlElement('sceneHeading');
    h2.insert(0, [new Y.XmlText('EXT. EVE')]);
    serverFrag.insert(0, [h1, h2]);

    // Simulate hard refresh creating a fresh empty client Y.Doc
    const clientDoc = new Y.Doc();
    const setContent = vi.fn();
    const hasSeededRef = { current: false };

    // Before sync completes, fragment is empty -> must NOT seed
    expect(
      seedCollaborativeYdocIfEmpty({
        editor: { isDestroyed: false, commands: { setContent } },
        ydoc: clientDoc,
        collabProvider: { isSynced: false },
        initialContent: '<div class="script-scene-heading">INT. MORNING - TEA STALL</div>',
        hasSeededRef,
      })
    ).toBe(false);

    // Server delivers SyncStep2, then marks provider synced
    Y.applyUpdate(clientDoc, Y.encodeStateAsUpdate(serverDoc));

    const seededAfterSync = seedCollaborativeYdocIfEmpty({
      editor: { isDestroyed: false, commands: { setContent } },
      ydoc: clientDoc,
      collabProvider: { isSynced: true },
      initialContent: '<div class="script-scene-heading">INT. MORNING - TEA STALL</div>',
      hasSeededRef,
    });

    expect(seededAfterSync).toBe(false);
    expect(setContent).not.toHaveBeenCalled();
    expect(hasSeededRef.current).toBe(true);
    expect(clientDoc.getXmlFragment('default').length).toBe(2);
  });

  it('seeds at most once when server confirms synced on a genuinely empty Yjs document', () => {
    const clientDoc = new Y.Doc();
    const setContent = vi.fn(() => {
      const frag = clientDoc.getXmlFragment('default');
      const el = new Y.XmlElement('sceneHeading');
      el.insert(0, [new Y.XmlText('INT. COFFEE SHOP - DAY')]);
      frag.insert(0, [el]);
    });
    const hasSeededRef = { current: false };

    const firstCall = seedCollaborativeYdocIfEmpty({
      editor: { isDestroyed: false, commands: { setContent } },
      ydoc: clientDoc,
      collabProvider: { isSynced: true },
      initialContent: '<div class="script-scene-heading">INT. COFFEE SHOP - DAY</div>',
      hasSeededRef,
    });
    const secondCall = seedCollaborativeYdocIfEmpty({
      editor: { isDestroyed: false, commands: { setContent } },
      ydoc: clientDoc,
      collabProvider: { isSynced: true },
      initialContent: '<div class="script-scene-heading">INT. COFFEE SHOP - DAY</div>',
      hasSeededRef,
    });

    expect(firstCall).toBe(true);
    expect(secondCall).toBe(false);
    expect(setContent).toHaveBeenCalledTimes(1);
    expect(clientDoc.getXmlFragment('default').length).toBe(1);
  });

  it('blocks REST setContent whenever auth or collaborative Yjs instances are present', () => {
    expect(
      canApplyRestContentToEditor({
        hasEditor: true,
        ydoc: new Y.Doc(),
        collabProvider: null,
        hasAuthToken: false,
      })
    ).toBe(false);

    expect(
      canApplyRestContentToEditor({
        hasEditor: true,
        ydoc: null,
        collabProvider: { isSynced: false },
        hasAuthToken: true,
      })
    ).toBe(false);

    expect(
      canApplyRestContentToEditor({
        hasEditor: true,
        ydoc: null,
        collabProvider: null,
        hasAuthToken: true,
      })
    ).toBe(false);

    expect(
      canApplyRestContentToEditor({
        hasEditor: true,
        ydoc: null,
        collabProvider: null,
        hasAuthToken: false,
      })
    ).toBe(true);
  });

  it('ScreenplayEditor and App source remove 350ms/close collab fallback seeding and unsynced REST setContent', () => {
    const screenplayEditorSrc = readFileSync(
      resolve(__dirname, '../ScreenplayEditor.tsx'),
      'utf-8'
    );
    const appSrc = readFileSync(
      resolve(__dirname, '../../App.tsx'),
      'utf-8'
    );

    expect(screenplayEditorSrc).not.toContain('seedCollaborativeYdocIfEmpty');
    expect(screenplayEditorSrc).not.toContain('setTimeout(seedIfEmpty');
    expect(screenplayEditorSrc).not.toContain("collabProvider.on?.('close', seedIfEmpty)");

    expect(appSrc).toContain('canApplyRestContentToEditor');
    expect(appSrc).not.toContain('!collabProvider.isSynced');
  });
});
