import type * as Y from 'yjs';

export interface SeedCollabYdocParams {
  editor: { isDestroyed?: boolean; commands: { setContent: (html: string) => unknown } } | null;
  ydoc: Y.Doc | null | undefined;
  collabProvider: { isSynced?: boolean } | null | undefined;
  initialContent?: string;
  hasSeededRef: { current: boolean };
}

/**
 * Seeds an empty collaborative Y.Doc from initialContent only after Hocuspocus
 * confirms initial synchronization (`isSynced === true`). Seeding before `isSynced`
 * (e.g. on a timeout or transient socket close) inserts duplicate nodes under a
 * fresh clientID that Yjs CRDT subsequently merges with server `SyncStep2` state.
 */
export function seedCollaborativeYdocIfEmpty(params: SeedCollabYdocParams): boolean {
  const { editor, ydoc, collabProvider, initialContent, hasSeededRef } = params;
  if (!editor || editor.isDestroyed || !ydoc || !collabProvider) return false;
  if (hasSeededRef.current || !collabProvider.isSynced) return false;

  const fragment = ydoc.getXmlFragment('default');
  if (fragment && fragment.length > 0) {
    hasSeededRef.current = true;
    return false;
  }

  if (fragment && fragment.length === 0 && initialContent) {
    hasSeededRef.current = true;
    editor.commands.setContent(initialContent);
    return true;
  }

  return false;
}

export interface CanApplyRestContentParams {
  hasEditor: boolean;
  ydoc: unknown;
  collabProvider: unknown;
  hasAuthToken: boolean;
}

/**
 * Returns true only when the editor is running in standalone (non-collaborative) mode.
 * When Yjs collaboration is active or initializing, REST hydration must never call
 * `editor.commands.setContent(...)`, even while `!collabProvider.isSynced`, because
 * writing HTML into an unsynced Y.Doc duplicates content once `SyncStep2` arrives.
 */
export function canApplyRestContentToEditor(params: CanApplyRestContentParams): boolean {
  if (!params.hasEditor) return false;
  if (params.hasAuthToken || params.ydoc || params.collabProvider) return false;
  return true;
}

export interface ApplyCollaborativeContentParams {
  editor: { isDestroyed?: boolean; commands: { setContent: (html: string) => unknown } } | null;
  collabProvider: { isSynced?: boolean } | null | undefined;
  content?: string;
  revision: number;
  lastAppliedRevision: { current: number };
}

/** Apply an explicit content replacement only after the collaborative document has synced. */
export function applyCollaborativeContentIfReady(params: ApplyCollaborativeContentParams): boolean {
  const { editor, collabProvider, content, revision, lastAppliedRevision } = params;
  if (!editor || editor.isDestroyed || !collabProvider?.isSynced || !content) return false;
  if (revision <= lastAppliedRevision.current) return false;
  editor.commands.setContent(content);
  lastAppliedRevision.current = revision;
  return true;
}

/**
 * Resolves the Hocuspocus WebSocket URL. Cloudflare Pages static hosting (`*.ssnpictures.in`)
 * cannot forward WebSocket upgrades through Pages Functions `fetch()`, so production and dev
 * domains connect directly to their Render API WebSocket endpoints unless `VITE_COLLAB_WS_URL` is set.
 */
export function resolveCollabWsUrl(params: {
  hostname: string;
  host: string;
  protocol: string;
  envWsUrl?: string;
}): string {
  const { hostname, host, protocol, envWsUrl } = params;
  if (envWsUrl && envWsUrl.trim()) return envWsUrl.trim();
  const normalizedHost = hostname.toLowerCase();
  if (normalizedHost === 'localhost' || normalizedHost === '127.0.0.1') {
    return `ws://${hostname}:3000/api/collaboration`;
  }
  if (normalizedHost === 'openscript.ssnpictures.in') {
    return 'wss://openscript-api.onrender.com/api/collaboration';
  }
  if (normalizedHost === 'dev-openscript.ssnpictures.in' || normalizedHost === 'dev.openscript.ssnpictures.in') {
    return 'wss://openscript-api-dev.onrender.com/api/collaboration';
  }
  const wsProtocol = protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProtocol}//${host}/api/collaboration`;
}
