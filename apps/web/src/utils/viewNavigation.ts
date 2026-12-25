export type ActiveAppView = 'editor' | 'dashboard';

export const CURRENT_VIEW_STORAGE_KEY = 'openscript_current_view';

export function canAutosaveDocument(options: {
  isAuthenticated: boolean;
  workspaceReconciled: boolean;
  documentHydrated: boolean;
}): boolean {
  return !options.isAuthenticated || (options.workspaceReconciled && options.documentHydrated);
}

export function getExplicitDocumentTarget(pathname: string, search: string): string | null {
  const params = new URLSearchParams(search || '');
  const queryTarget =
    params.get('doc') ||
    params.get('documentId') ||
    params.get('id') ||
    params.get('docId');
  if (queryTarget?.trim()) return queryTarget.trim();

  const pathParts = (pathname || '/').split('/').filter(Boolean);
  if (
    pathParts.length >= 2 &&
    (pathParts[0] === 'join' || pathParts[0] === 'doc' || pathParts[0] === 'docs') &&
    pathParts[1].trim()
  ) {
    return pathParts[1].trim();
  }

  return null;
}

/**
 * Checks whether the current browser pathname or query string explicitly targets the Project Dashboard.
 */
export function isDashboardLocation(pathname: string, search: string): boolean {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  if (cleanPath === '/projects') {
    return true;
  }
  try {
    const params = new URLSearchParams(search || '');
    return params.get('view') === 'dashboard';
  } catch {
    return false;
  }
}

/**
 * Resolves the initial workspace view on mount/reload, keeping users on the Project Dashboard
 * across browser refreshes unless they explicitly navigated to a document, invite, or password reset link.
 */
export function hasExplicitEditorTarget(pathname: string, search: string): boolean {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search || '');

  const pathParts = cleanPath.split('/').filter(Boolean);
  if (
    pathParts.length >= 2 &&
    (pathParts[0] === 'join' || pathParts[0] === 'doc' || pathParts[0] === 'docs')
  ) {
    return true;
  }

  return Boolean(
    params.get('doc') ||
    params.get('documentId') ||
    params.get('id') ||
    params.get('docId') ||
    params.get('view') === 'editor'
  );
}

/**
 * Resolves the initial workspace view on mount/reload, keeping users on the Project Dashboard
 * by default unless they explicitly navigated to a document, invite, or password reset link,
 * or previously had the editor active.
 */
export function resolveInitialView(options: {
  pathname: string;
  search: string;
  storedView?: string | null;
}): ActiveAppView {
  const { pathname, search, storedView } = options;
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search || '');

  if (params.get('resetToken') || params.get('token')) {
    return 'editor';
  }

  if (isDashboardLocation(cleanPath, search)) {
    return 'dashboard';
  }

  if (hasExplicitEditorTarget(cleanPath, search)) {
    return 'editor';
  }

  return storedView === 'editor' ? 'editor' : 'dashboard';
}

/**
 * Builds the canonical URL for the Project Dashboard view (`?view=dashboard`).
 */
export function buildDashboardUrl(href: string): string {
  const url = new URL(href);
  if (url.pathname !== '/projects') {
    url.pathname = '/';
  }
  url.searchParams.set('view', 'dashboard');
  for (const key of ['doc', 'documentId', 'id', 'docId', 'join', 'resetToken', 'token']) {
    url.searchParams.delete(key);
  }
  return url.toString();
}

/**
 * Builds the canonical URL for the Screenplay Editor view (`?doc=<documentId>`).
 */
export function buildEditorUrl(href: string, documentId: string): string {
  const url = new URL(href);
  if (url.pathname === '/projects') {
    url.pathname = '/';
  }
  url.searchParams.delete('view');
  if (documentId) {
    url.searchParams.set('doc', documentId);
  }
  return url.toString();
}
