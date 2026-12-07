import { describe, it, expect } from 'vitest';
import worker, {
  verifyDiscordSignature,
  handleSlashCommand,
  handleComponentInteraction,
  runHealthSweepAndNotify,
  runDailyWorkerDigest,
} from '../workers/discord-ops/src/index.mjs';
import { SLASH_COMMANDS } from '../scripts/register-discord-commands.mjs';

function bytesToHex(bytes) {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function createMemoryKv() {
  const store = new Map();
  return {
    async get(key) {
      return store.has(key) ? store.get(key) : null;
    },
    async put(key, val) {
      store.set(key, String(val));
    },
  };
}

describe('Cloudflare Worker Discord Ops (workers/discord-ops/src/index.mjs)', () => {
  it('registers all 6 expected slash commands', () => {
    expect(SLASH_COMMANDS.map((c) => c.name)).toEqual([
      'status',
      'prs',
      'issues',
      'bug',
      'link-github',
      'rules',
    ]);
  });

  it('serves /rules command immediately with OpenScript contributing guidelines', async () => {
    const resp = await handleSlashCommand(
      { data: { name: 'rules' } },
      { GITHUB_REPO: 'Gouravsiddoju/OpenScript' }
    );
    expect(resp.data.embeds[0].title).toContain('Branch, Commit, PR & Merge Rules');
  });

  it('verifies Ed25519 Discord Interaction signatures and handles PING cleanly', async () => {
    const keyPair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
    const pubBytes = new Uint8Array(await crypto.subtle.exportKey('raw', keyPair.publicKey));
    const publicKeyHex = bytesToHex(pubBytes);

    const timestamp = '1796295000';
    const rawBody = JSON.stringify({ type: 1 });
    const sigBytes = new Uint8Array(
      await crypto.subtle.sign(
        'Ed25519',
        keyPair.privateKey,
        new TextEncoder().encode(`${timestamp}${rawBody}`)
      )
    );
    const sigHex = bytesToHex(sigBytes);

    expect(await verifyDiscordSignature(rawBody, sigHex, timestamp, publicKeyHex)).toBe(true);
    expect(await verifyDiscordSignature(rawBody, sigHex, 'wrong-ts', publicKeyHex)).toBe(false);

    const validReq = new Request('https://openscript-discord-ops.workers.dev/interactions', {
      method: 'POST',
      headers: {
        'x-signature-ed25519': sigHex,
        'x-signature-timestamp': timestamp,
      },
      body: rawBody,
    });
    const res = await worker.fetch(validReq, { DISCORD_PUBLIC_KEY: publicKeyHex }, { waitUntil() {} });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ type: 1 });

    const invalidReq = new Request('https://openscript-discord-ops.workers.dev/interactions', {
      method: 'POST',
      headers: {
        'x-signature-ed25519': '00'.repeat(64),
        'x-signature-timestamp': timestamp,
      },
      body: rawBody,
    });
    const badRes = await worker.fetch(invalidReq, { DISCORD_PUBLIC_KEY: publicKeyHex }, { waitUntil() {} });
    expect(badRes.status).toBe(401);
  });

  it('links Discord IDs to GitHub logins in KV and guards missing GITHUB_TOKEN cleanly', async () => {
    const kv = createMemoryKv();
    const linkResp = await handleSlashCommand(
      {
        data: { name: 'link-github', options: [{ name: 'username', value: '@Gouravsiddoju' }] },
        member: { user: { id: '999000111', username: 'gourav' } },
      },
      { OPS_KV: kv, GITHUB_REPO: 'Gouravsiddoju/OpenScript' }
    );
    expect(linkResp.data.content).toContain('@Gouravsiddoju');
    expect(await kv.get('github-link:999000111')).toBe('Gouravsiddoju');
    expect(await kv.get('discord-link:gouravsiddoju')).toBe('999000111');

    const prsResp = await handleSlashCommand(
      { data: { name: 'prs' } },
      { OPS_KV: kv, GITHUB_REPO: 'Gouravsiddoju/OpenScript' }
    );
    expect(prsResp.data.content).toContain('GITHUB_TOKEN');
  });

  it('tracks outage and recovery transitions in KV without duplicate outage spam', async () => {
    const kv = createMemoryKv();
    const postedPayloads = [];
    const originalFetch = globalThis.fetch;
    let shouldFail = true;

    globalThis.fetch = async (url, init) => {
      if (String(url).startsWith('https://discord.example/webhook')) {
        postedPayloads.push(JSON.parse(init.body));
        return new Response(null, { status: 204 });
      }
      if (shouldFail) {
        return new Response('Bad Gateway', { status: 502 });
      }
      return new Response(JSON.stringify({ status: 'ok' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    try {
      const env = {
        OPS_KV: kv,
        DISCORD_OPS_WEBHOOK: 'https://discord.example/webhook',
        DISCORD_ROLE_OPS: '1577996893760524309',
        DEV_HEALTH_URL: 'https://dev.example/health',
        PROD_HEALTH_URL: 'https://prod.example/health',
      };

      // First failure triggers 2 outage alerts (staging + prod)
      await runHealthSweepAndNotify(env);
      expect(postedPayloads).toHaveLength(2);
      expect(postedPayloads[0].content).toContain('<@&1577996893760524309>');
      expect(postedPayloads[0].embeds[0].title).toContain('Down');

      // Continued failure skips duplicate outage notifications
      await runHealthSweepAndNotify(env);
      expect(postedPayloads).toHaveLength(2);

      // Recovery triggers 2 green recovery embeds
      shouldFail = false;
      await runHealthSweepAndNotify(env);
      expect(postedPayloads).toHaveLength(4);
      expect(postedPayloads[2].embeds[0].title).toContain('Recovered');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('posts daily PRs, assigned issues, and standup directly from Worker cron without release branch', async () => {
    const kv = createMemoryKv();
    await kv.put('discord-link:gouravsiddoju', '481463729888690179');
    const posted = new Map();
    const originalFetch = globalThis.fetch;

    globalThis.fetch = async (url, init) => {
      const u = String(url);
      if (u.includes('/pulls?state=open')) {
        return new Response(
          JSON.stringify([
            {
              number: 141,
              title: 'Add export button',
              html_url: 'https://github.com/r/141',
              updated_at: '2026-12-03T10:00:00.000Z',
              head: { ref: 'feat/btn' },
              base: { ref: 'dev' },
              user: { login: 'Gouravsiddoju' },
            },
          ]),
          { status: 200 }
        );
      }
      if (u.includes('/issues?state=open')) {
        return new Response(
          JSON.stringify([
            {
              number: 120,
              title: 'Fix header alignment',
              html_url: 'https://github.com/r/120',
              assignees: [{ login: 'Gouravsiddoju' }],
            },
          ]),
          { status: 200 }
        );
      }
      if (u.includes('/pulls?state=closed')) {
        return new Response(
          JSON.stringify([
            {
              number: 140,
              title: 'Merge ops suite',
              html_url: 'https://github.com/r/140',
              merged_at: '2026-12-03T10:45:00.000Z',
              user: { login: 'Gouravsiddoju' },
            },
          ]),
          { status: 200 }
        );
      }
      if (u.startsWith('https://discord.example/')) {
        posted.set(u, JSON.parse(init.body));
        return new Response(null, { status: 204 });
      }
      return new Response('{}', { status: 404 });
    };

    try {
      const res = await runDailyWorkerDigest(
        {
          GITHUB_TOKEN: 'ghp_test',
          GITHUB_REPO: 'Gouravsiddoju/OpenScript',
          OPS_KV: kv,
          DISCORD_PRS_WEBHOOK: 'https://discord.example/prs',
          DISCORD_ISSUES_WEBHOOK: 'https://discord.example/issues',
          DISCORD_STANDUP_WEBHOOK: 'https://discord.example/standup',
        },
        '2026-12-03T11:30:00.000Z'
      );
      expect(res).toEqual({ skipped: false, prsCount: 1, issuesCount: 1, merged24hCount: 1 });
      expect(posted.get('https://discord.example/prs')?.embeds[0].description).toContain('<@481463729888690179>');
      expect(posted.get('https://discord.example/issues')?.embeds[0].fields[0].name).toBe('@Gouravsiddoju (1)');
      expect(posted.get('https://discord.example/standup')?.embeds[0].fields[0].value).toContain('#140');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('rejects PR merge clicks from non-maintainers and blocks failing CI checks', async () => {
    const kv = createMemoryKv();
    const unauth = await handleComponentInteraction(
      {
        data: { custom_id: 'pr_merge:150:squash' },
        member: { user: { id: '777', username: 'randomdev' }, roles: [] },
      },
      { OPS_KV: kv, DISCORD_ROLE_MAINTAINERS: '1577996876475535410', GITHUB_TOKEN: 'ghp_x' },
      { waitUntil() {} }
    );
    expect(unauth.data.content).toContain('@Maintainers');

    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes('/pulls/150')) {
        return new Response(
          JSON.stringify({
            number: 150,
            state: 'open',
            draft: false,
            mergeable: true,
            head: { ref: 'feat/test', sha: 'sha150', repo: { full_name: 'Gouravsiddoju/OpenScript' } },
            base: { ref: 'dev' },
          }),
          { status: 200 }
        );
      }
      if (u.includes('/check-runs')) {
        return new Response(
          JSON.stringify({ check_runs: [{ name: 'Build & Verify Monorepo', status: 'completed', conclusion: 'failure' }] }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    };

    try {
      const failedCi = await handleComponentInteraction(
        {
          data: { custom_id: 'pr_merge:150:merge' },
          member: { user: { id: '481463729888690179', username: 'whipslasher' }, roles: ['1577996876475535410'] },
        },
        { OPS_KV: kv, DISCORD_ROLE_MAINTAINERS: '1577996876475535410', GITHUB_TOKEN: 'ghp_x', GITHUB_REPO: 'Gouravsiddoju/OpenScript' },
        { waitUntil() {} }
      );
      expect(failedCi.data.content).toContain('Build & Verify Monorepo');
      expect(failedCi.data.content).toContain('failure');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('merges clean PR on button click, disables buttons via UPDATE_MESSAGE, and cleans up branch', async () => {
    const kv = createMemoryKv();
    const calls = [];
    const bgPromises = [];
    const originalFetch = globalThis.fetch;

    globalThis.fetch = async (url, init) => {
      const u = String(url);
      calls.push({ method: init?.method || 'GET', url: u });
      if (u.endsWith('/pulls/152')) {
        return new Response(
          JSON.stringify({
            number: 152,
            title: 'Add export buttons',
            html_url: 'https://github.com/Gouravsiddoju/OpenScript/pull/152',
            state: 'open',
            draft: false,
            mergeable: true,
            head: { ref: 'feat/btn-152', sha: 'sha152', repo: { full_name: 'Gouravsiddoju/OpenScript' } },
            base: { ref: 'dev' },
          }),
          { status: 200 }
        );
      }
      if (u.includes('/check-runs')) {
        return new Response(
          JSON.stringify({
            check_runs: [
              { name: 'Build & Verify Monorepo', status: 'completed', conclusion: 'success' },
              { name: 'Friday AI Review', status: 'in_progress', conclusion: null },
            ],
          }),
          { status: 200 }
        );
      }
      if (u.endsWith('/pulls/152/merge')) {
        return new Response(JSON.stringify({ merged: true, sha: 'mergedsha123' }), { status: 200 });
      }
      if (u.includes('/git/refs/heads/')) {
        return new Response(null, { status: 204 });
      }
      return new Response('{}', { status: 404 });
    };

    try {
      const res = await handleComponentInteraction(
        {
          data: { custom_id: 'pr_merge:152:squash' },
          member: { user: { id: '481463729888690179', username: 'whipslasher' }, roles: ['1577996876475535410'] },
          message: { embeds: [{ title: 'PR #152 · Add export buttons', fields: [] }], components: [{ type: 1 }] },
        },
        { OPS_KV: kv, DISCORD_ROLE_MAINTAINERS: '1577996876475535410', GITHUB_TOKEN: 'ghp_x', GITHUB_REPO: 'Gouravsiddoju/OpenScript' },
        { waitUntil: (p) => bgPromises.push(p) }
      );
      await Promise.all(bgPromises);

      expect(res.type).toBe(7); // RESPONSE_TYPE_UPDATE_MESSAGE
      expect(res.data.embeds[0].fields[0].value).toContain('Merged (`squash`)');
      expect(res.data.components[0].components[0].disabled).toBe(true);
      expect(calls.some((c) => c.method === 'PUT' && c.url.endsWith('/pulls/152/merge'))).toBe(true);
      expect(calls.some((c) => c.method === 'DELETE' && c.url.includes('feat%2Fbtn-152'))).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
