-- Mandatory Initial Password Setup for Pre-Seeded Internal Admin Accounts
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "must_change_password" boolean NOT NULL DEFAULT false;
