#!/usr/bin/env node
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const WEB_URL = process.env.OPENSCRIPT_WEB_URL || 'http://localhost:5173';
const API_URL = process.env.OPENSCRIPT_API_URL || 'http://localhost:3000';
const COLLAB_WS_URL = process.env.OPENSCRIPT_WS_URL || 'ws://localhost:3000/api/collaboration';

const results = [];

function record(category, name, status, detail = '') {
  results.push({ category, name, status, detail });
  const icon = status === 'PASS' ? '✅' : status === 'WARN' ? '⚠️ ' : '❌';
  const suffix = detail ? ` — ${detail}` : '';
  console.log(`${icon} [${category}] ${name}${suffix}`);
}

async function runCheck(category, name, fn) {
  try {
    const detail = await fn();
    record(category, name, 'PASS', typeof detail === 'string' ? detail : '');
    return true;
  } catch (err) {
    record(category, name, 'FAIL', err?.message || String(err));
    return false;
  }
}

async function fetchJson(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, ok: res.ok, headers: res.headers, text, json };
}

function assert(cond, message) {
  if (!cond) {
    throw new Error(message);
  }
}

async function main() {
  console.log('\n=== OpenScript Studio End-to-End Functionality Verification ===');
  console.log(`Frontend: ${WEB_URL}`);
  console.log(`Backend : ${API_URL}`);
  console.log(`Collab  : ${COLLAB_WS_URL}\n`);

  const ts = Date.now();
  const ownerEmail = `verify_owner_${ts}@openscript.test`;
  const cowriterEmail = `verify_cowriter_${ts}@openscript.test`;
  const password = 'VerifyPass123!';

  let ownerToken = '';
  let ownerId = '';
  let cowriterToken = '';
  let cowriterId = '';
  let projectId = '';
  let documentId = '';
  let blockIds = [];
  let noteId = '';

  // 1. Frontend & Vite Proxy Checks
  await runCheck('Frontend', 'Root page serves OpenScript Studio HTML', async () => {
    const res = await fetch(`${WEB_URL}/`);
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const html = await res.text();
    assert(html.includes('<div id="root">') || html.includes('OpenScript'), 'Missing root mount element');
    return 'HTTP 200 OK';
  });

  await runCheck('Frontend', 'Direct /login route serves SPA entry', async () => {
    const res = await fetch(`${WEB_URL}/login`);
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const html = await res.text();
    assert(html.includes('<div id="root">'), 'Missing root mount element on /login');
    return 'HTTP 200 OK';
  });

  await runCheck('Frontend', 'Vite /api proxy reaches backend /api/v1/health', async () => {
    const res = await fetchJson(`${WEB_URL}/api/v1/health`);
    assert(res.status === 200, `Expected 200 through Vite proxy, got ${res.status}`);
    assert(res.json?.status === 'ok' || res.json?.status === 'healthy', `Unexpected health status: ${res.text}`);
    return `proxy status=${res.json.status}`;
  });

  await runCheck('Frontend', 'Vite /api proxy reaches /api/v1/auth/config', async () => {
    const res = await fetchJson(`${WEB_URL}/api/v1/auth/config`);
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    if (!res.json?.googleClientId) {
      record(
        'Configuration',
        'Google OAuth Sign-In configuration',
        'WARN',
        'googleClientId is not set (GOOGLE_CLIENT_ID missing); Email/Password works, Google OAuth button will report missing Client ID'
      );
    } else {
      record('Configuration', 'Google OAuth Sign-In configuration', 'PASS', 'googleClientId configured');
    }
    return `googleEnabled=${Boolean(res.json?.googleClientId)}`;
  });

  // 2. Backend Health & Unauthenticated Protection
  await runCheck('Configuration', 'Check local .env and external integrations (DB, Email)', async () => {
    const hasEnvFile = fs.existsSync(path.join(ROOT_DIR, '.env'));
    if (!hasEnvFile) {
      record(
        'Configuration',
        'PostgreSQL / SMTP / S3 environment',
        'WARN',
        'No root .env found — API runs in volatile in-memory DB fallback (memStore), local disk backups, and disabled email dispatch'
      );
    }
    return hasEnvFile ? '.env present' : 'No .env (in-memory + local fallback active)';
  });

  await runCheck('Backend Health', 'Collaboration probe endpoint ready', async () => {
    const res = await fetchJson(`${API_URL}/api/collaboration`);
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    assert(res.json?.status === 'websocket_ready', `Unexpected collab status: ${res.text}`);
    return res.json.protocol || 'websocket_ready';
  });

  await runCheck('Security', 'Protected /api/v1/projects rejects unauthenticated requests (401)', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/projects`);
    assert(res.status === 401, `Expected 401, got ${res.status}`);
    return '401 Unauthorized enforced';
  });

  // 3. Authentication & Profile
  await runCheck('Auth', 'Register Owner account', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: ownerEmail,
        password,
        displayName: 'Verify Owner',
      }),
    });
    assert(res.status === 201 || res.status === 200, `Register failed (${res.status}): ${res.text}`);
    assert(res.json?.token && res.json?.user?.id, 'Missing token or user ID');
    ownerToken = res.json.token;
    ownerId = res.json.user.id;
    return `userId=${ownerId}`;
  });

  await runCheck('Auth', 'Duplicate email registration rejected (409)', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: ownerEmail,
        password,
        displayName: 'Duplicate Owner',
      }),
    });
    assert(res.status === 409, `Expected 409 Conflict, got ${res.status}`);
    return '409 Conflict returned';
  });

  await runCheck('Auth', 'Login with Owner credentials', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ownerEmail, password }),
    });
    assert(res.status === 200, `Login failed (${res.status}): ${res.text}`);
    assert(Boolean(res.json?.token), 'Login response missing token');
    ownerToken = res.json.token;
    return 'Token issued';
  });

  await runCheck('Auth', 'Verify current session (/api/v1/auth/me)', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert(res.status === 200, `Expected 200, got ${res.status}: ${res.text}`);
    assert(res.json?.user?.email === ownerEmail, 'Returned email mismatch');
    return res.json.user.displayName;
  });

  await runCheck('Auth', 'Update user profile (/api/v1/auth/profile)', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/auth/profile`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ displayName: 'Verify Owner Updated' }),
    });
    assert(res.status === 200, `Expected 200, got ${res.status}: ${res.text}`);
    assert(res.json?.user?.displayName === 'Verify Owner Updated', 'Display name did not update');
    return 'Profile updated';
  });

  await runCheck('Auth', 'Forgot password endpoint responds cleanly', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ownerEmail }),
    });
    assert(res.status === 200, `Expected 200, got ${res.status}: ${res.text}`);
    return res.json?.message || 'OK';
  });

  await runCheck('Auth', 'Register Co-Writer account', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: cowriterEmail,
        password,
        displayName: 'Verify CoWriter',
      }),
    });
    assert(res.status === 201 || res.status === 200, `CoWriter register failed (${res.status}): ${res.text}`);
    cowriterToken = res.json.token;
    cowriterId = res.json.user.id;
    return `userId=${cowriterId}`;
  });

  // 4. Projects CRUD & Isolation
  await runCheck('Projects', 'Create project', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/projects`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        name: 'VERIFICATION SCRIPT PROJECT',
        description: 'Automated E2E verification screenplay',
      }),
    });
    assert(res.status === 201, `Expected 201, got ${res.status}: ${res.text}`);
    projectId = res.json?.project?.id;
    assert(Boolean(projectId), 'Missing project.id');
    return `projectId=${projectId}`;
  });

  await runCheck('Projects', 'List projects includes created project', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/projects`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    assert(Array.isArray(res.json?.projects), 'Missing projects array');
    assert(res.json.projects.some((p) => p.id === projectId), 'Created project missing from list');
    return `${res.json.projects.length} project(s)`;
  });

  await runCheck('Security', 'Non-member Co-Writer blocked from private project (403)', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/projects/${projectId}`, {
      headers: { Authorization: `Bearer ${cowriterToken}` },
    });
    assert(res.status === 403 || res.status === 404, `Expected 403/404, got ${res.status}`);
    return `HTTP ${res.status} enforced`;
  });

  await runCheck('Projects', 'Update project name/description', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/projects/${projectId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ name: 'CASABLANCA E2E TEST', description: 'Updated script desc' }),
    });
    assert(res.status === 200, `Expected 200, got ${res.status}: ${res.text}`);
    return 'Updated';
  });

  // 5. Screenplay Documents & Optimistic Revisions
  await runCheck('Documents', 'Create screenplay document in project', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/projects/${projectId}/documents`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ title: 'CASABLANCA E2E TEST' }),
    });
    assert(res.status === 201, `Expected 201, got ${res.status}: ${res.text}`);
    documentId = res.json?.document?.id;
    assert(Boolean(documentId), 'Missing document.id');
    return `documentId=${documentId}`;
  });

  const buildSampleAst = (rev = 1) => {
    const b1 = crypto.randomUUID();
    const b2 = crypto.randomUUID();
    const b3 = crypto.randomUUID();
    const b4 = crypto.randomUUID();
    const b5 = crypto.randomUUID();
    const b6 = crypto.randomUUID();
    blockIds = [b1, b2, b3, b4, b5, b6];
    return {
      schemaVersion: 2,
      id: documentId,
      projectId,
      revisionNumber: rev,
      metadata: {
        title: 'CASABLANCA E2E TEST',
        credit: 'written by',
        authors: ['Julius J. Epstein'],
        draftLabel: 'Blue Draft',
        draftColor: 'Blue',
        isLocked: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      content: [
        { id: b1, type: 'sceneHeading', text: "INT. RICK'S CAFE AMERICAIN - NIGHT" },
        { id: b2, type: 'action', text: 'Ceiling fans spin slowly over crowded tables. SAM plays softly at the upright piano.' },
        { id: b3, type: 'character', text: 'RENAULT' },
        { id: b4, type: 'dialogue', text: "Everybody comes to Rick's." },
        { id: b5, type: 'character', text: 'RICK' },
        { id: b6, type: 'dialogue', text: 'I stick my neck out for nobody.' },
      ],
    };
  };

  await runCheck('Documents', 'Save screenplay AST & increment revision', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/documents/${documentId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        revisionNumber: 1,
        title: 'CASABLANCA E2E TEST',
        content: buildSampleAst(1),
      }),
    });
    assert(res.status === 200, `Expected 200, got ${res.status}: ${res.text}`);
    assert(res.json?.newRevisionNumber >= 2, `Expected rev >= 2, got ${res.json?.newRevisionNumber}`);
    return `newRevisionNumber=${res.json.newRevisionNumber}`;
  });

  await runCheck('Documents', 'Fetch saved screenplay document', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/documents/${documentId}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    assert(res.json?.document?.contentJson?.content?.length === 6, 'Expected 6 screenplay blocks');
    return '6 blocks persisted';
  });

  await runCheck('Backend Health', 'Health endpoint & storage check', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/health`);
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    return JSON.stringify(res.json?.storage || res.json);
  });

  await runCheck('Documents', 'Monotonic concurrent revision increment without 409 deadlock', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/documents/${documentId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        revisionNumber: 1,
        title: 'CONCURRENT WRITE',
        content: buildSampleAst(1),
      }),
    });
    assert(res.status === 200, `Expected 200 monotonic save, got ${res.status}: ${res.text}`);
    assert(res.json?.newRevisionNumber >= 3, `Expected monotonic revision >= 3, got ${res.json?.newRevisionNumber}`);
    return `newRevisionNumber=${res.json.newRevisionNumber}`;
  });

  await runCheck('Documents', 'Reject malformed screenplay AST (400)', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/documents/${documentId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        revisionNumber: 2,
        content: { bad: true },
      }),
    });
    assert(res.status === 400, `Expected 400 Validation Error, got ${res.status}`);
    return '400 Validation error returned';
  });

  // 6. Collaborators, RBAC, Presence & Yjs WebSocket
  await runCheck('Collaboration', 'Invite Co-Writer collaborator', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/projects/${projectId}/collaborators`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        email: cowriterEmail,
        role: 'co-writer',
        documentId,
        projectName: 'CASABLANCA E2E TEST',
      }),
    });
    assert(res.status === 201 || res.status === 200, `Expected 201/200, got ${res.status}: ${res.text}`);
    return 'Invited co-writer';
  });

  await runCheck('Collaboration', 'Co-Writer can read shared project & document', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/projects/${projectId}`, {
      headers: { Authorization: `Bearer ${cowriterToken}` },
    });
    assert(res.status === 200, `Expected 200 for invited co-writer, got ${res.status}: ${res.text}`);
    const docRes = await fetchJson(`${API_URL}/api/v1/documents/${documentId}`, {
      headers: { Authorization: `Bearer ${cowriterToken}` },
    });
    assert(docRes.status === 200, `Expected 200 reading shared doc, got ${docRes.status}`);
    return 'Access granted';
  });

  await runCheck('Collaboration', 'Role change to reader blocks write access (403)', async () => {
    const listRes = await fetchJson(`${API_URL}/api/v1/projects/${projectId}/collaborators`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const member = listRes.json?.collaborators?.find((c) => c.email === cowriterEmail);
    assert(Boolean(member), 'Co-writer missing from collaborators list');
    const targetId = member.userId || cowriterId;

    const patchRole = await fetchJson(`${API_URL}/api/v1/projects/${projectId}/collaborators/${targetId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ role: 'reader' }),
    });
    assert(patchRole.status === 200, `Role update failed (${patchRole.status}): ${patchRole.text}`);

    const writeAttempt = await fetchJson(`${API_URL}/api/v1/documents/${documentId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cowriterToken}`,
      },
      body: JSON.stringify({
        revisionNumber: 2,
        content: buildSampleAst(2),
      }),
    });
    assert(writeAttempt.status === 403, `Expected 403 for reader write, got ${writeAttempt.status}: ${writeAttempt.text}`);

    await fetchJson(`${API_URL}/api/v1/projects/${projectId}/collaborators/${targetId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ role: 'co-writer' }),
    });
    return '403 Read-only protection verified';
  });

  await runCheck('Collaboration', 'Presence heartbeat & leave room', async () => {
    const ping = await fetchJson(`${API_URL}/api/v1/projects/${projectId}/presence`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        userId: ownerId,
        displayName: 'Verify Owner',
        color: '#f59e0b',
        role: 'owner',
        activeSceneHeading: "INT. RICK'S CAFE AMERICAIN - NIGHT",
        isTyping: true,
      }),
    });
    assert(ping.status === 200, `Presence heartbeat failed (${ping.status}): ${ping.text}`);
    assert(ping.json?.count >= 1, 'Expected active peer count >= 1');

    const leave = await fetchJson(`${API_URL}/api/v1/projects/${projectId}/presence/leave`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ userId: ownerId }),
    });
    assert(leave.status === 200, `Presence leave failed (${leave.status})`);
    return `peers=${ping.json.count}`;
  });

  await runCheck('Collaboration', 'Yjs/Hocuspocus WebSocket connection opens', async () => {
    if (typeof WebSocket === 'undefined') {
      throw new Error('Global WebSocket not available in this Node runtime');
    }
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(`${COLLAB_WS_URL}?document=${encodeURIComponent(documentId)}&token=${encodeURIComponent(ownerToken)}`);
      const timer = setTimeout(() => {
        try { ws.close(); } catch {}
        reject(new Error('WebSocket connection timed out after 4s'));
      }, 4000);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        ws.close();
        resolve();
      });
      ws.addEventListener('error', (err) => {
        clearTimeout(timer);
        reject(new Error(`WebSocket connection error: ${err?.message || 'failed'}`));
      });
    });
    return 'WebSocket connected & closed cleanly';
  });

  // 7. Script Notes / Comments
  await runCheck('Notes', 'Create, reply, resolve, list, and delete note', async () => {
    const createRes = await fetchJson(`${API_URL}/api/v1/documents/${documentId}/notes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        blockId: blockIds[3],
        authorName: 'Verify Owner',
        category: 'dialogue',
        content: 'Keep this line punchy.',
      }),
    });
    assert(createRes.status === 201, `Create note failed (${createRes.status}): ${createRes.text}`);
    noteId = createRes.json?.note?.id;
    assert(Boolean(noteId), 'Missing note.id');

    const replyRes = await fetchJson(`${API_URL}/api/v1/notes/${noteId}/replies`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cowriterToken}`,
      },
      body: JSON.stringify({
        authorName: 'Verify CoWriter',
        content: 'Agreed!',
      }),
    });
    assert(replyRes.status === 201, `Add reply failed (${replyRes.status}): ${replyRes.text}`);

    const resolveRes = await fetchJson(`${API_URL}/api/v1/notes/${noteId}/resolve`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ isResolved: true }),
    });
    assert(resolveRes.status === 200, `Resolve note failed (${resolveRes.status})`);

    const listRes = await fetchJson(`${API_URL}/api/v1/documents/${documentId}/notes`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert(listRes.status === 200 && listRes.json?.notes?.length >= 1, 'Notes list missing created note');

    const delRes = await fetchJson(`${API_URL}/api/v1/notes/${noteId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert(delRes.status === 200, `Delete note failed (${delRes.status})`);
    return 'Full notes lifecycle passed';
  });

  // 8. Production Reports
  await runCheck('Reports', 'Speaking cast breakdown extracted from screenplay', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/documents/${documentId}/reports/speaking-cast`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert(res.status === 200, `Cast report failed (${res.status}): ${res.text}`);
    const bodyStr = JSON.stringify(res.json);
    assert(bodyStr.includes('RENAULT') && bodyStr.includes('RICK'), `Expected RENAULT & RICK in cast report: ${bodyStr}`);
    return 'Extracted RENAULT, RICK';
  });

  await runCheck('Reports', 'Location breakdown extracted from screenplay', async () => {
    const res = await fetchJson(`${API_URL}/api/v1/documents/${documentId}/reports/locations`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert(res.status === 200, `Locations report failed (${res.status}): ${res.text}`);
    const bodyStr = JSON.stringify(res.json);
    assert(bodyStr.includes("RICK'S CAFE AMERICAIN"), `Expected scene location in report: ${bodyStr}`);
    return "Extracted INT. RICK'S CAFE AMERICAIN";
  });

  // 9. Cloud Storage & Backups
  await runCheck('Storage', 'Save and list project backup', async () => {
    const statusRes = await fetchJson(`${API_URL}/api/v1/storage/status`);
    assert(statusRes.status === 200, `Storage status failed (${statusRes.status})`);

    const backupRes = await fetchJson(`${API_URL}/api/v1/storage/backup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        projectId,
        filename: 'casablanca-e2e.fountain',
        content: "INT. RICK'S CAFE AMERICAIN - NIGHT\n\nRICK\nI stick my neck out for nobody.",
        contentType: 'text/plain',
      }),
    });
    assert(backupRes.status === 201, `Backup save failed (${backupRes.status}): ${backupRes.text}`);

    const listBackups = await fetchJson(`${API_URL}/api/v1/storage/backups/${projectId}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert(listBackups.status === 200 && listBackups.json?.backups?.length >= 1, 'Backup missing from list');
    return `provider=${statusRes.json.provider}, backups=${listBackups.json.backups.length}`;
  });

  // 10. Fountain & FDX Packages Round-Trip (via tsx/Vitest)
  await runCheck('Formats', 'Fountain parser & serializer round-trip', async () => {
    const out = execFileSync(
      'npx',
      ['vitest', 'run', 'tests/fountain-parser-serializer.test.ts'],
      { cwd: ROOT_DIR, encoding: 'utf-8' }
    );
    assert(out.includes('passed'), 'Fountain test suite did not pass');
    return 'Fountain suite passed';
  });

  await runCheck('Formats', 'FDX (Final Draft) serializer & parser round-trip', async () => {
    const out = execFileSync(
      'npx',
      ['vitest', 'run', 'tests/fdx-import-export.test.ts'],
      { cwd: ROOT_DIR, encoding: 'utf-8' }
    );
    assert(out.includes('passed'), 'FDX test suite did not pass');
    return 'FDX suite passed';
  });

  // 10b. Existing Automated Test Suites (Packages, Web Components, API, Root Integration)
  await runCheck('Test Suites', 'Workspace packages & apps unit suites (pnpm test)', async () => {
    const out = execFileSync('pnpm', ['test'], { cwd: ROOT_DIR, encoding: 'utf-8' });
    assert(!out.includes('FAIL '), 'Workspace tests failed');
    return 'All workspace suites passed';
  });

  await runCheck('Test Suites', 'Root integration suite (npx vitest run tests/)', async () => {
    try {
      const out = execFileSync('npx', ['vitest', 'run', 'tests/'], { cwd: ROOT_DIR, encoding: 'utf-8' });
      return out.includes('passed') ? 'All root tests passed' : 'Completed';
    } catch (err) {
      const output = `${err.stdout || ''}\n${err.stderr || ''}`;
      const match = output.match(/Test Files\s+[^\n]+/);
      const errLine = output.match(/TypeError:[^\n]+|Error:[^\n]+/);
      throw new Error(`${match ? match[0].trim() : 'Failed'} (${errLine ? errLine[0].trim() : err.message})`);
    }
  });

  // 11. Cleanup
  await runCheck('Cleanup', 'Delete temporary E2E project & logout sessions', async () => {
    if (projectId) {
      const delProj = await fetchJson(`${API_URL}/api/v1/projects/${projectId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
      assert(delProj.status === 200, `Project cleanup failed (${delProj.status}): ${delProj.text}`);
    }
    await fetchJson(`${API_URL}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    await fetchJson(`${API_URL}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cowriterToken}` },
    });
    return 'Cleaned up';
  });

  const passed = results.filter((r) => r.status === 'PASS').length;
  const warned = results.filter((r) => r.status === 'WARN').length;
  const failed = results.filter((r) => r.status === 'FAIL');

  console.log('\n=== Verification Summary ===');
  console.log(`Passed  : ${passed}`);
  console.log(`Warnings: ${warned}`);
  console.log(`Failed  : ${failed.length}`);
  if (failed.length > 0) {
    console.log('\nFailures:');
    for (const f of failed) {
      console.log(` - [${f.category}] ${f.name}: ${f.detail}`);
    }
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Fatal runner error:', err);
  process.exit(1);
});
