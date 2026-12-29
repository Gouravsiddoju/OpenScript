-- Feedback sharing (Issue #231)
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "feedback_sharing_enabled" boolean NOT NULL DEFAULT false;
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "feedback_share_version" integer NOT NULL DEFAULT 0;
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "feedback_share_enabled_at" timestamp;