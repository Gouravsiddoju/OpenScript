-- Phase B & C: Operations, Email Delivery Logs, System Feature Flags, Plan Grants & AI Usage
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "plan_tier" text NOT NULL DEFAULT 'free',
  ADD COLUMN IF NOT EXISTS "plan_expires_at" timestamp,
  ADD COLUMN IF NOT EXISTS "bonus_ai_credits" integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "system_settings" (
  "key" text PRIMARY KEY NOT NULL,
  "value_json" jsonb NOT NULL,
  "updated_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "email_delivery_logs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "template_type" text NOT NULL,
  "recipient_email" text NOT NULL,
  "provider" text NOT NULL,
  "status" text NOT NULL,
  "provider_message_id" text,
  "error_message" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "ai_usage_logs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "project_id" uuid REFERENCES "projects"("id") ON DELETE SET NULL,
  "feature" text NOT NULL,
  "model" text NOT NULL,
  "input_tokens" integer NOT NULL DEFAULT 0,
  "output_tokens" integer NOT NULL DEFAULT 0,
  "credits_used" integer NOT NULL DEFAULT 0,
  "estimated_cost_usd_micros" integer NOT NULL DEFAULT 0,
  "created_at" timestamp NOT NULL DEFAULT now()
);
