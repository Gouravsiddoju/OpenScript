import { describe, expect, it, vi } from 'vitest';
import { applyCollaborativeContentIfReady } from '../collabHydration';

describe('collaborative content replacement', () => {
  it('waits until the provider is synced', () => {
    const setContent = vi.fn();
    const lastAppliedRevision = { current: 0 };
    const didApply = applyCollaborativeContentIfReady({ editor: { commands: { setContent } }, collabProvider: { isSynced: false }, content: '<p>Fountain edit</p>', revision: 1, lastAppliedRevision });
    expect(didApply).toBe(false);
    expect(setContent).not.toHaveBeenCalled();
    expect(lastAppliedRevision.current).toBe(0);
  });

  it('writes pending Fountain content exactly once after sync', () => {
    const setContent = vi.fn();
    const lastAppliedRevision = { current: 0 };
    const params = { editor: { commands: { setContent } }, collabProvider: { isSynced: true }, content: '<p>Fountain edit</p>', revision: 1, lastAppliedRevision };
    expect(applyCollaborativeContentIfReady(params)).toBe(true);
    expect(applyCollaborativeContentIfReady(params)).toBe(false);
    expect(setContent).toHaveBeenCalledTimes(1);
    expect(setContent).toHaveBeenCalledWith('<p>Fountain edit</p>');
    expect(lastAppliedRevision.current).toBe(1);
  });

  it('never writes to a destroyed editor', () => {
    const setContent = vi.fn();
    const didApply = applyCollaborativeContentIfReady({ editor: { isDestroyed: true, commands: { setContent } }, collabProvider: { isSynced: true }, content: '<p>Fountain edit</p>', revision: 1, lastAppliedRevision: { current: 0 } });
    expect(didApply).toBe(false);
    expect(setContent).not.toHaveBeenCalled();
  });
});
