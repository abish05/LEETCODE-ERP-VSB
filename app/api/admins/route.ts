import type { NextRequest } from "next/server";
import { z } from "zod";

import {
  badRequest,
  forbidden,
  handleError,
  notFound,
  ok,
  requireSuperAdmin,
} from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { isValidGuid, normalizeGuid } from "@/lib/entra-config";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const ADMIN_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  isActive: true,
  entraOid: true,
  entraTenantId: true,
  createdAt: true,
  updatedAt: true,
  lastLoginAt: true,
  lastActive: true,
} as const;

const guidSchema = z
  .string()
  .trim()
  .refine((v) => isValidGuid(v), "Must be a valid GUID (e.g. xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx)")
  .transform((v) => normalizeGuid(v));

const roleSchema = z.enum(["SUPER_ADMIN", "ADMIN", "VIEWER_ADMIN"]);

/** GET /api/admins — SUPER_ADMIN only. Supports search (`q`), `role`, `status`. */
export async function GET(request: NextRequest) {
  const { response } = await requireSuperAdmin("GET /api/admins");
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") ?? "").trim();
    const roleParam = searchParams.get("role");
    const statusParam = searchParams.get("status");

    const admins = await prisma.admin.findMany({
      where: {
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { email: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
        ...(roleParam && ["SUPER_ADMIN", "ADMIN", "VIEWER_ADMIN"].includes(roleParam)
          ? { role: roleParam as "SUPER_ADMIN" | "ADMIN" | "VIEWER_ADMIN" }
          : {}),
        ...(statusParam === "active"
          ? { isActive: true }
          : statusParam === "inactive"
            ? { isActive: false }
            : {}),
      },
      select: ADMIN_SELECT,
      orderBy: [{ role: "asc" }, { createdAt: "asc" }],
    });

    return ok({ admins });
  } catch (error) {
    return handleError(error);
  }
}

const createSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  email: z.string().trim().toLowerCase().email("Invalid email address"),
  role: roleSchema.default("VIEWER_ADMIN"),
  isActive: z.boolean().default(true),
  entraTenantId: guidSchema.optional().or(z.literal("")),
  entraOid: guidSchema.optional().or(z.literal("")),
});

/** POST /api/admins — SUPER_ADMIN only. Pre-authorizes an Entra ID administrator. */
export async function POST(request: NextRequest) {
  const { admin: actor, response } = await requireSuperAdmin("POST /api/admins");
  if (response) return response;

  try {
    const parsed = createSchema.safeParse(await request.json());
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten());
    }

    const { name, email, role, isActive } = parsed.data;
    const entraTenantId = parsed.data.entraTenantId || null;
    const entraOid = parsed.data.entraOid || null;

    if (entraOid && !entraTenantId) {
      return badRequest(
        "Entra Tenant ID is required when specifying an Entra Object ID (OID).",
      );
    }

    const created = await prisma.admin.create({
      data: {
        name,
        email,
        role,
        isActive,
        entraTenantId,
        entraOid,
      },
      select: ADMIN_SELECT,
    });

    await recordAuditLog({
      action: "ADMIN_CREATED",
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      targetAdminId: created.id,
      targetEmail: created.email,
      metadata: {
        role: created.role,
        isActive: created.isActive,
        hasEntraOid: Boolean(created.entraOid),
        entraTenantId: created.entraTenantId,
      },
    });

    return ok(created, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

const updateSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1, "Name is required").max(120).optional(),
  role: roleSchema.optional(),
  isActive: z.boolean().optional(),
  entraTenantId: guidSchema.nullable().optional().or(z.literal("")),
  entraOid: guidSchema.nullable().optional().or(z.literal("")),
});

/**
 * PATCH /api/admins — SUPER_ADMIN only.
 * Enforces anti-self-escalation, anti-lockout (last active SUPER_ADMIN),
 * immediate session revocation on deactivation, and full audit logging.
 */
