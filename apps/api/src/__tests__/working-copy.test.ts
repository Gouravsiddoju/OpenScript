import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../server';
import { EmailService } from '../services/email.service';
import { ResilientStore } from '../services/store.service';
import { createTestUser } from './utils/test-credentials';
import { applyWorkingCopyDecision, captureMerge, refreshWorkingCopy, restoreMerge, workingCopyChanges } from '../services/workingCopyChanges';
import { createScreenplayBlock } from '@openscript/screenplay-schema';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const scene = (id: string, text: string) => [
  createScreenplayBlock({ id: crypto.randomUUID(), type: 'sceneHeading', sceneId: id, text: `INT. ${id === A ? 'LAB' : 'ROOF'} - DAY` }),
  createScreenplayBlock({ id: crypto.randomUUID(), type: 'action', text }),
];

describe('working copy scene changes', () => {
  it('restores only the accepted scene and protects newer edits', () => {
    const before = [...scene(A, 'A'), ...scene(B, 'B')];
    const after = before.map((b, i) => i === 1 ? { ...b, text: 'Accepted' } : b);
    const merge = captureMerge(before, after, A);
    const otherEdit = after.map((b, i) => i === 3 ? { ...b, text: 'New B' } : b);
    const restored = restoreMerge(otherEdit, A, merge);
    expect('blocks' in restored && restored.blocks.map((b) => b.text)).toEqual([before[0].text, 'A', before[2].text, 'New B']);
    const newer = after.map((b, i) => i === 1 ? { ...b, text: 'New A' } : b);
    expect(restoreMerge(newer, A, merge)).toHaveProperty('error');
    const structural = captureMerge(before, after, 'script');
    expect(restoreMerge(otherEdit, 'script', structural)).toHaveProperty('error');
  });
  it('merges only a selected scene and detects changes to the main scene', () => {
    const base = [...scene(A, 'A'), ...scene(B, 'B')];
    const working = base.map((b, i) => i === 1 ? { ...b, text: 'Edited A' } : i === 3 ? { ...b, text: 'Edited B' } : b);
    expect(workingCopyChanges(base, working).map((c) => c.id)).toEqual([A, B]);
    const result = applyWorkingCopyDecision(base, working, base, A, true);
    expect('main' in result && result.main?.map((b) => b.text)).toEqual([base[0].text, 'Edited A', base[2].text, 'B']);
    const changedMain = base.map((b, i) => i === 1 ? { ...b, text: 'Owner edit' } : b);
    expect(applyWorkingCopyDecision(base, working, changedMain, A, true)).toHaveProperty('error');
    const rejected = applyWorkingCopyDecision(base, working, changedMain, A, false);
    expect('working' in rejected && rejected.working?.[1].text).toBe('Owner edit');
  });

  it('refreshes untouched scenes and treats reordered scenes as a structural change', () => {
    const base = [...scene(A, 'A'), ...scene(B, 'B')];
    const working = base.map((b, i) => i === 1 ? { ...b, text: 'Edited A' } : b);
    const main = base.map((b, i) => i === 3 ? { ...b, text: 'Updated B' } : b);
    const refreshed = refreshWorkingCopy(base, working, main);
    expect(refreshed.working[1].text).toBe('Edited A');
    expect(refreshed.working[3].text).toBe('Updated B');
    expect(workingCopyChanges(base, [...base.slice(2), ...base.slice(0, 2)])[0].structural).toBe(true);
  });

  it('reviews added and removed scenes independently', () => {
    const c = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const base = [...scene(A, 'A'), ...scene(B, 'B')];
    const working = [...base.slice(0, 2), ...scene(c, 'C')];
    expect(workingCopyChanges(base, working).map((x) => x.id)).toEqual([c, B]);
    const added = applyWorkingCopyDecision(base, working, base, c, true);
    expect('main' in added && added.main?.filter((b) => b.type === 'sceneHeading').map((b) => b.sceneId)).toEqual([A, c, B]);
    const removed = applyWorkingCopyDecision(base, working, base, B, true);
    expect('main' in removed && removed.main?.filter((b) => b.type === 'sceneHeading').map((b) => b.sceneId)).toEqual([A]);
    const rejected = applyWorkingCopyDecision(base, working, base, B, false);
    expect('working' in rejected && rejected.working?.filter((b) => b.type === 'sceneHeading').map((b) => b.sceneId)).toEqual([A, B, c]);
  });
});

