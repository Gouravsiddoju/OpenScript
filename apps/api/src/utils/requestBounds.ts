export const MAX_SCREENPLAY_ARRAY_ITEMS = 5_000;

/**
 * Reject oversized arrays before schema validation traverses untrusted JSON.
 * The parsed request body is JSON, so it cannot contain cyclic references.
 */
export function containsOversizedArray(
  value: unknown,
  maxArrayLength = MAX_SCREENPLAY_ARRAY_ITEMS,
): boolean {
  const pending: unknown[] = [value];

  while (pending.length > 0) {
    const current = pending.pop();

    if (Array.isArray(current)) {
      if (current.length > maxArrayLength) return true;
      for (const item of current) pending.push(item);
    } else if (current !== null && typeof current === 'object') {
      for (const item of Object.values(current)) pending.push(item);
    }
  }

  return false;
}
