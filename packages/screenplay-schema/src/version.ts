export type ClientVersionStatus = 'current' | 'update_available' | 'update_required';

function parseSemverParts(version: string): [number, number, number] {
  const clean = version.trim().replace(/^v/i, '').split('-')[0];
  const parts = clean.split('.').map((n) => Number.parseInt(n, 10));
  return [
    Number.isFinite(parts[0]) ? parts[0] : 0,
    Number.isFinite(parts[1]) ? parts[1] : 0,
    Number.isFinite(parts[2]) ? parts[2] : 0,
  ];
}

export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const [aMaj, aMin, aPat] = parseSemverParts(a);
  const [bMaj, bMin, bPat] = parseSemverParts(b);
  if (aMaj !== bMaj) return aMaj > bMaj ? 1 : -1;
  if (aMin !== bMin) return aMin > bMin ? 1 : -1;
  if (aPat !== bPat) return aPat > bPat ? 1 : -1;
  return 0;
}

export function evaluateClientVersionStatus(
  clientVersion: string,
  serverVersion?: string | null,
  minSupportedClientVersion?: string | null
): ClientVersionStatus {
  if (minSupportedClientVersion && compareSemver(clientVersion, minSupportedClientVersion) < 0) {
    return 'update_required';
  }
  if (serverVersion && compareSemver(clientVersion, serverVersion) < 0) {
    return 'update_available';
  }
  return 'current';
}
