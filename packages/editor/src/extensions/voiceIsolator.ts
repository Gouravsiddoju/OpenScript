import { Extension, type Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export interface VoiceIsolatorOptions {
  isolatedCharacter: string | null;
}

export interface VoiceIsolatorAssignment {
  from: number;
  to: number;
  nodeType: string;
  speaker: string;
  isMatch: boolean;
}

interface VoiceIsolatorPluginState {
  isolatedCharacter: string | null;
  decorations: DecorationSet;
}

export const voiceIsolatorPluginKey = new PluginKey<VoiceIsolatorPluginState>('screenplayVoiceIsolator');

/**
 * Normalizes a character cue by stripping trailing parenthetical extensions
 * like (CONT'D) or (V.O.), trimming whitespace, and uppercasing.
 */
export function normalizeSpeakerName(raw: string): string {
  return raw.trim().replace(/\s*\(.*\)$/, '').trim().toUpperCase();
}

/**
 * Walks a ProseMirror screenplay document and computes speaker attribution
 * and isolation match state for character, parenthetical, and dialogue blocks.
 */
export function computeSpeakerAssignments(
  doc: ProseMirrorNode,
  isolatedCharacter: string | null
): VoiceIsolatorAssignment[] {
  const target = isolatedCharacter ? normalizeSpeakerName(isolatedCharacter) : null;
  const assignments: VoiceIsolatorAssignment[] = [];

  const visitContainer = (container: ProseMirrorNode, startPos: number) => {
    let currentSpeaker: string | null = null;

    container.forEach((node, offset) => {
      const pos = startPos + offset;
      const typeName = node.type.name;

      if (typeName === 'dualDialogue') {
        currentSpeaker = null;
        visitContainer(node, pos + 1);
        currentSpeaker = null;
        return;
      }

      if (typeName === 'character') {
        const speaker = normalizeSpeakerName(node.textContent || '');
        currentSpeaker = speaker || null;
        if (currentSpeaker) {
          assignments.push({
            from: pos,
            to: pos + node.nodeSize,
            nodeType: typeName,
            speaker: currentSpeaker,
            isMatch: Boolean(target && currentSpeaker === target),
          });
        }
        return;
      }

      if (typeName === 'parenthetical' || typeName === 'dialogue') {
        if (currentSpeaker) {
          assignments.push({
            from: pos,
            to: pos + node.nodeSize,
            nodeType: typeName,
            speaker: currentSpeaker,
            isMatch: Boolean(target && currentSpeaker === target),
          });
        }
        return;
      }

      // Scene headings, actions, transitions, and shots end the active dialogue block
      currentSpeaker = null;
    });
  };

  visitContainer(doc, 0);
  return assignments;
}

export function buildVoiceIsolatorDecorations(
  doc: ProseMirrorNode,
  isolatedCharacter: string | null
): DecorationSet {
  const target = isolatedCharacter ? normalizeSpeakerName(isolatedCharacter) : null;
  if (!target) {
    return DecorationSet.empty;
  }

  const assignments = computeSpeakerAssignments(doc, target);
  if (assignments.length === 0) {
    return DecorationSet.empty;
  }

  const decorations = assignments.map((item) => {
    const attrs: Record<string, string> = {
      'data-speaker': item.speaker,
    };
    if (item.isMatch) {
      attrs.class = 'isolated-match';
    }
    return Decoration.node(item.from, item.to, attrs);
  });

  return DecorationSet.create(doc, decorations);
}

/**
 * Updates the active isolated character on a live TipTap editor instance without touching undo history.
 */
export function setVoiceIsolatorCharacter(editor: Editor | null, isolatedCharacter: string | null): void {
  if (!editor || editor.isDestroyed) return;
  const current = voiceIsolatorPluginKey.getState(editor.state)?.isolatedCharacter ?? null;
  if (current === isolatedCharacter) return;
  const tr = editor.state.tr
    .setMeta(voiceIsolatorPluginKey, { isolatedCharacter })
    .setMeta('addToHistory', false);
  editor.view.dispatch(tr);
}

export const ScreenplayVoiceIsolator = Extension.create<VoiceIsolatorOptions>({
  name: 'screenplayVoiceIsolator',

  addOptions() {
    return {
      isolatedCharacter: null,
    };
  },

  addProseMirrorPlugins() {
    const initialCharacter = this.options.isolatedCharacter ?? null;

    return [
      new Plugin<VoiceIsolatorPluginState>({
        key: voiceIsolatorPluginKey,
        state: {
          init: (_config, state) => ({
            isolatedCharacter: initialCharacter,
            decorations: buildVoiceIsolatorDecorations(state.doc, initialCharacter),
          }),
          apply: (tr, prev) => {
            const meta = tr.getMeta(voiceIsolatorPluginKey) as { isolatedCharacter?: string | null } | undefined;
            const nextCharacter = meta && 'isolatedCharacter' in meta
              ? (meta.isolatedCharacter ?? null)
              : prev.isolatedCharacter;

            if (!tr.docChanged && nextCharacter === prev.isolatedCharacter) {
              return prev;
            }

            return {
              isolatedCharacter: nextCharacter,
              decorations: buildVoiceIsolatorDecorations(tr.doc, nextCharacter),
            };
          },
        },
        props: {
          decorations(state) {
            return voiceIsolatorPluginKey.getState(state)?.decorations ?? DecorationSet.empty;
          },
        },
      }),
    ];
  },
});
