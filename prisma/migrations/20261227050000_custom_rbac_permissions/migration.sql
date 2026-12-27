-- Additive migration: Custom RBAC Permissions & Strict Data Scope
-- Preserves all existing tables, roles, admins, users, and daily_snapshots.

ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PERMISSION_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PERMISSION_OVERRIDE_CHANGED';

CREATE TYPE "PermissionScope" AS ENUM ('OWN', 'ASSIGNED', 'DEPARTMENT', 'INSTITUTION');

CREATE TABLE "permissions" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "defaultScope" "PermissionScope" NOT NULL DEFAULT 'OWN',
    "isSensitive" BOOLEAN NOT NULL DEFAULT false,
    "isSystemLocked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "role_permissions" (
    "id" TEXT NOT NULL,
    "role" "AdminRole" NOT NULL,
    "permissionId" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL DEFAULT false,
    "scope" "PermissionScope" NOT NULL DEFAULT 'OWN',
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "admin_permission_overrides" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "permissionId" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "scope" "PermissionScope" NOT NULL,
    "reason" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "grantedById" TEXT,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_permission_overrides_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "permission_change_audits" (
    "id" TEXT NOT NULL,
    "actorId" TEXT,
    "actorEmail" TEXT,
    "actorRole" "AdminRole",
    "targetRole" "AdminRole",
    "targetAdminId" TEXT,
    "permissionKey" TEXT NOT NULL,
    "previousGrant" BOOLEAN,
    "newGrant" BOOLEAN,
    "previousScope" "PermissionScope",
    "newScope" "PermissionScope",
    "reason" TEXT,
    "correlationId" TEXT,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permission_change_audits_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "permissions_key_key" ON "permissions"("key");
CREATE INDEX "permissions_module_idx" ON "permissions"("module");

CREATE UNIQUE INDEX "role_permissions_role_permissionId_key" ON "role_permissions"("role", "permissionId");
CREATE INDEX "role_permissions_role_idx" ON "role_permissions"("role");

CREATE INDEX "admin_permission_overrides_adminId_revokedAt_idx" ON "admin_permission_overrides"("adminId", "revokedAt");
CREATE INDEX "admin_permission_overrides_expiresAt_idx" ON "admin_permission_overrides"("expiresAt");

CREATE INDEX "permission_change_audits_permissionKey_createdAt_idx" ON "permission_change_audits"("permissionKey", "createdAt");
CREATE INDEX "permission_change_audits_targetRole_createdAt_idx" ON "permission_change_audits"("targetRole", "createdAt");
CREATE INDEX "permission_change_audits_createdAt_idx" ON "permission_change_audits"("createdAt");

ALTER TABLE "role_permissions"
  ADD CONSTRAINT "role_permissions_permissionId_fkey"
  FOREIGN KEY ("permissionId") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "role_permissions"
  ADD CONSTRAINT "role_permissions_updatedById_fkey"
  FOREIGN KEY ("updatedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "admin_permission_overrides"
  ADD CONSTRAINT "admin_permission_overrides_adminId_fkey"
  FOREIGN KEY ("adminId") REFERENCES "admins"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "admin_permission_overrides"
  ADD CONSTRAINT "admin_permission_overrides_permissionId_fkey"
  FOREIGN KEY ("permissionId") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "admin_permission_overrides"
  ADD CONSTRAINT "admin_permission_overrides_grantedById_fkey"
  FOREIGN KEY ("grantedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "permission_change_audits"
  ADD CONSTRAINT "permission_change_audits_actorId_fkey"
  FOREIGN KEY ("actorId") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "permission_change_audits"
  ADD CONSTRAINT "permission_change_audits_targetAdminId_fkey"
  FOREIGN KEY ("targetAdminId") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;
