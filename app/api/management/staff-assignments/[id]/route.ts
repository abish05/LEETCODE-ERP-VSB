import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, notFound, ok, requireWriter } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  action: z.enum(["PROMOTE_PRIMARY", "DEMOTE_CO_FACULTY", "DEACTIVATE"]),
  reason: z.string().trim().min(5).max(300),
});

/** PATCH /api/management/staff-assignments/[id] — promote, demote, or deactivate safely. */
export async function PATCH(request: NextRequest, { params }: Context) {
  const { admin: actor, response } = await requireWriter(
    "PATCH /api/management/staff-assignments/[id]",
  );
  if (response) return response;

  try {
    const { id } = await params;
    const existing = await prisma.facultyClassAssignment.findUnique({
      where: { id },
      include: {
        class: { select: { id: true, label: true, department: true } },
        admin: { select: { id: true, email: true } },
      },
    });
    if (!existing) return notFound("Staff assignment not found.");
    if (!existing.isActive) return badRequest("This assignment is already inactive.");

    const parsed = patchSchema.safeParse(await request.json());
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const openStaffOds = await prisma.oDRequest.count({
      where: {
        classId: existing.classId,
        assignedStaffId: existing.adminId,
        status: "PENDING_STAFF",
      },
    });

    await prisma.$transaction(async (tx) => {
      if (parsed.data.action === "PROMOTE_PRIMARY") {
        await tx.facultyClassAssignment.updateMany({
          where: {
            classId: existing.classId,
            isActive: true,
            assignmentRole: "PRIMARY_OD_REVIEWER",
            id: { not: existing.id },
          },
          data: { assignmentRole: "CO_FACULTY" },
        });
        await tx.facultyClassAssignment.update({
          where: { id },
          data: { assignmentRole: "PRIMARY_OD_REVIEWER" },
        });
      } else if (parsed.data.action === "DEMOTE_CO_FACULTY") {
        await tx.facultyClassAssignment.update({
          where: { id },
          data: { assignmentRole: "CO_FACULTY" },
        });
      } else {
        await tx.facultyClassAssignment.update({
          where: { id },
          data: { isActive: false, effectiveTo: new Date() },
        });
      }

      await tx.assignmentHistory.create({
        data: {
          targetType: "CLASS_STAFF",
          action:
            parsed.data.action === "PROMOTE_PRIMARY"
              ? "PROMOTED_PRIMARY"
              : parsed.data.action === "DEMOTE_CO_FACULTY"
                ? "DEMOTED_CO_FACULTY"
                : "DEACTIVATED",
          department: existing.class.department,
          classId: existing.classId,
          prevAdminId: existing.adminId,
          newAdminId: parsed.data.action === "DEACTIVATE" ? null : existing.adminId,
          actorAdminId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          reason: parsed.data.reason,
          metadata: { classLabel: existing.class.label, openStaffOdsCount: openStaffOds },
        },
      });
    });

    await recordAuditLog({
      action: "CLASS_STAFF_ASSIGNMENT_CHANGED",
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      targetAdminId: existing.adminId,
      targetEmail: existing.admin.email,
      metadata: {
        action: parsed.data.action,
        classId: existing.classId,
        openStaffOdsCount: openStaffOds,
      },
    });

    return ok({ id, action: parsed.data.action, openStaffOdsCount: openStaffOds });
  } catch (error) {
    return handleError(error);
  }
}
