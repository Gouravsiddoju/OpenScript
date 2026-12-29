export const LOCAL_TOKEN_PREFIX = 'local-token-';

export type EmailAuthMode = 'login' | 'register';

export interface AuthUserPayload {
  id: string;
  email: string;
  displayName?: string;
  role?: string;
  studio?: string;
  color?: string;
}

export interface EmailAuthResponse {
  user: AuthUserPayload;
  token: string;
  message?: string;
}

/**
 * Returns true if the token was minted by the client-side local/demo auth helper.
 */
export function isLocalAuthToken(token: string | null | undefined): boolean {
  return typeof token === 'string' && token.startsWith(LOCAL_TOKEN_PREFIX);
}

/**
 * Local/demo fallback is strictly opt-in via build/env configuration so deployed
 * environments never silently issue unverified `local-token-*` sessions.
 */
export function isLocalDemoModeEnabled(
  env: Record<string, unknown> | undefined = (import.meta as any)?.env
): boolean {
  if (!env) return false;
  return env.VITE_LOCAL_DEMO_MODE === 'true' || env.VITE_ENABLE_LOCAL_AUTH === 'true';
}

/**
 * Sanitizes the persisted auth token on startup so stale `local-token-*` values
 * cannot bypass the login gate when intentional local/demo mode is disabled.
 */
export function getInitialAuthToken(
  storedToken: string | null | undefined,
  env: Record<string, unknown> | undefined = (import.meta as any)?.env
): string | null {
  if (!storedToken || !storedToken.trim()) return null;
  if (isLocalAuthToken(storedToken) && !isLocalDemoModeEnabled(env)) {
    return null;
  }
  return storedToken;
}

/**
 * Verifies sessions against `/api/v1/auth/me` whenever running normally; skips
 * the server check only for intentional local/demo mode tokens.
 */
export function shouldVerifySessionWithServer(
  token: string | null | undefined,
  env: Record<string, unknown> | undefined = (import.meta as any)?.env
): boolean {
  if (!token || !token.trim()) return false;
  if (isLocalAuthToken(token) && isLocalDemoModeEnabled(env)) {
    return false;
  }
  return true;
}

function formatApiErrorMessage(status: number, errData: any): string {
  if (errData?.error && typeof errData.error === 'string') {
    let errorMsg = errData.error;
    if (errData.details?.fieldErrors && typeof errData.details.fieldErrors === 'object') {
      const details = Object.entries(errData.details.fieldErrors)
        .map(([field, msgs]) => `${field}: ${Array.isArray(msgs) ? msgs.join(', ') : String(msgs)}`)
        .join('; ');
      if (details) errorMsg = `${errorMsg} (${details})`;
    }
    if (status === 409 || errorMsg.includes('already exists')) {
      return 'An account with this email already exists. Please switch to "Sign In" to continue.';
    }
    return errorMsg;
  }

  if (status === 409) {
    return 'An account with this email already exists. Please switch to "Sign In" to continue.';
  }
  if (status === 429) {
    return 'Too many sign-in attempts. Please wait a moment and try again.';
  }
  if (status >= 500) {
    return `The authentication service is temporarily unavailable (HTTP ${status}). Please try again in a moment.`;
  }
  return `Sign-in failed (HTTP ${status}). Please verify your credentials and try again.`;
}

/**
 * Authenticates via `/api/v1/auth/login` or `/api/v1/auth/register` and throws an
 * explicit, user-facing error on network failures, non-OK HTTP statuses, or incomplete payloads.
 */
export async function authenticateWithApi(params: {
  mode: EmailAuthMode;
  email: string;
  password: string;
  displayName?: string;
  acceptedTerms?: boolean;
  fetchFn?: typeof fetch;
}): Promise<EmailAuthResponse> {
  const { mode, email, password, displayName = '', acceptedTerms, fetchFn = fetch } = params;
  const endpoint = mode === 'login' ? '/api/v1/auth/login' : '/api/v1/auth/register';
  const payload =
    mode === 'login'
      ? { email: email.trim(), password }
      : { displayName: displayName.trim(), email: email.trim(), password, ...(acceptedTerms !== undefined ? { acceptedTerms } : {}) };

  let res: Response;
  try {
    res = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(
      'Unable to reach the authentication service. Please check your connection and try again.'
    );
  }

  const parsed = await res.json().catch(() => null);

  if (!res.ok) {
    throw new Error(formatApiErrorMessage(res.status, parsed));
  }

  if (!parsed?.user || typeof parsed?.token !== 'string' || !parsed.token.trim()) {
    throw new Error(
      'Authentication service returned an incomplete session response. Please try again.'
    );
  }

  return parsed as EmailAuthResponse;
}
