import { pgTable, uuid, text, timestamp, integer, boolean, jsonb, uniqueIndex, index } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  displayName: text('display_name').notNull(),
  platformRole: text('platform_role').default('user').notNull(), // 'user' | 'support' | 'admin' | 'super_admin'
  status: text('status').default('active').notNull(), // 'active' | 'suspended'
  suspendedReason: text('suspended_reason'),
  planTier: text('plan_tier').default('free').notNull(), // 'free' | 'pro' | 'studio'
  planExpiresAt: timestamp('plan_expires_at'),
  bonusAiCredits: integer('bonus_ai_credits').default(0).notNull(),
  mustChangePassword: boolean('must_change_password').default(false).notNull(),
  acceptedTermsVersion: text('accepted_terms_version'),
  acceptedTermsAt: timestamp('accepted_terms_at'),
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const sessions = pgTable('sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  expiresAt: timestamp('expires_at').notNull(),
});

export const projects = pgTable('projects', {
  id: uuid('id').primaryKey().defaultRandom(),
  ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  description: text('description'),
  feedbackSharingEnabled: boolean('feedback_sharing_enabled').notNull().default(false),
  feedbackShareVersion: integer('feedback_share_version').notNull().default(0),
  feedbackShareEnabledAt: timestamp('feedback_share_enabled_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const documents = pgTable('documents', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }).notNull(),
  title: text('title').notNull(),
  schemaVersion: integer('schema_version').default(2).notNull(),
  contentJson: jsonb('content_json').notNull(),
  yjsState: text('yjs_state'),
  revisionNumber: integer('revision_number').default(1).notNull(),
  canonicalVersion: integer('canonical_version').default(1).notNull(),
  collabMode: text('collab_mode').default('revisions').notNull(), // 'revisions' | 'live'
  collabModeVersion: integer('collab_mode_version').default(1).notNull(),
  isLocked: boolean('is_locked').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const documentRevisions = pgTable('document_revisions', {
  id: uuid('id').primaryKey().defaultRandom(),
  documentId: uuid('document_id').references(() => documents.id, { onDelete: 'cascade' }).notNull(),
  revisionNumber: integer('revision_number').notNull(),
  contentSnapshot: jsonb('content_snapshot').notNull(),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  reason: text('reason'),
}, (table) => ({
  docRevUnique: uniqueIndex('doc_rev_unique_idx').on(table.documentId, table.revisionNumber),
}));

export const projectMembers = pgTable('project_members', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }).notNull(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  role: text('role').default('co-writer').notNull(), // 'owner' | 'co-writer' | 'commenter' | 'reader'
  invitedBy: uuid('invited_by').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
  projectUserUnique: uniqueIndex('project_member_unique_idx').on(table.projectId, table.userId),
}));

