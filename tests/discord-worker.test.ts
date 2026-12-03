import { describe, it, expect } from 'vitest';
import worker, {
  verifyDiscordSignature,
  handleSlashCommand,
  runHealthSweepAndNotify,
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
  it('registers all 5 expected slash commands', () => {
    expect(SLASH_COMMANDS.map((c) => c.name)).toEqual([
      'status',
      'prs',
      'issues',
      'bug',
      'link-github',
    ]);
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
});
