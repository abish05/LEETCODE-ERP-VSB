-- Department, Class, HOD/Staff Assignment Management & Five-Stage OD Workflow.
-- Strictly additive & idempotent. Preserves all existing tables, rows,
-- Entra identities, LeetCode statistics, snapshots, OD history, and audit logs.
-- Do NOT run `prisma migrate reset` or `prisma db push` against production.

-- 1. Extend enums additively
ALTER TYPE "ODStatus" ADD VALUE IF NOT EXISTS 'PENDING_SUPER_ADMIN';

ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'ACADEMIC_YEAR_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'CLASS_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'CLASS_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'CLASS_DEACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'HOD_ASSIGNMENT_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'CLASS_STAFF_ASSIGNMENT_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'CLASS_MEMBERSHIP_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'OD_REASSIGNED';

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ClassAssignmentRole') THEN
    CREATE TYPE "ClassAssignmentRole" AS ENUM ('PRIMARY_OD_REVIEWER', 'CO_FACULTY');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'AssignmentTargetType') THEN
    CREATE TYPE "AssignmentTargetType" AS ENUM ('DEPARTMENT_HOD', 'CLASS_STAFF', 'CLASS_MEMBERSHIP');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'AssignmentEventAction') THEN
    CREATE TYPE "AssignmentEventAction" AS ENUM (
      'ASSIGNED',
      'REPLACED',
      'PROMOTED_PRIMARY',
      'DEMOTED_CO_FACULTY',
      'DEACTIVATED',
      'TRANSFERRED',
      'PROMOTED_YEAR',
      'OD_REASSIGNED'
    );
  END IF;
END $$;

