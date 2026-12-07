const ADMIN_TARGET_STORAGE_KEY = 'openscript_admin_target';
const ADMIN_SCOPE_STORAGE_KEY = 'openscript_admin_scope';

export function getStoredAdminTarget(): string | null {
  try {
    return localStorage.getItem(ADMIN_TARGET_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function getStoredAdminScope(): 'all' | 'scoped' | null {
  try {
    const val = localStorage.getItem(ADMIN_SCOPE_STORAGE_KEY);
    return val === 'all' || val === 'scoped' ? val : null;
  } catch {
    return null;
  }
}

export function setStoredAdminSession(targetEnv: string, scope: 'all' | 'scoped' = 'scoped'): void {
  try {
    if (targetEnv) {
      localStorage.setItem(ADMIN_TARGET_STORAGE_KEY, targetEnv);
    }
    localStorage.setItem(ADMIN_SCOPE_STORAGE_KEY, scope);
  } catch {}
}

export function clearStoredAdminSession(): void {
  try {
    localStorage.removeItem(ADMIN_TARGET_STORAGE_KEY);
    localStorage.removeItem(ADMIN_SCOPE_STORAGE_KEY);
  } catch {}
}

export function buildAdminHeaders(
  authToken: string,
  targetEnv?: string | null,
  extra?: HeadersInit
): Headers {
  const headers = new Headers(extra);
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  if (targetEnv && targetEnv.trim()) {
    headers.set('X-Admin-Target', targetEnv.trim());
  }
  return headers;
}

export async function adminFetch(
  input: string,
  authToken: string,
  targetEnv?: string | null,
  init: RequestInit = {}
): Promise<Response> {
  const headers = buildAdminHeaders(authToken, targetEnv, init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
