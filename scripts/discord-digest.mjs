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
  return `${istFormatter.format(date)} IST`;
}

function formatPersonLink(user, userMap = new Map()) {
  const login = typeof user === 'string' ? user : user?.login;
  if (!login) return 'unknown';
  const discordId = userMap.get(String(login).toLowerCase());
  const profileUrl = `https://github.com/${encodeURIComponent(login)}`;
  return discordId ? `<@${discordId}> ([@${login}](${profileUrl}))` : `[@${login}](${profileUrl})`;
}

function buildAuthorHeader(user) {
  if (!user?.login) return undefined;
  return {
    name: `@${user.login}`,
    url: user.html_url || `https://github.com/${encodeURIComponent(user.login)}`,
    ...(user.avatar_url ? { icon_url: user.avatar_url } : {}),
  };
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

export function buildPrActionComponents(pr = {}, { disabled = false, includeApprove = true } = {}) {
  if (!pr?.number || (!disabled && ((pr.state || 'open') !== 'open' || pr.draft))) return [];
  const prNum = pr.number;
  const isRelease = String(pr.base?.ref || '').toLowerCase() === 'release';
  const buttons = [];
  if (includeApprove) {
    buttons.push({
      type: 2,
      style: 2,
      label: 'Approve',
      emoji: { name: '✅' },
      custom_id: `pr_approve:${prNum}`,
      ...(disabled ? { disabled: true } : {}),
    });
  }
  buttons.push(
    {
      type: 2,
      style: isRelease ? 4 : 3,
      label: isRelease ? 'Merge to release' : 'Merge',
      emoji: { name: isRelease ? '⚠️' : '🚀' },
      custom_id: `pr_merge:${prNum}:merge`,
      ...(disabled ? { disabled: true } : {}),
    },
    {
      type: 2,
      style: 1,
      label: 'Squash & Merge',
      emoji: { name: '🧹' },
      custom_id: `pr_merge:${prNum}:squash`,
      ...(disabled ? { disabled: true } : {}),
    }
  );
  if (pr.html_url) {
    buttons.push({ type: 2, style: 5, label: 'View PR', url: pr.html_url });
  }
  return [{ type: 1, components: buttons }];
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
  const author = formatPersonLink(pr.user, userMap);
  const prAuthorHeader = buildAuthorHeader(pr.user);
  const diffStats =
    pr.changed_files !== undefined
      ? `${pr.changed_files} files (+${pr.additions || 0} / -${pr.deletions || 0})`
      : 'n/a';
  const reviewers = (pr.requested_reviewers || [])
    .map((r) => formatPersonLink(r, userMap))
    .join(', ');

  if (eventName === 'pull_request') {
    if (action === 'opened' && pr.draft) {
      return null; // Suppress noisy draft PR alerts until ready_for_review
    }
    if (action === 'closed' && pr.merged) {
      const mergedBy =
        pr.merged_by?.login && pr.merged_by.login.toLowerCase() !== pr.user?.login?.toLowerCase()
          ? formatPersonLink(pr.merged_by, userMap)
          : null;
      const fields = [
        { name: 'Branch', value: `\`${headRef}\` → \`${baseRef}\``, inline: true },
        { name: 'Author', value: author, inline: true },
        { name: 'Diff', value: diffStats, inline: true },
      ];
      if (mergedBy) {
        fields.push({ name: 'Merged By', value: mergedBy, inline: true });
      }
      return {
        shouldPingMaintainers: false,
        embed: {
          ...(prAuthorHeader ? { author: prAuthorHeader } : {}),
          title: `✅ [${repo}] PR #${pr.number} Merged into \`${baseRef}\``,
          description: `**${pr.title}**`,
          url: pr.html_url,
          color: EMBED_COLOR_GREEN,
          fields,
          timestamp,
          footer: { text: `Merged · ${formatIstTimestamp(timestamp)}` },
        },
      };
    }
    if (['opened', 'ready_for_review', 'reopened'].includes(action)) {
      const label = action === 'ready_for_review' ? 'Ready for Review' : action === 'reopened' ? 'Reopened' : 'New PR';
      const fields = [
        { name: 'Target', value: `\`${headRef}\` → \`${baseRef}\``, inline: true },
        { name: 'Author', value: author, inline: true },
        { name: 'Changes', value: diffStats, inline: true },
      ];
      if (reviewers) {
        fields.push({ name: 'Requested Reviewers', value: reviewers, inline: false });
      }
      return {
        shouldPingMaintainers: true,
        components: buildPrActionComponents(pr),
        embed: {
          ...(prAuthorHeader ? { author: prAuthorHeader } : {}),
          title: `🔀 [${repo}] ${label} #${pr.number}: ${pr.title}`,
          url: pr.html_url,
          color: EMBED_COLOR_AMBER,
          fields,
          timestamp,
          footer: { text: `PR Review · ${formatIstTimestamp(timestamp)}` },
        },
      };
    }
    return null;
  }

  if (eventName === 'pull_request_review' && action === 'submitted' && review) {
    const state = String(review.state || '').toLowerCase();
    const reviewerLogin = String(review.user?.login || '').toLowerCase();
    const reviewBody = String(review.body || '');
    // Friday posts its own consolidated verdict + inline findings directly to #openscript-prs.
    if (reviewerLogin === 'github-actions[bot]' && reviewBody.includes('Friday AI review findings')) {
      return null;
    }
    if (state === 'commented' && !reviewBody.trim()) {
      return null;
    }
    const reviewer = formatPersonLink(review.user, userMap);
    const reviewAuthorHeader = buildAuthorHeader(review.user) || prAuthorHeader;
    const isApproved = state === 'approved';
    const isOpen = (pr.state || 'open') === 'open';
    const stateTitle = isApproved
      ? `✅ Ready to Merge · PR #${pr.number} Approved`
      : state === 'changes_requested'
        ? `🔴 Changes Requested · PR #${pr.number}`
        : `💬 Review Comment · PR #${pr.number}`;
    const color = isApproved ? EMBED_COLOR_GREEN : state === 'changes_requested' ? EMBED_COLOR_RED : EMBED_COLOR_INFO;
    const components = !isOpen
      ? []
      : isApproved
        ? buildPrActionComponents({ ...pr, state: 'open' }, { includeApprove: false })
        : pr.html_url
          ? [{ type: 1, components: [{ type: 2, style: 5, label: 'View PR', url: pr.html_url }] }]
          : [];
    const descriptionParts = [`**${pr.title || 'Pull Request'}**`];
    if (reviewBody.trim()) descriptionParts.push(truncateText(reviewBody.trim(), 500));

    return {
      shouldPingMaintainers: false,
      components,
      embed: {
        ...(reviewAuthorHeader ? { author: reviewAuthorHeader } : {}),
        title: stateTitle,
        description: descriptionParts.join('\n\n'),
        url: review.html_url || pr.html_url,
        color,
        fields: [
          { name: 'Reviewer', value: reviewer, inline: true },
          { name: 'Author', value: author, inline: true },
          { name: 'Target', value: `\`${headRef}\` → \`${baseRef}\``, inline: true },
        ],
        timestamp,
        footer: { text: `Review · ${formatIstTimestamp(timestamp)}` },
      },
    };
  }

  return null;
}

function collectIssueMentionUsers({ logins = [], excludeLogin = '', userMap = new Map() }) {
  const seen = new Set();
  const discordIds = [];
  const excluded = String(excludeLogin || '').trim().toLowerCase();

  for (const login of logins) {
    const clean = String(login || '').trim().replace(/^@/, '');
    const lower = clean.toLowerCase();
    if (!clean || lower === excluded || seen.has(lower)) continue;
    seen.add(lower);
    const discordId = userMap.get(lower);
    if (discordId && !discordIds.includes(discordId)) {
      discordIds.push(discordId);
    }
  }
  return discordIds;
}

function extractAtMentions(text = '') {
  const matches = new Set();
  const regex = /(^|[^a-zA-Z0-9_-])@([a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?)/g;
  let match;
  while ((match = regex.exec(String(text || ''))) !== null) {
    matches.add(match[2]);
  }
  return Array.from(matches);
}

export function buildCuratedIssueEventEmbed({
  repo = 'Gouravsiddoju/OpenScript',
  eventName = 'issues',
  action = 'opened',
  issue = {},
  comment = null,
  sender = null,
  assignee = null,
  userMap = parseDiscordUserMap(),
  timestamp = new Date().toISOString(),
} = {}) {
  if (!issue || !issue.number || issue.pull_request) return null;

  const assignees = Array.isArray(issue.assignees) && issue.assignees.length > 0
    ? issue.assignees
    : issue.assignee
      ? [issue.assignee]
      : [];
  const assignedLogins = assignees.map((a) => a?.login).filter(Boolean);
  const assignedDisplay = assignees.length
    ? assignees.map((a) => formatPersonLink(a, userMap)).join(', ')
    : 'Unassigned';
  const labelsList = (issue.labels || []).map((l) => `\`${l.name}\``).slice(0, 6).join(' ');

  if (eventName === 'issue_comment') {
    if (action !== 'created' || !comment || !String(comment.body || '').trim()) {
      return null;
    }
    const actorUser = comment.user || sender || issue.user;
    const actorLogin = actorUser?.login || 'someone';
    const bodyText = String(comment.body).trim();
    const targetLogins = [
      ...(assignedLogins.length ? assignedLogins : issue.user?.login ? [issue.user.login] : []),
      ...extractAtMentions(bodyText),
    ];
    const pingIds = collectIssueMentionUsers({
      logins: targetLogins,
      excludeLogin: actorLogin,
      userMap,
    });
    const pingPrefix = pingIds.length
      ? `${pingIds.map((id) => `<@${id}>`).join(' ')} — **@${actorLogin}** commented on **#${issue.number}**`
      : '';
    const fields = [
      { name: 'Commenter', value: formatPersonLink(actorUser, userMap), inline: true },
      { name: 'Assigned To', value: assignedDisplay, inline: true },
    ];
    if (labelsList) {
      fields.push({ name: 'Labels', value: labelsList, inline: false });
    }
    const linkUrl = comment.html_url || issue.html_url;
    return {
      shouldPingMaintainers: false,
      mentionContent: pingPrefix || undefined,
      components: linkUrl
        ? [{ type: 1, components: [{ type: 2, style: 5, label: 'View Comment', url: linkUrl }] }]
        : [],
      embed: {
        ...(buildAuthorHeader(actorUser) ? { author: buildAuthorHeader(actorUser) } : {}),
        title: `💬 [${repo}] Comment on Issue #${issue.number}: ${issue.title}`.slice(0, 250),
        description: truncateText(bodyText, 1500),
        url: linkUrl,
        color: EMBED_COLOR_INFO,
        fields,
        timestamp,
        footer: { text: `Issue Comment · ${formatIstTimestamp(timestamp)}` },
      },
    };
  }

  if (eventName === 'issues') {
    if (!['opened', 'reopened', 'assigned', 'closed'].includes(action)) {
      return null;
    }
    const actorUser = sender || issue.user;
    const actorLogin = actorUser?.login || 'someone';
    const targetLogins =
      action === 'assigned' && assignee?.login
        ? [assignee.login]
        : assignedLogins.length
          ? assignedLogins
          : issue.user?.login
            ? [issue.user.login]
            : [];
    const pingIds = action === 'closed'
      ? []
      : collectIssueMentionUsers({
          logins: targetLogins,
          excludeLogin: action === 'assigned' ? '' : actorLogin,
          userMap,
        });

    const isReopened = action === 'reopened';
    const isClosed = action === 'closed';
    const isAssigned = action === 'assigned';
    const badge = isReopened
      ? '🔄 Issue Reopened'
      : isClosed
        ? '✅ Issue Closed'
        : isAssigned
          ? '📌 Issue Assigned'
          : '🎫 New Issue';
    const color = isReopened
      ? EMBED_COLOR_RED
      : isClosed
        ? EMBED_COLOR_GREEN
        : isAssigned
          ? EMBED_COLOR_INFO
          : EMBED_COLOR_AMBER;

    const actionVerb = isReopened
      ? 'reopened'
      : isClosed
        ? 'closed'
        : isAssigned
          ? 'assigned'
          : 'opened';
    const mentionContent = pingIds.length
      ? `${pingIds.map((id) => `<@${id}>`).join(' ')} — **@${actorLogin}** ${actionVerb} **#${issue.number}**`
      : undefined;

    const fields = [
      { name: isReopened ? 'Reopened By' : isClosed ? 'Closed By' : isAssigned ? 'Assigned By' : 'Opened By', value: formatPersonLink(actorUser, userMap), inline: true },
      { name: 'Assigned To', value: assignedDisplay, inline: true },
    ];
    if (labelsList) {
      fields.push({ name: 'Labels', value: labelsList, inline: false });
    }
    const issueDesc = (action === 'opened' || isReopened) && String(issue.body || '').trim()
      ? truncateText(String(issue.body).trim(), 600)
      : undefined;

    return {
      shouldPingMaintainers: action === 'opened' && !assignedLogins.length && !pingIds.length,
      mentionContent,
      components: issue.html_url
        ? [{ type: 1, components: [{ type: 2, style: 5, label: 'View Issue', url: issue.html_url }] }]
        : [],
      embed: {
        ...(buildAuthorHeader(actorUser) ? { author: buildAuthorHeader(actorUser) } : {}),
        title: `${badge} #${issue.number}: ${issue.title}`.slice(0, 250),
        description: issueDesc,
        url: issue.html_url,
        color,
        fields,
        timestamp,
        footer: { text: `Issue ${action} · ${formatIstTimestamp(timestamp)}` },
      },
    };
  }

  return null;
}

export function parsePnpmAuditAdvisories(auditData = {}) {
  const advisoriesObj = auditData?.advisories || {};
  const list = [];
  for (const adv of Object.values(advisoriesObj)) {
    const sev = String(adv.severity || '').toLowerCase();
    if (sev === 'high' || sev === 'critical') {
      list.push({
        id: adv.id,
        moduleName: adv.module_name || 'unknown',
        severity: sev,
        title: adv.title || 'Security vulnerability',
        patchedVersions: adv.patched_versions || 'check advisory',
        url: adv.url || '',
      });
    }
  }
  return list.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'critical' ? -1 : 1));
}

