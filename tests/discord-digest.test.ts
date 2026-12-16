import { describe, it, expect } from 'vitest';
import {
  formatIstTimestamp,
  parseDiscordUserMap,
  formatGithubPerson,
  groupOpenIssuesByAssignee,
  buildOpenPrsEmbed,
  buildAssignedIssuesEmbed,
  extractFailedJobsAndSteps,
  extractLogFailureSnippet,
  buildDevOpsFailureEmbed,
  buildCuratedPrEventEmbed,
  buildCuratedIssueEventEmbed,
  parsePnpmAuditAdvisories,
  buildSecurityAuditEmbed,
  buildReleaseNotesEmbed,
  buildStandupEmbed,
  buildCiRecoveryEmbed,
  buildWelcomeAndRulesEmbeds,
  main,
} from '../scripts/discord-digest.mjs';

describe('Discord Daily Digest & DevOps Failure Alerts (scripts/discord-digest.mjs)', () => {
  it('groups open issues by assignee while filtering out PR items and sorting priority high/security first', () => {
    const items = [
      {
        number: 10,
        title: 'PR disguised in /issues endpoint',
        state: 'open',
        pull_request: { url: 'https://api.github.com/pulls/10' },
        assignees: [{ login: 'Gouravsiddoju' }],
      },
      {
        number: 120,
        title: 'Low prio polish',
        state: 'open',
        labels: [{ name: 'enhancement' }],
        assignees: [{ login: 'poshalanavateja' }],
      },
      {
        number: 123,
        title: 'Strip localPath leak',
        state: 'open',
        labels: [{ name: 'priority:high' }, { name: 'security' }],
        assignees: [{ login: 'Gouravsiddoju' }],
      },
      {
        number: 112,
        title: 'Fountain edits lost',
        state: 'open',
        labels: [{ name: 'bug' }],
        assignees: [{ login: 'Gouravsiddoju' }, { login: 'poshalanavateja' }],
      },
      {
        number: 99,
        title: 'Needs owner',
        state: 'open',
        labels: [],
        assignees: [],
      },
    ];

    const grouped = groupOpenIssuesByAssignee(items);
    const keys = grouped.map(([assignee]) => assignee);
    expect(keys).toEqual(['Gouravsiddoju', 'poshalanavateja', 'Unassigned']);

    const gouravIssues = grouped[0][1].map((i) => i.number);
    expect(gouravIssues).toEqual([123, 112]); // priority:high before normal bug
    expect(grouped[1][1].map((i) => i.number)).toEqual([120, 112]); // newer #120 before #112 at same priority
    expect(grouped[2][1].map((i) => i.number)).toEqual([99]);
  });

  it('builds Open PRs embed for both active and empty PR lists', () => {
    const emptyEmbed = buildOpenPrsEmbed([], {
      repo: 'Gouravsiddoju/OpenScript',
      timestamp: '2026-12-03T04:00:00.000Z',
    });
    expect(emptyEmbed.title).toContain('Open Pull Requests (0)');

    const populated = buildOpenPrsEmbed(
      [
        {
          number: 140,
          title: 'Fix security headers',
          html_url: 'https://github.com/Gouravsiddoju/OpenScript/pull/140',
          state: 'open',
          draft: false,
          head: { ref: 'fix/csp-120' },
          base: { ref: 'dev' },
          user: { login: 'Gouravsiddoju' },
          requested_reviewers: [{ login: 'poshalanavateja' }],
        },
      ],
      { repo: 'Gouravsiddoju/OpenScript', timestamp: '2026-12-03T04:00:00.000Z' }
    );
    expect(populated.title).toContain('Open Pull Requests (1)');
    expect(populated.description).toContain('#140');
    expect(populated.description).toContain('fix/csp-120');
    expect(populated.description).toContain('Review: @poshalanavateja');
  });

  it('builds assignee-filtered daily open issues embed with priority tags and overflow links', () => {
    const manyIssues = Array.from({ length: 30 }, (_, idx) => ({
      number: 200 + idx,
      title: `Long issue title number ${idx} for assignee overflow verification check`,
      html_url: `https://github.com/Gouravsiddoju/OpenScript/issues/${200 + idx}`,
      state: 'open',
      labels: idx === 0 ? [{ name: 'priority:high' }, { name: 'security' }] : [{ name: 'bug' }],
      assignees: [{ login: 'Gouravsiddoju' }],
    }));

    const embed = buildAssignedIssuesEmbed(manyIssues, {
      repo: 'Gouravsiddoju/OpenScript',
      timestamp: '2026-12-03T04:00:00.000Z',
    });
    expect(embed.title).toContain('Daily Open Issues by Assignee (30)');
    expect(embed.fields).toHaveLength(1);
    expect(embed.fields?.[0].name).toBe('@Gouravsiddoju (30)');
    expect(embed.fields?.[0].value).toContain('assignee%3AGouravsiddoju');
  });

  it('extracts exact failed jobs and steps and formats DevOps failure alert with IST timestamp', () => {
    const failedJobs = extractFailedJobsAndSteps([
      {
        name: 'validate',
        conclusion: 'failure',
        completed_at: '2026-12-03T10:15:00.000Z',
        steps: [
          { name: 'Install Dependencies', conclusion: 'success' },
          { name: 'Run Test Suite', conclusion: 'failure' },
        ],
      },
      {
        name: 'deploy-dev',
        conclusion: 'skipped',
        steps: [],
      },
    ]);

    expect(failedJobs).toEqual([
      {
        jobName: 'validate',
        conclusion: 'failure',
        failedSteps: ['Run Test Suite'],
        completedAt: '2026-12-03T10:15:00.000Z',
      },
    ]);

    const embed = buildDevOpsFailureEmbed({
      repo: 'Gouravsiddoju/OpenScript',
      workflowName: 'OpenScript CI/CD',
      runUrl: 'https://github.com/Gouravsiddoju/OpenScript/actions/runs/999',
      branch: 'dev',
      commitSha: 'abcdef123456',
      commitMessage: 'test commit',
      actor: 'Gouravsiddoju',
      failedAtIso: '2026-12-03T10:15:00.000Z',
      failedJobs,
    });

    expect(embed.title).toContain('DevOps Failure: OpenScript CI/CD');
    const whenField = embed.fields?.find((f) => f.name === 'Failed At');
    const jobsField = embed.fields?.find((f) => f.name === 'Failed Jobs & Steps');
    expect(whenField?.value).toContain('IST');
    expect(jobsField?.value).toContain('validate');
    expect(jobsField?.value).toContain('Run Test Suite');
    expect(formatIstTimestamp('2026-12-03T10:15:00.000Z')).toContain('IST');
  });

  it('extracts failed steps inside an in-progress failing job before job.conclusion finalizes', () => {
    const failedJobs = extractFailedJobsAndSteps([
      {
        name: 'Build & Verify Monorepo',
        status: 'in_progress',
        conclusion: null,
        started_at: '2026-12-03T10:12:00.000Z',
        steps: [
          { name: 'Install Dependencies', conclusion: 'success' },
          { name: 'Run Test Suite', conclusion: 'failure' },
          { name: 'Notify Discord on Validation Failure', conclusion: null },
        ],
      },
    ]);

    expect(failedJobs).toEqual([
      {
        jobName: 'Build & Verify Monorepo',
        conclusion: 'failure',
        failedSteps: ['Run Test Suite'],
        completedAt: '2026-12-03T10:12:00.000Z',
      },
    ]);
  });

  it('extracts ANSI-stripped error snippet from failed CI job logs', () => {
    const rawLog = [
      '2026-12-03T10:15:00.000Z Installing packages...',
      '2026-12-03T10:15:02.000Z \x1b[31mError: Process completed with exit code 1\x1b[0m',
      '2026-12-03T10:15:03.000Z FAIL tests/foo.test.ts',
    ].join('\n');
    const snippet = extractLogFailureSnippet(rawLog);
    expect(snippet).toContain('Error: Process completed with exit code 1');
    expect(snippet).toContain('FAIL tests/foo.test.ts');
    expect(snippet).not.toContain('\x1b[31m');
  });

  it('maps GitHub handles to Discord mentions and flags stale PRs older than 48h', () => {
    const userMap = parseDiscordUserMap(JSON.stringify({ Gouravsiddoju: '123456789' }));
    expect(formatGithubPerson('gouravsiddoju', userMap)).toBe('<@123456789> (@gouravsiddoju)');

    const embed = buildOpenPrsEmbed(
      [
        {
          number: 150,
          title: 'Stale PR needing review',
          html_url: 'https://github.com/Gouravsiddoju/OpenScript/pull/150',
          state: 'open',
          draft: false,
          updated_at: '2026-11-30T00:00:00.000Z',
          head: { ref: 'feat/old' },
          base: { ref: 'dev' },
          user: { login: 'Gouravsiddoju' },
        },
      ],
      { repo: 'Gouravsiddoju/OpenScript', timestamp: '2026-12-03T10:00:00.000Z', userMap }
    );
    expect(embed.staleCount).toBe(1);
    expect(embed.title).toContain('1 stale');
    expect(embed.description).toContain('<@123456789>');
    expect(embed.description).toContain('STALE');
  });

  it('curates PR events by suppressing draft opens and formatting merges & reviews', () => {
    const draftOpen = buildCuratedPrEventEmbed({
      eventName: 'pull_request',
      action: 'opened',
      pr: { number: 151, draft: true, title: 'WIP', base: { ref: 'dev' }, head: { ref: 'feat/wip' } },
    });
    expect(draftOpen).toBeNull();

    const readyPr = buildCuratedPrEventEmbed({
      eventName: 'pull_request',
      action: 'ready_for_review',
      pr: {
        number: 151,
        draft: false,
        title: 'Add beat board export',
        html_url: 'https://github.com/Gouravsiddoju/OpenScript/pull/151',
        head: { ref: 'feat/export' },
        base: { ref: 'dev' },
        user: { login: 'poshalanavateja' },
        changed_files: 4,
        additions: 120,
        deletions: 12,
      },
    });
    expect(readyPr?.shouldPingMaintainers).toBe(true);
    expect(readyPr?.embed.title).toContain('Ready for Review #151');
    expect(readyPr?.components?.[0].components.map((c) => c.custom_id || c.url)).toEqual([
      'pr_approve:151',
      'pr_merge:151:merge',
      'pr_merge:151:squash',
      'https://github.com/Gouravsiddoju/OpenScript/pull/151',
    ]);

    const emptyComment = buildCuratedPrEventEmbed({
      eventName: 'pull_request_review',
      action: 'submitted',
      pr: { number: 151, title: 'Add beat board export', base: { ref: 'dev' } },
      review: { state: 'commented', body: '   ', user: { login: 'Gouravsiddoju' } },
    });
    expect(emptyComment).toBeNull();
  });

  it('filters high/critical pnpm audit advisories and builds release notes & standup embeds', () => {
    const advisories = parsePnpmAuditAdvisories({
      advisories: {
        a1: { id: 1, module_name: 'low-pkg', severity: 'low', title: 'Minor' },
        a2: {
          id: 2,
          module_name: 'crit-pkg',
          severity: 'critical',
          title: 'RCE',
          patched_versions: '>=2.0.0',
          url: 'https://github.com/advisories/GHSA-1',
        },
      },
    });
    expect(advisories).toHaveLength(1);
    const secEmbed = buildSecurityAuditEmbed(advisories);
    expect(secEmbed?.title).toContain('1 Critical');
    expect(secEmbed?.description).toContain('crit-pkg');

    const relEmbed = buildReleaseNotesEmbed({
      tagOrRef: 'release',
      commits: [
        { commit: { message: 'feat(editor): add fountain export' }, author: { login: 'Gouravsiddoju' } },
        { commit: { message: 'fix(api): prevent null crash' }, author: { login: 'poshalanavateja' } },
      ],
    });
    expect(relEmbed.fields?.some((f) => f.name.includes('Features'))).toBe(true);
    expect(relEmbed.fields?.some((f) => f.name.includes('Fixes'))).toBe(true);

    const standupEmbed = buildStandupEmbed({
      mergedLast24h: [{ number: 138, title: 'Fix script runner', html_url: 'https://github.com/x/138', user: { login: 'Gouravsiddoju' } }],
      openIssues: [],
    });
    expect(standupEmbed.title).toContain('Daily Engineering Standup');
    expect(standupEmbed.fields?.[0].value).toContain('#138');
  });

  it('executes recovery-check end-to-end with previous error log snippet and resolved-by details', async () => {
    const posted = [];
    const originalFetch = globalThis.fetch;
    const prevToken = process.env.GITHUB_TOKEN;
    const prevOps = process.env.DISCORD_OPS_WEBHOOK;
    process.env.GITHUB_TOKEN = 'test-token';
    process.env.DISCORD_OPS_WEBHOOK = 'https://discord.example/ops';

    globalThis.fetch = async (url, init) => {
      const u = String(url);
      if (u.includes('/actions/workflows/ci-cd.yml/runs')) {
        return new Response(
          JSON.stringify({
            workflow_runs: [
              {
                id: 200,
                run_number: 20,
                conclusion: 'success',
                head_sha: 'abc1234deadbeef',
                head_commit: { message: 'fix(ops): restore githubFetch' },
                actor: { login: 'Gouravsiddoju' },
                html_url: 'https://github.com/r/200',
              },
              { id: 199, run_number: 19, conclusion: 'failure', html_url: 'https://github.com/r/199' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes('/actions/runs/199/jobs')) {
        return new Response(
          JSON.stringify({
            jobs: [
              {
                id: 901,
                name: 'Build & Verify Monorepo',
                conclusion: 'failure',
                steps: [{ name: 'Notify Discord on CI Recovery', conclusion: 'failure' }],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes('/actions/jobs/901/logs')) {
        return new Response('[discord-digest] Error: githubFetch is not defined\n##[error]Process completed with exit code 1.', {
          status: 200,
        });
      }
      if (u.startsWith('https://discord.example/ops')) {
        posted.push(JSON.parse(init.body));
        return new Response(null, { status: 204 });
      }
      return new Response('{}', { status: 404 });
    };

    try {
      const result = await main(['--mode', 'recovery-check', '--run-id', '200', '--branch', 'dev']);
      expect(result.recovered).toBe(true);
      expect(posted).toHaveLength(1);
      const rec = posted[0].embeds[0];
      expect(rec.title).toContain('CI Recovered');
      expect(rec.fields.find((f) => f.name.includes('What Failed'))?.value).toContain('Notify Discord on CI Recovery');
      expect(rec.fields.find((f) => f.name === 'Previous Error')?.value).toContain('githubFetch is not defined');
      expect(rec.fields.find((f) => f.name === 'Resolved By')?.value).toContain('abc1234');
    } finally {
      globalThis.fetch = originalFetch;
      if (prevToken === undefined) delete process.env.GITHUB_TOKEN;
      else process.env.GITHUB_TOKEN = prevToken;
      if (prevOps === undefined) delete process.env.DISCORD_OPS_WEBHOOK;
      else process.env.DISCORD_OPS_WEBHOOK = prevOps;
    }
  });

  it('builds welcome and branch/commit/PR rules embeds and supports --mode welcome-rules --dry-run', async () => {
    const embeds = buildWelcomeAndRulesEmbeds({ channelIds: { 'welcome-and-rules': '111' } });
    expect(embeds).toHaveLength(2);
    expect(embeds[0].description).toContain('/link-github');
    expect(embeds[1].title).toContain('Branch, Commit, PR & Merge Rules');
    expect(embeds[1].fields?.some((f) => f.value.includes('dev'))).toBe(true);

    const dry = await main(['--mode', 'welcome-rules', '--dry-run']);
    expect(dry.dryRun).toBe(true);
    expect(dry.embeds).toHaveLength(2);
  });

  it('runs --mode digest --dry-run cleanly without sending webhooks', async () => {
    const result = await main(['--mode', 'digest', '--dry-run']);
    expect(result.dryRun).toBe(true);
    expect(result.prEmbed?.title).toContain('Open Pull Requests');
  });

  it('suppresses automated Friday inline pull_request_review echoes while keeping human reviews', async () => {
    const { buildCuratedPrEventEmbed } = await import('../scripts/discord-digest.mjs');
    const fridayEcho = buildCuratedPrEventEmbed({
      eventName: 'pull_request_review',
      action: 'submitted',
      pr: { number: 194, title: 'Fix Friday', base: { ref: 'dev' } },
      review: { state: 'commented', body: 'Friday AI review findings', user: { login: 'github-actions[bot]' } },
    });
    expect(fridayEcho).toBeNull();

    const humanReview = buildCuratedPrEventEmbed({
      eventName: 'pull_request_review',
      action: 'submitted',
      pr: {
        number: 194,
        title: 'Fix Friday',
        state: 'open',
        base: { ref: 'dev' },
        head: { ref: 'fix/friday' },
        html_url: 'https://github.com/Gouravsiddoju/OpenScript/pull/194',
        user: { login: 'poshalanavateja' },
      },
      review: {
        state: 'approved',
        body: 'Looks solid!',
        user: { login: 'Gouravsiddoju', avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4' },
      },
    });
    expect(humanReview?.embed.title).toContain('Approved');
    expect(humanReview?.embed.author?.name).toBe('@Gouravsiddoju');
    expect(humanReview?.components?.[0].components.map((c) => c.custom_id || c.label)).toEqual([
      'pr_merge:194:merge',
      'pr_merge:194:squash',
      'View PR',
    ]);

    const changesRequested = buildCuratedPrEventEmbed({
      eventName: 'pull_request_review',
      action: 'submitted',
      pr: {
        number: 194,
        title: 'Fix Friday',
        state: 'open',
        base: { ref: 'dev' },
        html_url: 'https://github.com/Gouravsiddoju/OpenScript/pull/194',
      },
      review: { state: 'changes_requested', body: 'Fix null check', user: { login: 'Gouravsiddoju' } },
    });
    expect(changesRequested?.components?.[0].components.map((c) => c.label)).toEqual(['View PR']);
  });

  it('mentions assigned developers in Discord when an issue is reopened or commented on', () => {
    const userMap = parseDiscordUserMap(
      JSON.stringify({
        poshalanavateja: '111222333444',
        shriyabhavana: '555666777888',
        Gouravsiddoju: '999000111222',
      })
    );

    const reopened = buildCuratedIssueEventEmbed({
      eventName: 'issues',
      action: 'reopened',
      issue: {
        number: 32,
        title: 'feat(mobile): PWA manifest, touch icons, and standalone app display shell',
        html_url: 'https://github.com/Gouravsiddoju/OpenScript/issues/32',
        assignees: [{ login: 'poshalanavateja' }],
        user: { login: 'Gouravsiddoju' },
      },
      sender: { login: 'shriyabhavana', avatar_url: 'https://avatars.githubusercontent.com/u/2?v=4' },
      userMap,
    });
    expect(reopened?.mentionContent).toContain('<@111222333444>');
    expect(reopened?.mentionContent).not.toContain('<@555666777888>');
    expect(reopened?.embed.title).toContain('Issue Reopened #32');

    const commented = buildCuratedIssueEventEmbed({
      eventName: 'issue_comment',
      action: 'created',
      issue: {
        number: 32,
        title: 'feat(mobile): PWA manifest, touch icons, and standalone app display shell',
        html_url: 'https://github.com/Gouravsiddoju/OpenScript/issues/32',
        assignees: [{ login: 'poshalanavateja' }],
        user: { login: 'Gouravsiddoju' },
      },
      comment: {
        body: 'Test update: manifest lacks 192x192 icon. cc @Gouravsiddoju',
        html_url: 'https://github.com/Gouravsiddoju/OpenScript/issues/32#issuecomment-1',
        user: { login: 'shriyabhavana' },
      },
      userMap,
    });
    expect(commented?.mentionContent).toContain('<@111222333444>');
    expect(commented?.mentionContent).toContain('<@999000111222>');
    expect(commented?.embed.description).toContain('manifest lacks 192x192 icon');
    expect(commented?.components?.[0].components[0].label).toBe('View Comment');

    const prComment = buildCuratedIssueEventEmbed({
      eventName: 'issue_comment',
      action: 'created',
      issue: { number: 205, title: 'PR #205', pull_request: { url: 'https://api.github.com/pulls/205' } },
      comment: { body: 'LGTM', user: { login: 'Gouravsiddoju' } },
      userMap,
    });
    expect(prComment).toBeNull();
  });
});
