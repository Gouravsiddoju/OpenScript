import { describe, expect, it, vi } from 'vitest';
import { serializeFdx } from '@openscript/fdx';
import { blocksToFountainText, generateScreenplayPdfDoc, htmlToBlocks } from '../exporter';
import {
  readRevisionMarksVisibility,
  REVISION_MARKS_VISIBILITY_KEY,
  writeRevisionMarksVisibility,
} from '../revisionMarksVisibility';

function createStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
}

describe('local revision marks visibility preference', () => {
  it('defaults to visible and restores the saved ON or OFF state', () => {
    const storage = createStorage();
    expect(readRevisionMarksVisibility(storage)).toBe(true);

    expect(writeRevisionMarksVisibility(storage, false)).toBe(true);
    expect(readRevisionMarksVisibility(storage)).toBe(false);
    expect(writeRevisionMarksVisibility(storage, true)).toBe(true);
    expect(readRevisionMarksVisibility(storage)).toBe(true);
  });

  it('defaults to visible for invalid preferences or unavailable browser storage', () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(readRevisionMarksVisibility(createStorage({ [REVISION_MARKS_VISIBILITY_KEY]: 'invalid' }))).toBe(true);
    expect(readRevisionMarksVisibility({ getItem: () => { throw new Error('storage unavailable'); } })).toBe(true);
    expect(writeRevisionMarksVisibility({ setItem: () => { throw new Error('storage unavailable'); } }, false)).toBe(false);
    expect(warning).toHaveBeenCalledTimes(2);
    warning.mockRestore();
  });

  it('keeps preferences isolated between separate browser storage contexts', () => {
    const firstCollaborator = createStorage();
    const secondCollaborator = createStorage();

    writeRevisionMarksVisibility(firstCollaborator, false);

    expect(readRevisionMarksVisibility(firstCollaborator)).toBe(false);
    expect(readRevisionMarksVisibility(secondCollaborator)).toBe(true);
  });

  it('leaves revision metadata, screenplay content, pagination, and exports unchanged', () => {
    const html = '<div class="script-scene-heading">INT. TEST ROOM - DAY</div><div class="revision-marker script-action" data-revision-mark="true" data-revision-color="blue">Revised action.</div>';
    const storage = createStorage();
    const metadata = { title: 'Revision Visibility Test', author: 'Writer' };
    const exportSnapshot = () => {
      const blocks = htmlToBlocks(html);
      const pdf = generateScreenplayPdfDoc({ blocks, metadata });
      return {
        blocks: blocks.map(({ type, text, revisionMark, revisionColor }) => ({
          type,
          text,
          revisionMark,
          revisionColor,
        })),
        fountain: blocksToFountainText(blocks, metadata),
        fdx: serializeFdx({ content: blocks, metadata }),
        pdf: {
          pages: pdf.getNumberOfPages(),
          width: pdf.internal.pageSize.getWidth(),
          height: pdf.internal.pageSize.getHeight(),
          output: pdf.output()
            .replace(/\/ID \[\s*<[^>]+>\s*<[^>]+>\s*\]/, '')
            .replace(/\/CreationDate \(D:[^)]+\)/, '/CreationDate (normalized)'),
        },
      };
    };

    const visibleExports = exportSnapshot();
    writeRevisionMarksVisibility(storage, false);
    const hiddenExports = exportSnapshot();
    writeRevisionMarksVisibility(storage, true);
    const restoredExports = exportSnapshot();

    expect(readRevisionMarksVisibility(storage)).toBe(true);
    expect(hiddenExports).toEqual(visibleExports);
    expect(restoredExports).toEqual(visibleExports);
    expect(visibleExports.blocks[1]).toMatchObject({
      text: 'Revised action.',
      revisionMark: true,
      revisionColor: 'blue',
    });
  });
});
