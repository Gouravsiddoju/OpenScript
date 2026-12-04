Warning: truncated output (original token count: 11507)
Total output lines: 1170

import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const GITHUB_API_BASE = 'https://api.github.com';
const EMBED_COLOR_INFO = 0x3498db;
const EMBED_COLOR_AMBER = 0xf59e0b;
const EMBED_COLOR_RED = 0xe74c3c;
const EMBED_COLOR_GREEN = 0x2ecc71;
const STALE_PR_HOURS = 48;

export function parseDiscordUserMap(rawJson = process.env.DISCORD_USER_MAP) {
  if (!rawJson) return new Map();
  try {
    const obj = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    const map = new Map();
    for (const [ghLogin, discordId] of Object.entries(obj || {})) {
      if (ghLogin && discordId) {
        map.set(String(ghLogin).trim().toLowerCase(), String(discordId).trim());
      }
    }
    return map;
  } catch {
    return new Map();
  }
}

export function formatGithubPerson(login, userMap = new Map()) {
  if (!login) return 'unknown';
  const discordId = userMap.get(String(login).toLowerCase());
  return discordId ? `<@${discordId}> (@${login})` : `@${login}`;
}

export function formatRoleMentions(roleIds = []) {
  const valid = roleIds.map((r) => String(r || '').trim()).filter(Boolean);
  return valid.map((id) => `<@&${id}>`).join(' ');
}

export function formatIstTimestamp(isoString = new Date().toISOString()) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return String(isoString);

  const istFormatter = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return `${istFormatter.format(date)} IST (${date.toISOString()})`;
}

function truncateText(text, maxLen) {
  if (!text || text.length <= maxLen) return text;
  return `${text.slice(0, Math.max(0, maxLen - 16))}\n…and more truncated`;
}

function getIssuePriorityRank(issue) {
  const labelNames = (issue.labels || []).map((l) => String(l.name || '').toLowerCase());
  if (labelNames.includes('priority:high')) return 0;
  if (labelNames.includes('security')) return 1;
  if (labelNames.includes('priority:medium')) return 2;
  if (labelNames.includes('sast')) return 3;
  return 4;
}

/**
 * Filters out pull requests and groups open GitHub issues by assignee login.
 * Multiple assignees place an issue under each assigned owner; unassigned issues
 * fall into an 'Unassigned' bucket at the end.
 */
export function groupOpenIssuesByAssignee(rawItems = []) {
  const openIssues = rawItems.filter((item) => !item.pull_request && (item.state || 'open') === 'open');
  const groups = new Map();

  for (const issue of openIssues) {
    const assignees = Array.isArray(issue.assignees) && issue.assignees.length > 0
      ? issue.assignees.map((a) => a.login).filter(Boolean)
      : issue.assignee?.login
        ? [issue.assignee.login]
        : ['Unassigned'];

    for (const login of assignees) {
      if (!groups.has(login)) groups.set(login, []);
      groups.get(login).push(issue);
    }
  }

  const sortedEntries = Array.from(groups.entries())
    .map(([assignee, issues]) => {
      const sorted = [...issues].sort((a, b) => {
        const rankDiff = getIssuePriorityRank(a) - getIssuePriorityRank(b);
        if (rankDiff !== 0) return rankDiff;
        return Number(b.number) - Number(a.number);
      });
      return [assignee, sorted];
    })
    .sort(([a], [b]) => {
      if (a === 'Unassigned') return 1;
      if (b === 'Unassigned') return -1;
      return a.localeCompare(b);
    });

  return sortedEntries;
}

