import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

export interface ActiveSceneLockInfo {
  sceneId: string;
  holderUserId: string;
  holderDisplayName: string;
}

export interface SceneLeaseGuardOptions {
  isEnabled: () => boolean;
  getCurrentUserId: () => string | undefined;
  getLockForScene: (sceneId: string) => ActiveSceneLockInfo | null;
  onBlockedEdit?: (lock: ActiveSceneLockInfo) => void;
}

export const sceneLeaseGuardPluginKey = new PluginKey('screenplaySceneLeaseGuard');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function resolveSceneIdAtPosition(doc: any, pos: number): string | null {
  let activeSceneId: string | null = null;
  doc.forEach((node: any, offset: number) => {
    if (offset <= pos && node.type.name === 'sceneHeading') {
      const sid = node.attrs?.sceneId;
      if (typeof sid === 'string' && UUID_REGEX.test(sid)) {
        activeSceneId = sid;
      }
    }
  });
  return activeSceneId;
}

/**
 * Collects every `sceneId` touched by a ProseMirror transaction's step ranges.
 */
export function collectTouchedSceneIds(doc: any, tr: any): string[] {
  const touched = new Set<string>();
  const docSize = doc?.content?.size ?? 0;

  if (Array.isArray(tr.steps) && tr.steps.length > 0) {
    let mappingDoc = doc;
    for (let i = 0; i < tr.steps.length; i++) {
      const step = tr.steps[i];
      const map = step.getMap();
      let hadRange = false;
      map.forEach((oldStart: number, oldEnd: number) => {
        hadRange = true;
        const clampedStart = Math.max(0, Math.min(oldStart, mappingDoc.content.size));
        const clampedEnd = Math.max(clampedStart, Math.min(oldEnd, mappingDoc.content.size));
        const startScene = resolveSceneIdAtPosition(mappingDoc, clampedStart);
        if (startScene) touched.add(startScene);
        const endScene = resolveSceneIdAtPosition(mappingDoc, clampedEnd);
        if (endScene) touched.add(endScene);

        // Also check any sceneHeadings spanned inside [clampedStart, clampedEnd]
        mappingDoc.forEach((node: any, offset: number) => {
          if (offset >= clampedStart && offset <= clampedEnd && node.type.name === 'sceneHeading') {
            const sid = node.attrs?.sceneId;
            if (typeof sid === 'string' && UUID_REGEX.test(sid)) {
              touched.add(sid);
            }
          }
        });
      });
      if (!hadRange && tr.selection) {
        const sid = resolveSceneIdAtPosition(mappingDoc, Math.min(tr.selection.from, docSize));
        if (sid) touched.add(sid);
      }
      if (tr.docs && tr.docs[i + 1]) {
        mappingDoc = tr.docs[i + 1];
      }
    }
  } else if (tr.selection) {
    const sid = resolveSceneIdAtPosition(doc, Math.min(tr.selection.from, docSize));
    if (sid) touched.add(sid);
  }

  return Array.from(touched);
}

/**
 * Live Mode ProseMirror guard that prevents local edits into scenes held by another writer,
 * while never blocking remote `y-sync$` updates or atomic scene-revision replacements.
 */
export const ScreenplaySceneLeaseGuard = Extension.create<SceneLeaseGuardOptions>({
  name: 'screenplaySceneLeaseGuard',

  addOptions() {
    return {
      isEnabled: () => false,
      getCurrentUserId: () => undefined,
      getLockForScene: () => null,
      onBlockedEdit: undefined,
    };
  },

  addProseMirrorPlugins() {
    const options = this.options;
    return [
      new Plugin({
        key: sceneLeaseGuardPluginKey,
        filterTransaction(tr, state) {
          if (!options.isEnabled()) return true;
          if (!tr.docChanged) return true;

          // Never block remote Yjs sync or programmatic scene-revision swaps
          if (tr.getMeta('y-sync$') || tr.getMeta('scene-revision-sync')) {
            return true;
          }

          const currentUserId = options.getCurrentUserId();
          const touchedSceneIds = collectTouchedSceneIds(state.doc, tr);

          for (const sceneId of touchedSceneIds) {
            const lock = options.getLockForScene(sceneId);
            if (lock && lock.holderUserId && lock.holderUserId !== currentUserId) {
              options.onBlockedEdit?.(lock);
              return false;
            }
          }

          return true;
        },
      }),
    ];
  },
});
