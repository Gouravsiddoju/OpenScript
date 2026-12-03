import { describe, it, expect } from 'vitest';
import {
  DISCORD_BLUEPRINT,
  ORG_ROLE_BLUEPRINT,
  buildOrgBlueprint,
  parseProjectSpecs,
  maskWebhookUrl,
  planDiscordRoles,
  planDiscordChannels,
  main,
} from '../scripts/setup-discord.mjs';

describe('Organization Discord Provisioning Script (scripts/setup-discord.mjs)', () => {
  it('defines org-wide shared categories alongside per-project channels', () => {
    const categories = DISCORD_BLUEPRINT.map((g) => g.category);
    expect(categories).toEqual([
      'Organization',
      'Security & Compliance',
      'Project: OpenScript',
    ]);

    const channelNames = DISCORD_BLUEPRINT.flatMap((g) => g.channels.map((c) => c.name));
    expect(channelNames).toEqual(
      expect.arrayContaining([
        'welcome-and-rules',
        'announcements',
        'general',
        'standup',
        'ops-incidents',
        'security-alerts',
        'openscript-dev',
        'openscript-prod',
        'openscript-issues',
        'openscript-prs',
        'openscript-general',
      ])
    );
  });

  it('builds isolated categories/channels for multiple organization projects', () => {
    const specs = parseProjectSpecs([
      '--project',
      'openscript:Gouravsiddoju/OpenScript',
      '--project',
      'ssn-pictures:Gouravsiddoju/ssn-pictures',
    ]);
    const blueprint = buildOrgBlueprint(specs);

    const categories = blueprint.map((g) => g.category);
    expect(categories).toContain('Organization');
    expect(categories).toContain('Security & Compliance');
    expect(categories).toContain('Project: OpenScript');
    expect(categories).toContain('Project: Ssn Pictures');

    const channels = blueprint.flatMap((g) => g.channels);
    const ssnDev = channels.find((c) => c.name === 'ssn-pictures-dev');
    const ssnIssues = channels.find((c) => c.name === 'ssn-pictures-issues');
    const orgSec = channels.find((c) => c.name === 'security-alerts');

    expect(ssnDev?.repo).toBe('Gouravsiddoju/ssn-pictures');
    expect(ssnDev?.githubSecret).toBe('DISCORD_DEV_WEBHOOK');
    expect(ssnIssues?.githubEvents).toEqual(['issues', 'issue_comment']);
    expect(orgSec?.scope).toBe('all-repos');
  });

  it('plans categories and channels idempotently by reusing matching existing Discord channels', () => {
    const existing = [
      { id: 'cat-org', type: 4, name: 'Organization' },
      { id: 'cat-os', type: 4, name: 'Project: OpenScript' },
      { id: 'ch-dev', type: 0, parent_id: 'cat-os', name: 'openscript-dev' },
      { id: 'ch-sec', type: 0, parent_id: 'other', name: 'security-alerts' },
    ];

    const plan = planDiscordChannels(existing);
    const orgCat = plan.find((item) => item.kind === 'category' && item.name === 'Organization');
    const devCh = plan.find((item) => item.kind === 'channel' && item.name === 'openscript-dev');
    const prodCh = plan.find((item) => item.kind === 'channel' && item.name === 'openscript-prod');
    const secCh = plan.find((item) => item.kind === 'channel' && item.name === 'security-alerts');

    expect(orgCat?.existingId).toBe('cat-org');
    expect(devCh?.existingId).toBe('ch-dev');
    expect(prodCh?.existingId).toBeNull();
    expect(secCh?.existingId).toBe('ch-sec');
  });

  it('redacts webhook secrets cleanly when logging masked URLs', () => {
    expect(
      maskWebhookUrl('https://discord.com/api/v10/webhooks/123456789/secret-token-xyz')
    ).toBe('https://discord.com/api/v10/webhooks/123456789/***REDACTED***');
    expect(
      maskWebhookUrl('https://discord.com/api/v10/webhooks/123456789/secret-token-xyz/github')
    ).toBe('https://discord.com/api/v10/webhooks/123456789/***REDACTED***/github');
  });

  it('supports --dry-run preview with multi-project flags without requiring DISCORD_BOT_TOKEN', async () => {
    const result = await main([
      '--dry-run',
      '--project',
      'openscript:Gouravsiddoju/OpenScript',
      '--project',
      'ssn-pictures:Gouravsiddoju/ssn-pictures',
    ]);
    expect(result.dryRun).toBe(true);
    expect(result.projects).toHaveLength(2);
    expect(result.plan?.some((p) => p.name === 'ssn-pictures-prs')).toBe(true);
    expect(result.rolePlan?.map((r) => r.name)).toEqual(['Maintainers', 'Devs', 'Ops']);
  });

  it('plans mentionable org roles idempotently and configures announcements/standup/thread defaults', () => {
    const rolePlan = planDiscordRoles([{ id: 'r-ops', name: 'Ops' }], ORG_ROLE_BLUEPRINT);
    expect(rolePlan.find((r) => r.name === 'Ops')?.existingId).toBe('r-ops');
    expect(rolePlan.find((r) => r.name === 'Maintainers')?.existingId).toBeNull();

    const plan = planDiscordChannels([]);
    const announcements = plan.find((c) => c.name === 'announcements');
    const standup = plan.find((c) => c.name === 'standup');
    const prs = plan.find((c) => c.name === 'openscript-prs');
    expect(announcements?.readOnlyForEveryone).toBe(true);
    expect(announcements?.githubSecret).toBe('DISCORD_ANNOUNCEMENTS_WEBHOOK');
    expect(standup?.githubSecret).toBe('DISCORD_STANDUP_WEBHOOK');
    expect(prs?.defaultAutoArchiveDuration).toBe(4320);
  });
});