export function buildSecurityAuditEmbed(
  advisories = [],
  { repo = 'Gouravsiddoju/OpenScript', branch = 'dev', timestamp = new Date().toISOString() } = {}
) {
  if (advisories.length === 0) return null;
  const criticalCount = advisories.filter((a) => a.severity === 'critical').length;
  const highCount = advisories.filter((a) => a.severity === 'high').length;
  const lines = advisories.slice(0, 15).map((a) => {
    const tag = a.severity === 'critical' ? '🚨 CRITICAL' : '⚠️ HIGH';
    const linkPart = a.url ? ` ([advisory](${a.url}))` : '';
    return `• ${tag} **${a.moduleName}**: ${a.title} · Fix: \`${a.patchedVersions}\`${linkPart}`;
  });
  return {
    title: `🛡️ [${repo}] Security Advisories (${criticalCount} Critical · ${highCount} High)`,
    description: truncateText(lines.join('\n'), 3900),
    url: `https://github.com/${repo}/security`,
    color: criticalCount > 0 ? EMBED_COLOR_RED : EMBED_COLOR_AMBER,
    fields: [{ name: 'Branch', value: `\`${branch}\``, inline: true }],
    footer: { text: `pnpm audit · ${formatIstTimestamp(timestamp)}` },
  };
}

