import { z } from 'zod';

export const PlatformRoleSchema = z.enum([
  'user',
  'support',
  'admin',
  'super_admin',
]);
export type PlatformRole = z.infer<typeof PlatformRoleSchema>;

export const UserAccountStatusSchema = z.enum([
  'active',
  'suspended',
]);
export type UserAccountStatus = z.infer<typeof UserAccountStatusSchema>;

export const PlanTierSchema = z.enum([
  'free',
  'pro',
  'studio',
]);
export type PlanTier = z.infer<typeof PlanTierSchema>;

export const MaintenanceSeveritySchema = z.enum([
  'info',
  'warning',
  'critical',
]);
export type MaintenanceSeverity = z.infer<typeof MaintenanceSeveritySchema>;

export const MaintenanceBannerSchema = z.object({
  enabled: z.boolean().default(false),
  message: z.string().max(400).default(''),
  severity: MaintenanceSeveritySchema.default('info'),
});
export type MaintenanceBanner = z.infer<typeof MaintenanceBannerSchema>;

export const BetaAccessRequestSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(120),
  email: z.string().email(),
  note: z.string().max(400).optional().default(''),
  status: z.enum(['pending', 'approved', 'declined']),
  createdAt: z.string(),
  reviewedAt: z.string().nullable().optional(),
  reviewedBy: z.string().nullable().optional(),
});
export type BetaAccessRequest = z.infer<typeof BetaAccessRequestSchema>;

export const AiTierLimitsSchema = z.object({
  free: z.number().int().nonnegative().default(25),
  pro: z.number().int().nonnegative().default(250),
  studio: z.number().int().nonnegative().default(1000),
});
export type AiTierLimits = z.infer<typeof AiTierLimitsSchema>;

export const SystemSettingsMapSchema = z.object({
  allow_public_signups: z.boolean().default(true),
  enable_google_oauth: z.boolean().default(true),
  enable_ai_copilot: z.boolean().default(true),
  coming_soon_mode: z.boolean().default(false),
  enable_production_reports: z.boolean().default(false),
  enable_fountain_source_view: z.boolean().default(false),
  enable_cloud_storage_modal: z.boolean().default(false),
  enable_production_revisions: z.boolean().default(false),
  enable_beat_board: z.boolean().default(true),
  enable_writers_room: z.boolean().default(true),
  enable_realtime_collab: z.boolean().default(true),
  enable_mcp_pat: z.boolean().default(true),
  free_project_limit: z.number().int().min(1).max(1000).default(3),
  watermark_free_pdf: z.boolean().default(true),
  enable_tier_gates: z.boolean().default(true),
  early_access_emails: z.array(z.string().email()).default([]),
  maintenance_banner: MaintenanceBannerSchema.default({
    enabled: false,
    message: '',
    severity: 'info',
  }),
  ai_tier_limits: AiTierLimitsSchema.default({
    free: 25,
    pro: 250,
    studio: 1000,
  }),
});
export type SystemSettingsMap = z.infer<typeof SystemSettingsMapSchema>;

export const SYSTEM_SETTING_KEYS = [
  'allow_public_signups',
  'enable_google_oauth',
  'enable_ai_copilot',
  'coming_soon_mode',
  'enable_production_reports',
  'enable_fountain_source_view',
  'enable_cloud_storage_modal',
  'enable_production_revisions',
  'enable_beat_board',
  'enable_writers_room',
  'enable_realtime_collab',
  'enable_mcp_pat',
  'free_project_limit',
  'watermark_free_pdf',
  'enable_tier_gates',
  'early_access_emails',
  'maintenance_banner',
  'ai_tier_limits',
] as const;
export type SystemSettingKey = (typeof SYSTEM_SETTING_KEYS)[number];

export const DEFAULT_SYSTEM_SETTINGS: SystemSettingsMap = {
  allow_public_signups: true,
  enable_google_oauth: true,
  enable_ai_copilot: true,
  coming_soon_mode: false,
  enable_production_reports: false,
  enable_fountain_source_view: false,
  enable_cloud_storage_modal: false,
  enable_production_revisions: false,
  enable_beat_board: true,
  enable_writers_room: true,
  enable_realtime_collab: true,
  enable_mcp_pat: true,
  free_project_limit: 3,
  watermark_free_pdf: true,
  enable_tier_gates: true,
  early_access_emails: [],
  maintenance_banner: {
    enabled: false,
    message: '',
    severity: 'info',
  },
  ai_tier_limits: {
    free: 25,
    pro: 250,
    studio: 1000,
  },
};

export const AdminOverviewSchema = z.object({
  totalUsers: z.number().int().nonnegative(),
  activeUsers24h: z.number().int().nonnegative(),
  suspendedUsers: z.number().int().nonnegative(),
  adminUsers: z.number().int().nonnegative(),
  activeSessions: z.number().int().nonnegative(),
  totalProjects: z.number().int().nonnegative(),
  totalDocuments: z.number().int().nonnegative(),
  totalRevisions: z.number().int().nonnegative(),
  liveCollabRooms: z.number().int().nonnegative(),
  liveCollabSockets: z.number().int().nonnegative(),
  presenceRooms: z.number().int().nonnegative(),
  presencePeers: z.number().int().nonnegative(),
  storage: z.object({
    configured: z.boolean(),
    provider: z.string(),
    bucket: z.string().optional(),
  }),
  emailConfigured: z.boolean(),
  dbActive: z.boolean(),
  serverUptimeSeconds: z.number().nonnegative(),
  timestamp: z.string(),
});
export type AdminOverview = z.infer<typeof AdminOverviewSchema>;

