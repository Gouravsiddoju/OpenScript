import { describe, it, expect, beforeEach } from 'vitest';
import { CanonicalScreenplayDocumentSchema } from '@openscript/screenplay-schema';
import { createProject, ScreenplayProjectTemplate } from '../projectStore';
import { buildCanonicalProjectDocument, provisionProjectAndDocumentOnServer } from '../projectSync';

class MockStorage implements Storage {
  private store = new Map<string, string>();
  get length(): number { return this.store.size; }
  key(index: number): string | null { return Array.from(this.store.keys())[index] ?? null; }
  getItem(key: string): string | null { return this.store.has(key) ? this.store.get(key)! : null; }
  setItem(key: string, value: string): void { this.store.set(key, String(value)); }
  removeItem(key: string): void { this.store.delete(key); }
  clear(): void { this.store.clear(); }
}

describe('Issue #53: Project creation provisions server document and preserves edits', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: new MockStorage(),
      writable: true,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'sessionStorage', {
      value: new MockStorage(),
      writable: true,
      configurable: true,
    });
  });

  it('builds a schema-v2 canonical screenplay document valid under CanonicalScreenplayDocumentSchema for all templates', () => {
    const templates: ScreenplayProjectTemplate[] = ['blank', 'feature', 'tv_drama', 'sitcom', 'short'];

    for (const template of templates) {
      const project = createProject(`Movie ${template}`, 'Alice Writer', template);
      const doc = buildCanonicalProjectDocument(project);

      const parsed = CanonicalScreenplayDocumentSchema.safeParse(doc);
      expect(parsed.success).toBe(true);
      expect(doc.id).toBe(project.id);
      expect(doc.projectId).toBe(project.id);
      expect(doc.content.length).toBeGreaterThan(0);
      expect(doc.metadata.title).toBe(`Movie ${template}`);
      expect(doc.metadata.authors).toEqual(['Alice Writer']);
    }
  });

  it('provisions both /api/v1/projects and /api/v1/documents/:id on project creation and records revision number', async () => {
    const project = createProject('THE LAST DOWNLOAD', 'Navateja', 'feature');
    const calls: Array<{ url: string; method: string; body: any }> = [];

    const mockFetch: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url, method, body });

      if (url === '/api/v1/projects' && method === 'POST') {
        return new Response(JSON.stringify({ project: { id: project.id } }), { status: 201 });
      }
      if (url === `/api/v1/documents/${project.id}` && method === 'PATCH') {
        return new Response(JSON.stringify({ success: true, newRevisionNumber: 1 }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    const result = await provisionProjectAndDocumentOnServer(
      project,
      'test-jwt-token',
      'Feature template',
      undefined,
      mockFetch
    );

    expect(result.projectOk).toBe(true);
    expect(result.documentOk).toBe(true);
    expect(result.newRevisionNumber).toBe(1);

    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe('/api/v1/projects');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].body.id).toBe(project.id);

    expect(calls[1].url).toBe(`/api/v1/documents/${project.id}`);
    expect(calls[1].method).toBe('PATCH');
    expect(calls[1].body.revisionNumber).toBe(1);
    expect(calls[1].body.content.schemaVersion).toBe(2);
    expect(calls[1].body.content.content.length).toBeGreaterThan(0);

    expect(localStorage.getItem(`openscript_rev_${project.id}`)).toBe('1');
  });
});
