-- Intelligent Bulk Import audit & field-level merge metadata.
-- Strictly additive & idempotent. Preserves all existing import_logs rows.

ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'BULK_IMPORT_EXECUTED';

ALTER TABLE "import_logs"
  ADD COLUMN IF NOT EXISTS "mode" TEXT NOT NULL DEFAULT 'legacy',
  ADD COLUMN IF NOT EXISTS "enriched" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "skipped" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "uploadedById" TEXT,
  ADD COLUMN IF NOT EXISTS "uploadedByEmail" TEXT,
  ADD COLUMN IF NOT EXISTS "changedFields" JSONB;
