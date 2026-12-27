import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, notFound, ok, requireSuperAdmin } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  action: z.enum(["DEACTIVATE"]),
  reason: z.string().trim().min(5).max(300),
});

/** PATCH /api/management/departments/hods/[id] — SUPER_ADMIN deactivates an HOD assignment. */
export async function PATCH(request: NextRequest, { params }: Context) {
  const { admin: actor, response } = await requireSuperAdmin(
    "PATCH /api/management/departments/hods/[id]",
  );
  if (response) return response;

  try {
    const { id } = await params;
    const existing = await prisma.departmentHODAssignment.findUnique({
      where: { id },
      include: { admin: { select: { email: true } } },
    });
    if (!existing) return notFound("HOD assignment not found.");
    if (!existing.isActive) return badRequest("This HOD assignment is already inactive.");

    const parsed = patchSchema.safeParse(await request.json());
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const openHodOds = await prisma.oDRequest.count({
      where: { assignedHodId: existing.adminId, status: "PENDING_HOD" },
    });

    await prisma.$transaction([
      prisma.departmentHODAssignment.update({
        where: { id },
        data: { isActive: false, effectiveTo: new Date() },
      }),
      prisma.assignmentHistory.create({
        data: {
          targetType: "DEPARTMENT_HOD",
          action: "DEACTIVATED",
          department: existing.department,
          prevAdminId: existing.adminId,
          actorAdminId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          reason: parsed.data.reason,
          metadata: { openHodOdsCount: openHodOds },
        },
      }),
    ]);

    await recordAuditLog({
      action: "HOD_ASSIGNMENT_CHANGED",
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      targetAdminId: existing.adminId,
      targetEmail: existing.admin.email,
      metadata: {
        action: "DEACTIVATED",
        department: existing.department,
        openHodOdsCount: openHodOds,
      },
    });

    return ok({ id, isActive: false, openHodOdsCount: openHodOds });
  } catch (error) {
    return handleError(error);
  }
}