export function buildOpenPrsEmbed(
  prs = [],
  {
    repo = 'Gouravsiddoju/OpenScript',
    timestamp = new Date().toISOString(),
    userMap = parseDiscordUserMap(),
    staleHours = STALE_PR_HOURS,
  } = {}
) {
  const openPrs = prs.filter((p) => (p.state || 'open') === 'open');
  if (openPrs.length === 0) {
    return {
      title: `[${repo}] Open Pull Requests (0)`,
      description: 'No open pull requests awaiting review right now.',
      url: `https://github.com/${repo}/pulls`,
      color: EMBED_COLOR_GREEN,
      staleCount: 0,
      footer: { text: `Updated ${formatIstTimestamp(timestamp)}` },
    };
  }

  const nowMs = new Date(timestamp).getTime();
  let staleCount = 0;

  const lines = openPrs.map((pr) => {
    const headRef = pr.head?.ref || '?';
    const baseRef = pr.base?.ref || 'dev';
    const author = formatGithubPerson(pr.user?.login, userMap);
    const draftBadge = pr.draft ? ' `[DRAFT]`' : '';
    const updatedMs = new Date(pr.updated_at || pr.created_at || timestamp).getTime();
    const ageHours = Number.isFinite(updatedMs) ? Math.floor((nowMs - updatedMs) / 3600000) : 0;
    const isStale = !pr.draft && ageHours >= staleHours;
    if (isStale) staleCount += 1;
    const staleBadge = isStale ? ` ⏰ \`STALE (${Math.max(2, Math.floor(ageHours / 24))}d)\`` : '';
    const reviewers = (pr.requested_reviewers || [])
      .map((r) => formatGithubPerson(r.login, userMap))
      .join(', ');
    const reviewPart = reviewers ? ` · Review: ${reviewers}` : '';
    return `• **[#${pr.number}](${pr.html_url})** ${pr.title}${draftBadge}${staleBadge}\n  \`${headRef}\` → \`${baseRef}\` · by ${author}${reviewPart}`;
  });

  return {
    title: `[${repo}] Open Pull Requests (${openPrs.length}${staleCount ? ` · ${staleCount} stale` : ''})`,
    description: truncateText(lines.join('\n'), 3900),
    url: `https://github.com/${repo}/pulls`,
    color: staleCount > 0 ? EMBED_COLOR_RED : EMBED_COLOR_AMBER,
    staleCount,
    footer: { text: `Daily Digest · ${formatIstTimestamp(timestamp)}` },
  };
}

export function buildAssignedIssuesEmbed(
  rawItems = [],
  { repo = 'Gouravsiddoju/OpenScript', timestamp = new Date().toISOString() } = {}
) {
  const grouped = groupOpenIssuesByAssignee(rawItems);
  const totalUnique = rawItems.filter((i) => !i.pull_request && (i.state || 'open') === 'open').length;

  if (totalUnique === 0) {
    return {
      title: `[${repo}] Daily Open Issues by Assignee (0)`,
      description: 'Zero open issues remaining!',
      url: `https://github.com/${repo}/issues`,
      color: EMBED_COLOR_GREEN,
      footer: { text: `Updated ${formatIstTimestamp(timestamp)}` },
    };
  }

  const fields = [];
  for (const [assignee, issues] of grouped.slice(0, 24)) {
    const labelHeading =
      assignee === 'Unassigned' ? `Unassigned (${issues.length})` : `@${assignee} (${issues.length})`;
    const itemLines = [];
    for (const issue of issues) {
      const tags = (issue.labels || [])
        .map((l) => l.name)
        .filter((n) => ['priority:high', 'security', 'sast', 'bug'].includes(String(n).toLowerCase()))
        .slice(0, 2);
      const tagStr = tags.length ? ` [${tags.join(', ')}]` : '';
      const line = `• [#${issue.number}](${issue.html_url}) ${issue.title}${tagStr}`;
      if ([...itemLines, line].join('\n').length > 900) {
        const remaining = issues.length - itemLines.length;
        const query =
          assignee === 'Unassigned'
            ? 'is%3Aissue+is%3Aopen+no%3Aassignee'
            : `is%3Aissue+is%3Aopen+assignee%3A${encodeURIComponent(assignee)}`;
        itemLines.push(`…and [${remaining} more](https://github.com/${repo}/issues?q=${query})`);
        break;
      }
      itemLines.push(line);
    }
    fields.push({
      name: labelHeading,
      value: itemLines.join('\n'),
      inline: false,
    });
  }

  return {
    title: `[${repo}] Daily Open Issues by Assignee (${totalUnique})`,
    url: `https://github.com/${repo}/issues`,
    color: EMBED_COLOR_INFO,
    fields,
    footer: { text: `Daily Triage · ${formatIstTimestamp(timestamp)}` },
  };
}

