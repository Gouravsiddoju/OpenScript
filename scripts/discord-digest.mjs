import { pathToFileURL } from 'node:url';

const GITHUB_API_BASE = 'https://api.github.com';
const EMBED_COLOR_INFO = 0x3498db;
const EMBED_COLOR_AMBER = 0xf59e0b;
const EMBED_COLOR_RED = 0xe74c3c;
const EMBED_COLOR_GREEN = 0x2ecc71;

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

export function buildOpenPrsEmbed(prs = [], { repo = 'Gouravsiddoju/OpenScript', timestamp = new Date().toISOString() } = {}) {
  const openPrs = prs.filter((p) => (p.state || 'open') === 'open');
  if (openPrs.length === 0) {
    return {
      title: `[${repo}] Open Pull Requests (0)`,
      description: 'No open pull requests awaiting review right now.',
      url: `https://github.com/${repo}/pulls`,
      color: EMBED_COLOR_GREEN,
      footer: { text: `Updated ${formatIstTimestamp(timestamp)}` },
    };
  }

  const lines = openPrs.map((pr) => {
    const headRef = pr.head?.ref || '?';
    const baseRef = pr.base?.ref || 'dev';
    const author = pr.user?.login ? `@${pr.user.login}` : 'unknown';
    const draftBadge = pr.draft ? ' `[DRAFT]`' : '';
    const reviewers = (pr.requested_reviewers || []).map((r) => `@${r.login}`).join(', ');
    const reviewPart = reviewers ? ` · Review: ${reviewers}` : '';
    return `• **[#${pr.number}](${pr.html_url})** ${pr.title}${draftBadge}\n  \`${headRef}\` → \`${baseRef}\` · by ${author}${reviewPart}`;
  });

  return {
    title: `[${repo}] Open Pull Requests (${openPrs.length})`,
    description: truncateText(lines.join('\n'), 3900),
    url: `https://github.com/${repo}/pulls`,
    color: EMBED_COLOR_AMBER,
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
        jobName: job.name,
        conclusion: job.conclusion || 'failure',
        failedSteps,
        completedAt: job.completed_at || job.started_at || null,
      });
    }
  }
  return failures;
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

