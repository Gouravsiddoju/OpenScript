import { describe, expect, it } from 'vitest';
import { resolveProjectRevision } from '../projectOpenRevision';

describe('resolveProjectRevision', () => {
  it('prefers the authoritative server revision over a stale local cache', () => {
    expect(resolveProjectRevision(12, '4')).toBe(12);
    expect(resolveProjectRevision(4, '12')).toBe(4);
  });

  it('uses a valid cached revision when the server does not provide one', () => {
    expect(resolveProjectRevision(undefined, '7')).toBe(7);
    expect(resolveProjectRevision(null, '3')).toBe(3);
  });

  it('falls back to revision 1 for invalid or non-positive values', () => {
    expect(resolveProjectRevision(undefined, null)).toBe(1);
    expect(resolveProjectRevision(0, '0')).toBe(1);
    expect(resolveProjectRevision(-2, 'invalid')).toBe(1);
    expect(resolveProjectRevision(2.5, '1.2')).toBe(1);
  });
});
