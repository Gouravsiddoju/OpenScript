import { pathToFileURL } from 'node:url';

const DISCORD_API_BASE = 'https://discord.com/api/v10';

export const SLASH_COMMANDS = [
  {
    name: 'status',
    description: 'Check live health & latency of OpenScript dev staging and production APIs',
    type: 1,
  },
  {
    name: 'prs',
    description: 'List open OpenScript Pull Requests awaiting review',
    type: 1,
    options: [
      {
        name: 'branch',
        description: 'Filter by base branch (defaults to all)',
        type: 3,
        required: false,
        choices: [
          { name: 'all', value: 'all' },
          { name: 'dev', value: 'dev' },
          { name: 'release', value: 'release' },
        ],
      },
    ],
  },
  {
    name: 'issues',
    description: 'List open GitHub issues (defaults to your linked GitHub user if set)',
    type: 1,
    options: [
      {
        name: 'assignee',
        description: 'GitHub username to filter by (optional)',
        type: 3,
        required: false,
      },
    ],
  },
  {
    name: 'bug',
    description: 'Create a labeled bug issue in Gouravsiddoju/OpenScript',
    type: 1,
    options: [
      {
        name: 'title',
        description: 'Short bug title',
        type: 3,
        required: true,
      },
      {
        name: 'details',
        description: 'Reproduction steps or context',
        type: 3,
        required: false,
      },
      {
        name: 'priority',
        description: 'Optional priority label',
        type: 3,
        required: false,
        choices: [
          { name: 'high', value: 'high' },
          { name: 'medium', value: 'medium' },
        ],
      },
    ],
  },
  {
    name: 'link-github',
    description: 'Link your Discord account to your GitHub username for mentions & /issues',
    type: 1,
    options: [
      {
        name: 'username',
        description: 'Your GitHub login (without @)',
        type: 3,
        required: true,
      },
    ],
  },
  {
    name: 'rules',
    description: 'Show OpenScript branch, commit, PR & merge rules for contributors',
    type: 1,
  },
];

export async function main(argv = process.argv.slice(2)) {
  const isDryRun = argv.includes('--dry-run');
  const getArg = (flag) => {
    const idx = argv.indexOf(flag);
    return idx !== -1 && argv[idx + 1] ? argv[idx + 1] : null;
  };
  const endpointUrl = getArg('--endpoint') || process.env.DISCORD_INTERACTIONS_URL || null;

  if (isDryRun) {
    console.log('[register-discord-commands] Dry-run commands:', SLASH_COMMANDS.map((c) => `/${c.name}`).join(', '));
    return { dryRun: true, commands: SLASH_COMMANDS };
  }

  const token = process.env.DISCORD_BOT_TOKEN?.trim();
  const appId = process.env.DISCORD_APP_ID?.trim() || '1577983758039130163';
  const guildId = process.env.DISCORD_GUILD_ID?.trim() || '1577737486111744010';
  if (!token) {
    throw new Error('Missing DISCORD_BOT_TOKEN');
  }

  const headers = {
    Authorization: `Bot ${token}`,
    'Content-Type': 'application/json',
  };

  const cmdRes = await fetch(
    `${DISCORD_API_BASE}/applications/${appId}/guilds/${guildId}/commands`,
    { method: 'PUT', headers, body: JSON.stringify(SLASH_COMMANDS) }
  );
  if (!cmdRes.ok) {
    throw new Error(`Register commands failed (${cmdRes.status}): ${await cmdRes.text()}`);
  }
  const registered = await cmdRes.json();
  console.log(`[register-discord-commands] Registered ${registered.length} guild slash commands.`);

  if (endpointUrl) {
    const appRes = await fetch(`${DISCORD_API_BASE}/applications/@me`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ interactions_endpoint_url: endpointUrl }),
    });
    if (!appRes.ok) {
      throw new Error(`Set interactions_endpoint_url failed (${appRes.status}): ${await appRes.text()}`);
    }
    console.log(`[register-discord-commands] Set interactions_endpoint_url -> ${endpointUrl}`);
  }

  return { dryRun: false, registeredCount: registered.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('[register-discord-commands] Error:', err.message || err);
    process.exit(1);
  });
}
