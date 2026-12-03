const INTERACTION_TYPE_PING = 1;
const INTERACTION_TYPE_APPLICATION_COMMAND = 2;
const RESPONSE_TYPE_PONG = 1;
const RESPONSE_TYPE_CHANNEL_MESSAGE = 4;
const EPHEMERAL_FLAG = 64;

const COLOR_INFO = 0x3498db;
const COLOR_GREEN = 0x2ecc71;
const COLOR_AMBER = 0xf59e0b;
const COLOR_RED = 0xe74c3c;

const GITHUB_API_BASE = 'https://api.github.com';
const STALE_PR_HOURS = 48;

export function hexToUint8Array(hex) {
  const clean = String(hex || '').trim();
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    return null;
  }
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/**
 * Verifies Discord Ed25519 request signatures using Web Crypto.
 */
export async function verifyDiscordSignature(rawBody, signatureHex, timestamp, publicKeyHex) {
  if (!signatureHex || !timestamp || !publicKeyHex) return false;
  const sigBytes = hexToUint8Array(signatureHex);
  const keyBytes = hexToUint8Array(publicKeyHex);
  if (!sigBytes || !keyBytes || keyBytes.length !== 32 || sigBytes.length !== 64) {
    return false;
  }
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      keyBytes,
      { name: 'Ed25519' },
      false,
      ['verify']
    );
    const payload = new TextEncoder().encode(`${timestamp}${rawBody}`);
    return await crypto.subtle.verify('Ed25519', key, sigBytes, payload);
  } catch (err) {
    console.error(JSON.stringify({ event: 'signature_verify_error', error: err.message }));
    return false;
  }
}

export function getOptionValue(interaction, name) {
  const options = interaction?.data?.options || [];
  return options.find((o) => o.name === name)?.value;
}

function formatDurationMs(ms) {
  const mins = Math.max(1, Math.round(ms / 60000));
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem ? `${hrs}h ${rem}m` : `${hrs}h`;
}

