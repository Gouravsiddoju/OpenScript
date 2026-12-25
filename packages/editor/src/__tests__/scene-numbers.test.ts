import { describe, expect, it } from 'vitest';
import { getSchema, Node } from '@tiptap/core';
import { screenplayNodes } from '../nodes';
import { sceneNumberDecorations } from '../extensions/sceneNumbers';

describe('scene number decorations', () => {
  it('numbers unnumbered headings and preserves production numbers without changing content', () => {
    const schema = getSchema([
      Node.create({ name: 'doc', topNode: true, content: 'block+' }),
      Node.create({ name: 'text', group: 'inline' }),
      ...screenplayNodes,
    ]);
    const heading = (text: string, sceneNumber?: string) =>
      schema.nodes.sceneHeading.create({ sceneNumber }, schema.text(text));
    const doc = schema.nodes.doc.create(null, [
      heading('INT. ROOM - DAY'),
      schema.nodes.action.create(null, schema.text('A door opens.')),
      heading('EXT. STREET - NIGHT', '2A'),
      heading('INT. CAR - NIGHT'),
    ]);
    const before = doc.toJSON();
    const keys = sceneNumberDecorations(doc).find().map((decoration) => decoration.spec.key);
    expect(keys).toEqual(['scene-number-1-1', 'scene-number-2-2A', 'scene-number-3-3']);
    expect(doc.toJSON()).toEqual(before);
  });
});
