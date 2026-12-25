-- Additive, non-destructive migration for Microsoft Entra ID + RBAC.
-- Preserves all existing `admins` rows and relationships.
-- Existing admins default to VIEWER_ADMIN (least privilege) until explicitly
-- promoted via `scripts/bootstrap-super-admin.ts` or `/settings/administrators`.

-- 1. Create enums (idempotent-safe via DO blocks)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'AdminRole') THEN
    CREATE TYPE "AdminRole" AS ENUM ('SUPER_ADMIN', 'ADMIN', 'VIEWER_ADMIN');
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'AuditAction') THEN
    CREATE TYPE "AuditAction" AS ENUM (
      'LOGIN_SUCCESS',
      'LOGIN_DENIED_UNKNOWN',
      'LOGIN_DENIED_INACTIVE',
      'LOGIN_DENIED_WRONG_TENANT',
      'LOGIN_DENIED_INVALID_CLAIMS',
      'LOGOUT',
      'IDENTITY_BOUND',
      'ADMIN_CREATED',
      'ADMIN_UPDATED',
      'ADMIN_ROLE_CHANGED',
      'ADMIN_ACTIVATED',
      'ADMIN_DEACTIVATED',
      'ADMIN_DELETED',
      'ACCESS_DENIED_RBAC',
      'SETTINGS_UPDATED'
    );
  END IF;
END
$$;

-- 2. Extend existing `admins` table safely
ALTER TABLE "admins"
  ALTER COLUMN "passwordHash" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "entraOid" TEXT,
  ADD COLUMN IF NOT EXISTS "entraTenantId" TEXT,
  ADD COLUMN IF NOT EXISTS "role" "AdminRole" NOT NULL DEFAULT 'VIEWER_ADMIN',
  ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "lastLoginAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lastActive" TIMESTAMP(3);

CREATE UNIQUE INDEX IF NOT EXISTS "admins_entraTenantId_entraOid_key"
  ON "admins"("entraTenantId", "entraOid");
CREATE INDEX IF NOT EXISTS "admins_role_idx" ON "admins"("role");
CREATE INDEX IF NOT EXISTS "admins_isActive_idx" ON "admins"("isActive");

-- 3. Create server-side session store (stores SHA-256 hash of session token)
CREATE TABLE IF NOT EXISTS "admin_sessions" (
  "id" TEXT NOT NULL,
  "sessionTokenHash" TEXT NOT NULL,
  "adminId" TEXT NOT NULL,
  "expires" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ipAddress" TEXT,
  "userAgent" TEXT,

  CONSTRAINT "admin_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "admin_sessions_adminId_fkey"
    FOREIGN KEY ("adminId") REFERENCES "admins"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "admin_sessions_sessionTokenHash_key"
  ON "admin_sessions"("sessionTokenHash");
CREATE INDEX IF NOT EXISTS "admin_sessions_adminId_idx" ON "admin_sessions"("adminId");
CREATE INDEX IF NOT EXISTS "admin_sessions_expires_idx" ON "admin_sessions"("expires");

-- 4. Create security & RBAC audit log table
CREATE TABLE IF NOT EXISTS "audit_logs" (
  "id" TEXT NOT NULL,
  "action" "AuditAction" NOT NULL,
  "actorId" TEXT,
  "actorEmail" TEXT,
  "actorRole" "AdminRole",
  "targetAdminId" TEXT,
  "targetEmail" TEXT,
  "metadata" JSONB,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "audit_logs_actorId_fkey"
    FOREIGN KEY ("actorId") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "audit_logs_targetAdminId_fkey"
    FOREIGN KEY ("targetAdminId") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "audit_logs_createdAt_idx" ON "audit_logs"("createdAt");
CREATE INDEX IF NOT EXISTS "audit_logs_action_idx" ON "audit_logs"("action");
CREATE INDEX IF NOT EXISTS "audit_logs_actorId_idx" ON "audit_logs"("actorId");
CREATE INDEX IF NOT EXISTS "audit_logs_targetAdminId_idx" ON "audit_logs"("targetAdminId");
