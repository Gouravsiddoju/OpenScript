import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_TERMS_VERSION = '2026-12-29';

export interface AppVersionManifest {
  version: string;
  termsVersion: string;
  minSupportedClientVersion: string;
}

let cachedManifest: AppVersionManifest | null = null;

export function getAppVersionManifest(): AppVersionManifest {
  if (cachedManifest) return cachedManifest;

  const currentDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(currentDir, '../../../../version.json'),
    resolve(currentDir, '../../../version.json'),
    resolve(process.cwd(), 'version.json'),
    resolve(process.cwd(), '../../version.json'),
  ];

  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    try {
      const parsed = JSON.parse(readFileSync(candidate, 'utf-8'));
      if (parsed?.version) {
        cachedManifest = {
          version: String(parsed.version),
          termsVersion: String(parsed.termsVersion || DEFAULT_TERMS_VERSION),
          minSupportedClientVersion: String(parsed.minSupportedClientVersion || parsed.version),
        };
        return cachedManifest;
      }
    } catch {}
  }

  cachedManifest = {
    version: '0.3.0',
    termsVersion: DEFAULT_TERMS_VERSION,
    minSupportedClientVersion: '0.3.0',
  };
  return cachedManifest;
}