export function buildReleaseNotesEmbed({
  repo = 'Gouravsiddoju/OpenScript',
  tagOrRef = 'release',
  compareUrl,
  commits = [],
  mergedPrs = [],
  userMap = parseDiscordUserMap(),
  timestamp = new Date().toISOString(),
} = {}) {
  const items = mergedPrs.length > 0
    ? mergedPrs.map((p) => ({ title: `${p.title} (#${p.number})`, author: p.user?.login, url: p.html_url }))
    : commits.map((c) => ({
        title: String(c.commit?.message || '').split('\n')[0],
        author: c.author?.login || c.commit?.author?.name,
        url: c.html_url,
      }));

  const features = [];
  const fixes = [];
  const opsSecurity = [];
  const other = [];
  const contributors = new Set();

  for (const item of items) {
    if (item.author) contributors.add(item.author);
    const t = item.title.toLowerCase();
    const line = item.url ? `• [${item.title}](${item.url})` : `• ${item.title}`;
    if (t.startsWith('feat')) features.push(line);
    else if (t.startsWith('fix')) fixes.push(line);
    else if (t.includes('sec') || t.includes('ops') || t.includes('ci')) opsSecurity.push(line);
    else other.push(line);
  }

  const fields = [];
  if (features.length) fields.push({ name: '🚀 Features', value: truncateText(features.join('\n'), 1000), inline: false });
  if (fixes.length) fields.push({ name: '🐛 Fixes', value: truncateText(fixes.join('\n'), 1000), inline: false });
  if (opsSecurity.length) fields.push({ name: '🛡️ Ops & Security', value: truncateText(opsSecurity.join('\n'), 1000), inline: false });
  if (other.length) fields.push({ name: '📦 Other Updates', value: truncateText(other.join('\n'), 1000), inline: false });
  if (contributors.size > 0) {
    fields.push({
      name: 'Contributors',
      value: Array.from(contributors).map((c) => formatGithubPerson(c, userMap)).join(', '),
      inline: false,
    });
  }

  return {
    title: `🎉 [${repo}] Production Release Published (${tagOrRef})`,
    description: `${items.length} changes deployed to **https://openscript.ssnpictures.in**.`,
    url: compareUrl || `https://github.com/${repo}/releases`,
    color: EMBED_COLOR_GREEN,
    fields,
    footer: { text: `Release Notes · ${formatIstTimestamp(timestamp)}` },
  };
}