async function githubFetch(path, token) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'OpenScript-Discord-Ops/1.0',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${GITHUB_API_BASE}${path}`, { headers });
  if (!res.ok) {
    throw new Error(`GitHub API GET ${path} failed (${res.status}): ${await res.text()}`);
  }
  return res.json();
}

async function postDiscordWebhook(webhookUrl, embeds) {
  if (!webhookUrl) return { skipped: true };
  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ embeds }),
  });
  if (!res.ok) {
    throw new Error(`Discord webhook POST failed (${res.status}): ${await res.text()}`);
  }
  return { skipped: false, status: res.status };
}

export async function main(argv = process.argv.slice(2)) {
  const getArg = (flag) => {
    const idx = argv.indexOf(flag);
    return idx !== -1 && argv[idx + 1] ? argv[idx + 1] : null;
  };
  const mode = getArg('--mode') || 'digest';
  const isDryRun = argv.includes('--dry-run');
  const repo = getArg('--repo') || process.env.GITHUB_REPOSITORY || 'Gouravsiddoju/OpenScript';
  const token = process.env.GITHUB_TOKEN || '';

  if (mode === 'digest') {
    const [prs, issues] = isDryRun && !token
      ? [[], []]
      : await Promise.all([
          githubFetch(`/repos/${repo}/pulls?state=open&per_page=100`, token),
          githubFetch(`/repos/${repo}/issues?state=open&per_page=100`, token),
        ]);

    const prEmbed = buildOpenPrsEmbed(prs, { repo });
    const issueEmbed = buildAssignedIssuesEmbed(issues, { repo });

    if (isDryRun) {
      console.log(JSON.stringify({ mode, prEmbed, issueEmbed }, null, 2));
      return { dryRun: true, prEmbed, issueEmbed };
    }

    const prsWebhook = process.env.DISCORD_PRS_WEBHOOK || process.env.DISCORD_DEV_WEBHOOK;
    const issuesWebhook = process.env.DISCORD_ISSUES_WEBHOOK || process.env.DISCORD_DEV_WEBHOOK;

    await postDiscordWebhook(prsWebhook, [prEmbed]);
    await postDiscordWebhook(issuesWebhook, [issueEmbed]);
    console.log(`[discord-digest] Sent open PRs (${prs.length}) and grouped open issues.`);
    return { dryRun: false };
  }

  if (mode === 'failure-alert') {
    const runId = getArg('--run-id') || process.env.FAILED_RUN_ID;
    if (!runId) {
      throw new Error('failure-alert mode requires --run-id <workflow_run_id>');
    }
    const [run, jobsData] = await Promise.all([
      githubFetch(`/repos/${repo}/actions/runs/${runId}`, token),
      githubFetch(`/repos/${repo}/actions/runs/${runId}/jobs?per_page=50`, token),
    ]);
    const failedJobs = extractFailedJobsAndSteps(jobsData.jobs || []);
    const targetBranch = process.env.GITHUB_BASE_REF || run.pull_requests?.[0]?.base?.ref || run.head_branch || '';
    const embed = buildDevOpsFailureEmbed({
      repo,
      workflowName: run.name || 'GitHub Actions Workflow',
      runUrl: run.html_url,
      branch: run.head_branch || 'unknown',
      commitSha: run.head_sha || '',
      commitMessage: run.head_commit?.message || run.display_title || '',
      actor: run.triggering_actor?.login || run.actor?.login || 'github-actions',
      failedAtIso: run.status !== 'completed' ? new Date().toISOString() : run.updated_at || new Date().toISOString(),
      failedJobs,
    });

    if (isDryRun) {
      console.log(JSON.stringify({ mode, embed }, null, 2));
      return { dryRun: true, embed };
    }

    const opsWebhook = process.env.DISCORD_OPS_WEBHOOK || process.env.DISCORD_DEV_WEBHOOK;
    await postDiscordWebhook(opsWebhook, [embed]);
    if (targetBranch === 'release' && process.env.DISCORD_PROD_WEBHOOK) {
      await postDiscordWebhook(process.env.DISCORD_PROD_WEBHOOK, [embed]);
    } else if (
      targetBranch !== 'release' &&
      process.env.DISCORD_DEV_WEBHOOK &&
      process.env.DISCORD_DEV_WEBHOOK !== opsWebhook
    ) {
      await postDiscordWebhook(process.env.DISCORD_DEV_WEBHOOK, [embed]);
    }
    console.log(`[discord-digest] Sent DevOps failure alert for run ${runId}.`);
    return { dryRun: false };
  }

  if (mode === 'health-check') {
    const targets = [
      {
        name: 'Staging Dev API Health',
        url: process.env.DEV_HEALTH_URL || 'https://dev-openscript.ssnpictures.in/api/v1/health',
        branch: 'dev',
      },
    ];
    const failures = [];
    for (const target of targets) {
      try {
        const res = await fetch(target.url, { signal: AbortSignal.timeout(10000) });
        if (!res.ok) {
          failures.push(`${target.name} (${target.url}) returned HTTP ${res.status}`);
        } else {
          const body = await res.json().catch(() => null);
          if (!body || body.status !== 'ok') {
            failures.push(`${target.name} (${target.url}) unhealthy payload: ${JSON.stringify(body)}`);
          }
        }
      } catch (err) {
        failures.push(`${target.name} (${target.url}) unreachable: ${err.message || err}`);
      }
    }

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
      branch: 'dev',
      actor: 'scheduled-health-check',
      failedAtIso: new Date().toISOString(),
      customError: failures.join('\n'),
    });

    if (!isDryRun) {
      await postDiscordWebhook(process.env.DISCORD_OPS_WEBHOOK || process.env.DISCORD_DEV_WEBHOOK, [embed]);
    }
    throw new Error(`Health check failed: ${failures.join('; ')}`);
  }

  throw new Error(`Unknown mode: ${mode}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('[discord-digest] Error:', err.message || err);
    process.exit(1);
  });
}
