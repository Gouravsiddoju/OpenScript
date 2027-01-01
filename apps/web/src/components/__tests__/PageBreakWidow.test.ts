import { describe, expect, it } from 'vitest';
import { shouldMoveBlockToNextPageForWidow } from '../ScreenplayEditor';

describe('ScreenplayEditor character widow protection', () => {
  it('moves a character cue to the next page when its dialogue would overflow the page', () => {
    expect(
      shouldMoveBlockToNextPageForWidow({
        typeName: 'character',
        blockLines: 2,
        accumulatedLines: 52,
        pageLineBudget: 54,
        followingBlocks: [{ typeName: 'dialogue', text: 'No, nenu mundu chusanu.' }],
      })
    ).toBe(true);
  });

  it('keeps a character cue + parenthetical + short dialogue on the current page when they fit', () => {
    expect(
      shouldMoveBlockToNextPageForWidow({
        typeName: 'character',
        blockLines: 2,
        accumulatedLines: 45,
        pageLineBudget: 54,
        followingBlocks: [
          { typeName: 'parenthetical', text: '(softly)' },
          { typeName: 'dialogue', text: 'Hello.' },
        ],
      })
    ).toBe(false);
  });

  it('never breaks at the very top of a fresh page', () => {
    expect(
      shouldMoveBlockToNextPageForWidow({
        typeName: 'character',
        blockLines: 2,
        accumulatedLines: 0,
        pageLineBudget: 54,
        followingBlocks: [{ typeName: 'dialogue', text: 'Line.' }],
      })
    ).toBe(false);
  });

  it('moves a scene heading to the next page when fewer than 3 lines remain below it', () => {
    expect(
      shouldMoveBlockToNextPageForWidow({
        typeName: 'sceneHeading',
        blockLines: 3,
        accumulatedLines: 49,
        pageLineBudget: 54,
      })
    ).toBe(true);
  });
});
