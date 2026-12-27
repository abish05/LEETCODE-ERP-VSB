import { NextResponse } from "next/server";

import { recordAuditLog } from "@/lib/audit";
import { requireAuth, type AuthenticatedAdmin } from "@/lib/auth-guard";
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_CATALOG,
  scopeCovers,
  type PermissionKey,
  type PermissionScope,
  type RolePermissionEntry,
} from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { ADMIN_ROLES, type AdminRole } from "@/lib/roles";

const CACHE_TTL_MS = 30_000;

interface RoleCacheEntry {
  map: Map<string, RolePermissionEntry>;
  expiresAt: number;
}

const roleCache = new Map<AdminRole, RoleCacheEntry>();
let catalogSyncedAt = 0;

/** Immediately drops cached role permissions so revocations take effect promptly. */
export function invalidatePermissionCache(role?: AdminRole): void {
  if (role) {
    roleCache.delete(role);
  } else {
    roleCache.clear();
  }
}

/**
 * Idempotently seeds missing `permissions` and `role_permissions` rows without
 * ever overwriting customized choices made by a Super Admin.
 */
export async function syncPermissionCatalog(force = false): Promise<void> {
  const now = Date.now();
  if (!force && catalogSyncedAt > 0 && now - catalogSyncedAt < 5 * 60_000) {
    return;
  }

  for (const def of PERMISSION_CATALOG) {
    await prisma.permission.upsert({
      where: { key: def.key },
      create: {
        key: def.key,
        module: def.module,
        action: def.action,
        label: def.label,
        description: def.description,
        defaultScope: def.defaultScope,
        isSensitive: def.isSensitive,
        isSystemLocked: Boolean(def.isSystemLocked),
      },
      update: {
        module: def.module,
        action: def.action,
        label: def.label,
        description: def.description,
        isSensitive: def.isSensitive,
        isSystemLocked: Boolean(def.isSystemLocked),
      },
    });
  }

  const allPerms = await prisma.permission.findMany({
    select: { id: true, key: true },
  });
  const idByKey = new Map(allPerms.map((p) => [p.key, p.id]));

  const existing = await prisma.rolePermission.findMany({
    select: { role: true, permissionId: true },
  });
  const existingSet = new Set(existing.map((r) => `${r.role}:${r.permissionId}`));

  const missingRows: Array<{
    role: AdminRole;
    permissionId: string;
    granted: boolean;
    scope: PermissionScope;
  }> = [];

  for (const role of ADMIN_ROLES) {
    const defaults = DEFAULT_ROLE_PERMISSIONS[role];
    for (const [key, entry] of Object.entries(defaults)) {
      const permissionId = idByKey.get(key);
      if (!permissionId) continue;
      if (existingSet.has(`${role}:${permissionId}`)) continue;
      missingRows.push({
        role,
        permissionId,
        granted: entry.granted,
        scope: entry.scope,
      });
    }
  }

  if (missingRows.length > 0) {
    await prisma.rolePermission.createMany({
      data: missingRows,
      skipDuplicates: true,
    });
    invalidatePermissionCache();
  }

  catalogSyncedAt = Date.now();
}

/**
 * Loads effective role permissions from PostgreSQL (short 30s TTL cache).
 * If a store error occurs, denies by default rather than escalating access.
 */
export async function getEffectivePermissionsForRole(
  role: AdminRole,
): Promise<Map<string, RolePermissionEntry>> {
  const now = Date.now();
  const cached = roleCache.get(role);
  if (cached && cached.expiresAt > now) {
    return cached.map;
  }

  const rows = await prisma.rolePermission.findMany({
    where: { role },
    include: { permission: { select: { key: true } } },
  });

  // Only fall back to defaults when the table has never been populated at all.
  const map = new Map<string, RolePermissionEntry>();
  if (rows.length === 0) {
    const defaults = DEFAULT_ROLE_PERMISSIONS[role];
    for (const [key, entry] of Object.entries(defaults)) {
      map.set(key, entry);
    }
  } else {
    for (const row of rows) {
      map.set(row.permission.key, { granted: row.granted, scope: row.scope });
    }
  }

  roleCache.set(role, { map, expiresAt: now + CACHE_TTL_MS });
  return map;
}

/** Checks a live permission + optional minimum required scope. */
export async function checkAdminPermission(
  admin: Pick<AuthenticatedAdmin, "role">,
  permissionKey: PermissionKey,
  requiredScope?: PermissionScope,
): Promise<{ allowed: boolean; scope: PermissionScope | null }> {
  try {
    const map = await getEffectivePermissionsForRole(admin.role);
    const entry = map.get(permissionKey);
    if (!entry || !entry.granted) {
      return { allowed: false, scope: null };
    }
    if (requiredScope && !scopeCovers(entry.scope, requiredScope)) {
      return { allowed: false, scope: entry.scope };
    }
    return { allowed: true, scope: entry.scope };
  } catch (error) {
    console.error("[permission-guard] Failed to verify permission — denying:", {
      role: admin.role,
      permissionKey,
      error: error instanceof Error ? error.message : String(error),
    });
    return { allowed: false, scope: null };
  }
}

/**
 * Centralized API route guard combining live session verification, active status,
 * department assignment fail-closed check, and granular custom permission check.
 */
export async function requirePermission(
  permissionKey: PermissionKey,
  options?: { minScope?: PermissionScope; resource?: string },
): Promise<
  | { admin: AuthenticatedAdmin; scope: PermissionScope; response: null }
  | { admin: null; scope: null; response: NextResponse }
> {
  const authResult = await requireAuth();
  if (authResult.response) {
    return { admin: null, scope: null, response: authResult.response };
  }

  const check = await checkAdminPermission(
    authResult.admin,
    permissionKey,
    options?.minScope,
  );

  if (!check.allowed || !check.scope) {
    await recordAuditLog({
      action: "ACCESS_DENIED_RBAC",
      actorId: authResult.admin.id,
      actorEmail: authResult.admin.email,
      actorRole: authResult.admin.role,
      metadata: {
        permissionKey,
        requiredScope: options?.minScope ?? null,
        actualScope: check.scope,
        resource: options?.resource ?? null,
      },
    });
    return {
      admin: null,
      scope: null,
      response: NextResponse.json(
        { error: `Forbidden: missing permission "${permissionKey}".` },
        { status: 403 },
      ),
    };
  }

  return { admin: authResult.admin, scope: check.scope, response: null };
}
