import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, ok, requireSuperAdmin } from "@/lib/api";
import { getRequestMetadata, recordAuditLog } from "@/lib/audit";
import {
  invalidatePermissionCache,
  syncPermissionCatalog,
} from "@/lib/permission-guard";
import {
  arePermissionOverridesEnabled,
  groupCatalogByModule,
  PERMISSION_SCOPES,
  STUDENT_REFERENCE_PERMISSIONS,
  validateRolePermissionChange,
} from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { ADMIN_ROLES, ROLE_META, type AdminRole } from "@/lib/roles";

export const dynamic = "force-dynamic";

export async function GET() {
  const { response } = await requireSuperAdmin("GET /api/permissions");
  if (response) return response;

  try {
    await syncPermissionCatalog();

    const [roleRows, audits, overridesCount] = await Promise.all([
      prisma.rolePermission.findMany({
        include: {
          permission: { select: { key: true } },
          updatedBy: { select: { name: true, email: true } },
        },
      }),
      prisma.permissionChangeAudit.findMany({
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.adminPermissionOverride.count({ where: { revokedAt: null } }),
    ]);

    const matrix: Record<
      AdminRole,
      Record<string, { granted: boolean; scope: string; updatedAt: string; updatedByName: string | null }>
    > = {
      SUPER_ADMIN: {},
      ADMIN: {},
      PRINCIPAL: {},
      HOD: {},
      AHOD: {},
      STAFF: {},
    };

    for (const row of roleRows) {
      matrix[row.role][row.permission.key] = {
        granted: row.granted,
        scope: row.scope,
        updatedAt: row.updatedAt.toISOString(),
        updatedByName: row.updatedBy?.name ?? row.updatedBy?.email ?? null,
      };
    }

    return ok({
      roles: ADMIN_ROLES.map((role) => ({ role, ...ROLE_META[role] })),
      modules: groupCatalogByModule(),
      scopes: PERMISSION_SCOPES,
      matrix,
      studentReference: STUDENT_REFERENCE_PERMISSIONS,
      overridesEnabled: arePermissionOverridesEnabled(),
      activeOverridesCount: overridesCount,
      auditLogs: audits.map((a) => ({
        ...a,
        createdAt: a.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

const patchSchema = z.object({
  role: z.enum(["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD", "STAFF"]),
  permissionKey: z.string().trim().min(3).max(80),
  granted: z.boolean(),
  scope: z.enum(["OWN", "ASSIGNED", "DEPARTMENT", "INSTITUTION"]),
  reason: z.string().trim().max(500).optional(),
});

export async function PATCH(request: NextRequest) {
  const { admin: actor, response } = await requireSuperAdmin("PATCH /api/permissions");
  if (response) return response;

  try {
    const parsed = patchSchema.safeParse(await request.json());
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const check = validateRolePermissionChange({
      actorRole: actor.role,
      targetRole: parsed.data.role,
      permissionKey: parsed.data.permissionKey,
      granted: parsed.data.granted,
      scope: parsed.data.scope,
    });
    if (!check.ok) {
      return new Response(JSON.stringify({ error: check.error }), {
        status: check.status,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (check.def.isSensitive && (!parsed.data.reason || parsed.data.reason.length < 5)) {
      return badRequest(
        "A reason (at least 5 characters) is required when changing sensitive permissions.",
      );
    }

    await syncPermissionCatalog();

    const perm = await prisma.permission.findUnique({
      where: { key: parsed.data.permissionKey },
    });
    if (!perm) return badRequest("Permission key not found in catalog.");

    const reqMeta = await getRequestMetadata();

    const updated = await prisma.$transaction(async (tx) => {
      const previous = await tx.rolePermission.findUnique({
        where: {
          role_permissionId: {
            role: parsed.data.role,
            permissionId: perm.id,
          },
        },
      });

      const saved = await tx.rolePermission.upsert({
        where: {
          role_permissionId: {
            role: parsed.data.role,
            permissionId: perm.id,
          },
        },
        create: {
          role: parsed.data.role,
          permissionId: perm.id,
          granted: parsed.data.granted,
          scope: parsed.data.scope,
          updatedById: actor.id,
        },
        update: {
          granted: parsed.data.granted,
          scope: parsed.data.scope,
          updatedById: actor.id,
        },
      });

      await tx.permissionChangeAudit.create({
        data: {
          actorId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          targetRole: parsed.data.role,
          permissionKey: perm.key,
          previousGrant: previous?.granted ?? null,
          newGrant: saved.granted,
          previousScope: previous?.scope ?? null,
          newScope: saved.scope,
          reason: parsed.data.reason || null,
          ipAddress: reqMeta.ipAddress,
        },
      });

      return { previous, saved };
    });

    invalidatePermissionCache(parsed.data.role);

    await recordAuditLog({
      action: "PERMISSION_UPDATED",
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      metadata: {
        targetRole: parsed.data.role,
        permissionKey: perm.key,
        previousGrant: updated.previous?.granted ?? null,
        newGrant: updated.saved.granted,
        previousScope: updated.previous?.scope ?? null,
        newScope: updated.saved.scope,
        reason: parsed.data.reason || null,
      },
    });

    return ok({
      role: parsed.data.role,
      permissionKey: perm.key,
      granted: updated.saved.granted,
      scope: updated.saved.scope,
    });
  } catch (error) {
    return handleError(error);
  }
}
