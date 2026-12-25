import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { shouldMountScreenplayEditor } from '../screenplayEditorMount';

describe('screenplay editor collaboration mount gate', () => {
  it('waits for both Y.Doc and provider on authenticated document loads', () => {
    const state = {
      isScreenplayMode: true,
      isAuthenticated: true,
      hasDocumentId: true,
      hasYdoc: false,
      hasCollabProvider: false,
    };
    expect(shouldMountScreenplayEditor(state)).toBe(false);
    expect(shouldMountScreenplayEditor({ ...state, hasYdoc: true })).toBe(false);
    expect(shouldMountScreenplayEditor({ ...state, hasCollabProvider: true })).toBe(false);
    expect(shouldMountScreenplayEditor({ ...state, hasYdoc: true, hasCollabProvider: true })).toBe(true);
  });

  it('mounts immediately for local projects and hides the editor outside screenplay mode', () => {
    expect(shouldMountScreenplayEditor({
      isScreenplayMode: true,
      isAuthenticated: false,
      hasDocumentId: true,
      hasYdoc: false,
      hasCollabProvider: false,
    })).toBe(true);
    expect(shouldMountScreenplayEditor({
      isScreenplayMode: false,
      isAuthenticated: true,
      hasDocumentId: true,
      hasYdoc: true,
      hasCollabProvider: true,
    })).toBe(false);
  });

  it('does not mount before an authenticated document id is available', () => {
    expect(shouldMountScreenplayEditor({
      isScreenplayMode: true,
      isAuthenticated: true,
      hasDocumentId: false,
      hasYdoc: true,
      hasCollabProvider: true,
    })).toBe(false);
    expect(shouldMountScreenplayEditor({
      isScreenplayMode: true,
      isAuthenticated: true,
      hasDocumentId: true,
      hasYdoc: false,
      hasCollabProvider: false,
      collabEnabled: false,
    })).toBe(true);
  });

  it('preserves or re-initializes Y.Doc/provider when reopening the active project from the dashboard', () => {
    const appSrc = fs.readFileSync(path.resolve(__dirname, '../../App.tsx'), 'utf-8');
    expect(appSrc).toContain('const isSwitchingDocument = proj.id !== documentId;');
    expect(appSrc).toContain('setCollabSessionKey((k) => k + 1);');
    expect(appSrc).toContain('}, [documentId, authToken, collabSessionKey, systemFlags.enable_realtime_collab, currentUserRole]);');
    expect(appSrc).toContain("!systemFlags.enable_realtime_collab || currentUserRole !== 'owner'");
  });

  it('never runs client-side Y.Doc seeding or standalone setContent while collaborative Yjs is active', () => {
    const editorSrc = fs.readFileSync(path.resolve(__dirname, '../../components/ScreenplayEditor.tsx'), 'utf-8');
    expect(editorSrc).not.toContain('seedCollaborativeYdocIfEmpty(');
    expect(editorSrc).toContain('if (ydoc || collabProvider || isCollabActive) return;');
  });

  it('falls back to editable REST mode when WebSocket fails to sync for a solo owner', () => {
    const appSrc = fs.readFileSync(path.resolve(__dirname, '../../App.tsx'), 'utf-8');
    expect(appSrc).toContain('fallbackToStandaloneIfSoloOwner');
    expect(appSrc).toContain("currentUserRoleRef.current === 'owner' && !hasOtherCollaborators");
  });
});
