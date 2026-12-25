import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { screenplayNodes } from '../nodes';
import {
  computeSpeakerAssignments,
  buildVoiceIsolatorDecorations,
  normalizeSpeakerName,
} from '../extensions/voiceIsolator';

describe('Issue #63: ScreenplayVoiceIsolator ProseMirror decoration engine', () => {
  const schema = getSchema([
    StarterKit.configure({
      blockquote: false,
      codeBlock: false,
      heading: false,
    }),
    ...screenplayNodes,
  ]);

  const buildSampleDoc = () =>
    schema.node('doc', null, [
      schema.node('sceneHeading', null, [schema.text('INT. POLICE HEADQUARTERS - NIGHT')]),
      schema.node('action', null, [schema.text('Rain hammers against the glass.')]),
      schema.node('character', null, [schema.text('ASSISTANT (CONT\'D)')]),
      schema.node('parenthetical', null, [schema.text('(nervous)')]),
      schema.node('dialogue', null, [schema.text('What do you think, sir?')]),
      schema.node('character', null, [schema.text('DETECTIVE')]),
      schema.node('dialogue', null, [schema.text('There are no suspects yet.')]),
      schema.node('action', null, [schema.text('Detective steps toward the window.')]),
      schema.node('dualDialogue', null, [
        schema.node('character', null, [schema.text('ASSISTANT')]),
        schema.node('dialogue', null, [schema.text('Look outside!')]),
        schema.node('character', null, [schema.text('DETECTIVE')]),
        schema.node('dialogue', null, [schema.text('Wait a second.')]),
      ]),
    ]);

  it('normalizes character extensions like (CONT\'D) and (V.O.)', () => {
    expect(normalizeSpeakerName("  assistant (CONT'D) ")).toBe('ASSISTANT');
    expect(normalizeSpeakerName('MAYA (V.O.)')).toBe('MAYA');
  });

  it('attributes data-speaker and isolated-match only to the selected character, parentheticals, and dialogue', () => {
    const doc = buildSampleDoc();
    const assignments = computeSpeakerAssignments(doc, 'ASSISTANT');

    expect(assignments).toHaveLength(9);

    const assistantBlocks = assignments.filter((a) => a.speaker === 'ASSISTANT');
    const detectiveBlocks = assignments.filter((a) => a.speaker === 'DETECTIVE');

    expect(assistantBlocks.length).toBe(5);
    expect(assistantBlocks.every((a) => a.isMatch)).toBe(true);

    expect(detectiveBlocks.length).toBe(4);
    expect(detectiveBlocks.every((a) => !a.isMatch)).toBe(true);
  });

  it('creates ProseMirror node decorations with data-speaker and isolated-match classes', () => {
    const doc = buildSampleDoc();
    const decoSet = buildVoiceIsolatorDecorations(doc, 'ASSISTANT');
    const allDecorations = decoSet.find();

    expect(allDecorations.length).toBe(9);

    const matched = allDecorations.filter((d: any) =>
      String(d.type?.attrs?.class || '').includes('isolated-match')
    );
    const dimmed = allDecorations.filter((d: any) => !d.type?.attrs?.class);

    expect(matched.length).toBe(5);
    expect(matched.every((d: any) => d.type?.attrs?.['data-speaker'] === 'ASSISTANT')).toBe(true);
    expect(dimmed.length).toBe(4);
    expect(dimmed.every((d: any) => d.type?.attrs?.['data-speaker'] === 'DETECTIVE')).toBe(true);
  });

  it('clears all decorations when isolatedCharacter is null', () => {
    const doc = buildSampleDoc();
    const decoSet = buildVoiceIsolatorDecorations(doc, null);
    expect(decoSet.find()).toHaveLength(0);
  });
});