export function buildStandupEmbed({
  repo = 'Gouravsiddoju/OpenScript',
  mergedLast24h = [],
  openIssues = [],
  userMap = parseDiscordUserMap(),
  timestamp = new Date().toISOString(),
} = {}) {
  const groupedIssues = groupOpenIssuesByAssignee(openIssues);
  const mergedLines = mergedLast24h.length
    ? mergedLast24h.slice(0, 10).map((p) => `• [#${p.number}](${p.html_url}) ${p.title} (${formatGithubPerson(p.user?.login, userMap)})`)
    : ['• No PRs merged into `dev` in the last 24h.'];

  const fields = [
    { name: 'Merged to `dev` (Last 24h)', value: truncateText(mergedLines.join('\n'), 1000), inline: false },
  ];

  for (const [assignee, list] of groupedIssues.slice(0, 8)) {
    const label = assignee === 'Unassigned' ? `Unassigned (${list.length})` : `${assignee} (${list.length} open)`;
    const topItems = list.slice(0, 4).map((i) => `• [#${i.number}](${i.html_url}) ${i.title}`).join('\n');
    fields.push({ name: label, value: truncateText(topItems, 1000), inline: false });
  }

  return {
    title: `☀️ [${repo}] Daily Engineering Standup`,
    url: `https://github.com/${repo}/pulls`,
    color: EMBED_COLOR_INFO,
    fields,
    footer: { text: `Morning Standup · ${formatIstTimestamp(timestamp)}` },
  };
}

