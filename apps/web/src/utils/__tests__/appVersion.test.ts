import { describe, expect, it } from 'vitest';
import { compareSemver, evaluateClientVersionStatus } from '@openscript/screenplay-schema';

describe('Controlled App Version Management', () => {
  it('compares semantic versions accurately', () => {
    expect(compareSemver('0.3.0', '0.3.0')).toBe(0);
    expect(compareSemver('0.3.1', '0.3.0')).toBe(1);
    expect(compareSemver('0.2.9', '0.3.0')).toBe(-1);
    expect(compareSemver('1.0.0', '0.9.9')).toBe(1);
  });

  it('flags update_required when client is below minSupportedClientVersion', () => {
    expect(evaluateClientVersionStatus('0.2.5', '0.3.1', '0.3.0')).toBe('update_required');
  });

  it('flags update_available when client is at/above minSupportedClientVersion but behind server', () => {
    expect(evaluateClientVersionStatus('0.3.0', '0.3.1', '0.3.0')).toBe('update_available');
  });

  it('returns current when client matches or exceeds serverVersion', () => {
    expect(evaluateClientVersionStatus('0.3.0', '0.3.0', '0.3.0')).toBe('current');
  });
});
