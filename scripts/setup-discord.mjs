import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const DISCORD_API_BASE = 'https://discord.com/api/v10';
const CHANNEL_TYPE_TEXT = 0;
const CHANNEL_TYPE_CATEGORY = 4;
const PERM_VIEW_CHANNEL = 1n << 10n;
const PERM_SEND_MESSAGES = 1n << 11n;

export const ORG_ROLE_BLUEPRINT = [
  {
    name: 'Maintainers',
    color: 0xf1c40f,
    mentionable: true,
    hoist: false,
    githubSecret: 'DISCORD_ROLE_MAINTAINERS',
  },
  {
    name: 'Devs',
    color: 0x3498db,
    mentionable: true,
    hoist: false,
    githubSecret: 'DISCORD_ROLE_DEVS',
  },
  {
    name: 'Ops',
    color: 0xe74c3c,
    mentionable: true,
    hoist: false,
    githubSecret: 'DISCORD_ROLE_OPS',
  },
];

export const DEFAULT_ORG_PROJECTS = [
  {
    slug: 'openscript',
    name: 'OpenScript',
    repo: 'Gouravsiddoju/OpenScript',
    devUrl: 'https://dev-openscript.ssnpictures.in',
    prodUrl: 'https://openscript.ssnpictures.in',
  },
];

/**
 * Shared organization-wide Discord categories & channels across all projects/repos.
 */
export const ORG_SHARED_BLUEPRINT = [
  {
    category: 'Organization',
    channels: [
      {
        name: 'welcome-and-rules',
        topic: 'Onboarding guide for new joiners, git branching, commits, PR & merge rules',
        readOnlyForEveryone: true,
      },
      {
        name: 'announcements',
        topic: 'Org-wide announcements, milestones, and major releases across all projects',
        webhookName: 'Org Announcements',
        githubSecret: 'DISCORD_ANNOUNCEMENTS_WEBHOOK',
        scope: 'all-repos',
        readOnlyForEveryone: true,
      },
      {
        name: 'general',
        topic: 'General organization discussion across all teams and projects',
      },
      {
        name: 'standup',
        topic: 'Daily async updates, priorities, and blockers across the org',
        webhookName: 'Org Standup',
        githubSecret: 'DISCORD_STANDUP_WEBHOOK',
        scope: 'all-repos',
      },
      {
        name: 'ops-incidents',
        topic: 'Org-wide outages, Cloudflare/database incidents, and on-call coordination',
        webhookName: 'Org Ops Incidents',
        githubSecret: 'DISCORD_OPS_WEBHOOK',
        scope: 'all-repos',
        defaultAutoArchiveDuration: 4320,
      },
    ],
  },
  {
    category: 'Security & Compliance',
    channels: [
      {
        name: 'security-alerts',
        topic: 'Cross-org security fixes, SAST scan results, and dependency audit alerts',
        webhookName: 'Org Security Bot',
        githubSecret: 'DISCORD_SECURITY_WEBHOOK',
        scope: 'all-repos',
      },
    ],
  },
];

export function sanitizeSlug(input) {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Parses `--project <slug>[:owner/repo[:Display Name]]` flags (or falls back to DEFAULT_ORG_PROJECTS).
 */
export function parseProjectSpecs(argv = []) {
  const defaultsBySlug = new Map(DEFAULT_ORG_PROJECTS.map((p) => [p.slug, p]));
  const specs = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--project' && argv[i + 1]) {
      const parts = argv[++i].split(':');
      const rawSlug = parts[0] || '';
      const repo = parts[1]?.trim() || null;
      const customName = parts[2]?.trim() || null;
      const slug = sanitizeSlug(rawSlug);
      if (slug) {
        const known = defaultsBySlug.get(slug);
        const displayName =
          customName ||
          known?.name ||
          rawSlug
            .trim()
            .split(/[-_\s]+/)
            .filter(Boolean)
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' ');
        specs.push({
          ...(known || {}),
          slug,
          name: displayName || slug,
          repo: repo ?? known?.repo ?? null,
        });
      }
    }
  }
  return specs.length > 0 ? specs : DEFAULT_ORG_PROJECTS;
}