-- 2. Academic years
CREATE TABLE IF NOT EXISTS "academic_years" (
  "id" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "startsOn" TIMESTAMP(3) NOT NULL,
  "endsOn" TIMESTAMP(3) NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "academic_years_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "academic_years_label_key" ON "academic_years"("label");
CREATE INDEX IF NOT EXISTS "academic_years_isActive_idx" ON "academic_years"("isActive");
CREATE UNIQUE INDEX IF NOT EXISTS "academic_years_single_active_idx"
  ON "academic_years"("isActive") WHERE "isActive" = true;

-- 3. Class registry
CREATE TABLE IF NOT EXISTS "classes" (
  "id" TEXT NOT NULL,
  "academicYearId" TEXT NOT NULL,
  "department" TEXT NOT NULL,
  "year" INTEGER NOT NULL,
  "section" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "classes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "classes_academicYearId_fkey"
    FOREIGN KEY ("academicYearId") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "classes_academicYearId_department_year_section_key"
  ON "classes"("academicYearId", "department", "year", "section");
CREATE INDEX IF NOT EXISTS "classes_department_year_section_idx" ON "classes"("department", "year", "section");
CREATE INDEX IF NOT EXISTS "classes_academicYearId_isActive_idx" ON "classes"("academicYearId", "isActive");

-- 4. Student-to-class membership with history
CREATE TABLE IF NOT EXISTS "class_memberships" (
  "id" TEXT NOT NULL,
  "classId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "effectiveTo" TIMESTAMP(3),
  "reason" TEXT NOT NULL DEFAULT 'INITIAL_RECONCILIATION',
  "assignedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "class_memberships_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "class_memberships_classId_fkey"
    FOREIGN KEY ("classId") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "class_memberships_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "class_memberships_assignedById_fkey"
    FOREIGN KEY ("assignedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "class_memberships_userId_isActive_idx" ON "class_memberships"("userId", "isActive");
CREATE INDEX IF NOT EXISTS "class_memberships_classId_isActive_idx" ON "class_memberships"("classId", "isActive");
CREATE UNIQUE INDEX IF NOT EXISTS "class_memberships_single_active_idx"
  ON "class_memberships"("userId") WHERE "isActive" = true;

-- 5. HOD-to-department assignment
CREATE TABLE IF NOT EXISTS "department_hod_assignments" (
  "id" TEXT NOT NULL,
  "department" TEXT NOT NULL,
  "adminId" TEXT NOT NULL,
  "isActing" BOOLEAN NOT NULL DEFAULT false,
  "replacesAssignmentId" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "effectiveTo" TIMESTAMP(3),
  "notes" TEXT,
  "assignedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "department_hod_assignments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "department_hod_assignments_adminId_fkey"
    FOREIGN KEY ("adminId") REFERENCES "admins"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "department_hod_assignments_assignedById_fkey"
    FOREIGN KEY ("assignedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "department_hod_assignments_department_isActive_idx"
  ON "department_hod_assignments"("department", "isActive");
CREATE INDEX IF NOT EXISTS "department_hod_assignments_adminId_isActive_idx"
  ON "department_hod_assignments"("adminId", "isActive");
CREATE UNIQUE INDEX IF NOT EXISTS "department_hod_single_primary_idx"
  ON "department_hod_assignments"("department")
  WHERE "isActive" = true AND "isActing" = false;

-- 6. Staff-to-class assignment
CREATE TABLE IF NOT EXISTS "faculty_class_assignments" (
  "id" TEXT NOT NULL,
  "classId" TEXT NOT NULL,
  "adminId" TEXT NOT NULL,
  "assignmentRole" "ClassAssignmentRole" NOT NULL DEFAULT 'CO_FACULTY',
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "effectiveTo" TIMESTAMP(3),
  "notes" TEXT,
  "assignedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "faculty_class_assignments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "faculty_class_assignments_classId_fkey"
    FOREIGN KEY ("classId") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "faculty_class_assignments_adminId_fkey"
    FOREIGN KEY ("adminId") REFERENCES "admins"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "faculty_class_assignments_assignedById_fkey"
    FOREIGN KEY ("assignedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "faculty_class_assignments_classId_isActive_assignmentRole_idx"
  ON "faculty_class_assignments"("classId", "isActive", "assignmentRole");
CREATE INDEX IF NOT EXISTS "faculty_class_assignments_adminId_isActive_idx"
  ON "faculty_class_assignments"("adminId", "isActive");
CREATE UNIQUE INDEX IF NOT EXISTS "faculty_class_single_primary_idx"
  ON "faculty_class_assignments"("classId")
  WHERE "isActive" = true AND "assignmentRole" = 'PRIMARY_OD_REVIEWER';
CREATE UNIQUE INDEX IF NOT EXISTS "faculty_class_active_pair_idx"
  ON "faculty_class_assignments"("classId", "adminId")
  WHERE "isActive" = true;

-- 7. Immutable assignment change history
CREATE TABLE IF NOT EXISTS "assignment_history" (
  "id" TEXT NOT NULL,
  "targetType" "AssignmentTargetType" NOT NULL,
  "action" "AssignmentEventAction" NOT NULL,
  "department" TEXT,
  "classId" TEXT,
  "userId" TEXT,
  "prevAdminId" TEXT,
  "newAdminId" TEXT,
  "actorAdminId" TEXT,
  "actorEmail" TEXT,
  "actorRole" "AdminRole",
  "reason" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "assignment_history_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "assignment_history_targetType_createdAt_idx" ON "assignment_history"("targetType", "createdAt");
CREATE INDEX IF NOT EXISTS "assignment_history_department_createdAt_idx" ON "assignment_history"("department", "createdAt");
CREATE INDEX IF NOT EXISTS "assignment_history_classId_createdAt_idx" ON "assignment_history"("classId", "createdAt");
CREATE INDEX IF NOT EXISTS "assignment_history_newAdminId_createdAt_idx" ON "assignment_history"("newAdminId", "createdAt");

-- 8. Additive nullable routing columns on od_requests (preserves existing rows)
ALTER TABLE "od_requests"
  ADD COLUMN IF NOT EXISTS "classId" TEXT,
  ADD COLUMN IF NOT EXISTS "assignedHodId" TEXT;

CREATE INDEX IF NOT EXISTS "od_requests_classId_status_idx" ON "od_requests"("classId", "status");
CREATE INDEX IF NOT EXISTS "od_requests_assignedHodId_status_idx" ON "od_requests"("assignedHodId", "status");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'od_requests_classId_fkey') THEN
    ALTER TABLE "od_requests"
      ADD CONSTRAINT "od_requests_classId_fkey"
      FOREIGN KEY ("classId") REFERENCES "classes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'od_requests_assignedHodId_fkey') THEN
    ALTER TABLE "od_requests"
      ADD CONSTRAINT "od_requests_assignedHodId_fkey"
      FOREIGN KEY ("assignedHodId") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
