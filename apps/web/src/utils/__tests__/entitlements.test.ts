import { describe, expect, it } from 'vitest';
import {
  planLabel,
  PLAN_LABELS,
  canCreateProject,
  canExportPdf,
  canExportFdx,
  canCreateCheckpoint,
  canInviteCowriter,
  hasAiQuotaRemaining,
  recommendedPlanFor,
  FREE_PROJECT_LIMIT,
  AI_TIER_LIMITS,
} from '../entitlements';

describe('entitlements - plan badge labels', () => {
  it('returns Writer Free for free plan', () => {
    expect(planLabel('free')).toBe('Writer Free');
  });

  it('returns Pro Writer for pro plan', () => {
    expect(planLabel('pro')).toBe('Pro Writer');
  });

  it('returns Co-Write Room for studio plan', () => {
    expect(planLabel('studio')).toBe('Co-Write Room');
  });

  it('exposes all three plan labels', () => {
    expect(PLAN_LABELS.free).toBe('Writer Free');
    expect(PLAN_LABELS.pro).toBe('Pro Writer');
    expect(PLAN_LABELS.studio).toBe('Co-Write Room');
  });
});

describe('entitlements - project limit (free capped at 3)', () => {
  it('allows free user below the project limit', () => {
    expect(canCreateProject('free', 0)).toBe(true);
    expect(canCreateProject('free', 2)).toBe(true);
  });

  it('blocks free user at the project limit', () => {
    expect(canCreateProject('free', FREE_PROJECT_LIMIT)).toBe(false);
    expect(canCreateProject('free', FREE_PROJECT_LIMIT + 1)).toBe(false);
  });

  it('allows pro and studio users regardless of count', () => {
    expect(canCreateProject('pro', 100)).toBe(true);
    expect(canCreateProject('studio', 100)).toBe(true);
  });
});

describe('entitlements - PDF and FDX export', () => {
  it('blocks PDF export for free users', () => {
    expect(canExportPdf('free')).toBe(false);
  });

  it('allows PDF export for pro and studio users', () => {
    expect(canExportPdf('pro')).toBe(true);
    expect(canExportPdf('studio')).toBe(true);
  });

  it('blocks FDX export for free users', () => {
    expect(canExportFdx('free')).toBe(false);
  });

  it('allows FDX export for pro and studio users', () => {
    expect(canExportFdx('pro')).toBe(true);
    expect(canExportFdx('studio')).toBe(true);
  });
});

describe('entitlements - Draft Checkpoint', () => {
  it('blocks checkpoint for free users', () => {
    expect(canCreateCheckpoint('free')).toBe(false);
  });

  it('allows checkpoint for pro and studio users', () => {
    expect(canCreateCheckpoint('pro')).toBe(true);
    expect(canCreateCheckpoint('studio')).toBe(true);
  });
});

describe('entitlements - co-writer invite', () => {
  it('blocks co-writer invite for free and pro users', () => {
    expect(canInviteCowriter('free')).toBe(false);
    expect(canInviteCowriter('pro')).toBe(false);
  });

  it('allows co-writer invite for studio users', () => {
    expect(canInviteCowriter('studio')).toBe(true);
  });
});

describe('entitlements - AI quota', () => {
  it('free users have 25 AI credits', () => {
    expect(AI_TIER_LIMITS.free).toBe(25);
    expect(hasAiQuotaRemaining('free', 0, 0)).toBe(true);
    expect(hasAiQuotaRemaining('free', 24, 0)).toBe(true);
    expect(hasAiQuotaRemaining('free', 25, 0)).toBe(false);
  });

  it('pro users have 250 AI credits', () => {
    expect(AI_TIER_LIMITS.pro).toBe(250);
    expect(hasAiQuotaRemaining('pro', 249, 0)).toBe(true);
    expect(hasAiQuotaRemaining('pro', 250, 0)).toBe(false);
  });

  it('studio users have 1000 AI credits', () => {
    expect(AI_TIER_LIMITS.studio).toBe(1000);
    expect(hasAiQuotaRemaining('studio', 999, 0)).toBe(true);
    expect(hasAiQuotaRemaining('studio', 1000, 0)).toBe(false);
  });

  it('bonus credits extend the quota', () => {
    expect(hasAiQuotaRemaining('free', 25, 1)).toBe(true);
    expect(hasAiQuotaRemaining('free', 26, 1)).toBe(false);
  });
});

describe('entitlements - recommended plan', () => {
  it('recommends Co-Write Room for co-writer invites', () => {
    expect(recommendedPlanFor('cowriter')).toBe('studio');
  });

  it('recommends Pro Writer for other features', () => {
    expect(recommendedPlanFor('project')).toBe('pro');
    expect(recommendedPlanFor('pdf')).toBe('pro');
    expect(recommendedPlanFor('fdx')).toBe('pro');
    expect(recommendedPlanFor('checkpoint')).toBe('pro');
    expect(recommendedPlanFor('ai')).toBe('pro');
  });
});