export function buildCiRecoveryEmbed({
  repo = 'Gouravsiddoju/OpenScript',
  runId,
  branch = 'dev',
  currentRun = null,
  prevRun = {},
  prevFailedJobs = [],
  prevLogSnippet = '',
  userMap = parseDiscordUserMap(),
  timestamp = new Date().toISOString(),
} = {}) {
  const fields = [];
  if (prevFailedJobs.length > 0) {
    const jobText = prevFailedJobs
      .map((j) => {
        const steps = j.failedSteps.length > 0 ? ` → Steps: \`${j.failedSteps.join('`, `')}\`` : '';
        return `• **${j.jobName}** (${j.conclusion})${steps}`;
      })
      .join('\n');
    fields.push({
      name: `What Failed in Run #${prevRun.run_number || '?'}`,
      value: truncateText(jobText, 1000),
      inline: false,
    });
  }
  if (prevLogSnippet) {
    fields.push({
      name: 'Previous Error',
      value: truncateText(`\`\`\`\n${prevLogSnippet}\n\`\`\``, 1000),
      inline: false,
    });
  }
  if (currentRun) {
    const actor = formatGithubPerson(
      currentRun.triggering_actor?.login || currentRun.actor?.login || 'github-actions',
      userMap
    );
    const shortSha = currentRun.head_sha ? `\`${currentRun.head_sha.slice(0, 7)}\`` : '`n/a`';
    const commitMsg = currentRun.head_commit?.message
      ? ` — ${currentRun.head_commit.message.split('\n')[0]}`
      : '';
    fields.push({
      name: 'Resolved By',
      value: truncateText(`${shortSha} by ${actor}${commitMsg}`, 1000),
      inline: false,
    });
  }
  return {
    title: `✅ [${repo}] CI Recovered on \`${branch}\``,
    description: `Build & tests passed after previous failure ([Run #${prevRun.run_number || '?'}](${
      prevRun.html_url || `https://github.com/${repo}/actions`
    })).`,
    url: runId ? `https://github.com/${repo}/actions/runs/${runId}` : `https://github.com/${repo}/actions`,
    color: EMBED_COLOR_GREEN,
    fields,
    footer: { text: `Recovered · ${formatIstTimestamp(timestamp)}` },
  };
}

