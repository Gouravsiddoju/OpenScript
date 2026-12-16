import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import {
  createScreenplayBlock,
  ensureSceneIds,
  extractCanonicalScenes,
  replaceCanonicalScene,
  duplicateSceneBlocks,
  splitSceneBlocks,
  mergeSceneBlocks,
  getPreSceneSectionId,
  computeSceneContentHash,
  isValidSceneUuid,
} from '@openscript/screenplay-schema';
import { screenplayNodes, ScreenplaySceneIdentity } from '../index';

const DOC_1 = '11111111-1111-4111-8111-111111111111';
const DOC_2 = '22222222-2222-4222-8222-222222222222';
const SCENE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SCENE_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('Phase 1: Canonical Scene Identity & Boundaries', () => {
  it('assigns sceneIds idempotently without changing existing IDs or content', () => {
    const blocks = [
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'action', text: 'Opening black.' }),
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'sceneHeading', text: 'INT. LAB - NIGHT', sceneNumber: '1' }),
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'action', text: 'A monitor flickers.' }),
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'sceneHeading', text: 'EXT. ROOF - DAWN', sceneId: SCENE_B, sceneNumber: '2' }),
    ];

    const firstPass = ensureSceneIds(blocks);
    expect(firstPass.migratedCount).toBe(1);
    expect(isValidSceneUuid(firstPass.blocks[1].sceneId)).toBe(true);
    expect(firstPass.blocks[3].sceneId).toBe(SCENE_B);
    expect(firstPass.blocks[0].sceneId).toBeUndefined();

    const secondPass = ensureSceneIds(firstPass.blocks);
    expect(secondPass.migratedCount).toBe(0);
    expect(secondPass.blocks[1].sceneId).toBe(firstPass.blocks[1].sceneId);
    expect(secondPass.blocks[3].sceneId).toBe(SCENE_B);
  });

  it('scopes pre-scene section IDs to the document and never collides with UUIDs', () => {
    const id1 = getPreSceneSectionId(DOC_1);
    const id2 = getPreSceneSectionId(DOC_2);
    expect(id1).not.toBe(id2);
    expect(isValidSceneUuid(id1)).toBe(false);
  });

  it('extracts pre-scene blocks and canonical scene boundaries accurately', () => {
    const blocks = [
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'action', text: 'FADE IN:' }),
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'sceneHeading', text: 'INT. ROOM - DAY', sceneId: SCENE_A }),
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'character', text: 'ALICE' }),
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'dialogue', text: 'Hello.' }),
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'sceneHeading', text: 'EXT. STREET - NIGHT', sceneId: SCENE_B }),
    ];

    const extracted = extractCanonicalScenes(blocks, DOC_1);
    expect(extracted.preSceneSectionId).toBe(getPreSceneSectionId(DOC_1));
    expect(extracted.preSceneBlocks).toHaveLength(1);
    expect(extracted.scenes).toHaveLength(2);
    expect(extracted.scenes[0].sceneId).toBe(SCENE_A);
    expect(extracted.scenes[0].blocks).toHaveLength(3);
    expect(extracted.scenes[1].sceneId).toBe(SCENE_B);
    expect(extracted.scenes[1].blocks).toHaveLength(1);
  });

  it('replaces only the target scene while leaving surrounding scenes untouched', () => {
    const pre = createScreenplayBlock({ id: crypto.randomUUID(), type: 'action', text: 'FADE IN:' });
    const s1Heading = createScreenplayBlock({ id: crypto.randomUUID(), type: 'sceneHeading', text: 'INT. A - DAY', sceneId: SCENE_A });
    const s1Action = createScreenplayBlock({ id: crypto.randomUUID(), type: 'action', text: 'Old action.' });
    const s2Heading = createScreenplayBlock({ id: crypto.randomUUID(), type: 'sceneHeading', text: 'EXT. B - NIGHT', sceneId: SCENE_B });
    const s2Action = createScreenplayBlock({ id: crypto.randomUUID(), type: 'action', text: 'Untouched.' });

    const replacement = [
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'sceneHeading', text: 'INT. A - LATER', sceneId: SCENE_A }),
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'character', text: 'BOB' }),
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'dialogue', text: 'New line.' }),
    ];

    const updated = replaceCanonicalScene([pre, s1Heading, s1Action, s2Heading, s2Action], SCENE_A, replacement);
    expect(updated).toHaveLength(6);
    expect(updated[0]).toEqual(pre);
    expect(updated[1].text).toBe('INT. A - LATER');
    expect(updated[3].text).toBe('New line.');
    expect(updated[4]).toEqual(s2Heading);
    expect(updated[5]).toEqual(s2Action);
  });

  it('follows identity lifecycle rules for duplicate, split, and merge', () => {
    const s1 = [
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'sceneHeading', text: 'INT. CAFE - DAY', sceneId: SCENE_A }),
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'action', text: 'Beat one.' }),
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'action', text: 'Beat two.' }),
    ];

    const duplicated = duplicateSceneBlocks(s1);
    expect(duplicated[0].sceneId).not.toBe(SCENE_A);
    expect(isValidSceneUuid(duplicated[0].sceneId)).toBe(true);

    const [firstSplit, secondSplit] = splitSceneBlocks(s1, 2, 'INT. CAFE PATIO - DAY');
    expect(firstSplit[0].sceneId).toBe(SCENE_A);
    expect(firstSplit).toHaveLength(2);
    expect(secondSplit[0].sceneId).not.toBe(SCENE_A);
    expect(isValidSceneUuid(secondSplit[0].sceneId)).toBe(true);
    expect(secondSplit).toHaveLength(2);

    const merged = mergeSceneBlocks(firstSplit, [
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'sceneHeading', text: 'EXT. B - NIGHT', sceneId: SCENE_B }),
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'action', text: 'Merged action.' }),
    ]);
    expect(merged.survivingSceneId).toBe(SCENE_A);
    expect(merged.archivedSceneId).toBe(SCENE_B);
    expect(merged.blocks).toHaveLength(3);
  });

  it('computes deterministic hashes sensitive to scene changes', () => {
    const scene = [
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'sceneHeading', text: 'INT. ROOM - DAY', sceneId: SCENE_A }),
      createScreenplayBlock({ id: crypto.randomUUID(), type: 'action', text: 'Quiet.' }),
    ];
    const hash1 = computeSceneContentHash(scene);
    const hash2 = computeSceneContentHash(scene);
    const hash3 = computeSceneContentHash([
      scene[0],
      { ...scene[1], text: 'Loud.' },
    ]);
    expect(hash1).toBe(hash2);
    expect(hash1).not.toBe(hash3);
  });

  it('preserves sceneId in SceneHeadingNode schema and deduplicates pasted headings', () => {
    const extensions = [
      StarterKit.configure({ blockquote: false, codeBlock: false, heading: false }),
      ...screenplayNodes,
      ScreenplaySceneIdentity,
    ];
    const schema = getSchema(extensions);
    const plugins = (ScreenplaySceneIdentity as any).config.addProseMirrorPlugins.call({
      name: 'screenplaySceneIdentity',
      options: {},
      storage: {},
      editor: null,
      type: null,
      parent: null,
    });

    const initialDoc = schema.node('doc', null, [
      schema.node('sceneHeading', { sceneId: SCENE_A }, [schema.text('INT. OFFICE - DAY')]),
      schema.node('action', null, [schema.text('Text')]),
    ]);

    let state = EditorState.create({ doc: initialDoc, schema, plugins });
    expect(state.doc.firstChild?.attrs.sceneId).toBe(SCENE_A);

    // Insert a duplicate sceneHeading sharing SCENE_A; ScreenplaySceneIdentity should assign a fresh UUID
    const duplicateHeading = schema.node('sceneHeading', { sceneId: SCENE_A }, [schema.text('EXT. PARK - DAY')]);
    state = state.apply(state.tr.insert(state.doc.content.size, duplicateHeading));

    const sceneIds: string[] = [];
    state.doc.descendants((node) => {
      if (node.type.name === 'sceneHeading') sceneIds.push(node.attrs.sceneId);
    });

    expect(sceneIds).toHaveLength(2);
    expect(sceneIds[0]).toBe(SCENE_A);
    expect(sceneIds[1]).not.toBe(SCENE_A);
    expect(isValidSceneUuid(sceneIds[1])).toBe(true);
  });
});
