import { describe, it, expect } from 'vitest';
import {
  DISCORD_BLUEPRINT,
  maskWebhookUrl,
  planDiscordChannels,
  main,
} from '../scripts/setup-discord.mjs';

describe('Organization Discord Provisioning Script (scripts/setup-discord.mjs)', () => {
  it('defines Engineering & Releases, Tracking & Security, and Team categories with core channels', () => {
    const channelNames = DISCORD_BLUEPRINT.flatMap((g) => g.channels.map((c) => c.name));
    expect(channelNames).toEqual(
      expect.arrayContaining(['dev', 'prod', 'issues', 'prs', 'security-alerts', 'general', 'standup'])
    );
  });

  it('plans categories and channels idempotently by reusing matching existing Discord channels', () => {
    const existing = [
      { id: 'cat-eng', type: 4, name: 'Engineering & Releases' },
      { id: 'ch-dev', type: 0, parent_id: 'cat-eng', name: 'dev' },
      { id: 'ch-issues', type: 0, parent_id: 'other', name: 'issues' },
    ];

    const plan = planDiscordChannels(existing);
    const engCat = plan.find((item) => item.kind === 'category' && item.name === 'Engineering & Releases');
    const devCh = plan.find((item) => item.kind === 'channel' && item.name === 'dev');
    const prodCh = plan.find((item) => item.kind === 'channel' && item.name === 'prod');
    const issuesCh = plan.find((item) => item.kind === 'channel' && item.name === 'issues');

    expect(engCat?.existingId).toBe('cat-eng');
    expect(devCh?.existingId).toBe('ch-dev');
    expect(prodCh?.existingId).toBeNull();
    expect(issuesCh?.existingId).toBe('ch-issues');
  });

  it('redacts webhook secrets cleanly when logging masked URLs', () => {
    expect(
      maskWebhookUrl('https://discord.com/api/v10/webhooks/123456789/secret-token-xyz')
    ).toBe('https://discord.com/api/v10/webhooks/123456789/***REDACTED***');
    expect(
      maskWebhookUrl('https://discord.com/api/v10/webhooks/123456789/secret-token-xyz/github')
    ).toBe('https://discord.com/api/v10/webhooks/123456789/***REDACTED***/github');
  });

  it('supports --dry-run preview without requiring DISCORD_BOT_TOKEN', async () => {
    const result = await main(['--dry-run']);
    expect(result.dryRun).toBe(true);
    expect(result.plan?.length).toBeGreaterThan(0);
  });
});