export function buildOrgBlueprint(projects = DEFAULT_ORG_PROJECTS, options = {}) {
  const includeOrgChannels = !options.projectOnly;
  const blueprint = includeOrgChannels
    ? ORG_SHARED_BLUEPRINT.map((g) => ({
        category: g.category,
        channels: g.channels.map((c) => ({ ...c })),
      }))
    : [];

  for (const proj of projects) {
    const slug = sanitizeSlug(proj.slug);
    const name = proj.name || slug;
    const repo = proj.repo || null;
    if (!slug) continue;

    blueprint.push({
      category: `Project: ${name}`,
      channels: [
        {
          name: `${slug}-dev`,
          topic: `${name} dev CI builds and staging deploys${proj.devUrl ? ` (${proj.devUrl})` : ''}`,
          webhookName: `${name} Dev CI`,
          githubSecret: 'DISCORD_DEV_WEBHOOK',
          repo,
        },
        {
          name: `${slug}-prod`,
          topic: `${name} production builds and live releases${proj.prodUrl ? ` (${proj.prodUrl})` : ''}`,
          webhookName: `${name} Prod CI`,
          githubSecret: 'DISCORD_PROD_WEBHOOK',
          repo,
        },
        {
          name: `${slug}-issues`,
          topic: `${name} bug reports, feature tickets, and issue triage${repo ? ` (${repo})` : ''}`,
          webhookName: `${name} GitHub Issues`,
          githubSecret: 'DISCORD_ISSUES_WEBHOOK',
          githubEvents: ['issues', 'issue_comment'],
          repo,
        },
        {
          name: `${slug}-prs`,
          topic: `${name} pull requests, reviews, and merges${repo ? ` (${repo})` : ''}`,
          webhookName: `${name} GitHub PRs`,
          githubSecret: 'DISCORD_PRS_WEBHOOK',
          githubEvents: ['pull_request', 'pull_request_review'],
          repo,
          defaultAutoArchiveDuration: 4320,
        },
        {
          name: `${slug}-general`,
          topic: `${name} project engineering and design discussion`,
        },
      ],
    });
  }

  return blueprint;
}

export const DISCORD_BLUEPRINT = buildOrgBlueprint(DEFAULT_ORG_PROJECTS);

export function maskWebhookUrl(url) {
  if (!url) return '';
  return String(url).replace(/(\/webhooks\/\d+\/)([^/]+)(\/.*)?$/, '$1***REDACTED***$3');
}

