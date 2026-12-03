#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const DISCORD_API_BASE = 'https://discord.com/api/v10';
const CHANNEL_TYPE_TEXT = 0;
const CHANNEL_TYPE_CATEGORY = 4;

/**
 * Canonical OpenScript Discord server layout: categories, channels, and optional
 * GitHub/CI automation bindings.
 */
export const DISCORD_BLUEPRINT = [
  {
    category: 'Engineering & Releases',
    channels: [
      {
        name: 'dev',
        topic: 'Dev branch CI builds and https://dev-openscript.ssnpictures.in deployments',
        webhookName: 'OpenScript Dev CI',
        githubSecret: 'DISCORD_DEV_WEBHOOK',
      },
      {
        name: 'prod',
        topic: 'Production release builds and https://openscript.ssnpictures.in deployments',
        webhookName: 'OpenScript Prod CI',
        githubSecret: 'DISCORD_PROD_WEBHOOK',
      },
    ],
  },
  {
    category: 'Tracking & Security',
    channels: [
      {
        name: 'issues',
        topic: 'GitHub bug reports, feature tickets, and triage assignments',
        webhookName: 'OpenScript GitHub Issues',
        githubEvents: ['issues', 'issue_comment'],
      },
      {
        name: 'prs',
        topic: 'Pull requests targeting dev/release, code reviews, and merges',
        webhookName: 'OpenScript GitHub PRs',
        githubEvents: ['pull_request', 'pull_request_review'],
      },
      {
        name: 'security-alerts',
        topic: 'Security fixes, SAST findings, and dependency audit alerts',
        webhookName: 'OpenScript Security Bot',
        githubSecret: 'DISCORD_SECURITY_WEBHOOK',
      },
    ],
  },
  {
    category: 'Team',
    channels: [
      {
        name: 'general',
        topic: 'General team coordination for OpenScript Studio',
      },
      {
        name: 'standup',
        topic: 'Daily async engineering updates and blockers',
      },
    ],
  },
];

export function maskWebhookUrl(url) {
  if (!url) return '';
  return String(url).replace(/(\/webhooks\/\d+\/)([^/]+)(\/.*)?$/, '$1***REDACTED***$3');
}

export function planDiscordChannels(existingChannels, blueprint = DISCORD_BLUEPRINT) {
  const byCategoryName = new Map();
  const byChannelKey = new Map();

  for (const ch of existingChannels || []) {
    const normalized = String(ch.name || '').trim().toLowerCase();
    if (ch.type === CHANNEL_TYPE_CATEGORY) {
      byCategoryName.set(normalized, ch);
    } else if (ch.type === CHANNEL_TYPE_TEXT) {
      const parentKey = ch.parent_id || 'root';
      byChannelKey.set(`${parentKey}:${normalized}`, ch);
      byChannelKey.set(`any:${normalized}`, ch);
    }
  }

  const actions = [];
  for (const group of blueprint) {
    const existingCat = byCategoryName.get(group.category.toLowerCase());
    actions.push({
      kind: 'category',
      name: group.category,
      existingId: existingCat?.id ?? null,
    });

    for (const channel of group.channels) {
      const match =
        (existingCat && byChannelKey.get(`${existingCat.id}:${channel.name.toLowerCase()}`)) ||
        byChannelKey.get(`any:${channel.name.toLowerCase()}`);

      actions.push({
        kind: 'channel',
        category: group.category,
        name: channel.name,
        topic: channel.topic,
        existingId: match?.id ?? null,
        webhookName: channel.webhookName ?? null,
        githubSecret: channel.githubSecret ?? null,
        githubEvents: channel.githubEvents ?? null,
      });
    }
  }

  return actions;
}

async function discordRequest(method, path, token, body) {
  const res = await fetch(`${DISCORD_API_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bot ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'OpenScript-Org-Setup/1.0',
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 429) {
    const retryPayload = await res.json().catch(() => ({}));
    const waitMs = Math.ceil((Number(retryPayload.retry_after) || 1) * 1000) + 150;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    return discordRequest(method, path, token, body);
  }

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Discord API ${method} ${path} failed (${res.status}): ${text}`);
  }
  return text ? JSON.parse(text) : null;
}

async function ensureWebhook(channelId, webhookName, token) {
  const existing = await discordRequest('GET', `/channels/${channelId}/webhooks`, token);
  const found = (existing || []).find((w) => w.name === webhookName && w.token);
  if (found) {
    return `${DISCORD_API_BASE}/webhooks/${found.id}/${found.token}`;
  }

  const created = await discordRequest('POST', `/channels/${channelId}/webhooks`, token, {
    name: webhookName,
  });
  return `${DISCORD_API_BASE}/webhooks/${created.id}/${created.token}`;
}

function setGitHubSecret(repo, secretName, secretValue) {
  const result = spawnSync('gh', ['secret', 'set', secretName, '--repo', repo], {
    input: secretValue,
    encoding: 'utf-8',
  });
  if (result.status !== 0) {
    throw new Error(`gh secret set ${secretName} failed: ${result.stderr || result.stdout}`);
  }
}

