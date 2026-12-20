export type PlanTier = 'free' | 'pro' | 'studio';

export const PLAN_LABELS: Record<PlanTier, string> = {
  free: 'Writer Free',
  pro: 'Pro Writer',
  studio: 'Co-Write Room',
};

export const PLAN_TIER_ORDER: Record<PlanTier, number> = {
  free: 0,
  pro: 1,
  studio: 2,
};

export const AI_TIER_LIMITS: Record<PlanTier, number> = {
  free: 25,
  pro: 250,
  studio: 1000,
};

export const FREE_PROJECT_LIMIT = 3;

export function planLabel(planTier: PlanTier): string {
  return PLAN_LABELS[planTier] ?? PLAN_LABELS.free;
}

export function planBadgeVariant(planTier: PlanTier): 'free' | 'pro' | 'studio' {
  return planTier;
}

export function recommendedPlanFor(feature: 'project' | 'pdf' | 'fdx' | 'checkpoint' | 'cowriter' | 'ai'): PlanTier {
  if (feature === 'cowriter') return 'studio';
  return 'pro';
}

export function canCreateProject(planTier: PlanTier, existingProjectCount: number): boolean {
  if (planTier !== 'free') return true;
  return existingProjectCount < FREE_PROJECT_LIMIT;
}

export function canExportPdf(planTier: PlanTier): boolean {
  return planTier !== 'free';
}

export function canExportFdx(planTier: PlanTier): boolean {
  return planTier !== 'free';
}

export function canCreateCheckpoint(planTier: PlanTier): boolean {
  return planTier !== 'free';
}

export function canInviteCowriter(planTier: PlanTier): boolean {
  return planTier === 'studio';
}

export function hasAiQuotaRemaining(planTier: PlanTier, usedCredits: number, bonusCredits: number): boolean {
  const limit = AI_TIER_LIMITS[planTier] + (bonusCredits || 0);
  return usedCredits < limit;
}

export function aiCreditsUsedMessage(planTier: PlanTier, used: number, bonus: number): string {
  const limit = AI_TIER_LIMITS[planTier] + (bonus || 0);
  return `${used} / ${limit} AI credits used`;
}

export function featureUnlockMessage(feature: 'project' | 'pdf' | 'fdx' | 'checkpoint' | 'cowriter' | 'ai', planTier: PlanTier): string {
  const messages: Record<string, string> = {
    project: 'Upgrade to Pro Writer to create more than 3 screenplays.',
    pdf: 'Clean PDF export is a Pro Writer feature.',
    fdx: 'Final Draft .fdx export is a Pro Writer feature.',
    checkpoint: 'Draft Checkpoints are a Pro Writer feature.',
    cowriter: 'Invite active co-writers with a Co-Write Room plan.',
    ai: 'Upgrade your plan for a higher monthly AI credit allowance.',
  };
  return messages[feature] ?? messages.ai;
}
