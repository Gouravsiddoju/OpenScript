import { describe, expect, it } from 'vitest';
import { containsOversizedArray, MAX_SCREENPLAY_ARRAY_ITEMS } from '../utils/requestBounds';

describe('containsOversizedArray', () => {
  it('allows arrays at the configured limit', () => {
    expect(containsOversizedArray({ content: Array(MAX_SCREENPLAY_ARRAY_ITEMS).fill(null) })).toBe(false);
  });

  it('rejects arrays larger than the configured limit', () => {
    expect(containsOversizedArray({ content: Array(MAX_SCREENPLAY_ARRAY_ITEMS + 1).fill(null) })).toBe(true);
  });

  it('checks nested arrays as well as top-level arrays', () => {
    expect(containsOversizedArray({ metadata: { writersRoom: { characters: Array(3).fill(null) } } }, 2)).toBe(true);
  });

  it('accepts nested arrays within the configured limit', () => {
    expect(containsOversizedArray({ metadata: { writersRoom: { characters: Array(2).fill(null) } } }, 2)).toBe(false);
  });
});
