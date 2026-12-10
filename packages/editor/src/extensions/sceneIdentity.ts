import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function generateSceneUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  throw new Error('crypto.randomUUID is unavailable in this environment');
}

export const sceneIdentityPluginKey = new PluginKey('screenplaySceneIdentity');

/**
 * Ensures every `sceneHeading` node in the editor has a unique, persistent UUID `sceneId`
 * on local edits (handling newly typed, pasted, or duplicated scene headings).
 */
export const ScreenplaySceneIdentity = Extension.create({
  name: 'screenplaySceneIdentity',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: sceneIdentityPluginKey,
        appendTransaction(transactions, _oldState, newState) {
          const hasLocalDocChange = transactions.some(
            (tr) => tr.docChanged && !tr.getMeta('y-sync$') && !tr.getMeta(sceneIdentityPluginKey)
          );
          if (!hasLocalDocChange) return null;

          const seen = new Set<string>();
          const tr = newState.tr;
          let modified = false;

          newState.doc.descendants((node, pos) => {
            if (node.type.name !== 'sceneHeading') return;

            const currentId = node.attrs?.sceneId;
            const isValidUnique = typeof currentId === 'string' && UUID_REGEX.test(currentId) && !seen.has(currentId);
            if (isValidUnique) {
              seen.add(currentId);
              return;
            }

            let nextId = generateSceneUuid();
            while (seen.has(nextId)) {
              nextId = generateSceneUuid();
            }
            seen.add(nextId);

            tr.setNodeMarkup(pos, undefined, {
              ...node.attrs,
              sceneId: nextId,
            });
            modified = true;
          });

          if (!modified) return null;
          tr.setMeta(sceneIdentityPluginKey, true);
          tr.setMeta('addToHistory', false);
          return tr;
        },
      }),
    ];
  },
});
