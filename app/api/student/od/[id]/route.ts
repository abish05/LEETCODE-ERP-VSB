import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, forbidden, handleError, notFound, ok } from "@/lib/api";
import { resolveStudentODRouting } from "@/lib/assignments";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { requireStudent } from "@/lib/student-auth";
import { canStudentWithdrawOD } from "@/lib/workflows";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  action: z.enum(["SUBMIT", "WITHDRAW"]),
  comment: z.string().trim().max(500).optional(),
});

/** PATCH /api/student/od/[id] — owner can submit/resubmit or withdraw eligible pending requests. */
export async function PATCH(request: NextRequest, { params }: Context) {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const { id } = await params;
    const od = await prisma.oDRequest.findUnique({ where: { id } });
    if (!od) return notFound("OD request not found.");
    if (od.studentId !== student.userId) {
      return forbidden("You can only manage your own OD requests.");
    }

    const parsed = patchSchema.safeParse(await request.json());
    if (!parsed.success) return badRequest("Validation failed");

    if (parsed.data.action === "WITHDRAW") {
      if (!canStudentWithdrawOD(od.status)) {
        return badRequest(`Cannot withdraw an OD request in status ${od.status}.`);
      }

      const updated = await prisma.$transaction(async (tx) => {
        const res = await tx.oDRequest.updateMany({
          where: { id, version: od.version },
          data: { status: "WITHDRAWN", version: { increment: 1 } },
        });
        if (res.count !== 1) return null;
        await tx.oDApproval.create({
          data: {
            odRequestId: id,
            stage: "WITHDRAW",
            decision: "WITHDRAWN",
            actorEmail: student.verifiedEmail ?? student.registerNo,
            comment: parsed.data.comment ?? "Withdrawn by student.",
          },
        });
        return true;
      });

      if (!updated) {
        return badRequest("This OD request was modified concurrently. Please refresh.");
      }

      await recordAuditLog({
        action: "OD_WITHDRAWN",
        targetEmail: student.verifiedEmail,
        metadata: { odRequestId: id, userId: student.userId },
      });

      return ok({ id, status: "WITHDRAWN" });
    }

    // SUBMIT / resubmit from DRAFT or CHANGES_REQUESTED -> always restarts at
    // Stage 2 (PENDING_STAFF) and re-resolves active class, staff, and HOD assignments.
    if (od.status !== "DRAFT" && od.status !== "CHANGES_REQUESTED") {
      return badRequest(`Cannot submit OD request in status ${od.status}.`);
    }

    const routing = await resolveStudentODRouting(student.userId);
    if (!routing.ok) {
      return new Response(
        JSON.stringify({ error: routing.message, code: routing.code }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const res = await tx.oDRequest.updateMany({
        where: { id, version: od.version },
        data: {
          status: "PENDING_STAFF",
          department: routing.department,
          classId: routing.classId,
          assignedStaffId: routing.primaryStaff?.id ?? null,
          assignedHodId: routing.hod?.id ?? null,
          submittedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (res.count !== 1) return null;
      await tx.oDApproval.create({
        data: {
          odRequestId: id,
          stage: "SUBMIT",
          decision: "APPROVED",
          actorEmail: student.verifiedEmail ?? student.registerNo,
          comment: parsed.data.comment ?? "Resubmitted by student (restarts at Stage 2: Class Staff).",
        },
      });
      if (routing.primaryStaff) {
        await tx.notification.create({
          data: {
            type: "SYSTEM",
            category: "OD",
            adminRecipientId: routing.primaryStaff.id,
            title: "OD request resubmitted for Stage 2 review",
            message: `${student.name} (${routing.classLabel}) resubmitted "${od.eventName}".`,
          },
        });
      } else {
        const supers = await tx.admin.findMany({
          where: { role: "SUPER_ADMIN", isActive: true },
          select: { id: true },
        });
        for (const sa of supers) {
          await tx.notification.create({
            data: {
              type: "SYSTEM",
              category: "OD",
              adminRecipientId: sa.id,
              title: "OD request resubmitted for Stage 2 (Super Admin fallback)",
              message: `${student.name} (${routing.classLabel}) resubmitted "${od.eventName}".`,
            },
          });
        }
      }
      return true;
    });

    if (!updated) {
      return new Response(
        JSON.stringify({ error: "Concurrent update conflict. Please refresh." }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      );
    }

    await recordAuditLog({
      action: "OD_SUBMITTED",
      targetEmail: student.verifiedEmail,
      metadata: {
        odRequestId: id,
        userId: student.userId,
        classId: routing.classId,
        assignedStaffId: routing.primaryStaff?.id ?? null,
        assignedHodId: routing.hod?.id ?? null,
      },
    });

    return ok({ id, status: "PENDING_STAFF" });
  } catch (error) {
    return handleError(error);
  }
}