describe('working copy API', () => {
  let server: FastifyInstance;
  let owner: string, writer: string, reader: string, documentId: string;
  const auth = (token: string) => ({ authorization: `Bearer ${token}` });
  beforeAll(async () => {
    vi.spyOn(EmailService, 'sendInviteEmail').mockResolvedValue(true);
    vi.spyOn(EmailService, 'sendInviteConfirmationEmail').mockResolvedValue(true);
    server = buildServer(); await server.ready();
    const register = async (name: string) => {
      const credentials = createTestUser(name, name);
      const res = await server.inject({ method: 'POST', url: '/api/v1/auth/register', payload: { email: credentials.email, password: credentials.password, displayName: name, acceptedTerms: true } });
      expect(res.statusCode).toBe(201);
      const parsed = JSON.parse(res.body);
      return { id: parsed.user.id as string, token: parsed.token as string, email: credentials.email };
    };
    const ownerReg = await register('owner'); owner = ownerReg.token;
    await ResilientStore.updateUserPlanAndCredits(ownerReg.id, { planTier: 'studio' });
    const writerReg = await register('writer'); writer = writerReg.token;
    const readerReg = await register('reader'); reader = readerReg.token;
    const project = await server.inject({ method: 'POST', url: '/api/v1/projects', headers: auth(owner), payload: { name: 'Working copy test' } });
    const projectId = JSON.parse(project.body).project.id;
    for (const [email, role] of [[writerReg.email, 'co-writer'], [readerReg.email, 'reader']]) {
      await server.inject({ method: 'POST', url: `/api/v1/projects/${projectId}/collaborators`, headers: auth(owner), payload: { email, role } });
    }
    for (const [token, role] of [[writer, 'co-writer'], [reader, 'reader']]) {
      const join = await server.inject({ method: 'POST', url: `/api/v1/projects/${projectId}/join`, headers: auth(token), payload: { role } });
      expect(join.statusCode).toBe(200);
    }
    const doc = await server.inject({ method: 'POST', url: `/api/v1/projects/${projectId}/documents`, headers: auth(owner), payload: { title: 'Working copy' } });
    documentId = JSON.parse(doc.body).document.id;
    const now = new Date().toISOString();
    const patch = await server.inject({ method: 'PATCH', url: `/api/v1/documents/${documentId}`, headers: auth(owner), payload: {
      revisionNumber: 1, content: { schemaVersion: 2, id: documentId, projectId, revisionNumber: 1,
        metadata: { title: 'Working copy', credit: 'written by', authors: ['Owner'], draftLabel: 'First Draft', draftColor: 'White', isLocked: false, createdAt: now, updatedAt: now },
        content: [...scene(A, 'Original A'), ...scene(B, 'Original B')] },
    } });
    expect(patch.statusCode).toBe(200);
  });
  afterAll(async () => { await server.close(); vi.restoreAllMocks(); });

  it('isolates edits, restricts review to owner, and merges or rejects scenes', async () => {
    const endpoint = `/api/v1/documents/${documentId}`;
    const open = await server.inject({ method: 'POST', url: `${endpoint}/working-copy/open`, headers: auth(writer) });
    expect(open.statusCode).toBe(200);
    const copy = JSON.parse(open.body).copy;
    const content = copy.content.map((b: any, i: number) => i === 1 || i === 3 ? { ...b, text: `Changed ${i}` } : b);
    const save = await server.inject({ method: 'PUT', url: `${endpoint}/working-copy`, headers: auth(writer), payload: { expectedVersion: copy.version, content } });
    expect(save.statusCode).toBe(200);
    const saved = JSON.parse(save.body).copy;
    expect(saved.changes).toHaveLength(2);
    const stale = await server.inject({ method: 'PUT', url: `${endpoint}/working-copy`, headers: auth(writer), payload: { expectedVersion: copy.version, content } });
    expect(stale.statusCode).toBe(409);
    const main = await server.inject({ method: 'GET', url: endpoint, headers: auth(owner) });
    expect(JSON.parse(main.body).document.contentJson.content[1].text).toBe('Original A');
    const forbidden = await server.inject({ method: 'GET', url: `${endpoint}/working-copies`, headers: auth(writer) });
    expect(forbidden.statusCode).toBe(403);
    const readerOpen = await server.inject({ method: 'POST', url: `${endpoint}/working-copy/open`, headers: auth(reader) });
    expect(readerOpen.statusCode).toBe(403);
    const reviewUrl = `${endpoint}/working-copies/${saved.id}/review`;
    const denied = await server.inject({ method: 'POST', url: reviewUrl, headers: auth(writer), payload: { expectedVersion: saved.version, changeId: A, decision: 'accepted' } });
    expect(denied.statusCode).toBe(403);
    const accepted = await server.inject({ method: 'POST', url: reviewUrl, headers: auth(owner), payload: { expectedVersion: saved.version, changeId: A, decision: 'accepted' } });
    expect(accepted.statusCode).toBe(200);
    const next = JSON.parse(accepted.body).copy;
    const rejected = await server.inject({ method: 'POST', url: reviewUrl, headers: auth(owner), payload: { expectedVersion: next.version, changeId: B, decision: 'rejected' } });
    expect(rejected.statusCode).toBe(200);
    const final = await server.inject({ method: 'GET', url: endpoint, headers: auth(owner) });
    const blocks = JSON.parse(final.body).document.contentJson.content;
    expect(blocks[1].text).toBe('Changed 1'); expect(blocks[3].text).toBe('Original B');
    expect(JSON.parse(rejected.body).copy.changes).toHaveLength(0);
    const historyUrl = `${endpoint}/working-copy-history`;
    expect((await server.inject({ method: 'GET', url: historyUrl, headers: auth(writer) })).statusCode).toBe(403);
    const history = JSON.parse((await server.inject({ method: 'GET', url: historyUrl, headers: auth(owner) })).body).history;
    expect(history).toHaveLength(1);
    const restoreUrl = `${endpoint}/working-copies/${saved.id}/history/${history[0].id}/restore`;
    expect((await server.inject({ method: 'POST', url: restoreUrl, headers: auth(writer) })).statusCode).toBe(403);
    expect((await server.inject({ method: 'POST', url: restoreUrl, headers: auth(owner) })).statusCode).toBe(200);
    expect((await server.inject({ method: 'POST', url: restoreUrl, headers: auth(owner) })).statusCode).toBe(409);
    const restored = JSON.parse((await server.inject({ method: 'GET', url: endpoint, headers: auth(owner) })).body).document.contentJson.content;
    expect(restored[1].text).toBe('Original A');
  });
});
