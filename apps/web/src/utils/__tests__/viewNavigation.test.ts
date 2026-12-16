import { describe, it, expect } from 'vitest';
import {
  isDashboardLocation,
  hasExplicitEditorTarget,
  resolveInitialView,
  buildDashboardUrl,
  buildEditorUrl,
  CURRENT_VIEW_STORAGE_KEY,
} from '../viewNavigation';

describe('Issues #60 & #51: Preserve Dashboard view across browser refresh', () => {
  it('identifies explicit dashboard routes from pathname or ?view=dashboard query', () => {
    expect(isDashboardLocation('/projects', '')).toBe(true);
    expect(isDashboardLocation('/projects/', '')).toBe(true);
    expect(isDashboardLocation('/', '?view=dashboard')).toBe(true);
    expect(isDashboardLocation('/', '?doc=123&view=dashboard')).toBe(true);
    expect(isDashboardLocation('/', '?doc=123')).toBe(false);
    expect(isDashboardLocation('/', '')).toBe(false);
  });

  it('defaults to the Project Dashboard on fresh root/login visits without an explicit editor target', () => {
    expect(
      resolveInitialView({
        pathname: '/',
        search: '',
        storedView: null,
      })
    ).toBe('dashboard');

    expect(
      resolveInitialView({
        pathname: '/login',
        search: '',
        storedView: null,
      })
    ).toBe('dashboard');

    expect(hasExplicitEditorTarget('/', '')).toBe(false);
    expect(hasExplicitEditorTarget('/login', '')).toBe(false);
    expect(hasExplicitEditorTarget('/', '?doc=abc-123')).toBe(true);
    expect(hasExplicitEditorTarget('/join/proj-1', '')).toBe(true);
  });

  it('keeps the user on the Project Dashboard on refresh when dashboard URL or stored view is active', () => {
    expect(
      resolveInitialView({
        pathname: '/',
        search: '?view=dashboard',
        storedView: 'editor',
      })
    ).toBe('dashboard');

    expect(
      resolveInitialView({
        pathname: '/projects',
        search: '',
        storedView: null,
      })
    ).toBe('dashboard');

    expect(
      resolveInitialView({
        pathname: '/',
        search: '',
        storedView: 'dashboard',
      })
    ).toBe('dashboard');
  });

  it('opens editor for explicit document links, /join invites, or password reset tokens', () => {
    expect(
      resolveInitialView({
        pathname: '/',
        search: '?doc=project-abc-123',
        storedView: 'dashboard',
      })
    ).toBe('editor');

    expect(
      resolveInitialView({
        pathname: '/join/project-abc-123',
        search: '',
        storedView: 'dashboard',
      })
    ).toBe('editor');

    expect(
      resolveInitialView({
        pathname: '/projects',
        search: '?resetToken=tok-xyz',
        storedView: 'dashboard',
      })
    ).toBe('editor');
  });

  it('builds clean dashboard and editor URLs without ghost parameters', () => {
    const dashUrl = buildDashboardUrl('http://localhost:5173/?doc=abc-123');
    expect(dashUrl).toBe('http://localhost:5173/?view=dashboard');

    const editorUrl = buildEditorUrl('http://localhost:5173/projects?view=dashboard', 'xyz-789');
    expect(editorUrl).toBe('http://localhost:5173/?doc=xyz-789');

    expect(CURRENT_VIEW_STORAGE_KEY).toBe('openscript_current_view');
  });
});