export function buildWelcomeAndRulesEmbeds({
  repo = 'Gouravsiddoju/OpenScript',
  channelIds = {},
  timestamp = new Date().toISOString(),
} = {}) {
  const ch = (name) => (channelIds[name] ? `<#${channelIds[name]}>` : `\`#${name}\``);

  const welcomeEmbed = {
    title: '🎬 Welcome to SSN Pictures & OpenScript Engineering!',
    description:
      `**OpenScript** ([\`${repo}\`](https://github.com/${repo})) is SSN Pictures' proprietary screenplay writing & pre-production suite.\n\n` +
      `• **Staging Preview:** https://dev-openscript.ssnpictures.in (\`dev\` branch)\n` +
      `• **Production:** https://openscript.ssnpictures.in (\`release\` branch)\n` +
      `• **First Step:** Run \`/link-github username:<your-github-login>\` in chat so PR pings, digests & \`/issues\` map to your Discord account!`,
    color: EMBED_COLOR_INFO,
    fields: [
      {
        name: 'Channel Directory',
        value: [
          `• ${ch('welcome-and-rules')} & ${ch('announcements')} — Onboarding rules & release notes`,
          `• ${ch('standup')} — Automated morning standup summary (09:30 AM IST)`,
          `• ${ch('ops-incidents')} — Live CI failures, health outages & recovery details`,
          `• ${ch('security-alerts')} — Automated \`pnpm audit\` High/Critical dependency alerts`,
          `• ${ch('openscript-prs')} & ${ch('openscript-issues')} — Live PR updates, daily digests & issue triage`,
          `• ${ch('openscript-dev')} & ${ch('openscript-prod')} — Branch CI & deployment status`,
        ].join('\n'),
        inline: false,
      },
      {
        name: 'Slash Commands',
        value: '`/status` · `/prs` · `/issues` · `/bug` · `/link-github` · `/rules`',
        inline: false,
      },
    ],
    footer: { text: `SSN Pictures Engineering · ${formatIstTimestamp(timestamp)}` },
  };

  const rulesEmbed = {
    title: '📜 Branch, Commit, PR & Merge Rules (Required)',
    description:
      'Direct pushes to **`dev`** and **`release`** are restricted. Only **`@Gouravsiddoju`** (`@Maintainers`) merges PRs into `dev` or promotes `dev` → `release`.',
    color: EMBED_COLOR_AMBER,
    fields: [
      {
        name: '1. Branch Naming (Always Branch from `dev`)',
        value: [
          '```bash',
          'git checkout dev && git pull origin dev',
          'git checkout -b fix/your-issue-slug-123   # or feat/... docs/... chore/...',
          '```',
          '• **Fixes:** `fix/<short-description>-<issue-number>`',
          '• **Features:** `feat/<short-description>-<issue-number>`',
          '• **Docs / Chore:** `docs/<short-description>` or `chore/<short-description>`',
        ].join('\n'),
        inline: false,
      },
      {
        name: '2. Commit Convention (Conventional Commits)',
        value:
          'Use `feat(scope): ...`, `fix(scope): ...`, `chore(ops): ...`, or `docs: ...` so automated release notes group changes cleanly.',
        inline: false,
      },
      {
        name: '3. Local Verification Before Raising a PR',
        value:
          'Run `pnpm install && pnpm build && pnpm test` locally and ensure all checks pass. For dev staging QA accounts, see `docs/TEST_ACCOUNTS.md`.',
        inline: false,
      },
      {
        name: '4. Raising & Merging Pull Requests (No Self-Merges)',
        value: [
          '1. Push your feature branch (**never** push directly to `dev` or `release`).',
          '2. Raise PR targeting **`dev`** (never straight to `release` — `dev` → `release` happens only at release time).',
          '3. Include `Closes #<issue-number>` and test verification output in the PR description.',
          '4. Request review from **`@Gouravsiddoju`** and wait for green CI + approval.',
        ].join('\n'),
        inline: false,
      },
    ],
    footer: { text: `Synced from README.md §10 · ${repo}` },
  };

  return [welcomeEmbed, rulesEmbed];
}

