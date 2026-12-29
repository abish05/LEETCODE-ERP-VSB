import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, notFound, ok, requireWriter } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const reassignSchema = z.object({
  stage: z.enum(["STAFF", "HOD"]),
  newAdminId: z.string().min(1),
  reason: z.string().trim().min(5).max(400),
});

/**
 * POST /api/management/od/[id]/reassign — SUPER_ADMIN & ADMIN.
 * Audited reassignment of an active pending OD request when an approver leaves
 * or is replaced. Never rewrites historical ODApproval rows.
 */
export async function POST(request: NextRequest, { params }: Context) {
  const { admin: actor, response } = await requireWriter(
    "POST /api/management/od/[id]/reassign",
  );
  if (response) return response;

  try {
    const { id } = await params;
    const od = await prisma.oDRequest.findUnique({ where: { id } });
    if (!od) return notFound("OD request not found.");

    const parsed = reassignSchema.safeParse(await request.json());
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const expectedStatus =
      parsed.data.stage === "STAFF" ? "PENDING_STAFF" : "PENDING_HOD";
    if (od.status !== expectedStatus) {
      return badRequest(
        `OD request is in status "${od.status}" — cannot reassign ${parsed.data.stage} stage.`,
      );
    }

    const target = await prisma.admin.findUnique({
      where: { id: parsed.data.newAdminId },
    });
    if (!target || !target.isActive) {
      return notFound("Replacement approver not found or inactive.");
    }
    if (parsed.data.stage === "STAFF" && target.role !== "STAFF") {
      return badRequest("Replacement for Stage 2 must have role STAFF.");
    }
    if (parsed.data.stage === "HOD") {
      if (target.role !== "HOD" && target.role !== "AHOD") {
        return badRequest("Replacement for Stage 3 must be a HOD or Assistant HOD.");
      }
      if (target.department?.toUpperCase() !== od.department.toUpperCase()) {
        return badRequest("Replacement HOD must belong to the student's department.");
      }
    }

    const prevAdminId =
      parsed.data.stage === "STAFF" ? od.assignedStaffId : od.assignedHodId;

    await prisma.$transaction([
      prisma.oDRequest.update({
        where: { id },
        data: {
          ...(parsed.data.stage === "STAFF"
            ? { assignedStaffId: target.id }
            : { assignedHodId: target.id }),
          version: { increment: 1 },
        },
      }),
      prisma.assignmentHistory.create({
        data: {
          targetType: parsed.data.stage === "STAFF" ? "CLASS_STAFF" : "DEPARTMENT_HOD",
          action: "OD_REASSIGNED",
          department: od.department,
          classId: od.classId,
          prevAdminId,
          newAdminId: target.id,
          actorAdminId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          reason: parsed.data.reason,
          metadata: { odRequestId: id, stage: parsed.data.stage },
        },
      }),
      prisma.notification.create({
        data: {
          type: "SYSTEM",
          category: "OD",
          adminRecipientId: target.id,
          title: `OD request reassigned (${parsed.data.stage})`,
          message: `OD "${od.eventName}" (${od.department}) was reassigned to you. Reason: ${parsed.data.reason}`,
        },
      }),
    ]);

    await recordAuditLog({
      action: "OD_REASSIGNED",
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      targetAdminId: target.id,
      targetEmail: target.email,
      metadata: {
        odRequestId: id,
        stage: parsed.data.stage,
        prevAdminId,
        newAdminId: target.id,
        reason: parsed.data.reason,
      },
    });

    return ok({ id, stage: parsed.data.stage, newAdminId: target.id });
  } catch (error) {
    return handleError(error);
  }
}
