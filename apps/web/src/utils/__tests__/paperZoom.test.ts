import { describe, expect, it } from 'vitest';
import { fitZoom, LETTER_WIDTH, nextZoom, readPaperZoom, ZOOM_KEY } from '../paperZoom';

describe('screenplay view preferences', () => {
  it.each([['fit', 'fit'], ['100', 100], ['25', 25], ['200', 200], [null, 100],
    ['24', 100], ['201', 100], ['Infinity', 100], ['90.2', 100], ['broken', 100]] as const)(
    'restores %s as %s', (stored, expected) => {
      expect(readPaperZoom({ getItem: key => key === ZOOM_KEY ? stored : null })).toBe(expected);
    });
  it('still opens at normal size when storage is unavailable', () => {
    expect(readPaperZoom({ getItem() { throw new Error('unavailable'); } })).toBe(100);
  });
  it('fits the more constrained axis as the viewport resizes', () => {
    expect(fitZoom(1200, 560, LETTER_WIDTH)).toBe(53);
    expect(fitZoom(408, 900, LETTER_WIDTH)).toBe(50);
    expect(fitZoom(2800, 1400, LETTER_WIDTH)).toBe(132);
    expect(fitZoom(100, 100, LETTER_WIDTH)).toBe(25);
    expect(fitZoom(4000, 4000, LETTER_WIDTH)).toBe(200);
  });
  it('steps from the displayed fit scale and clamps manual zoom at both limits', () => {
    expect(nextZoom(53, 1)).toBe(63);
    expect(nextZoom(100, -1)).toBe(90);
    expect(nextZoom(30, -1)).toBe(25);
    expect(nextZoom(195, 1)).toBe(200);
  });
});
