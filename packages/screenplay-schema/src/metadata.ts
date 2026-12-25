const PLACEHOLDER_TITLE_SET = new Set([
  '',
  'untitled screenplay',
  'untitled',
  'screenplay project',
]);

const LEAKED_DESCRIPTION_OR_PLACEHOLDER_AUTHOR_RE =
  /^(imported screenplay|synchronized screenplay project|collaborative screenplay|default studio project|screenplay project|unknown author|scrivener import|screenplay import|author name)/i;

/**
 * Returns true when a title is empty or a generic placeholder that should not
 * overwrite a real screenplay project title.
 */
export function isPlaceholderTitle(title?: string | null): boolean {
  return PLACEHOLDER_TITLE_SET.has((title || '').trim().toLowerCase());
}

/**
 * Resolves the canonical display title, preferring a non-placeholder primary
 * title and falling back to a non-placeholder fallback before using defaultTitle.
 */
export function resolveCanonicalTitle(
  primary?: string | null,
  fallback?: string | null,
  defaultTitle: string = 'Untitled Screenplay'
): string {
  const p = (primary || '').trim();
  if (!isPlaceholderTitle(p)) return p;
  const f = (fallback || '').trim();
  if (!isPlaceholderTitle(f)) return f;
  return p || f || defaultTitle;
}

/**
 * Strips repeated leading credit prefixes ("Screenplay by", "Written by", "by"),
 * trailing template tags ("(feature)", "(short)", etc.), and rejects leaked
 * project descriptions or placeholder importer author names.
 */
export function normalizeAuthorName(raw?: string | null): string {
  let s = (raw || '').trim();
  if (!s) return '';
  let prev = '';
  while (s !== prev) {
    prev = s;
    s = s.replace(/^(screenplay\s+by|written\s+by|by)\s+/i, '').trim();
  }
  s = s.replace(/\s*\((feature|tv|short|blank|pilot)\)\s*$/i, '').trim();
  if (LEAKED_DESCRIPTION_OR_PLACEHOLDER_AUTHOR_RE.test(s)) {
    return '';
  }
  return s;
}

/** Backwards-compatible alias for normalizeAuthorName. */
export const cleanAuthorValue = normalizeAuthorName;

/**
 * Reconciles a screenplay document's contentJson.metadata title and authors
 * against the parent project name and owner display name.
 */
export function sanitizeDocumentMetadata(
  contentJson: any,
  projectName?: string | null,
  ownerDisplayName?: string | null
): { title: string; contentJson: any } {
  const meta =
    contentJson?.metadata && typeof contentJson.metadata === 'object'
      ? { ...contentJson.metadata }
      : {};
  const rawTitle = typeof meta.title === 'string' ? meta.title.trim() : '';
  const resolvedTitle = resolveCanonicalTitle(rawTitle, projectName);
  meta.title = resolvedTitle;

  const cleanOwner = normalizeAuthorName(ownerDisplayName);
  if (Array.isArray(meta.authors)) {
    const cleanedAuthors = meta.authors
      .map((a: unknown) => normalizeAuthorName(typeof a === 'string' ? a : ''))
      .filter(Boolean);
    meta.authors =
      cleanedAuthors.length > 0 ? cleanedAuthors : cleanOwner ? [cleanOwner] : [];
  } else if (typeof meta.author === 'string') {
    const cleaned = normalizeAuthorName(meta.author);
    meta.author = cleaned || cleanOwner || '';
  }

  return {
    title: resolvedTitle,
    contentJson:
      contentJson && typeof contentJson === 'object'
        ? { ...contentJson, metadata: meta }
        : contentJson,
  };
}