export async function probeEndpoint(target, maxLatencyMs = 5000, timeoutMs = 8000) {
  const started = Date.now();
  try {
    const res = await fetch(target.url, { signal: AbortSignal.timeout(timeoutMs) });
    const latencyMs = Date.now() - started;
    if (!res.ok) {
      return {
        ...target,
        healthy: false,
        status: res.status,
        latencyMs,
        reason: `HTTP ${res.status}`,
      };
    }
    const body = await res.json().catch(() => null);
    if (!body || body.status !== 'ok') {
      return {
        ...target,
        healthy: false,
        status: res.status,
        latencyMs,
        reason: `Unhealthy payload: ${JSON.stringify(body)}`,
      };
    }
    return {
      ...target,
      healthy: true,
      slow: latencyMs > maxLatencyMs,
      status: res.status,
      latencyMs,
      reason: latencyMs > maxLatencyMs ? `High latency (${latencyMs}ms > ${maxLatencyMs}ms)` : 'ok',
    };
  } catch (err) {
    return {
      ...target,
      healthy: false,
      status: 0,
      latencyMs: Date.now() - started,
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}

async function githubFetch(path, token, init = {}) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'OpenScript-Cloudflare-Worker/1.0',
    ...(init.headers || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${GITHUB_API_BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`GitHub ${init.method || 'GET'} ${path} failed (${res.status}): ${text.slice(0, 200)}`);
  }
  if (res.status === 204) return null;
  return res.json();
}

async function resolveDiscordMention(kv, githubLogin) {
  if (!githubLogin) return 'unknown';
  if (kv) {
    const linked = await kv.get(`discord-link:${String(githubLogin).toLowerCase()}`);
    if (linked) return `<@${linked}> (@${githubLogin})`;
  }
  return `@${githubLogin}`;
}

function getEndpointTargets(env) {
  return [
    {
      key: 'staging',
      name: 'Staging Dev API',
      url: env.DEV_HEALTH_URL || 'https://dev-openscript.ssnpictures.in/api/v1/health',
      branch: 'dev',
    },
    {
      key: 'production',
      name: 'Production API',
      url: env.PROD_HEALTH_URL || 'https://openscript.ssnpictures.in/api/v1/health',
      branch: 'release',
    },
  ];
}

export async function runHealthSweepAndNotify(env) {
  const maxLatencyMs = Number(env.HEALTH_MAX_LATENCY_MS || 5000);
  const targets = getEndpointTargets(env);
  const results = await Promise.all(targets.map((t) => probeEndpoint(t, maxLatencyMs)));

  const opsPing = env.DISCORD_ROLE_OPS ? `<@&${env.DISCORD_ROLE_OPS}>` : '';
  const alerts = [];

  for (const res of results) {
    const kvKey = `health:${res.key}`;
    const prevRaw = env.OPS_KV ? await env.OPS_KV.get(kvKey) : null;
    const prev = prevRaw ? JSON.parse(prevRaw) : null;

    if (!res.healthy) {
      const since = prev?.healthy === false ? prev.since : new Date().toISOString();
      if (env.OPS_KV) {
        await env.OPS_KV.put(kvKey, JSON.stringify({ healthy: false, since, reason: res.reason }));
      }
      if (!prev || prev.healthy !== false) {
        alerts.push({
          content: opsPing || undefined,
          embeds: [
            {
              title: `🚨 [OpenScript] ${res.name} Down (${res.branch})`,
              description: `**Endpoint:** ${res.url}\n**Reason:** \`${res.reason}\``,
              color: COLOR_RED,
              timestamp: new Date().toISOString(),
            },
          ],
        });
      }
    } else {
      if (env.OPS_KV) {
        await env.OPS_KV.put(
          kvKey,
          JSON.stringify({ healthy: true, latencyMs: res.latencyMs, checkedAt: new Date().toISOString() })
        );
      }
      if (prev && prev.healthy === false) {
        const outageDuration = formatDurationMs(Date.now() - new Date(prev.since).getTime());
        alerts.push({
          embeds: [
            {
              title: `✅ [OpenScript] ${res.name} Recovered (${res.branch})`,
              description: `**Endpoint:** ${res.url}\n**Latency:** ${res.latencyMs}ms · **Downtime:** ~${outageDuration}`,
              color: COLOR_GREEN,
              timestamp: new Date().toISOString(),
            },
          ],
        });
      }
    }
  }

  const webhook = env.DISCORD_OPS_WEBHOOK || env.DISCORD_DEV_WEBHOOK;
  if (webhook) {
    for (const payload of alerts) {
      await fetch(webhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    }
  }

  return { results, alertsSent: alerts.length };
}

export async function handleSlashCommand(interaction, env) {
  const name = interaction?.data?.name;
  const repo = env.GITHUB_REPO || 'Gouravsiddoju/OpenScript';
  const discordUser = interaction?.member?.user || interaction?.user || null;

  if (name === 'status') {
    const maxLatencyMs = Number(env.HEALTH_MAX_LATENCY_MS || 5000);
    const results = await Promise.all(getEndpointTargets(env).map((t) => probeEndpoint(t, maxLatencyMs, 2400)));
    const allHealthy = results.every((r) => r.healthy);
    const fields = await Promise.all(
      results.map(async (r) => {
        const prevRaw = env.OPS_KV ? await env.OPS_KV.get(`health:${r.key}`) : null;
        const prev = prevRaw ? JSON.parse(prevRaw) : null;
        const stateIcon = !r.healthy ? '🔴 DOWN' : r.slow ? '🟡 SLOW' : '🟢 UP';
        const lastInfo = prev?.checkedAt ? `\nLast cron: ${prev.checkedAt}` : '';
        return {
          name: `${stateIcon} · ${r.name} (\`${r.branch}\`)`,
          value: `Status: **${r.reason}** · ${r.latencyMs}ms${lastInfo}`,
          inline: false,
        };
      })
    );
    return {
      type: RESPONSE_TYPE_CHANNEL_MESSAGE,
      data: {
        embeds: [
          {
            title: `[${repo}] Live Environment Status`,
            color: allHealthy ? COLOR_GREEN : COLOR_RED,
            fields,
            timestamp: new Date().toISOString(),
          },
        ],
      },
    };
  }

  if (name === 'link-github') {
    const githubUsername = String(getOptionValue(interaction, 'username') || '')
      .trim()
      .replace(/^@/, '');
    if (!githubUsername || !/^[a-zA-Z0-9-]+$/.test(githubUsername)) {
      return {
        type: RESPONSE_TYPE_CHANNEL_MESSAGE,
        data: {
          flags: EPHEMERAL_FLAG,
          content: 'Provide a valid GitHub username (letters, numbers, or hyphens).',
        },
      };
    }
    if (!env.OPS_KV || !discordUser?.id) {
      return {
        type: RESPONSE_TYPE_CHANNEL_MESSAGE,
        data: {
          flags: EPHEMERAL_FLAG,
          content: 'KV binding `OPS_KV` is required to persist GitHub links.',
        },
      };
    }
    await env.OPS_KV.put(`github-link:${discordUser.id}`, githubUsername);
    await env.OPS_KV.put(`discord-link:${githubUsername.toLowerCase()}`, discordUser.id);
    return {
      type: RESPONSE_TYPE_CHANNEL_MESSAGE,
      data: {
        flags: EPHEMERAL_FLAG,
        content: `Linked Discord <@${discordUser.id}> to GitHub **@${githubUsername}**. \`/issues\` and notifications will now recognize you.`,
      },
    };
  }

  if (!env.GITHUB_TOKEN) {
    return {
      type: RESPONSE_TYPE_CHANNEL_MESSAGE,
      data: {
        flags: EPHEMERAL_FLAG,
        content:
          `\`${repo}\` is private and \`GITHUB_TOKEN\` is not configured on this Cloudflare Worker yet. ` +
          'Set a fine-grained PAT (`npx wrangler secret put GITHUB_TOKEN --name openscript-discord-ops` with Issues Read/Write & Pull Requests Read) to enable `/prs`, `/issues`, and `/bug`.',
      },
    };
  }

  if (name === 'prs') {
    const branchFilter = String(getOptionValue(interaction, 'branch') || 'all').toLowerCase();
    const prs = await githubFetch(`/repos/${repo}/pulls?state=open&per_page=30`, env.GITHUB_TOKEN);
    const filtered =
      branchFilter === 'all' ? prs : prs.filter((p) => String(p.base?.ref || '').toLowerCase() === branchFilter);

    if (filtered.length === 0) {
      return {
        type: RESPONSE_TYPE_CHANNEL_MESSAGE,
        data: {
          embeds: [
            {
              title: `[${repo}] Open Pull Requests (${branchFilter})`,
              description: 'No open pull requests matching that filter.',
              color: COLOR_GREEN,
            },
          ],
        },
      };
    }

    const now = Date.now();
    const lines = await Promise.all(
      filtered.slice(0, 15).map(async (pr) => {
        const ageHrs = Math.floor((now - new Date(pr.updated_at || pr.created_at).getTime()) / 3600000);
        const staleTag = !pr.draft && ageHrs >= STALE_PR_HOURS ? ` ⏰ *(${Math.floor(ageHrs / 24)}d stale)*` : '';
        const draftTag = pr.draft ? ' `[DRAFT]`' : '';
        const author = await resolveDiscordMention(env.OPS_KV, pr.user?.login);
        return `• **[#${pr.number}](${pr.html_url})** ${pr.title}${draftTag}${staleTag}\n  \`${pr.head?.ref}\` → \`${pr.base?.ref}\` · ${author}`;
      })
    );
    return {
      type: RESPONSE_TYPE_CHANNEL_MESSAGE,
      data: {
        embeds: [
          {
            title: `[${repo}] Open Pull Requests (${filtered.length})`,
            description: lines.join('\n').slice(0, 3900),
            url: `https://github.com/${repo}/pulls`,
            color: COLOR_AMBER,
          },
        ],
      },
    };
  }

  if (name === 'issues') {
    let assigneeFilter = String(getOptionValue(interaction, 'assignee') || '')
      .trim()
      .replace(/^@/, '');
    if (!assigneeFilter && env.OPS_KV && discordUser?.id) {
      assigneeFilter = (await env.OPS_KV.get(`github-link:${discordUser.id}`)) || '';
    }
    const rawItems = await githubFetch(`/repos/${repo}/issues?state=open&per_page=50`, env.GITHUB_TOKEN);
    let openIssues = rawItems.filter((item) => !item.pull_request);
    if (assigneeFilter) {
      const lower = assigneeFilter.toLowerCase();
      openIssues = openIssues.filter((i) =>
        (i.assignees || []).some((a) => String(a.login).toLowerCase() === lower)
      );
    }

    const heading = assigneeFilter
      ? `Open Issues for @${assigneeFilter} (${openIssues.length})`
      : `All Open Issues (${openIssues.length})`;
    const desc =
      openIssues.length === 0
        ? 'No matching open issues found.'
        : openIssues
            .slice(0, 15)
            .map((i) => `• **[#${i.number}](${i.html_url})** ${i.title}`)
            .join('\n')
            .slice(0, 3900);

    return {
      type: RESPONSE_TYPE_CHANNEL_MESSAGE,
      data: {
        embeds: [
          {
            title: `[${repo}] ${heading}`,
            description: desc,
            url: `https://github.com/${repo}/issues`,
            color: openIssues.length === 0 ? COLOR_GREEN : COLOR_INFO,
          },
        ],
      },
    };
  }

  if (name === 'bug') {
    const title = String(getOptionValue(interaction, 'title') || '').trim();
    const details = String(getOptionValue(interaction, 'details') || '').trim();
    const priority = String(getOptionValue(interaction, 'priority') || '').trim().toLowerCase();
    if (!title) {
      return {
        type: RESPONSE_TYPE_CHANNEL_MESSAGE,
        data: { flags: EPHEMERAL_FLAG, content: 'A bug `title` is required.' },
      };
    }
    const labels = ['bug'];
    if (priority === 'high') labels.push('priority:high');
    if (priority === 'medium') labels.push('priority:medium');

    const reporterTag = discordUser ? `${discordUser.username} (<@${discordUser.id}>)` : 'Discord user';
    const body = `${details || '_Reported via Discord `/bug` command._'}\n\n---\nReported from Discord by ${reporterTag}.`;
    const created = await githubFetch(`/repos/${repo}/issues`, env.GITHUB_TOKEN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, body, labels }),
    });
    return {
      type: RESPONSE_TYPE_CHANNEL_MESSAGE,
      data: {
        embeds: [
          {
            title: `Created Bug #${created.number}`,
            description: `[${created.title}](${created.html_url})`,
            color: COLOR_INFO,
          },
        ],
      },
    };
  }

  return {
    type: RESPONSE_TYPE_CHANNEL_MESSAGE,
    data: { flags: EPHEMERAL_FLAG, content: `Unknown command: \`${name}\`` },
  };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (request.method === 'GET' && url.pathname === '/health') {
        return Response.json({ status: 'ok', service: 'openscript-discord-ops' });
      }

      if (request.method === 'POST' && (url.pathname === '/interactions' || url.pathname === '/')) {
        const signature = request.headers.get('x-signature-ed25519');
        const timestamp = request.headers.get('x-signature-timestamp');
        const rawBody = await request.text();
        const isValid = await verifyDiscordSignature(
          rawBody,
          signature,
          timestamp,
          env.DISCORD_PUBLIC_KEY
        );
        if (!isValid) {
          return new Response('Invalid request signature', { status: 401 });
        }

        const interaction = JSON.parse(rawBody);
        if (interaction.type === INTERACTION_TYPE_PING) {
          return Response.json({ type: RESPONSE_TYPE_PONG });
        }
        if (interaction.type === INTERACTION_TYPE_APPLICATION_COMMAND) {
          const payload = await handleSlashCommand(interaction, env);
          console.log(JSON.stringify({ event: 'discord_command', command: interaction.data?.name }));
          return Response.json(payload);
        }
        return Response.json({ error: 'Unsupported interaction type' }, { status: 400 });
      }

      return Response.json({ error: 'Not found' }, { status: 404 });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.error(JSON.stringify({ event: 'worker_error', path: url.pathname, error: message }));
      return Response.json(
        {
          type: RESPONSE_TYPE_CHANNEL_MESSAGE,
          data: { flags: EPHEMERAL_FLAG, content: `Command failed: ${message}` },
        },
        { status: 200 }
      );
    }
  },

  async scheduled(controller, env, ctx) {
    const cron = controller.cron || '';
    if (cron === '0 4 * * *' && env.GITHUB_TOKEN) {
      const repo = env.GITHUB_REPO || 'Gouravsiddoju/OpenScript';
      ctx.waitUntil(
        (async () => {
          for (const mode of ['digest', 'standup']) {
            await githubFetch(`/repos/${repo}/actions/workflows/discord-ops.yml/dispatches`, env.GITHUB_TOKEN, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ref: 'dev', inputs: { mode } }),
            }).catch((err) => {
              console.error(JSON.stringify({ event: 'cron_dispatch_error', mode, error: err.message }));
            });
          }
        })()
      );
    }
    ctx.waitUntil(
      runHealthSweepAndNotify(env).catch((err) => {
        console.error(JSON.stringify({ event: 'cron_health_error', error: err.message }));
      })
    );
  },
};
