import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { acceptTerms } from '../App';

describe('Terms acceptance request (bodyless POST /api/v1/auth/accept-terms)', () => {
  const originalFetch = global.fetch;
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn();
    global.fetch = mockFetch as any;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('omits Content-Type header from bodyless accept-terms request', async () => {
    const mockRes = new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
    mockFetch.mockResolvedValue(mockRes);

    await acceptTerms('test-token-123');

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe('/api/v1/auth/accept-terms');
    expect(init?.method).toBe('POST');
    const headers = init?.headers as Record<string, string>;
    expect(headers['Authorization']).toBe('Bearer test-token-123');
    expect(headers['Content-Type']).toBeUndefined();
    expect(headers['content-type']).toBeUndefined();
  });

  it('sends only Authorization header with no body', async () => {
    const mockRes = new Response(JSON.stringify({ success: true }), { status: 200 });
    mockFetch.mockResolvedValue(mockRes);

    await acceptTerms('abc-token');

    const [, init] = mockFetch.mock.calls[0];
    const headers = init?.headers as Record<string, string>;
    expect(Object.keys(headers)).toEqual(['Authorization']);
    expect(init?.body).toBeUndefined();
  });

  it('returns success for authenticated request', async () => {
    const mockRes = new Response(JSON.stringify({ success: true }), { status: 200 });
    mockFetch.mockResolvedValue(mockRes);

    const res = await acceptTerms('valid-token');
    expect(res.status).toBe(200);
  });

  it('rejects unauthenticated requests', async () => {
    const mockRes = new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
    mockFetch.mockResolvedValue(mockRes);

    const res = await acceptTerms('');
    expect(res.status).toBe(401);
  });
});