export function extractFailedJobsAndSteps(jobs = []) {
  const failures = [];
  for (const job of jobs) {
    const failedSteps = (job.steps || [])
      .filter((s) => s.conclusion === 'failure' || s.conclusion === 'timed_out')
      .map((s) => s.name);
    if (
      failedSteps.length > 0 ||
      job.conclusion === 'failure' ||
      job.conclusion === 'timed_out' ||
      job.conclusion === 'cancelled'
    ) {
      failures.push({
        ...(job.id ? { jobId: job.id } : {}),
        jobName: job.name,
        conclusion: job.conclusion || 'failure',
        failedSteps,
        completedAt: job.completed_at || job.started_at || null,
      });
    }
  }
  return failures;
}

export function extractLogFailureSnippet(rawLog = '', maxLines = 15) {
  const cleanLines = String(rawLog || '')
    // eslint-disable-next-line no-control-regex
    .replace(/\x1B\[[0-9;]*m/g, '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z\s+/, '').trimEnd())
    .filter((line) => line.trim().length > 0);

  if (cleanLines.length === 0) return '';

  const errorIdx = cleanLines.findLastIndex((line) =>
    /(?:Error:|ERR!|FAIL\b|AssertionError|Process completed with exit code|SyntaxError|TypeError)/i.test(line)
  );
  if (errorIdx !== -1) {
    const start = Math.max(0, errorIdx - 4);
    const end = Math.min(cleanLines.length, errorIdx + maxLines - 4);
    return cleanLines.slice(start, end).join('\n');
  }
  return cleanLines.slice(-maxLines).join('\n');
}

export function buildDevOpsFailureEmbed({
  repo = 'Gouravsiddoju/OpenScript',
  workflowName = 'CI/CD Pipeline',
  runUrl,
  branch = 'dev',
  commitSha = '',
  commitMessage = '',
  actor = 'github-actions',
  failedAtIso = new Date().toISOString(),
  failedJobs = [],
  customError = '',
  logSnippet = '',
} = {}) {
  const shortSha = commitSha ? commitSha.slice(0, 7) : 'n/a';
  const fields = [
    { name: 'Branch / Commit', value: `\`${branch}\` (\`${shortSha}\`)`, inline: true },
    { name: 'Triggered By', value: `@${actor}`, inline: true },
    { name: 'Failed At', value: formatIstTimestamp(failedAtIso), inline: false },
  ];

  if (failedJobs.length > 0) {
    const jobText = failedJobs
      .map((j) => {
        const steps = j.failedSteps.length > 0 ? ` → Steps: \`${j.failedSteps.join('`, `')}\`` : '';
        return `• **${j.jobName}** (${j.conclusion})${steps}`;
      })
      .join('\n');
    fields.push({ name: 'Failed Jobs & Steps', value: truncateText(jobText, 1000), inline: false });
  }

  if (logSnippet) {
    fields.push({ name: 'Failure Log Tail', value: truncateText(`\`\`\`\n${logSnippet}\n\`\`\``, 1000), inline: false });
  }

  if (customError) {
    fields.push({ name: 'Failure Detail', value: truncateText(`\`\`\`\n${customError}\n\`\`\``, 1000), inline: false });
  }

  const desc = commitMessage ? `**Commit:** ${commitMessage.split('\n')[0]}` : undefined;
  return {
    title: `🚨 [${repo}] DevOps Failure: ${workflowName}`,
    description: desc,
    url: runUrl || `https://github.com/${repo}/actions`,
    color: EMBED_COLOR_RED,
    fields,
    footer: { text: `Immediate attention required · ${repo}` },
  };
}

export function buildCuratedPrEventEmbed({
  repo = 'Gouravsiddoju/OpenScript',
  eventName = 'pull_request',
  action = 'opened',
  pr = {},
  review = null,
  userMap = parseDiscordUserMap(),
  timestamp = new Date().toISOString(),
} = {}) {
  if (!pr || !pr.number) return null;

  const headRef = pr.head?.ref || '?';
  const baseRef = pr.base?.ref || 'dev';
  const author = formatGithubPerson(pr.user?.login, userMap);
  const diffStats =
    pr.changed_files !== undefined
      ? `${pr.changed_files} files (+${pr.additions || 0} / -${pr.deletions || 0})`
      : 'n/a';
  const reviewers = (pr.requested_reviewers || [])
    .map((r) => formatGithubPerson(r.login, userMap))
    .join(', ');

  if (eventName === 'pull_request') {
    if (action === 'opened' && pr.draft) {
      re…5507 tokens truncated…onst prevRun =
      currentIdx !== -1
        ? runs[currentIdx + 1]
        : runs.find((r) => String(r.id) !== String(runId));
    if (!prevRun || prevRun.conclusion !== 'failure') {
      return { recovered: false };
    }

    let prevFailedJobs = [];
    let prevLogSnippet = '';
    try {
      const prevJobsData = await githubFetch(`/repos/${repo}/actions/runs/${prevRun.id}/jobs?per_page=50`, token);
      prevFailedJobs = extractFailedJobsAndSteps(prevJobsData.jobs || []);
      const primaryPrevJob = prevFailedJobs.find((j) => j.jobId);
      if (primaryPrevJob) {
        prevLogSnippet = await fetchFailedStepLogSnippet(repo, primaryPrevJob.jobId, token);
      }
    } catch {
      // Keep recovery notification working even if previous job logs already expired
    }

    const embed = buildCiRecoveryEmbed({
      repo,
      runId,
      branch,
      currentRun,
      prevRun,
      prevFailedJobs,
      prevLogSnippet,
      userMap,
    });

    if (isDryRun) {
      console.log(JSON.stringify({ mode, embed }, null, 2));
      return { dryRun: true, recovered: true, embed };
    }

    await postDiscordWebhook(process.env.DISCORD_OPS_WEBHOOK, [embed]);
    const branchWebhook = branch === 'release' ? process.env.DISCORD_PROD_WEBHOOK : process.env.DISCORD_DEV_WEBHOOK;
    if (branchWebhook && branchWebhook !== process.env.DISCORD_OPS_WEBHOOK) {
      await postDiscordWebhook(branchWebhook, [embed]);
    }
    console.log(`[discord-digest] Posted CI recovery alert for branch ${branch}.`);
    return { recovered: true };
  }

  if (mode === 'health-check') {
    const maxLatencyMs = Number(process.env.HEALTH_MAX_LATENCY_MS || 5000);
    const targets = [
      {
        name: 'Staging Dev API Health',
        url: process.env.DEV_HEALTH_URL || 'https://dev-openscript.ssnpictures.in/api/v1/health',
        branch: 'dev',
      },
      {
        name: 'Production API Health',
        url: process.env.PROD_HEALTH_URL || 'https://openscript.ssnpictures.in/api/v1/health',
        branch: 'release',
      },
    ];
    const failures = [];
    await Promise.all(
      targets.map(async (target) => {
        const started = Date.now();
        try {
          const res = await fetch(target.url, { signal: AbortSignal.timeout(10000) });
          const latencyMs = Date.now() - started;
          if (!res.ok) {
            failures.push(`${target.name} (${target.url}) returned HTTP ${res.status} (${latencyMs}ms)`);
          } else {
            const body = await res.json().catch(() => null);
            if (!body || body.status !== 'ok') {
              failures.push(`${target.name} (${target.url}) unhealthy payload: ${JSON.stringify(body)}`);
            } else if (latencyMs > maxLatencyMs) {
              failures.push(`${target.name} (${target.url}) slow response: ${latencyMs}ms > ${maxLatencyMs}ms`);
            }
          }
        } catch (err) {
          failures.push(`${target.name} (${target.url}) unreachable: ${err.message || err}`);
        }
      })
    );

    if (failures.length === 0) {
      console.log('[discord-digest] All DevOps health endpoints healthy.');
      return { healthy: true };
    }

    const embed = buildDevOpsFailureEmbed({
      repo,
      workflowName: 'Live Service Health Probe',
      runUrl: process.env.GITHUB_RUN_ID
        ? `https://github.com/${repo}/actions/runs/${process.env.GITHUB_RUN_ID}`
        : undefined,
      branch: 'dev + release',
      actor: 'scheduled-health-check',
      failedAtIso: new Date().toISOString(),
      customError: failures.join('\n'),
    });

    if (!isDryRun) {
      await postDiscordWebhook(process.env.DISCORD_OPS_WEBHOOK || process.env.DISCORD_DEV_WEBHOOK, [embed], {
        content: roleOps || undefined,
      });
    }
    throw new Error(`Health check failed: ${failures.join('; ')}`);
  }

  if (mode === 'pr-event') {
    const eventPath = getArg('--event-file') || process.env.GITHUB_EVENT_PATH;
    const eventName = getArg('--event-name') || process.env.GITHUB_EVENT_NAME || 'pull_request';
    if (!eventPath) {
      throw new Error('pr-event mode requires GITHUB_EVENT_PATH or --event-file');
    }
    const payload = JSON.parse(readFileSync(eventPath, 'utf-8'));
    const built = buildCuratedPrEventEmbed({
      repo,
      eventName,
      action: payload.action,
      pr: payload.pull_request,
      review: payload.review,
      userMap,
    });
    if (!built) {
      console.log('[discord-digest] PR event filtered out (draft/non-notifiable action).');
      return { skipped: true };
    }
    if (isDryRun) {
      console.log(JSON.stringify({ mode, built }, null, 2));
      return { dryRun: true, built };
    }
    const prsWebhook = process.env.DISCORD_PRS_WEBHOOK || process.env.DISCORD_DEV_WEBHOOK;
    const content = built.shouldPingMaintainers && roleMaintainers ? roleMaintainers : undefined;
    const threadName =
      payload.action === 'opened' || payload.action === 'ready_for_review'
        ? `PR #${payload.pull_request?.number} · ${payload.pull_request?.title}`
        : undefined;
    await postDiscordWebhook(prsWebhook, [built.embed], { content, threadName });
    console.log(`[discord-digest] Sent curated PR notification for #${payload.pull_request?.number}.`);
    return { dryRun: false };
  }

  if (mode === 'security-audit') {
    const auditFile = getArg('--audit-file');
    let rawAuditText = '';
    if (auditFile) {
      rawAuditText = readFileSync(auditFile, 'utf-8');
    } else {
      const auditRun =
        process.platform === 'win32'
          ? spawnSync('cmd.exe', ['/d', '/c', 'pnpm audit --json'], { encoding: 'utf-8' })
          : spawnSync('pnpm', ['audit', '--json'], { encoding: 'utf-8' });
      if (auditRun.error) throw auditRun.error;
      rawAuditText = auditRun.stdout || '{}';
    }
    const auditData = JSON.parse(rawAuditText || '{}');
    const advisories = parsePnpmAuditAdvisories(auditData);
    const embed = buildSecurityAuditEmbed(advisories, {
      repo,
      branch: process.env.GITHUB_REF_NAME || 'dev',
    });

    if (!embed) {
      console.log('[discord-digest] No High/Critical vulnerabilities found.');
      return { advisoriesCount: 0 };
    }
    if (isDryRun) {
      console.log(JSON.stringify({ mode, advisoriesCount: advisories.length, embed }, null, 2));
      return { dryRun: true, advisoriesCount: advisories.length, embed };
    }
    await postDiscordWebhook(process.env.DISCORD_SECURITY_WEBHOOK || process.env.DISCORD_OPS_WEBHOOK, [embed], {
      content: roleOps || undefined,
    });
    console.log(`[discord-digest] Sent ${advisories.length} High/Critical security alerts.`);
    return { advisoriesCount: advisories.length };
  }

  if (mode === 'release-notes') {
    const baseRef = getArg('--base') || process.env.GITHUB_EVENT_BEFORE || '';
    const headRef = getArg('--head') || process.env.GITHUB_SHA || 'release';
    const tagOrRef = process.env.GITHUB_REF_NAME || 'release';
    let commits = [];
    let compareUrl = `https://github.com/${repo}/releases`;

    if (token && baseRef && !/^0+$/.test(baseRef)) {
      const cmp = await githubFetch(
        `/repos/${repo}/compare/${encodeURIComponent(baseRef)}...${encodeURIComponent(headRef)}`,
        token
      );
      commits = cmp.commits || [];
      compareUrl = cmp.html_url || compareUrl;
    } else if (token) {
      const recent = await githubFetch(`/repos/${repo}/commits?sha=${encodeURIComponent(headRef)}&per_page=15`, token);
      commits = Array.isArray(recent) ? recent : [];
    }

    const embed = buildReleaseNotesEmbed({
      repo,
      tagOrRef,
      compareUrl,
      commits,
      userMap,
    });

    if (isDryRun) {
      console.log(JSON.stringify({ mode, embed }, null, 2));
      return { dryRun: true, embed };
    }
    await postDiscordWebhook(process.env.DISCORD_ANNOUNCEMENTS_WEBHOOK, [embed]);
    if (process.env.DISCORD_PROD_WEBHOOK) {
      await postDiscordWebhook(process.env.DISCORD_PROD_WEBHOOK, [embed]);
    }
    console.log(`[discord-digest] Published release notes for ${tagOrRef}.`);
    return { dryRun: false };
  }

  if (mode === 'standup') {
    const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const [closedPrs, openIssues] = isDryRun && !token
      ? [[], []]
      : await Promise.all([
          githubFetch(`/repos/${repo}/pulls?state=closed&base=dev&sort=updated&direction=desc&per_page=30`, token),
          githubFetch(`/repos/${repo}/issues?state=open&per_page=100`, token),
        ]);
    const mergedLast24h = closedPrs.filter(
      (p) => p.merged_at && new Date(p.merged_at).getTime() >= new Date(sinceIso).getTime()
    );
    const embed = buildStandupEmbed({ repo, mergedLast24h, openIssues, userMap });

    if (isDryRun) {
      console.log(JSON.stringify({ mode, embed }, null, 2));
      return { dryRun: true, embed };
    }
    await postDiscordWebhook(process.env.DISCORD_STANDUP_WEBHOOK || process.env.DISCORD_DEV_WEBHOOK, [embed], {
      content: roleDevs || undefined,
    });
    console.log('[discord-digest] Posted daily standup summary.');
    return { dryRun: false };
  }

  if (mode === 'welcome-rules') {
    const guildId = getArg('--guild-id') || process.env.DISCORD_GUILD_ID || '1577737486111744010';
    const channelIdArg = getArg('--channel-id') || process.env.DISCORD_WELCOME_CHANNEL_ID;
    const botToken = process.env.DISCORD_BOT_TOKEN?.trim();
    const channelIds = {};

    if (!isDryRun && botToken && guildId) {
      const chansRes = await fetch(`https://discord.com/api/v10/guilds/${guildId}/channels`, {
        headers: { Authorization: `Bot ${botToken}` },
      });
      if (chansRes.ok) {
        const chans = await chansRes.json();
        for (const c of chans) {
          if (c.type === 0) channelIds[String(c.name).toLowerCase()] = c.id;
        }
      }
    }

    const embeds = buildWelcomeAndRulesEmbeds({ repo, channelIds });
    if (isDryRun) {
      console.log(JSON.stringify({ mode, embeds }, null, 2));
      return { dryRun: true, embeds };
    }

    const targetChannelId = channelIdArg || channelIds['welcome-and-rules'] || channelIds['announcements'];
    if (botToken && targetChannelId) {
      const postRes = await fetch(`https://discord.com/api/v10/channels/${targetChannelId}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bot ${botToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ embeds }),
      });
      if (!postRes.ok) {
        throw new Error(`Discord welcome message failed (${postRes.status}): ${await postRes.text()}`);
      }
      const msg = await postRes.json();
      await fetch(`https://discord.com/api/v10/channels/${targetChannelId}/pins/${msg.id}`, {
        method: 'PUT',
        headers: { Authorization: `Bot ${botToken}` },
      }).catch(() => null);
      console.log(`[discord-digest] Posted and pinned welcome & rules in channel ${targetChannelId}.`);
      return { dryRun: false, channelId: targetChannelId, messageId: msg.id };
    }

    if (process.env.DISCORD_WELCOME_WEBHOOK) {
      await postDiscordWebhook(process.env.DISCORD_WELCOME_WEBHOOK, embeds);
      console.log('[discord-digest] Posted welcome & rules via DISCORD_WELCOME_WEBHOOK.');
      return { dryRun: false };
    }
    throw new Error('welcome-rules requires DISCORD_BOT_TOKEN (with channel) or DISCORD_WELCOME_WEBHOOK');
  }

  throw new Error(`Unknown mode: ${mode}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('[discord-digest] Error:', err.message || err);
    process.exit(1);
  });
}

