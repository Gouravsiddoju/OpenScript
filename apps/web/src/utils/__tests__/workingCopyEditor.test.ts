import { describe, expect, it } from 'vitest';
import { createScreenplayBlock } from '@openscript/screenplay-schema';
import { editorJsonToWorkingBlocks, workingCopyHtml } from '../workingCopyEditor';

const sceneId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

describe('working copy editor conversion', () => {
  it('keeps scene identity and escapes screenplay text in the paper', () => {
    const heading = createScreenplayBlock({ id: crypto.randomUUID(), type: 'sceneHeading', sceneId, sceneNumber: '12', text: 'INT. A & B - DAY' });
    const html = workingCopyHtml([heading]);
    expect(html).toContain(`data-scene-id="${sceneId}"`);
    expect(html).toContain('data-scene-number="12"');
    expect(html).toContain('A &amp; B');
    const blocks = editorJsonToWorkingBlocks({ content: [{ type: 'sceneHeading', attrs: { sceneId, sceneNumber: '12' }, content: [{ type: 'text', text: heading.text }] }] }, [heading]);
    expect(blocks[0].sceneId).toBe(sceneId);
    expect(blocks[0].id).toBe(heading.id);
  });

  it('preserves inline formatting when a scene is edited', () => {
    const block = createScreenplayBlock({ id: crypto.randomUUID(), type: 'action', text: 'Door opens', marks: [{ type: 'bold', from: 0, to: 4 }] });
    expect(workingCopyHtml([block])).toContain('<strong>Door</strong>');
    const blocks = editorJsonToWorkingBlocks({ content: [{ type: 'action', content: [
      { type: 'text', text: 'Door', marks: [{ type: 'bold' }] }, { type: 'text', text: ' closes' },
    ] }] }, [block]);
    expect(blocks[0].text).toBe('Door closes');
    expect(blocks[0].marks).toEqual([{ type: 'bold', from: 0, to: 4 }]);
  });
});