export const AdminAuditLogSchema = z.object({
  id: z.string(),
  actorUserId: z.string().nullable().optional(),
  actorEmail: z.string().nullable().optional(),
  action: z.string(),
  targetType: z.string(),
  targetId: z.string().nullable().optional(),
  reason: z.string().nullable().optional(),
  metadataJson: z.record(z.string(), z.any()).nullable().optional(),
  ipAddress: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type AdminAuditLog = z.infer<typeof AdminAuditLogSchema>;

export const AdminUserSummarySchema = z.object({
  id: z.string(),
  email: z.string(),
  displayName: z.string(),
  platformRole: PlatformRoleSchema,
  status: UserAccountStatusSchema,
  suspendedReason: z.string().nullable().optional(),
  mustChangePassword: z.boolean().optional(),
  planTier: PlanTierSchema,
  planExpiresAt: z.string().nullable().optional(),
  bonusAiCredits: z.number().int(),
  lastLoginAt: z.string().nullable().optional(),
  createdAt: z.string(),
  projectCount: z.number().int().nonnegative(),
  activeSessionCount: z.number().int().nonnegative(),
});
export type AdminUserSummary = z.infer<typeof AdminUserSummarySchema>;

export const AdminProjectSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
  ownerId: z.string(),
  ownerEmail: z.string().nullable().optional(),
  ownerDisplayName: z.string().nullable().optional(),
  collaboratorCount: z.number().int().nonnegative(),
  documentCount: z.number().int().nonnegative(),
  revisionCount: z.number().int().nonnegative(),
  backupObjectCount: z.number().int().nonnegative(),
  backupTotalBytes: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AdminProjectSummary = z.infer<typeof AdminProjectSummarySchema>;

export const AdminEmailLogSchema = z.object({
  id: z.string(),
  templateType: z.string(),
  recipientEmail: z.string(),
  provider: z.string(),
  status: z.string(),
  providerMessageId: z.string().nullable().optional(),
  errorMessage: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type AdminEmailLog = z.infer<typeof AdminEmailLogSchema>;

export const AdminRateLimitEntrySchema = z.object({
  key: z.string(),
  count: z.number().int().nonnegative(),
  firstAttemptAt: z.string(),
  blockedUntil: z.string().nullable().optional(),
  isBlocked: z.boolean(),
  retryAfterSeconds: z.number().int().nonnegative(),
});
export type AdminRateLimitEntry = z.infer<typeof AdminRateLimitEntrySchema>;

export const AdminAiFeatureUsageSchema = z.object({
  feature: z.string(),
  requests: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  creditsUsed: z.number().int().nonnegative(),
  estimatedCostUsdMicros: z.number().int().nonnegative(),
});
export type AdminAiFeatureUsage = z.infer<typeof AdminAiFeatureUsageSchema>;

export const AdminBillingSummarySchema = z.object({
  tierCounts: z.object({
    free: z.number().int().nonnegative(),
    pro: z.number().int().nonnegative(),
    studio: z.number().int().nonnegative(),
  }),
  activePromoGrants: z.number().int().nonnegative(),
  totalBonusCredits: z.number().int().nonnegative(),
  aiTierLimits: AiTierLimitsSchema,
  aiCopilotEnabled: z.boolean(),
  aiSpendLast24h: z.object({
    requests: z.number().int().nonnegative(),
    creditsUsed: z.number().int().nonnegative(),
    estimatedCostUsdMicros: z.number().int().nonnegative(),
  }),
  aiSpendLast30d: z.object({
    requests: z.number().int().nonnegative(),
    creditsUsed: z.number().int().nonnegative(),
    estimatedCostUsdMicros: z.number().int().nonnegative(),
  }),
  byFeature: z.array(AdminAiFeatureUsageSchema),
  recentGrants: z.array(AdminUserSummarySchema),
});
export type AdminBillingSummary = z.infer<typeof AdminBillingSummarySchema>;

export const AdminTargetKindSchema = z.enum([
  'production',
  'staging',
  'dev',
  'local',
]);
export type AdminTargetKind = z.infer<typeof AdminTargetKindSchema>;

export const AdminTargetDescriptorSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,31}$/),
  label: z.string().min(1).max(60),
  kind: AdminTargetKindSchema.default('dev'),
  isCurrent: z.boolean().default(false),
  canBridgeFromPrimary: z.boolean().default(false),
});
export type AdminTargetDescriptor = z.infer<typeof AdminTargetDescriptorSchema>;

export const AdminTargetsResponseSchema = z.object({
  currentEnv: z.string(),
  sessionScope: z.enum(['all', 'scoped']),
  allowedTargets: z.array(z.string()),
  targets: z.array(AdminTargetDescriptorSchema),
});
export type AdminTargetsResponse = z.infer<typeof AdminTargetsResponseSchema>;

export function isPlatformAdminRole(role?: string | null): role is Exclude<PlatformRole, 'user'> {
  return role === 'support' || role === 'admin' || role === 'super_admin';
}
