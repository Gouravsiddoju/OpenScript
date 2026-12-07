import { describe, expect, it } from 'vitest';
import { parseAllowedCorsOrigins, getValidatedCorsOrigins } from '../utils/cors';

describe('parseAllowedCorsOrigins', () => {
  const defaults = [
    'http://localhost:5173',
    'https://dev-openscript.ssnpictures.in',
    'https://openscript-dev.pages.dev',
  ];

  describe('Missing configuration', () => {
    it('returns safe defaults when raw is undefined', () => {
      const result = parseAllowedCorsOrigins(undefined);
      expect(result.origins).toEqual(defaults);
      expect(result.errors).toEqual([]);
    });

    it('returns safe defaults when raw is empty string', () => {
      const result = parseAllowedCorsOrigins('');
      expect(result.origins).toEqual(defaults);
      expect(result.errors).toEqual([]);
    });

    it('returns safe defaults when raw is whitespace only', () => {
      const result = parseAllowedCorsOrigins('   ');
      expect(result.origins).toEqual(defaults);
      expect(result.errors).toEqual([]);
    });
  });

  describe('Valid custom HTTPS domain', () => {
    it('accepts a valid HTTPS origin', () => {
      const result = parseAllowedCorsOrigins('https://example.com');
      expect(result.origins).toEqual(['https://example.com']);
      expect(result.errors).toEqual([]);
    });

    it('accepts a valid HTTPS origin with custom port', () => {
      const result = parseAllowedCorsOrigins('https://example.com:8443');
      expect(result.origins).toEqual(['https://example.com:8443']);
      expect(result.errors).toEqual([]);
    });

    it('accepts a valid HTTP origin for localhost', () => {
      const result = parseAllowedCorsOrigins('http://localhost:3000');
      expect(result.origins).toEqual(['http://localhost:3000']);
      expect(result.errors).toEqual([]);
    });
  });

  describe('Multiple comma-separated origins', () => {
    it('parses multiple valid origins', () => {
      const result = parseAllowedCorsOrigins('https://a.com,https://b.com');
      expect(result.origins.sort()).toEqual(['https://a.com', 'https://b.com']);
      expect(result.errors).toEqual([]);
    });

    it('handles multiple origins with trailing comma', () => {
      const result = parseAllowedCorsOrigins('https://a.com,https://b.com,');
      expect(result.origins.sort()).toEqual(['https://a.com', 'https://b.com']);
      expect(result.errors).toEqual([]);
    });
  });

  describe('Whitespace normalization', () => {
    it('trims whitespace around origins', () => {
      const result = parseAllowedCorsOrigins('  https://a.com , https://b.com  ');
      expect(result.origins.sort()).toEqual(['https://a.com', 'https://b.com']);
      expect(result.errors).toEqual([]);
    });

    it('handles newlines and tabs', () => {
      const result = parseAllowedCorsOrigins('\thttps://a.com\n,\nhttps://b.com\t');
      expect(result.origins.sort()).toEqual(['https://a.com', 'https://b.com']);
      expect(result.errors).toEqual([]);
    });
  });

  describe('Duplicate origins', () => {
    it('deduplicates identical origins', () => {
      const result = parseAllowedCorsOrigins('https://example.com,https://example.com');
      expect(result.origins).toEqual(['https://example.com']);
      expect(result.errors).toEqual([]);
    });

    it('deduplicates case-sensitive identical origins', () => {
      const result = parseAllowedCorsOrigins('https://example.com,https://EXAMPLE.COM');
      expect(result.origins.length).toBe(1);
      expect(result.errors).toEqual([]);
    });

    it('deduplicates after normalization (trailing slash)', () => {
      const result = parseAllowedCorsOrigins('https://example.com/,https://example.com');
      expect(result.origins).toEqual(['https://example.com']);
      expect(result.errors).toEqual([]);
    });
  });

  describe('Wildcard rejection', () => {
    it('rejects wildcard (*) origin', () => {
      const result = parseAllowedCorsOrigins('*');
      expect(result.origins).toEqual([]);
      expect(result.errors).toContain('Wildcard origin (*) is not allowed when credentials are enabled');
    });

    it('rejects wildcard mixed with valid origins', () => {
      const result = parseAllowedCorsOrigins('https://valid.com,*');
      expect(result.origins).toEqual([]);
      expect(result.errors).toContain('Wildcard origin (*) is not allowed when credentials are enabled');
    });

    it('rejects wildcard hostname (subdomain wildcard)', () => {
      const result = parseAllowedCorsOrigins('https://*.example.com');
      expect(result.origins).toEqual([]);
      expect(result.errors).toContain('Wildcard hostname in origin "https://*.example.com" is not allowed');
    });

    it('rejects wildcard hostname mixed with valid origins', () => {
      const result = parseAllowedCorsOrigins('https://valid.com,https://*.evil.com');
      expect(result.origins).toEqual([]);
      expect(result.errors).toContain('Wildcard hostname in origin "https://*.evil.com" is not allowed');
    });
  });

  describe('Malformed URLs', () => {
    it('rejects completely invalid format', () => {
      const result = parseAllowedCorsOrigins('not-a-url');
      expect(result.origins).toEqual([]);
      expect(result.errors).toContain('Invalid origin format: "not-a-url"');
    });

    it('rejects missing protocol', () => {
      const result = parseAllowedCorsOrigins('example.com');
      expect(result.origins).toEqual([]);
      expect(result.errors).toContain('Invalid origin format: "example.com"');
    });

    it('rejects empty hostname', () => {
      const result = parseAllowedCorsOrigins('https://');
      expect(result.origins).toEqual([]);
      expect(result.errors).toContain('Invalid origin format: "https://"');
    });
  });

  describe('Unsupported protocols', () => {
    it('rejects ftp protocol', () => {
      const result = parseAllowedCorsOrigins('ftp://example.com');
      expect(result.origins).toEqual([]);
      expect(result.errors).toContain('Unsupported protocol in origin "ftp://example.com": only http and https are allowed');
    });

    it('rejects ws protocol', () => {
      const result = parseAllowedCorsOrigins('ws://example.com');
      expect(result.origins).toEqual([]);
      expect(result.errors).toContain('Unsupported protocol in origin "ws://example.com": only http and https are allowed');
    });

    it('rejects wss protocol', () => {
      const result = parseAllowedCorsOrigins('wss://example.com');
      expect(result.origins).toEqual([]);
      expect(result.errors).toContain('Unsupported protocol in origin "wss://example.com": only http and https are allowed');
    });

    it('rejects file protocol', () => {
      const result = parseAllowedCorsOrigins('file:///etc/passwd');
      expect(result.origins).toEqual([]);
      expect(result.errors).toContain('Unsupported protocol in origin "file:///etc/passwd": only http and https are allowed');
    });
  });

  describe('URLs with embedded credentials', () => {
    it('rejects username in URL', () => {
      const result = parseAllowedCorsOrigins('https://user@example.com');
      expect(result.origins).toEqual([]);
      expect(result.errors).toContain('Origin "https://user@example.com" contains embedded credentials which are not allowed');
    });

    it('rejects password in URL', () => {
      const result = parseAllowedCorsOrigins('https://user:pass@example.com');
      expect(result.origins).toEqual([]);
      expect(result.errors).toContain('Origin "https://user:pass@example.com" contains embedded credentials which are not allowed');
    });
  });

  describe('URLs containing paths, queries or fragments', () => {
    it('rejects non-root path', () => {
      const result = parseAllowedCorsOrigins('https://example.com/path');
      expect(result.origins).toEqual([]);
      expect(result.errors).toContain('Origin "https://example.com/path" contains a path which is not allowed');
    });

    it('rejects query string', () => {
      const result = parseAllowedCorsOrigins('https://example.com?query=1');
      expect(result.origins).toEqual([]);
      expect(result.errors).toContain('Origin "https://example.com?query=1" contains a query string which is not allowed');
    });

    it('rejects fragment', () => {
      const result = parseAllowedCorsOrigins('https://example.com#fragment');
      expect(result.origins).toEqual([]);
      expect(result.errors).toContain('Origin "https://example.com#fragment" contains a fragment which is not allowed');
    });

    it('rejects path with query and fragment', () => {
      const result = parseAllowedCorsOrigins('https://example.com/path?query=1#frag');
      expect(result.origins).toEqual([]);
      expect(result.errors.length).toBeGreaterThan(0);
    });
  });
});

describe('getValidatedCorsOrigins', () => {
  it('returns origins for valid configuration', () => {
    const origins = getValidatedCorsOrigins('https://example.com');
    expect(origins).toEqual(['https://example.com']);
  });

  it('throws on invalid configuration', () => {
    expect(() => getValidatedCorsOrigins('*')).toThrow('CORS_ORIGIN configuration invalid');
  });

  it('throws on malformed URL', () => {
    expect(() => getValidatedCorsOrigins('invalid')).toThrow('CORS_ORIGIN configuration invalid');
  });

  it('returns defaults for undefined', () => {
    const origins = getValidatedCorsOrigins(undefined);
    expect(origins).toEqual([
      'http://localhost:5173',
      'https://dev-openscript.ssnpictures.in',
      'https://openscript-dev.pages.dev',
    ]);
  });
});