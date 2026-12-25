export interface CorsOriginValidationResult {
  origins: string[];
  errors: string[];
}

/**
 * Parses and validates a comma-separated CORS_ORIGIN configuration string.
 *
 * Rules:
 * - Parses comma-separated origins, trims whitespace, deduplicates
 * - Rejects wildcard entries (*) and wildcard hostnames (e.g., *.example.com)
 * - Accepts only explicit HTTP and HTTPS origins
 * - Validates using URL constructor
 * - Rejects embedded usernames, passwords, non-root paths, query strings, fragments
 * - Normalizes valid origins using URL.origin
 * - Preserves valid custom domains and ports for self-hosted installations
 * - Uses safe defaults when configuration is absent or blank
 * - Fails closed with clear errors when non-empty configuration contains invalid entries
 */
export function parseAllowedCorsOrigins(raw?: string): CorsOriginValidationResult {
  const errors: string[] = [];
  const originsSet = new Set<string>();

  const defaultOrigins = [
    'http://localhost:5173',
    'https://dev-openscript.ssnpictures.in',
    'https://openscript-dev.pages.dev',
  ];

  if (!raw || raw.trim() === '') {
    return { origins: defaultOrigins, errors: [] };
  }

  const parts = raw.split(',');
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;

    if (trimmed === '*') {
      errors.push('Wildcard origin (*) is not allowed when credentials are enabled');
      continue;
    }

    try {
      const url = new URL(trimmed);

      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        errors.push(`Unsupported protocol in origin "${trimmed}": only http and https are allowed`);
        continue;
      }

      if (url.username || url.password) {
        errors.push(`Origin "${trimmed}" contains embedded credentials which are not allowed`);
        continue;
      }

      if (url.pathname !== '/' && url.pathname !== '') {
        errors.push(`Origin "${trimmed}" contains a path which is not allowed`);
        continue;
      }

      if (url.search) {
        errors.push(`Origin "${trimmed}" contains a query string which is not allowed`);
        continue;
      }

      if (url.hash) {
        errors.push(`Origin "${trimmed}" contains a fragment which is not allowed`);
        continue;
      }

      if (url.hostname.includes('*')) {
        errors.push(`Wildcard hostname in origin "${trimmed}" is not allowed`);
        continue;
      }

      const normalized = url.origin;
      originsSet.add(normalized);
    } catch {
      errors.push(`Invalid origin format: "${trimmed}"`);
    }
  }

  if (errors.length > 0) {
    return { origins: [], errors };
  }

  const origins = Array.from(originsSet);
  return { origins, errors: [] };
}

/**
 * Gets validated CORS origins for Fastify CORS configuration.
 * Throws on invalid configuration to fail closed.
 */
export function getValidatedCorsOrigins(raw?: string): string[] {
  const result = parseAllowedCorsOrigins(raw);
  if (result.errors.length > 0) {
    const message = `CORS_ORIGIN configuration invalid:\n${result.errors.map(e => `  - ${e}`).join('\n')}`;
    throw new Error(message);
  }
  return result.origins;
}