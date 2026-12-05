import { describe, expect, it, vi } from 'vitest';
import { persistImportedProjectBeforeActivation } from '../importedProjectActivation';

describe('imported project activation ordering', () => {
  it('registers the project and saves its document before activation', async () => {
    const order: string[] = [];
    await persistImportedProjectBeforeActivation({
      isAuthenticated: true,
      registerProject: async () => { order.push('project'); },
      saveInitialDocument: async () => { order.push('document'); },
      activate: () => { order.push('activate'); },
    });

    expect(order).toEqual(['project', 'document', 'activate']);
  });

  it('does not activate when backend registration fails', async () => {
    const activate = vi.fn();
    await expect(persistImportedProjectBeforeActivation({
      isAuthenticated: true,
      registerProject: async () => { throw new Error('registration failed'); },
      saveInitialDocument: async () => undefined,
      activate,
    })).rejects.toThrow('registration failed');

    expect(activate).not.toHaveBeenCalled();
  });

  it('does not activate when the initial document save fails', async () => {
    const activate = vi.fn();
    await expect(persistImportedProjectBeforeActivation({
      isAuthenticated: true,
      registerProject: async () => undefined,
      saveInitialDocument: async () => { throw new Error('document save failed'); },
      activate,
    })).rejects.toThrow('document save failed');

    expect(activate).not.toHaveBeenCalled();
  });

  it('activates local projects without backend requests when unauthenticated', async () => {
    const registerProject = vi.fn(async () => undefined);
    const saveInitialDocument = vi.fn(async () => undefined);
    const activate = vi.fn();
    await persistImportedProjectBeforeActivation({
      isAuthenticated: false,
      registerProject,
      saveInitialDocument,
      activate,
    });

    expect(registerProject).not.toHaveBeenCalled();
    expect(saveInitialDocument).not.toHaveBeenCalled();
    expect(activate).toHaveBeenCalledOnce();
  });
});