export async function PATCH(request: NextRequest) {
  const { admin: actor, response } = await requireSuperAdmin("PATCH /api/admins");
  if (response) return response;

  try {
    const parsed = updateSchema.safeParse(await request.json());
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten());
    }

    const { id, name, role, isActive } = parsed.data;
    const target = await prisma.admin.findUnique({ where: { id } });
    if (!target) {
      return notFound("Administrator not found.");
    }

    const isSelf = target.id === actor.id;

    // Prevent self-demotion / self-role-change and self-deactivation.
    if (isSelf && role !== undefined && role !== target.role) {
      return forbidden("You cannot change your own role.");
    }
    if (isSelf && isActive === false) {
      return forbidden("You cannot deactivate your own account.");
    }

    // Ensure at least one active SUPER_ADMIN remains.
    const wouldRemoveSuperAdmin =
      target.role === "SUPER_ADMIN" &&
      target.isActive &&
      ((role !== undefined && role !== "SUPER_ADMIN") || isActive === false);

    if (wouldRemoveSuperAdmin) {
      const otherActiveSuperAdmins = await prisma.admin.count({
        where: {
          role: "SUPER_ADMIN",
          isActive: true,
          id: { not: target.id },
        },
      });
      if (otherActiveSuperAdmins < 1) {
        return badRequest(
          "Cannot demote or deactivate the last active Super Administrator.",
        );
      }
    }

    const data: {
      name?: string;
      role?: "SUPER_ADMIN" | "ADMIN" | "VIEWER_ADMIN";
      isActive?: boolean;
      entraTenantId?: string | null;
      entraOid?: string | null;
    } = {};

    if (name !== undefined) data.name = name;
    if (role !== undefined) data.role = role;
    if (isActive !== undefined) data.isActive = isActive;

    if (parsed.data.entraTenantId !== undefined) {
      data.entraTenantId = parsed.data.entraTenantId || null;
    }
    if (parsed.data.entraOid !== undefined) {
      data.entraOid = parsed.data.entraOid || null;
    }

    const finalTenantId =
      data.entraTenantId !== undefined ? data.entraTenantId : target.entraTenantId;
    const finalOid = data.entraOid !== undefined ? data.entraOid : target.entraOid;
    if (finalOid && !finalTenantId) {
      return badRequest(
        "Entra Tenant ID is required when specifying an Entra Object ID (OID).",
      );
    }

    if (Object.keys(data).length === 0) {
      return badRequest("No fields to update.");
    }

    const updated = await prisma.admin.update({
      where: { id },
      data,
      select: ADMIN_SELECT,
    });

    // Immediately revoke all active server-side sessions when deactivated or identity unbound/changed.
    const identityChanged =
      (data.entraOid !== undefined && data.entraOid !== target.entraOid) ||
      (data.entraTenantId !== undefined &&
        data.entraTenantId !== target.entraTenantId);

    if (isActive === false || identityChanged) {
      await prisma.adminSession.deleteMany({ where: { adminId: id } });
    }

    // Record granular audit logs for security-sensitive mutations.
    if (role !== undefined && role !== target.role) {
      await recordAuditLog({
        action: "ADMIN_ROLE_CHANGED",
        actorId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        targetAdminId: updated.id,
        targetEmail: updated.email,
        metadata: { previousRole: target.role, newRole: role },
      });
    }

    if (isActive !== undefined && isActive !== target.isActive) {
      await recordAuditLog({
        action: isActive ? "ADMIN_ACTIVATED" : "ADMIN_DEACTIVATED",
        actorId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        targetAdminId: updated.id,
        targetEmail: updated.email,
        metadata: { sessionsRevoked: !isActive },
      });
    }

    if (
      (role === undefined || role === target.role) &&
      (isActive === undefined || isActive === target.isActive)
    ) {
      await recordAuditLog({
        action: "ADMIN_UPDATED",
        actorId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        targetAdminId: updated.id,
        targetEmail: updated.email,
        metadata: {
          changedFields: Object.keys(data),
          identityChanged,
        },
      });
    }

    return ok(updated);
  } catch (error) {
    return handleError(error);
  }
}

const deleteSchema = z.object({
  id: z.string().min(1),
});

/** DELETE /api/admins — SUPER_ADMIN only. Cannot delete self or last SUPER_ADMIN. */
export async function DELETE(request: NextRequest) {
  const { admin: actor, response } = await requireSuperAdmin("DELETE /api/admins");
  if (response) return response;

  try {
    const parsed = deleteSchema.safeParse(await request.json());
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten());
    }

    const target = await prisma.admin.findUnique({
      where: { id: parsed.data.id },
      select: { id: true, email: true, role: true, isActive: true },
    });

    if (!target) {
      return notFound("Administrator not found.");
    }

    if (target.id === actor.id) {
      return forbidden("You cannot delete your own account.");
    }

    if (target.role === "SUPER_ADMIN" && target.isActive) {
      const otherActiveSuperAdmins = await prisma.admin.count({
        where: {
          role: "SUPER_ADMIN",
          isActive: true,
          id: { not: target.id },
        },
      });
      if (otherActiveSuperAdmins < 1) {
        return badRequest("Cannot delete the last active Super Administrator.");
      }
    }

    await prisma.admin.delete({ where: { id: parsed.data.id } });

    await recordAuditLog({
      action: "ADMIN_DELETED",
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      targetEmail: target.email,
      metadata: { deletedRole: target.role, deletedId: target.id },
    });

    return ok({ deleted: true });
  } catch (error) {
    return handleError(error);
  }
}