function ensureGitHubWebhook(repo, discordWebhookUrl, events) {
  const githubDiscordUrl = `${discordWebhookUrl}/github`;
  const listRes = spawnSync('gh', ['api', `repos/${repo}/hooks`], { encoding: 'utf-8' });
  if (listRes.status !== 0) {
    throw new Error(`gh api repos/${repo}/hooks failed: ${listRes.stderr || listRes.stdout}`);
  }

  const hooks = JSON.parse(listRes.stdout || '[]');
  const existing = hooks.find((h) => h.config?.url === githubDiscordUrl);
  if (existing) {
    return { status: 'existing', id: existing.id };
  }

  const payload = JSON.stringify({
    name: 'web',
    active: true,
    events,
    config: {
      url: githubDiscordUrl,
      content_type: 'json',
      insecure_ssl: '0',
    },
  });
  const createRes = spawnSync(
    'gh',
    ['api', '--method', 'POST', `repos/${repo}/hooks`, '--input', '-'],
    { input: payload, encoding: 'utf-8' }
  );
  if (createRes.status !== 0) {
    throw new Error(`gh api POST repos/${repo}/hooks failed: ${createRes.stderr || createRes.stdout}`);
  }
  const created = JSON.parse(createRes.stdout || '{}');
  return { status: 'created', id: created.id };
}

export async function main(argv = process.argv.slice(2)) {
  const isDryRun = argv.includes('--dry-run');
  const syncGitHub = argv.includes('--sync-github');
  const repoArgIdx = argv.indexOf('--repo');
  const repo =
    repoArgIdx !== -1 && argv[repoArgIdx + 1]
      ? argv[repoArgIdx + 1]
      : process.env.GITHUB_REPOSITORY || 'Gouravsiddoju/OpenScript';

  if (isDryRun) {
    const plan = planDiscordChannels([]);
    console.log('[setup-discord] Dry-run plan (no API calls executed):');
    for (const item of plan) {
      if (item.kind === 'category') {
        console.log(`  [Category] ${item.name}`);
      } else {
        const extra = [
          item.githubSecret ? `secret=${item.githubSecret}` : null,
          item.githubEvents ? `gh-events=${item.githubEvents.join(',')}` : null,
        ]
          .filter(Boolean)
          .join(' ');
        console.log(`    #${item.name} ${extra ? `(${extra})` : ''}`);
      }
    }
    return { dryRun: true, plan };
  }

  const token = process.env.DISCORD_BOT_TOKEN?.trim();
  const guildId = process.env.DISCORD_GUILD_ID?.trim();
  if (!token || !guildId) {
    console.error(
      'Missing required environment variables: DISCORD_BOT_TOKEN and DISCORD_GUILD_ID.\n' +
        'Tip: run with --dry-run to preview channels without credentials.'
    );
    process.exit(1);
  }

  const existingChannels = await discordRequest('GET', `/guilds/${guildId}/channels`, token);
  const plan = planDiscordChannels(existingChannels);
  const categoryIds = new Map();
  const provisionedWebhooks = [];

  for (const item of plan) {
    if (item.kind === 'category') {
      if (item.existingId) {
        categoryIds.set(item.name, item.existingId);
      } else {
        const createdCat = await discordRequest('POST', `/guilds/${guildId}/channels`, token, {
          name: item.name,
          type: CHANNEL_TYPE_CATEGORY,
        });
        categoryIds.set(item.name, createdCat.id);
        console.log(`Created category: ${item.name}`);
      }
      continue;
    }

    const parentId = categoryIds.get(item.category);
    let channelId = item.existingId;
    if (!channelId) {
      const createdCh = await discordRequest('POST', `/guilds/${guildId}/channels`, token, {
        name: item.name,
        type: CHANNEL_TYPE_TEXT,
        parent_id: parentId,
        topic: item.topic,
      });
      channelId = createdCh.id;
      console.log(`Created channel: #${item.name} (${item.category})`);
    } else {
      console.log(`Reusing existing channel: #${item.name}`);
    }

    if (item.webhookName) {
      const webhookUrl = await ensureWebhook(channelId, item.webhookName, token);
      provisionedWebhooks.push({
        channel: item.name,
        webhookName: item.webhookName,
        webhookUrl,
        githubSecret: item.githubSecret,
        githubEvents: item.githubEvents,
      });

      if (syncGitHub && item.githubSecret) {
        setGitHubSecret(repo, item.githubSecret, webhookUrl);
        console.log(`Synced GitHub Actions secret ${item.githubSecret} (${maskWebhookUrl(webhookUrl)})`);
      }

      if (syncGitHub && item.githubEvents?.length) {
        const hookResult = ensureGitHubWebhook(repo, webhookUrl, item.githubEvents);
        console.log(
          `GitHub webhook (${hookResult.status}) -> #${item.name} for [${item.githubEvents.join(', ')}]`
        );
      }
    }
  }

  if (!syncGitHub && provisionedWebhooks.length > 0) {
    console.log('\nProvisioned webhooks (re-run with --sync-github to auto-configure GitHub):');
    for (const wh of provisionedWebhooks) {
      console.log(`  #${wh.channel}: ${maskWebhookUrl(wh.webhookUrl)}`);
    }
  }

  return { dryRun: false, webhooksCount: provisionedWebhooks.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('[setup-discord] Error:', err.message || err);
    process.exit(1);
  });
}
