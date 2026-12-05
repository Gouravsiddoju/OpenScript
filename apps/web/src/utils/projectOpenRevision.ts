export function resolveProjectRevision(
  serverRevision: unknown,
  cachedRevision: string | null | undefined
): number {
  if (typeof serverRevision === 'number' && Number.isSafeInteger(serverRevision) && serverRevision > 0) {
    return serverRevision;
  }

  const cached = Number(cachedRevision);
  if (Number.isSafeInteger(cached) && cached > 0) {
    return cached;
  }

  return 1;
}
