import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

const key = new PluginKey<DecorationSet>('screenplaySceneNumbers');

export function sceneNumberDecorations(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];
  let index = 0;
  doc.descendants((node, pos) => {
    if (node.type.name !== 'sceneHeading' || !node.textContent.trim()) return;
    index++;
    const number = String(node.attrs.sceneNumber || index);
    decorations.push(Decoration.widget(pos + 1, () => {
      const wrapper = document.createElement('span');
      wrapper.className = 'screenplay-scene-numbers';
      wrapper.contentEditable = 'false';
      wrapper.setAttribute('aria-hidden', 'true');
      for (const side of ['left', 'right']) {
        const label = document.createElement('span');
        label.className = `screenplay-scene-number-${side}`;
        label.textContent = number;
        wrapper.appendChild(label);
      }
      return wrapper;
    }, { key: `scene-number-${index}-${number}`, side: -1, ignoreSelection: true }));
  });
  return DecorationSet.create(doc, decorations);
}

// Display numbers without changing screenplay content or collaborative state.
export const ScreenplaySceneNumbers = Extension.create({
  name: 'screenplaySceneNumbers',
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key,
      state: {
        init: (_, state) => sceneNumberDecorations(state.doc),
        apply: (tr, previous) => tr.docChanged ? sceneNumberDecorations(tr.doc) : previous,
      },
      props: { decorations: (state) => key.getState(state) },
    })];
  },
});