async function githubFetch(path, token) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'OpenScript-Discord-Ops/1.0',
  };
  if (token) headers.Authorization = `Bearer ${String(token).trim()}`;
  const res = await fetch(`${GITHUB_API_BASE}${path}`, { headers });
  if (!res.ok) {
    throw new Error(`GitHub API GET ${path} failed (${res.status}): ${await res.text()}`);
  }
  return res.json();
}

async function fetchFailedStepLogSnippet(repo, jobId, token) {
  if (!jobId || !token) return '';
  try {
    const res = await fetch(`${GITHUB_API_BASE}/repos/${repo}/actions/jobs/${jobId}/logs`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'OpenScript-Discord-Ops/1.0',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return '';
    const text = await res.text();
    return extractLogFailureSnippet(text);
  } catch {
    return '';
  }
}

async function postDiscordWebhook(webhookUrl, embeds, { content, threadName, components } = {}) {
  if (!webhookUrl) return { skipped: true };
  const params = [];
  if (threadName && process.env.DISCORD_BOT_TOKEN) params.push('wait=true');
  if (components?.length) params.push('with_components=true');
  const targetUrl = params.length
    ? `${webhookUrl}${webhookUrl.includes('?') ? '&' : '?'}${params.join('&')}`
    : webhookUrl;
  const body = { embeds };
  if (content) body.content = content;
  if (components?.length) body.components = components;

  const res = await fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`Discord webhook POST failed (${res.status}): ${await res.text()}`);
  }

  if (threadName && process.env.DISCORD_BOT_TOKEN) {
    const msg = await res.json().catch(() => null);
    if (msg?.channel_id && msg?.id) {
      await fetch(`https://discord.com/api/v10/channels/${msg.channel_id}/messages/${msg.id}/threads`, {
        method: 'POST',
        headers: {
          Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: String(threadName).slice(0, 95),
          auto_archive_duration: 4320,
        }),
      }).catch(() => null);
    }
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
  const userMap = parseDiscordUserMap();
  const roleOps = formatRoleMentions([process.env.DISCORD_ROLE_OPS]);
  const roleMaintainers = formatRoleMentions([process.env.DISCORD_ROLE_MAINTAINERS]);
  const roleDevs = formatRoleMentions([process.env.DISCORD_ROLE_DEVS]);

  if (mode === 'digest') {
    const [prs, issues] = isDryRun && !token
      ? [[], []]
      : await Promise.all([
          githubFetch(`/repos/${repo}/pulls?state=open&per_page=100`, token),
          githubFetch(`/repos/${repo}/issues?state=open&per_page=100`, token),
        ]);

    const prEmbed = buildOpenPrsEmbed(prs, { repo, userMap });
    const issueEmbed = buildAssignedIssuesEmbed(issues, { repo });

    if (isDryRun) {
      console.log(JSON.stringify({ mode, prEmbed, issueEmbed }, null, 2));
      return { dryRun: true, prEmbed, issueEmbed };
    }

    const prsWebhook = process.env.DISCORD_PRS_WEBHOOK || process.env.DISCORD_DEV_WEBHOOK;
    const issuesWebhook = process.env.DISCORD_ISSUES_WEBHOOK || process.env.DISCORD_DEV_WEBHOOK;
    const prContent = prEmbed.staleCount > 0 && roleMaintainers
      ? `${roleMaintainers} ${prEmbed.staleCount} PR(s) waiting > 48h for review.`
      : undefined;

    await postDiscordWebhook(prsWebhook, [prEmbed], { content: prContent });
    await postDiscordWebhook(issuesWebhook, [issueEmbed]);
    console.log(`[discord-digest] Sent open PRs (${prs.length}) and grouped open issues.`);
    return { dryRun: false };
  }

  if (mode === 'failure-alert') {
    const runId = getArg('--run-id') || process.env.FAILED_RUN_ID;
    const logFile = getArg('--log-file') || process.env.CI_LOG_FILE;
    if (!runId) {
      throw new Error('failure-alert mode requires --run-id <workflow_run_id>');
    }
    const [run, jobsData] = await Promise.all([
      githubFetch(`/repos/${repo}/actions/runs/${runId}`, token),
      githubFetch(`/repos/${repo}/actions/runs/${runId}/jobs?per_page=50`, token),
    ]);
    const failedJobs = extractFailedJobsAndSteps(jobsData.jobs || []);
    const primaryJob = failedJobs.find((j) => j.jobId);
    let localLogSnippet = '';
    if (logFile) {
      try {
        localLogSnippet = extractLogFailureSnippet(readFileSync(logFile, 'utf-8'));
      } catch {
        localLogSnippet = '';
      }
    }
    const logSnippet =
      localLogSnippet || (primaryJob ? await fetchFailedStepLogSnippet(repo, primaryJob.jobId, token) : '');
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
      logSnippet,
    });

    if (isDryRun) {
      console.log(JSON.stringify({ mode, embed }, null, 2));
      return { dryRun: true, embed };
    }

    const opsWebhook = process.env.DISCORD_OPS_WEBHOOK || process.env.DISCORD_DEV_WEBHOOK;
    await postDiscordWebhook(opsWebhook, [embed], {
      content: roleOps || undefined,
      threadName: `Incident: ${run.name || 'CI Failure'} (${(run.head_sha || '').slice(0, 7) || runId})`,
    });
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

  if (mode === 'recovery-check') {
    const runId = getArg('--run-id') || process.env.GITHUB_RUN_ID;
    const branch = getArg('--branch') || process.env.GITHUB_REF_NAME || 'dev';
    const workflowFile = getArg('--workflow') || 'ci-cd.yml';
    if (!token || !runId) {
      return { skipped: true };
    }
    const runsData = await githubFetch(
      `/repos/${repo}/actions/workflows/${workflowFile}/runs?branch=${encodeURIComponent(branch)}&status=completed&per_page=10`,
      token
    );
    const runs = runsData.workflow_runs || [];
    const currentIdx = runs.findIndex((r) => String(r.id) === String(runId));
    const currentRun = currentIdx !== -1 ? runs[currentIdx] : await githubFetch(`/repos/${repo}/actions/runs/${runId}`, token).catch(() => null);
    const prevRun =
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
    await postDiscordWebhook(prsWebhook, [built.embed], {
      content,
      threadName,
      components: built.components,
    });
    console.log(`[discord-digest] Sent curated PR notification for #${payload.pull_request?.number}.`);
    return { dryRun: false };
  }

  if (mode === 'issue-event') {
    const eventPath = getArg('--event-file') || process.env.GITHUB_EVENT_PATH;
    const eventName = getArg('--event-name') || process.env.GITHUB_EVENT_NAME || 'issues';
    if (!eventPath) {
      throw new Error('issue-event mode requires GITHUB_EVENT_PATH or --event-file');
    }
    const payload = JSON.parse(readFileSync(eventPath, 'utf-8'));
    const built = buildCuratedIssueEventEmbed({
      repo,
      eventName,
      action: payload.action,
      issue: payload.issue,
      comment: payload.comment,
      sender: payload.sender,
      assignee: payload.assignee,
      userMap,
    });
    if (!built) {
      console.log('[discord-digest] Issue event filtered out (PR comment or non-notifiable action).');
      return { skipped: true };
    }
    if (isDryRun) {
      console.log(JSON.stringify({ mode, built }, null, 2));
      return { dryRun: true, built };
    }
    const issuesWebhook = process.env.DISCORD_ISSUES_WEBHOOK || process.env.DISCORD_DEV_WEBHOOK;
    const content = built.mentionContent || (built.shouldPingMaintainers && roleMaintainers ? roleMaintainers : undefined);
    await postDiscordWebhook(issuesWebhook, [built.embed], {
      content,
      components: built.components,
    });
    console.log(`[discord-digest] Sent curated Issue notification for #${payload.issue?.number}.`);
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
