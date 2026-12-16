import { describe, it, expect } from 'vitest';
import { createScreenplayBlock } from '@openscript/screenplay-schema';
import {
  findSceneRangeInDoc,
  findSceneIdAtPos,
  extractSceneBlocksFromDoc,
  applySceneBlocksAtomically,
  listScenesFromDoc,
  ProseMirrorDocLike,
  ProseMirrorNodeLike,
  ProseMirrorSchemaLike,
} from '../sceneRevisionSync';

const SCENE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SCENE_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

interface MockNode extends ProseMirrorNodeLike {
  size: number;
}

function makeNode(type: string, text: string, attrs: Record<string, any> = {}): MockNode {
  return {
    type: { name: type },
    attrs,
    textContent: text,
    size: text.length + 2,
  };
}

function makeDoc(nodes: MockNode[]): ProseMirrorDocLike & { nodes: MockNode[] } {
  const offsets: number[] = [];
  let cursor = 0;
  for (const n of nodes) {
    offsets.push(cursor);
    cursor += n.size;
  }
  return {
    nodes,
    content: { size: cursor },
    forEach(cb) {
      nodes.forEach((n, idx) => cb(n, offsets[idx]));
    },
    nodesBetween(from, to, cb) {
      nodes.forEach((n, idx) => {
        const pos = offsets[idx];
        if (pos >= from && pos < to) cb(n, pos);
      });
    },
    resolve() {
      return { depth: 0 };
    },
  };
}

describe('sceneRevisionSync (Atomic Single-Scene Replacement)', () => {
  it('lists scenes, locates exact scene ranges, and resolves cursor scene ownership', () => {
    const doc = makeDoc([
      makeNode('sceneHeading', 'INT. LAB - NIGHT', { sceneId: SCENE_A, sceneNumber: '1' }),
      makeNode('action', 'Original lab action.'),
      makeNode('sceneHeading', 'EXT. ROOF - DAWN', { sceneId: SCENE_B, sceneNumber: '2' }),
      makeNode('action', 'Untouched roof action.'),
    ]);

    const scenes = listScenesFromDoc(doc);
    expect(scenes).toHaveLength(2);
    expect(scenes[0].sceneId).toBe(SCENE_A);
    expect(scenes[1].sceneId).toBe(SCENE_B);

    const rangeA = findSceneRangeInDoc(doc, SCENE_A)!;
    const rangeB = findSceneRangeInDoc(doc, SCENE_B)!;
    expect(rangeA.from).toBe(0);
    expect(rangeA.to).toBe(rangeB.from);
    expect(rangeB.to).toBe(doc.content.size);

    expect(findSceneIdAtPos(doc, rangeA.from + 2)).toBe(SCENE_A);
    expect(findSceneIdAtPos(doc, rangeB.from + 2)).toBe(SCENE_B);
  });

  it('extracts canonical blocks for one scene and atomically replaces only that scene', () => {
    let doc = makeDoc([
      makeNode('sceneHeading', 'INT. LAB - NIGHT', { sceneId: SCENE_A, sceneNumber: '1' }),
      makeNode('action', 'Original lab action.'),
      makeNode('sceneHeading', 'EXT. ROOF - DAWN', { sceneId: SCENE_B, sceneNumber: '2' }),
      makeNode('action', 'Untouched roof action.'),
    ]);

    const extractedA = extractSceneBlocksFromDoc(doc, SCENE_A);
    expect(extractedA).toHaveLength(2);
    expect(extractedA[0].sceneId).toBe(SCENE_A);
    expect(extractedA[1].text).toBe('Original lab action.');

    const mockSchema: ProseMirrorSchemaLike = {
      text: (t: string) => t,
      nodes: {
        sceneHeading: {
          name: 'sceneHeading',
          create: (attrs, content) => makeNode('sceneHeading', (content || []).join(''), attrs),
        },
        action: {
          name: 'action',
          create: (attrs, content) => makeNode('action', (content || []).join(''), attrs),
        },
        character: {
          name: 'character',
          create: (attrs, content) => makeNode('character', (content || []).join(''), attrs),
        },
        dialogue: {
          name: 'dialogue',
          create: (attrs, content) => makeNode('dialogue', (content || []).join(''), attrs),
        },
      },
    };

    const mockEditor = {
      isDestroyed: false,
      get state() {
        return {
          doc,
          schema: mockSchema,
          tr: {
            replaceWith(from: number, to: number, newNodes: MockNode[]) {
              return { from, to, newNodes };
            },
          },
        };
      },
      view: {
        dispatch(tr: { from: number; to: number; newNodes: MockNode[] }) {
          const offsets: number[] = [];
          let cursor = 0;
          for (const n of doc.nodes) {
            offsets.push(cursor);
            cursor += n.size;
          }
          const before = doc.nodes.filter((_, idx) => offsets[idx] < tr.from);
          const after = doc.nodes.filter((_, idx) => offsets[idx] >= tr.to);
          doc = makeDoc([...before, ...tr.newNodes, ...after]);
        },
      },
    };

    const replacement = [
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'sceneHeading', text: 'INT. LAB - LATER', sceneId: SCENE_A, sceneNumber: '1' }),
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'character', text: 'MAYA' }),
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'dialogue', text: 'Updated dialogue.' }),
    ];

    const applied = applySceneBlocksAtomically(mockEditor, SCENE_A, replacement);
    expect(applied).toBe(true);

    const updatedA = extractSceneBlocksFromDoc(doc, SCENE_A);
    const updatedB = extractSceneBlocksFromDoc(doc, SCENE_B);
    expect(updatedA.map((b) => b.text)).toEqual(['INT. LAB - LATER', 'MAYA', 'Updated dialogue.']);
    expect(updatedB.map((b) => b.text)).toEqual(['EXT. ROOF - DAWN', 'Untouched roof action.']);
  });
});