export const scriptNotes = pgTable('script_notes', {
  id: uuid('id').primaryKey().defaultRandom(),
  documentId: uuid('document_id').references(() => documents.id, { onDelete: 'cascade' }).notNull(),
  blockId: uuid('block_id').notNull(),
  authorId: uuid('author_id').references(() => users.id),
  authorName: text('author_name').notNull(),
  authorColor: text('author_color').default('#eab308').notNull(),
  category: text('category').default('general').notNull(),
  content: text('content').notNull(),
  isResolved: boolean('is_resolved').default(false).notNull(),
  resolvedAt: timestamp('resolved_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const scriptNoteReplies = pgTable('script_note_replies', {
  id: uuid('id').primaryKey().defaultRandom(),
  noteId: uuid('note_id').references(() => scriptNotes.id, { onDelete: 'cascade' }).notNull(),
  authorId: uuid('author_id').references(() => users.id),
  authorName: text('author_name').notNull(),
  authorColor: text('author_color').default('#3b82f6').notNull(),
  content: text('content').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const passwordResets = pgTable('password_resets', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const adminAuditLogs = pgTable('admin_audit_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  actorEmail: text('actor_email'),
  action: text('action').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id'),
  reason: text('reason'),
  metadataJson: jsonb('metadata_json'),
  ipAddress: text('ip_address'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const systemSettings = pgTable('system_settings', {
  key: text('key').primaryKey(),
  valueJson: jsonb('value_json').notNull(),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const betaAccessRequests = pgTable('beta_access_requests', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  note: text('note').notNull().default(''),
  status: text('status').notNull().default('pending'),
  createdAt: text('created_at').notNull(),
  reviewedAt: text('reviewed_at'),
  reviewedBy: text('reviewed_by'),
});

export const emailDeliveryLogs = pgTable('email_delivery_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  templateType: text('template_type').notNull(),
  recipientEmail: text('recipient_email').notNull(),
  provider: text('provider').notNull(), // 'resend' | 'smtp' | 'none'
  status: text('status').notNull(), // 'sent' | 'failed' | 'skipped'
  providerMessageId: text('provider_message_id'),
  errorMessage: text('error_message'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const aiUsageLogs = pgTable('ai_usage_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  feature: text('feature').notNull(),
  model: text('model').notNull(),
  inputTokens: integer('input_tokens').default(0).notNull(),
  outputTokens: integer('output_tokens').default(0).notNull(),
  creditsUsed: integer('credits_used').default(0).notNull(),
  estimatedCostUsdMicros: integer('estimated_cost_usd_micros').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const scriptWorkingCopies = pgTable('script_working_copies', {
  id: uuid('id').primaryKey().defaultRandom(),
  documentId: uuid('document_id').references(() => documents.id, { onDelete: 'cascade' }).notNull(),
  authorId: uuid('author_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  authorDisplayName: text('author_display_name').notNull(),
  baseContent: jsonb('base_content').notNull(),
  content: jsonb('content').notNull(),
  reviewHistory: jsonb('review_history').default([]).notNull(),
  version: integer('version').default(1).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
  documentAuthorUnique: uniqueIndex('script_working_copy_document_author_idx').on(table.documentId, table.authorId),
}));

export const sceneRevisions = pgTable('scene_revisions', {
  id: uuid('id').primaryKey().defaultRandom(),
  documentId: uuid('document_id').references(() => documents.id, { onDelete: 'cascade' }).notNull(),
  sceneId: uuid('scene_id').notNull(),
  sceneHeading: text('scene_heading').notNull(),
  authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
  authorDisplayName: text('author_display_name'),
  label: text('label').notNull(),
  description: text('description'),
  blocksJson: jsonb('blocks_json').notNull(),
  status: text('status').default('draft').notNull(), // 'draft' | 'submitted' | 'accepted' | 'rejected' | 'superseded'
  baseSceneVersion: integer('base_scene_version').notNull(),
  baseSceneHash: text('base_scene_hash').notNull(),
  idempotencyKey: text('idempotency_key'),
  reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
  reviewComment: text('review_comment'),
  submittedAt: timestamp('submitted_at'),
  reviewedAt: timestamp('reviewed_at'),
  promotedAt: timestamp('promoted_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
  docSceneCreatedIdx: index('scene_rev_doc_scene_created_idx').on(table.documentId, table.sceneId, table.createdAt),
  docStatusCreatedIdx: index('scene_rev_doc_status_created_idx').on(table.documentId, table.status, table.createdAt),
  authorCreatedIdx: index('scene_rev_author_created_idx').on(table.authorId, table.createdAt),
  docIdempotencyUnique: uniqueIndex('scene_rev_doc_idempotency_idx').on(table.documentId, table.idempotencyKey),
}));

export const sceneSnapshots = pgTable('scene_snapshots', {
  id: uuid('id').primaryKey().defaultRandom(),
  documentId: uuid('document_id').references(() => documents.id, { onDelete: 'cascade' }).notNull(),
  sceneId: uuid('scene_id').notNull(),
  sourceType: text('source_type').notNull(), // 'promotion' | 'rollback' | 'manual' | 'migration'
  sourceRevisionId: uuid('source_revision_id'),
  canonicalVersion: integer('canonical_version').notNull(),
  sceneVersion: integer('scene_version').notNull(),
  blocksJson: jsonb('blocks_json').notNull(),
  contentHash: text('content_hash').notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
  docSceneCreatedIdx: index('scene_snap_doc_scene_created_idx').on(table.documentId, table.sceneId, table.createdAt),
}));

export const sceneVersions = pgTable('scene_versions', {
  id: uuid('id').primaryKey().defaultRandom(),
  documentId: uuid('document_id').references(() => documents.id, { onDelete: 'cascade' }).notNull(),
  sceneId: uuid('scene_id').notNull(),
  version: integer('version').default(1).notNull(),
  contentHash: text('content_hash').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
  docSceneUnique: uniqueIndex('scene_ver_doc_scene_unique_idx').on(table.documentId, table.sceneId),
}));

export const scenePromotionOperations = pgTable('scene_promotion_operations', {
  id: uuid('id').primaryKey().defaultRandom(),
  documentId: uuid('document_id').references(() => documents.id, { onDelete: 'cascade' }).notNull(),
  sceneId: uuid('scene_id').notNull(),
  takeId: uuid('take_id'),
  snapshotId: uuid('snapshot_id'),
  operationType: text('operation_type').notNull(), // 'promote' | 'rollback'
  status: text('status').notNull(), // 'committed' | 'failed'
  expectedSceneVersion: integer('expected_scene_version').notNull(),
  resultSceneVersion: integer('result_scene_version'),
  syncStatus: text('sync_status').default('pending').notNull(), // 'pending' | 'synced' | 'needs_recovery'
  idempotencyKey: text('idempotency_key').notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  errorCode: text('error_code'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
  docIdempotencyUnique: uniqueIndex('scene_promo_doc_idempotency_idx').on(table.documentId, table.idempotencyKey),
}));

export const collaborationAuditLogs = pgTable('collaboration_audit_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  documentId: uuid('document_id').references(() => documents.id, { onDelete: 'cascade' }).notNull(),
  sceneId: uuid('scene_id'),
  actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  targetId: uuid('target_id'),
  metadataJson: jsonb('metadata_json'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
  docCreatedIdx: index('collab_audit_doc_created_idx').on(table.documentId, table.createdAt),
}));

export const sceneLeases = pgTable('scene_leases', {
  id: uuid('id').primaryKey().defaultRandom(),
  documentId: uuid('document_id').references(() => documents.id, { onDelete: 'cascade' }).notNull(),
  sceneId: uuid('scene_id').notNull(),
  holderUserId: uuid('holder_user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  holderDisplayName: text('holder_display_name'),
  leaseTokenHash: text('lease_token_hash').notNull(),
  acquiredAt: timestamp('acquired_at').defaultNow().notNull(),
  lastRenewedAt: timestamp('last_renewed_at').defaultNow().notNull(),
  expiresAt: timestamp('expires_at').notNull(),
}, (table) => ({
  docSceneUnique: uniqueIndex('scene_lease_doc_scene_unique_idx').on(table.documentId, table.sceneId),
}));

export const userPersonalAccessTokens = pgTable('user_personal_access_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  tokenPrefix: text('token_prefix').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  scopes: jsonb('scopes').$type<string[]>().notNull(),
  allowedProjectIds: jsonb('allowed_project_ids').$type<string[] | null>(),
  expiresAt: timestamp('expires_at'),
  lastUsedAt: timestamp('last_used_at'),
  revokedAt: timestamp('revoked_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
  userCreatedIdx: index('pat_user_created_idx').on(table.userId, table.createdAt),
}));
