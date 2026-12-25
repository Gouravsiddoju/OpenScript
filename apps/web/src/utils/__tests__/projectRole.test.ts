import { describe, expect, it } from 'vitest';
import { parseProjectRole, resolveProjectRole, VerifiedProjectRole } from '../projectRole';

describe('project role', () => {
  const verified: VerifiedProjectRole = { documentId: 'script-a', token: 'session-a', role: 'co-writer' };

  it('uses the verified role for the current script and session', () => {
    expect(resolveProjectRole(verified, 'script-a', 'session-a')).toBe('co-writer');
    expect(resolveProjectRole({ ...verified, role: 'owner' }, 'script-a', 'session-a')).toBe('owner');
  });

  it('defaults to read-only before verification or after switching scripts or sessions', () => {
    expect(resolveProjectRole(null, 'script-a', 'session-a')).toBe('reader');
    expect(resolveProjectRole(verified, 'script-b', 'session-a')).toBe('reader');
    expect(resolveProjectRole(verified, 'script-a', 'session-b')).toBe('reader');
  });

  it('rejects missing and platform roles', () => {
    expect(parseProjectRole(undefined)).toBeNull();
    expect(parseProjectRole('super_admin')).toBeNull();
    expect(parseProjectRole('commenter')).toBe('commenter');
  });
});
