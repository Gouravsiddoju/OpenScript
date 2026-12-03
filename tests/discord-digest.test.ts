import { describe, it, expect } from 'vitest';
import {
  formatIstTimestamp,
  groupOpenIssuesByAssignee,
  buildOpenPrsEmbed,
  buildAssignedIssuesEmbed,
  extractFailedJobsAndSteps,
  buildDevOpsFailureEmbed,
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

  it('runs --mode digest --dry-run cleanly without sending webhooks', async () => {
    const result = await main(['--mode', 'digest', '--dry-run']);
    expect(result.dryRun).toBe(true);
    expect(result.prEmbed?.title).toContain('Open Pull Requests');
  });
});
