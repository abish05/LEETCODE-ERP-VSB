-- Migration: Advanced 5-role RBAC, department scoping, durable audit archive,
-- and department correction audit support.
--
-- Safety notes:
-- - Preserves all existing `admins`, Entra ID bindings (`entraOid`, `entraTenantId`),
--   `admin_sessions`, `audit_logs`, `users`, `daily_snapshots`, and related records.
-- - Explicitly maps any legacy `VIEWER_ADMIN` account to `STAFF` (least-privilege
--   scoped role) — never elevates privileges automatically.
-- - Additive column `admins.department` (nullable; required at application layer
--   for HOD and STAFF roles).
-- - Adds durable `audit_archives` table so cleared audit logs are permanently backed up.
-- - Do NOT run `prisma migrate reset` or `prisma db push` against production.

-- 1. Add new values to `AuditAction` enum (idempotent).
--    Note: `ALTER TYPE ... ADD VALUE IF NOT EXISTS` runs outside explicit enum swaps cleanly.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'AUDIT_ARCHIVED_AND_CLEARED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DEPARTMENT_CORRECTION_EXECUTED';

-- 2. Replace `AdminRole` enum safely, explicitly mapping VIEWER_ADMIN -> STAFF.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'AdminRole' AND e.enumlabel = 'VIEWER_ADMIN'
  ) THEN
    CREATE TYPE "AdminRole_new" AS ENUM (
      'SUPER_ADMIN',
      'ADMIN',
      'PRINCIPAL',
      'HOD',
      'STAFF'
    );

    ALTER TABLE "admins" ALTER COLUMN "role" DROP DEFAULT;

    ALTER TABLE "admins"
      ALTER COLUMN "role" TYPE "AdminRole_new"
      USING (
        CASE
          WHEN "role"::text = 'VIEWER_ADMIN' THEN 'STAFF'::"AdminRole_new"
          ELSE "role"::text::"AdminRole_new"
        END
      );

    ALTER TABLE "audit_logs"
      ALTER COLUMN "actorRole" TYPE "AdminRole_new"
      USING (
        CASE
          WHEN "actorRole" IS NULL THEN NULL
          WHEN "actorRole"::text = 'VIEWER_ADMIN' THEN 'STAFF'::"AdminRole_new"
          ELSE "actorRole"::text::"AdminRole_new"
        END
      );

    ALTER TABLE "admins" ALTER COLUMN "role" SET DEFAULT 'STAFF'::"AdminRole_new";

    DROP TYPE "AdminRole";
    ALTER TYPE "AdminRole_new" RENAME TO "AdminRole";
  END IF;
END
$$;

-- 3. Add nullable department assignment column & index to `admins`
ALTER TABLE "admins"
  ADD COLUMN IF NOT EXISTS "department" TEXT;

CREATE INDEX IF NOT EXISTS "admins_department_idx" ON "admins"("department");

-- 4. Create durable `audit_archives` table
CREATE TABLE IF NOT EXISTS "audit_archives" (
  "id" TEXT NOT NULL,
  "archivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "clearedById" TEXT,
  "clearedByEmail" TEXT NOT NULL,
  "clearedByRole" "AdminRole" NOT NULL,
  "reason" TEXT NOT NULL,
  "recordCount" INTEGER NOT NULL,
  "filterSummary" JSONB,
  "archivedRecords" JSONB NOT NULL,
  "ipAddress" TEXT,
  "userAgent" TEXT,

  CONSTRAINT "audit_archives_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "audit_archives_clearedById_fkey"
    FOREIGN KEY ("clearedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "audit_archives_archivedAt_idx" ON "audit_archives"("archivedAt");
CREATE INDEX IF NOT EXISTS "audit_archives_clearedById_idx" ON "audit_archives"("clearedById");
