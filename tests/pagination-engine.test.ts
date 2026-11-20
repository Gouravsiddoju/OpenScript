import { describe, it, expect } from 'vitest';
import { paginateScreenplay, calculateBlockHeightInLines } from '../packages/editor/src/pagination/engine';
import { createScreenplayBlock } from '../packages/screenplay-schema/src';

describe('Screenplay Pagination Engine & Industry Standards', () => {
  it('calculates proper line budgets for standard screenplay elements', () => {
    const heading = createScreenplayBlock({
      id: crypto.randomUUID(),
      type: 'sceneHeading',
      text: 'INT. SUBWAY STATION - NIGHT',
    });
    // Heading includes top spacing (3 lines)
    expect(calculateBlockHeightInLines(heading)).toBe(3);

    const character = createScreenplayBlock({
      id: crypto.randomUUID(),
      type: 'character',
      text: 'DETECTIVE ADAMS',
    });
    // Character cue includes top margin (2 lines)
    expect(calculateBlockHeightInLines(character)).toBe(2);

    const paren = createScreenplayBlock({
      id: crypto.randomUUID(),
      type: 'parenthetical',
      text: '(quietly)',
    });
    expect(calculateBlockHeightInLines(paren)).toBe(1);

    const dialogue = createScreenplayBlock({
      id: crypto.randomUUID(),
      type: 'dialogue',
      text: 'We found the fingerprint on the token machine.',
    });
    expect(calculateBlockHeightInLines(dialogue)).toBeGreaterThanOrEqual(1);

    const transition = createScreenplayBlock({
      id: crypto.randomUUID(),
      type: 'transition',
      text: 'CUT TO:',
    });
    expect(calculateBlockHeightInLines(transition)).toBe(2);
  });

  it('paginates short script within a single page', () => {
    const blocks = [
      createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'sceneHeading',
        text: 'EXT. BEACH - SUNSET',
      }),
      createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'action',
        text: 'Waves crash against the rocky shore.',
      }),
      createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'character',
        text: 'NORA',
      }),
      createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'dialogue',
        text: 'It is peaceful here.',
      }),
    ];

    const pages = paginateScreenplay(blocks);
    expect(pages.length).toBe(1);
    expect(pages[0].pageNumber).toBe(1);
    expect(pages[0].blocks.length).toBe(4);
  });

  it('protects scene headings from being orphaned at the bottom of a page', () => {
    const blocks = [];
    // 26 short action lines (each 2 lines = 52 lines out of 54 budget)
    for (let i = 0; i < 26; i++) {
      blocks.push(
        createScreenplayBlock({
          id: crypto.randomUUID(),
          type: 'action',
          text: `Action line description number ${i + 1}.`,
        })
      );
    }

    // Adding scene heading which takes 3 lines will exceed 54
    blocks.push(
      createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'sceneHeading',
        text: 'INT. VAULT - NIGHT',
      })
    );

    const pages = paginateScreenplay(blocks);
    expect(pages.length).toBe(2);
    // Heading pushed to start of page 2
    expect(pages[1].blocks[0].type).toBe('sceneHeading');
    expect(pages[1].blocks[0].text).toBe('INT. VAULT - NIGHT');
  });

  it('protects character cues from being orphaned at the bottom of a page', () => {
    const blocks = [];
    // 27 short action lines = 54 lines (fills the entire page budget)
    for (let i = 0; i < 27; i++) {
      blocks.push(
        createScreenplayBlock({
          id: crypto.randomUUID(),
          type: 'action',
          text: `Action line description number ${i + 1}.`,
        })
      );
    }

    // Now character arrives (2 lines) and exceeds page budget -> pushed to page 2
    blocks.push(
      createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'character',
        text: 'CHIEF GORDON',
      })
    );
    blocks.push(
      createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'dialogue',
        text: 'Turn on the bat signal now.',
      })
    );

    const pages = paginateScreenplay(blocks);
    expect(pages.length).toBe(2);
    // Page 2 should start with character cue
    expect(pages[1].blocks[0].type).toBe('character');
    expect(pages[1].blocks[0].text).toBe('CHIEF GORDON');
  });
});
