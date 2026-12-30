import { isPlatformAdminRole, PlanTier } from '@openscript/screenplay-schema';
import { ResilientStore, InMemUser } from './store.service';

export type TierGateFeature = 'project_limit' | 'ai_quota' | 'active_co_writing';

export interface UpgradeRequiredPayload {
  error: string;
  code: 'UPGRADE_REQUIRED';
  feature: TierGateFeature;
  requiredPlan: PlanTier;
  currentPlan: PlanTier;
  limit?: number;
  currentUsage?: number;
}

export type TierGateResult =
  | { allowed: true; currentPlan: PlanTier; limit?: number; currentUsage?: number }
  | { allowed: false; status: 402 | 403; payload: UpgradeRequiredPayload | { error: string; code: string } };

/** Resolve a user's active subscription tier, falling back to 'free' when an override has expired. */
export function resolveEffectivePlanTier(
  user?: Pick<InMemUser, 'planTier' | 'planExpiresAt'> | null
): PlanTier {
  if (!user) return 'free';
  const rawTier = user.planTier || 'free';
  if (rawTier === 'free') return 'free';
  if (user.planExpiresAt) {
    const expiryMs = new Date(user.planExpiresAt).getTime();
    if (!Number.isNaN(expiryMs) && expiryMs <= Date.now()) {
      return 'free';
    }
  }
  return rawTier;
}

/** Build a structured 402 upgrade-required error payload for gated features. */
export function upgradeRequiredPayload(params: {
  feature: TierGateFeature;
  requiredPlan: PlanTier;
  currentPlan: PlanTier;
  message: string;
  limit?: number;
  currentUsage?: number;
}): UpgradeRequiredPayload {
  return {
    error: params.message,
    code: 'UPGRADE_REQUIRED',
    feature: params.feature,
    requiredPlan: params.requiredPlan,
    currentPlan: params.currentPlan,
    ...(params.limit !== undefined ? { limit: params.limit } : {}),
    ...(params.currentUsage !== undefined ? { currentUsage: params.currentUsage } : {}),
  };
}

export class TierGateService {
  /** Enforce `free_project_limit` on project creation for Free-tier users (Pro & Studio are unlimited). */
  static async checkProjectCreationLimit(userId: string): Promise<TierGateResult> {
    const [user, settings] = await Promise.all([
      ResilientStore.findUserById(userId),
      ResilientStore.getAllSystemSettings(),
    ]);
    const currentPlan = resolveEffectivePlanTier(user);
    if (!settings.enable_tier_gates || (user && isPlatformAdminRole(user.platformRole)) || currentPlan !== 'free') {
      return { allowed: true, currentPlan };
    }

    const limit = typeof settings.free_project_limit === 'number' ? settings.free_project_limit : 3;
    const ownedCount = await ResilientStore.countOwnedProjects(userId);
    if (ownedCount >= limit) {
      return {
        allowed: false,
        status: 402,
        payload: upgradeRequiredPayload({
          feature: 'project_limit',
          requiredPlan: 'pro',
          currentPlan,
          limit,
          currentUsage: ownedCount,
          message: `Free plan allows up to ${limit} active screenplay project(s). Upgrade to Pro or Studio for unlimited projects.`,
        }),
      };
    }

    return { allowed: true, currentPlan, limit, currentUsage: ownedCount };
  }

  /** Gate active co-writer invitations and Protected Scene Takes approval flows to the `studio` plan. */
  static async checkActiveCoWritingGate(projectId: string): Promise<TierGateResult> {
    const [project, settings] = await Promise.all([
      ResilientStore.getProject(projectId),
      ResilientStore.getAllSystemSettings(),
    ]);
    if (!project || !settings.enable_tier_gates) {
      return { allowed: true, currentPlan: 'studio' };
    }

    const owner = await ResilientStore.findUserById(project.ownerId);
    const currentPlan = resolveEffectivePlanTier(owner);
    if ((owner && isPlatformAdminRole(owner.platformRole)) || currentPlan === 'studio') {
      return { allowed: true, currentPlan };
    }

    return {
      allowed: false,
      status: 402,
      payload: upgradeRequiredPayload({
        feature: 'active_co_writing',
        requiredPlan: 'studio',
        currentPlan,
        message: 'Active co-writing and Protected Scene Takes approval flows require the Studio plan. Read-only and reviewer feedback links remain free.',
      }),
    };
  }

  /** Resolve a document's parent project and enforce the active co-writing gate. */
  static async checkActiveCoWritingGateByDocument(documentId: string): Promise<TierGateResult> {
    const doc = await ResilientStore.getDocument(documentId);
    if (!doc || !doc.projectId || doc.projectId === '00000000-0000-0000-0000-000000000000') {
      return { allowed: true, currentPlan: 'studio' };
    }
    return this.checkActiveCoWritingGate(doc.projectId);
  }

  /** Enforce monthly `ai_tier_limits` (`free: 25`, `pro: 250`, `studio: 1000`) plus `bonusAiCredits`. */
  static async checkAiQuota(userId: string, creditsNeeded = 1): Promise<TierGateResult> {
    const [user, settings] = await Promise.all([
      ResilientStore.findUserById(userId),
      ResilientStore.getAllSystemSettings(),
    ]);
    if (!settings.enable_ai_copilot) {
      return {
        allowed: false,
        status: 403,
        payload: {
          error: 'AI Copilot is currently disabled by studio administrator.',
          code: 'FEATURE_DISABLED',
        },
      };
    }

    const currentPlan = resolveEffectivePlanTier(user);
    const tierLimits = settings.ai_tier_limits || { free: 25, pro: 250, studio: 1000 };
    const baseLimit = tierLimits[currentPlan] ?? 25;
    const bonusCredits = Math.max(0, user?.bonusAiCredits || 0);
    const totalLimit = baseLimit + bonusCredits;
    const used = await ResilientStore.getUserMonthlyAiCreditsUsed(userId);

    if (!settings.enable_tier_gates || (user && isPlatformAdminRole(user.platformRole))) {
      return { allowed: true, currentPlan, limit: totalLimit, currentUsage: used };
    }

    if (used + Math.max(0, creditsNeeded) > totalLimit) {
      const requiredPlan: PlanTier = currentPlan === 'free' ? 'pro' : 'studio';
      return {
        allowed: false,
        status: 402,
        payload: upgradeRequiredPayload({
          feature: 'ai_quota',
          requiredPlan,
          currentPlan,
          limit: totalLimit,
          currentUsage: used,
          message: `Monthly AI quota reached (${used}/${totalLimit} credits used on ${currentPlan} plan). Upgrade to ${requiredPlan === 'pro' ? 'Pro' : 'Studio'} for more AI credits.`,
        }),
      };
    }

    return { allowed: true, currentPlan, limit: totalLimit, currentUsage: used };
  }
}
