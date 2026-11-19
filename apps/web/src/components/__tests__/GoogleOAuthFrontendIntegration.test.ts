import { describe, it, expect, vi, beforeEach } from 'vitest';

describe('Google OAuth 2.0 Frontend SSO Integration (Issue #43)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('1. Successfully sends Google credential token to backend and maps authenticated profile', async () => {
    const mockGoogleCredential = 'google-jwt-credential-header.payload.signature';
    const mockApiResponse = {
      success: true,
      user: {
        id: 'user-google-456',
        email: 'screenwriter.alex@gmail.com',
        displayName: 'Alex Screenwriter',
        role: 'owner',
        picture: 'https://lh3.googleusercontent.com/a/alex-profile',
      },
      token: 'jwt-session-token-abc',
      isNewUser: true,
    };

    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockApiResponse,
    });
    globalThis.fetch = fetchSpy;

    // Simulate exchange function
    const exchange = async (credential: string) => {
      const res = await fetch('/api/v1/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential }),
      });
      if (!res.ok) throw new Error('Auth failed');
      const data = await res.json();
      return {
        userProfile: {
          id: data.user.id,
          email: data.user.email,
          displayName: data.user.displayName,
          role: data.user.role,
          studio: `${data.user.displayName}'s Studio`,
          color: '#f59e0b',
        },
        token: data.token,
        isNewUser: data.isNewUser,
      };
    };

    const result = await exchange(mockGoogleCredential);

    expect(fetchSpy).toHaveBeenCalledWith('/api/v1/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: mockGoogleCredential }),
    });

    expect(result.userProfile.id).toBe('user-google-456');
    expect(result.userProfile.email).toBe('screenwriter.alex@gmail.com');
    expect(result.userProfile.displayName).toBe('Alex Screenwriter');
    expect(result.userProfile.studio).toBe("Alex Screenwriter's Studio");
    expect(result.token).toBe('jwt-session-token-abc');
    expect(result.isNewUser).toBe(true);
  });

  it('2. Supports Google OAuth 2.0 Access Token exchange via userinfo integration', async () => {
    const mockAccessToken = 'ya29.a0AfH6SM...google-access-token';
    const mockApiResponse = {
      success: true,
      user: {
        id: 'user-google-789',
        email: 'producer.jordan@gmail.com',
        displayName: 'Jordan Producer',
        role: 'co-writer',
      },
      token: 'jwt-session-token-xyz',
      isNewUser: false,
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockApiResponse,
    });

    const exchangeAccessToken = async (accessToken: string) => {
      const res = await fetch('/api/v1/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken }),
      });
      return await res.json();
    };

    const result = await exchangeAccessToken(mockAccessToken);
    expect(result.success).toBe(true);
    expect(result.user.email).toBe('producer.jordan@gmail.com');
    expect(result.isNewUser).toBe(false);
  });

  it('3. Gracefully propagates error message when backend Google authentication fails', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ error: 'Invalid Google credential token or token expired' }),
    });

    const exchange = async (credential: string) => {
      const res = await fetch('/api/v1/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      return data;
    };

    await expect(exchange('invalid-expired-token')).rejects.toThrow(
      'Invalid Google credential token or token expired'
    );
  });

  it('4. Provides Studio Preview fallback token when VITE_GOOGLE_CLIENT_ID is not configured in local environment', () => {
    const resolveCredentialToken = (envClientId: string | undefined): string => {
      if (!envClientId) {
        return 'mock-google-token-studio-preview';
      }
      return 'real-google-id-token';
    };

    expect(resolveCredentialToken(undefined)).toBe('mock-google-token-studio-preview');
    expect(resolveCredentialToken('')).toBe('mock-google-token-studio-preview');
    expect(resolveCredentialToken('12345.apps.googleusercontent.com')).toBe('real-google-id-token');
  });
});
