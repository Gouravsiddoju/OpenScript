import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { canApplyRestContentToEditor, seedCollaborativeYdocIfEmpty } from '../collabHydration';

describe('collaborative hydration safety', () => {
  it('does not seed a Y.Doc until Hocuspocus confirms sync', () => {
    const ydoc = new Y.Doc();
    const setContent = vi.fn();
    const hasSeededRef = { current: false };
    const didSeed = seedCollaborativeYdocIfEmpty({
      editor: { commands: { setContent } },
      ydoc,
      collabProvider: { isSynced: false },
      initialContent: '<p>cached draft</p>',
      hasSeededRef,
    });

    expect(didSeed).toBe(false);
    expect(ydoc.getXmlFragment('default').length).toBe(0);
    expect(setContent).not.toHaveBeenCalled();
    expect(hasSeededRef.current).toBe(false);
    ydoc.destroy();
  });

  it('keeps synced server content instead of merging cached HTML into it', () => {
    const ydoc = new Y.Doc();
    ydoc.getXmlFragment('default').insert(0, [new Y.XmlElement('p')]);
    const setContent = vi.fn();
    const hasSeededRef = { current: false };
    const didSeed = seedCollaborativeYdocIfEmpty({
      editor: { commands: { setContent } },
      ydoc,
      collabProvider: { isSynced: true },
      initialContent: '<p>cached draft</p>',
      hasSeededRef,
    });

    expect(didSeed).toBe(false);
    expect(ydoc.getXmlFragment('default').length).toBe(1);
    expect(setContent).not.toHaveBeenCalled();
    expect(hasSeededRef.current).toBe(true);
    ydoc.destroy();
  });

  it('allows initial seeding only for an empty, synced document', () => {
    const ydoc = new Y.Doc();
    const setContent = vi.fn();
    const didSeed = seedCollaborativeYdocIfEmpty({
      editor: { commands: { setContent } },
      ydoc,
      collabProvider: { isSynced: true },
      initialContent: '<p>first draft</p>',
      hasSeededRef: { current: false },
    });

    expect(didSeed).toBe(true);
    expect(setContent).toHaveBeenCalledWith('<p>first draft</p>');
    ydoc.destroy();
  });

  it('never hydrates REST content into an authenticated collaborative editor', () => {
    expect(canApplyRestContentToEditor({ hasEditor: true, ydoc: null, collabProvider: null, hasAuthToken: true })).toBe(false);
    expect(canApplyRestContentToEditor({ hasEditor: true, ydoc: {}, collabProvider: {}, hasAuthToken: false })).toBe(false);
    expect(canApplyRestContentToEditor({ hasEditor: true, ydoc: null, collabProvider: null, hasAuthToken: false })).toBe(true);
  });
});
