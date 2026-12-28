import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, ok, requireSuperAdmin } from "@/lib/api";
import { getRequestMetadata, recordAuditLog } from "@/lib/audit";
import { invalidateAdminPermissionCache, syncPermissionCatalog } from "@/lib/permission-guard";
import {
  arePermissionOverridesEnabled,
  OS_OFFICE_ATTENDANCE_BUNDLE,
  type PermissionKey,
} from "@/lib/permissions";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * Named capability bundles that Super Admin may grant to an individual account.
 *
 * This is an allowlist, not a general override engine, and that is the point:
 * an unrestricted endpoint would let anyone holding it grant themselves
 * `permissions.manage` or `roles.manage` and escalate to full control. Only
 * keys appearing in a bundle below can ever be overridden.
 */
const BUNDLES: Record<string, readonly PermissionKey[]> = {
  OS_OFFICE_ATTENDANCE: OS_OFFICE_ATTENDANCE_BUNDLE,
};

const GRANTABLE_KEYS = new Set<string>(Object.values(BUNDLES).flat());

const postSchema = z.object({
  adminId: z.string().min(1),
  bundle: z.enum(["OS_OFFICE_ATTENDANCE"]).optional(),
  permissionKeys: z.array(z.string()).max(50).optional(),
  scope: z.enum(["OWN", "ASSIGNED", "DEPARTMENT", "INSTITUTION"]),
  reason: z.string().trim().min(5).max(500),
  expiresAt: z.string().datetime().optional(),
});

export async function GET() {
  const { response } = await requireSuperAdmin("GET /api/permissions/overrides");
  if (response) return response;

  try {
    const rows = await prisma.adminPermissionOverride.findMany({
      where: { revokedAt: null },
      orderBy: { createdAt: "desc" },
      include: {
        admin: { select: { id: true, name: true, email: true, role: true } },
        permission: { select: { key: true, label: true } },
      },
    });

    return ok({
      enabled: arePermissionOverridesEnabled(),
      bundles: Object.keys(BUNDLES),
      rows: rows.map((row) => ({
        id: row.id,
        admin: row.admin,
        permissionKey: row.permission.key,
        permissionLabel: row.permission.label,
        granted: row.granted,
        scope: row.scope,
        reason: row.reason,
        expiresAt: row.expiresAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: NextRequest) {
  const { admin: actor, response } = await requireSuperAdmin(
    "POST /api/permissions/overrides",
  );
  if (response) return response;

  try {
    const parsed = postSchema.safeParse(await request.json());
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten());
    }
    const { adminId, bundle, permissionKeys, scope, reason, expiresAt } = parsed.data;

    if (!arePermissionOverridesEnabled()) {
      return badRequest(
        "Per-account permission overrides are disabled. Set ENABLE_PERMISSION_OVERRIDES=true to use them.",
      );
    }

    const keys = bundle ? [...BUNDLES[bundle]] : (permissionKeys ?? []);
    if (keys.length === 0) {
      return badRequest("Provide either a bundle or at least one permission key.");
    }

    const rejected = keys.filter((key) => !GRANTABLE_KEYS.has(key));
    if (rejected.length > 0) {
      return badRequest(
        `These permissions cannot be granted as per-account overrides: ${rejected.join(", ")}. Change the role matrix instead.`,
        { rejected },
      );
    }

    const target = await prisma.admin.findUnique({
      where: { id: adminId },
      select: { id: true, email: true, role: true, isActive: true },
    });
    if (!target) return badRequest("Target administrator not found.");
    if (!target.isActive) return badRequest("Target administrator is inactive.");

    await syncPermissionCatalog();

    const perms = await prisma.permission.findMany({
      where: { key: { in: keys } },
      select: { id: true, key: true },
    });
    if (perms.length !== keys.length) {
      return badRequest("One or more permission keys are missing from the catalog.");
    }

    const meta = await getRequestMetadata();
    const expiry = expiresAt ? new Date(expiresAt) : null;

    // Batched rather than looped. A bundle carries several permissions, and a
    // per-permission loop meant three sequential round trips each — 21 for the
    // OS Office bundle — which exceeds Prisma's 5s interactive-transaction
    // timeout over a pooled connection and fails with "Transaction not found".
    // Three statements do the same work regardless of bundle size.
    const permissionIds = perms.map((perm) => perm.id);
    const revokedAt = new Date();

    await prisma.$transaction([
      // Supersede any live grant for these keys so history stays append-only.
      prisma.adminPermissionOverride.updateMany({
        where: { adminId, permissionId: { in: permissionIds }, revokedAt: null },
        data: { revokedAt },
      }),
      prisma.adminPermissionOverride.createMany({
        data: perms.map((perm) => ({
          adminId,
          permissionId: perm.id,
          granted: true,
          scope,
          reason,
          expiresAt: expiry,
          grantedById: actor.id,
        })),
      }),
      prisma.permissionChangeAudit.createMany({
        data: perms.map((perm) => ({
          actorId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          targetAdminId: adminId,
          permissionKey: perm.key,
          newGrant: true,
          newScope: scope,
          reason,
          ipAddress: meta.ipAddress,
        })),
      }),
    ]);

    invalidateAdminPermissionCache(adminId);

    await recordAuditLog({
      action: "PERMISSION_OVERRIDE_CHANGED",
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      metadata: {
        targetAdminId: adminId,
        targetAdminEmail: target.email,
        bundle: bundle ?? null,
        permissionKeys: keys,
        scope,
        expiresAt: expiry?.toISOString() ?? null,
        granted: true,
      },
    });

    return ok({ granted: keys.length, adminId, scope });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(request: NextRequest) {
  const { admin: actor, response } = await requireSuperAdmin(
    "DELETE /api/permissions/overrides",
  );
  if (response) return response;

  try {
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return badRequest("An override id is required.");

    const existing = await prisma.adminPermissionOverride.findUnique({
      where: { id },
      include: { permission: { select: { key: true } } },
    });
    if (!existing || existing.revokedAt) {
      return badRequest("Override not found or already revoked.");
    }

    const meta = await getRequestMetadata();

    await prisma.$transaction([
      prisma.adminPermissionOverride.update({
        where: { id },
        data: { revokedAt: new Date() },
      }),
      prisma.permissionChangeAudit.create({
        data: {
          actorId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          targetAdminId: existing.adminId,
          permissionKey: existing.permission.key,
          previousGrant: existing.granted,
          newGrant: false,
          previousScope: existing.scope,
          reason: "Override revoked",
          ipAddress: meta.ipAddress,
        },
      }),
    ]);

    invalidateAdminPermissionCache(existing.adminId);

    await recordAuditLog({
      action: "PERMISSION_OVERRIDE_CHANGED",
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      metadata: {
        targetAdminId: existing.adminId,
        permissionKey: existing.permission.key,
        granted: false,
      },
    });

    return ok({ revoked: true, id });
  } catch (error) {
    return handleError(error);
  }
}
