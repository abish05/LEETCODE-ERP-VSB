-- Phase 1 additive migration: Student Portal identity, sessions, activation codes,
-- handoff tickets, faculty-student assignments, and optional editable profile fields.
--
-- Strictly additive & idempotent. Preserves all existing tables, rows,
-- Entra ID bindings, LeetCode statistics, snapshots, and audit logs.
-- Do NOT run `prisma migrate reset` or `prisma db push` against production.

-- 1. Extend AuditAction enum
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'STUDENT_LOGIN_SUCCESS';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'STUDENT_IDENTITY_BOUND';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'STUDENT_ACTIVATION_FAILED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'STUDENT_ACCOUNT_SUSPENDED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'STUDENT_ACCOUNT_ACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'STUDENT_IDENTITY_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'STUDENT_ACTIVATION_CODE_ISSUED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'STUDENT_LOGOUT';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'STUDENT_PROFILE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'FACULTY_ASSIGNMENT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'FACULTY_ASSIGNMENT_REMOVED';

-- 2. Create Student Portal enums
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'StudentAccountStatus') THEN
    CREATE TYPE "StudentAccountStatus" AS ENUM (
      'PENDING_ACTIVATION',
      'ACTIVE',
      'SUSPENDED',
      'PENDING_REVERIFICATION'
    );
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'StudentActivationMethod') THEN
    CREATE TYPE "StudentActivationMethod" AS ENUM (
      'VERIFIED_EMAIL',
      'ACTIVATION_CODE',
      'ADMIN_MANUAL'
    );
  END IF;
END
$$;

-- 3. Optional nullable student-editable profile columns on `users`
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "bio" TEXT,
  ADD COLUMN IF NOT EXISTS "githubUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "linkedinUrl" TEXT;

-- 4. StudentAccount (1:1 canonical User.id -> Entra identity)
CREATE TABLE IF NOT EXISTS "student_accounts" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "entraTenantId" TEXT,
  "entraOid" TEXT,
  "verifiedEmail" TEXT,
  "status" "StudentAccountStatus" NOT NULL DEFAULT 'PENDING_ACTIVATION',
  "activationMethod" "StudentActivationMethod",
  "activatedAt" TIMESTAMP(3),
  "lastLoginAt" TIMESTAMP(3),
  "lastActive" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "student_accounts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "student_accounts_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "student_accounts_userId_key" ON "student_accounts"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "student_accounts_entraTenantId_entraOid_key" ON "student_accounts"("entraTenantId", "entraOid");
CREATE INDEX IF NOT EXISTS "student_accounts_status_idx" ON "student_accounts"("status");
CREATE INDEX IF NOT EXISTS "student_accounts_verifiedEmail_idx" ON "student_accounts"("verifiedEmail");

-- 5. StudentSession (host-only cookie, SHA-256 hash stored)
CREATE TABLE IF NOT EXISTS "student_sessions" (
  "id" TEXT NOT NULL,
  "sessionTokenHash" TEXT NOT NULL,
  "studentAccountId" TEXT NOT NULL,
  "expires" TIMESTAMP(3) NOT NULL,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "student_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "student_sessions_studentAccountId_fkey"
    FOREIGN KEY ("studentAccountId") REFERENCES "student_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "student_sessions_sessionTokenHash_key" ON "student_sessions"("sessionTokenHash");
CREATE INDEX IF NOT EXISTS "student_sessions_studentAccountId_idx" ON "student_sessions"("studentAccountId");
CREATE INDEX IF NOT EXISTS "student_sessions_expires_idx" ON "student_sessions"("expires");

-- 6. StudentAuthHandoff (60s single-use OIDC handoff tickets)
CREATE TABLE IF NOT EXISTS "student_auth_handoffs" (
  "id" TEXT NOT NULL,
  "ticketHash" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "studentAccountId" TEXT,
  "pendingPayload" JSONB,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "student_auth_handoffs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "student_auth_handoffs_studentAccountId_fkey"
    FOREIGN KEY ("studentAccountId") REFERENCES "student_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "student_auth_handoffs_ticketHash_key" ON "student_auth_handoffs"("ticketHash");
CREATE INDEX IF NOT EXISTS "student_auth_handoffs_expiresAt_idx" ON "student_auth_handoffs"("expiresAt");

-- 7. StudentActivationCode (SHA-256 hashed, single-use, expiring)
CREATE TABLE IF NOT EXISTS "student_activation_codes" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "issuedById" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "usedByOid" TEXT,
  "revokedAt" TIMESTAMP(3),
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "student_activation_codes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "student_activation_codes_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "student_activation_codes_issuedById_fkey"
    FOREIGN KEY ("issuedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "student_activation_codes_codeHash_key" ON "student_activation_codes"("codeHash");
CREATE INDEX IF NOT EXISTS "student_activation_codes_userId_expiresAt_idx" ON "student_activation_codes"("userId", "expiresAt");

-- 8. FacultyStudentAssignment (assigned-student access foundation)
CREATE TABLE IF NOT EXISTS "faculty_student_assignments" (
  "id" TEXT NOT NULL,
  "adminId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "assignedById" TEXT,
  "department" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endedAt" TIMESTAMP(3),

  CONSTRAINT "faculty_student_assignments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "faculty_student_assignments_adminId_fkey"
    FOREIGN KEY ("adminId") REFERENCES "admins"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "faculty_student_assignments_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "faculty_student_assignments_assignedById_fkey"
    FOREIGN KEY ("assignedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "faculty_student_assignments_adminId_userId_key" ON "faculty_student_assignments"("adminId", "userId");
CREATE INDEX IF NOT EXISTS "faculty_student_assignments_adminId_active_idx" ON "faculty_student_assignments"("adminId", "active");
CREATE INDEX IF NOT EXISTS "faculty_student_assignments_userId_active_idx" ON "faculty_student_assignments"("userId", "active");
CREATE INDEX IF NOT EXISTS "faculty_student_assignments_department_idx" ON "faculty_student_assignments"("department");