export function planDiscordRoles(existingRoles = [], roleBlueprint = ORG_ROLE_BLUEPRINT) {
  const byName = new Map(
    (existingRoles || []).map((r) => [String(r.name || '').trim().toLowerCase(), r])
  );
  return roleBlueprint.map((role) => {
    const match = byName.get(role.name.toLowerCase());
    return {
      ...role,
      existingId: match?.id ?? null,
    };
  });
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
        repo: channel.repo ?? null,
        scope: channel.scope ?? 'project',
        readOnlyForEveryone: Boolean(channel.readOnlyForEveryone),
        defaultAutoArchiveDuration: channel.defaultAutoArchiveDuration ?? null,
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
      'User-Agent': 'OpenScript-Org-Setup/2.0',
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
    throw new Error(`gh secret set ${secretName} (${repo}) failed: ${result.stderr || result.stdout}`);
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
  const projectOnly = argv.includes('--project-only');
  const projects = parseProjectSpecs(argv);
  const blueprint = buildOrgBlueprint(projects, { projectOnly });
  const configuredRepos = Array.from(new Set(projects.map((p) => p.repo).filter(Boolean)));

  if (isDryRun) {
    const rolePlan = planDiscordRoles([], ORG_ROLE_BLUEPRINT);
    const plan = planDiscordChannels([], blueprint);
    console.log('[setup-discord] Dry-run org plan (no API calls executed):');
    console.log(
      `  [Roles] ${rolePlan.map((r) => `@${r.name} (${r.githubSecret})`).join(', ')}`
    );
    for (const item of plan) {
      if (item.kind === 'category') {
        console.log(`  [Category] ${item.name}`);
      } else {
        const extra = [
          item.githubSecret ? `secret=${item.githubSecret}` : null,
          item.githubEvents ? `gh-events=${item.githubEvents.join(',')}` : null,
          item.readOnlyForEveryone ? 'read-only' : null,
          item.defaultAutoArchiveDuration ? `threads=${item.defaultAutoArchiveDuration}m` : null,
          item.repo ? `repo=${item.repo}` : item.scope === 'all-repos' ? `repos=${configuredRepos.join(',') || 'none'}` : null,
        ]
          .filter(Boolean)
          .join(' ');
        console.log(`    #${item.name} ${extra ? `(${extra})` : ''}`);
      }
    }
    return { dryRun: true, plan, rolePlan, projects };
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

  const existingRoles = await discordRequest('GET', `/guilds/${guildId}/roles`, token);
  const rolePlan = planDiscordRoles(existingRoles, ORG_ROLE_BLUEPRINT);
  const roleIdsByName = new Map();

  for (const role of rolePlan) {
    let roleId = role.existingId;
    if (!roleId) {
      const createdRole = await discordRequest('POST', `/guilds/${guildId}/roles`, token, {
        name: role.name,
        color: role.color,
        mentionable: role.mentionable,
        hoist: role.hoist,
      });
      roleId = createdRole.id;
      console.log(`Created role: @${role.name} (${roleId})`);
    } else {
      console.log(`Reusing existing role: @${role.name} (${roleId})`);
    }
    roleIdsByName.set(role.name, roleId);

    if (syncGitHub && role.githubSecret && configuredRepos.length > 0) {
      for (const repo of configuredRepos) {
        setGitHubSecret(repo, role.githubSecret, roleId);
        console.log(`Synced GitHub secret ${role.githubSecret} on ${repo}`);
      }
    }
  }

  const existingChannels = await discordRequest('GET', `/guilds/${guildId}/channels`, token);
  const plan = planDiscordChannels(existingChannels, blueprint);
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
    const permissionOverwrites = item.readOnlyForEveryone
      ? [
          {
            id: guildId, // @everyone role ID equals guildId
            type: 0,
            allow: String(PERM_VIEW_CHANNEL),
            deny: String(PERM_SEND_MESSAGES),
          },
          ...['Maintainers', 'Ops']
            .map((r) => roleIdsByName.get(r))
            .filter(Boolean)
            .map((roleId) => ({
              id: roleId,
              type: 0,
              allow: String(PERM_VIEW_CHANNEL | PERM_SEND_MESSAGES),
              deny: '0',
            })),
        ]
      : undefined;

    if (!channelId) {
      const createdCh = await discordRequest('POST', `/guilds/${guildId}/channels`, token, {
        name: item.name,
        type: CHANNEL_TYPE_TEXT,
        parent_id: parentId,
        topic: item.topic,
        ...(item.defaultAutoArchiveDuration
          ? { default_auto_archive_duration: item.defaultAutoArchiveDuration }
          : {}),
        ...(permissionOverwrites ? { permission_overwrites: permissionOverwrites } : {}),
      });
      channelId = createdCh.id;
      console.log(`Created channel: #${item.name} (${item.category})`);
    } else {
      console.log(`Reusing existing channel: #${item.name}`);
      if (item.defaultAutoArchiveDuration || permissionOverwrites) {
        await discordRequest('PATCH', `/channels/${channelId}`, token, {
          ...(item.defaultAutoArchiveDuration
            ? { default_auto_archive_duration: item.defaultAutoArchiveDuration }
            : {}),
          ...(permissionOverwrites ? { permission_overwrites: permissionOverwrites } : {}),
        });
        console.log(`Updated permissions/thread defaults on #${item.name}`);
      }
    }

    if (item.webhookName) {
      const webhookUrl = await ensureWebhook(channelId, item.webhookName, token);
      provisionedWebhooks.push({
        channel: item.name,
        webhookName: item.webhookName,
        webhookUrl,
        githubSecret: item.githubSecret,
        githubEvents: item.githubEvents,
        repo: item.repo,
      });

      const targetRepos =
        item.scope === 'all-repos' ? configuredRepos : item.repo ? [item.repo] : [];

      if (syncGitHub && item.githubSecret) {
        for (const repo of targetRepos) {
          setGitHubSecret(repo, item.githubSecret, webhookUrl);
          console.log(`Synced GitHub secret ${item.githubSecret} on ${repo} (${maskWebhookUrl(webhookUrl)})`);
        }
      }

      if (syncGitHub && item.githubEvents?.length && item.repo) {
        const hookResult = ensureGitHubWebhook(item.repo, webhookUrl, item.githubEvents);
        console.log(
          `GitHub webhook (${hookResult.status}) on ${item.repo} -> #${item.name} [${item.githubEvents.join(', ')}]`
        );
      }
    }
  }

  if (!syncGitHub && provisionedWebhooks.length > 0) {
    console.log('\nProvisioned webhooks (re-run with --sync-github to auto-configure GitHub repos):');
    for (const wh of provisionedWebhooks) {
      console.log(`  #${wh.channel}: ${maskWebhookUrl(wh.webhookUrl)}`);
    }
  }

  return { dryRun: false, webhooksCount: provisionedWebhooks.length, projects };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('[setup-discord] Error:', err.message || err);
    process.exit(1);
  });
}
