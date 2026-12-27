import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, notFound, ok, requireAuth } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { resolveODDecisionTransition } from "@/lib/workflows";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const decisionSchema = z.object({
  decision: z.enum(["APPROVED", "CHANGES_REQUESTED", "REJECTED"]),
  comment: z.string().trim().max(1000).optional(),
  expectedVersion: z.number().int().positive().optional(),
});

/**
 * POST /api/faculty/od-approvals/[id]/decision
 * Strict 5-stage sequential transition:
 *   STUDENT -> CLASS STAFF -> DEPT HOD -> PRINCIPAL -> SUPER ADMIN
 * Uses optimistic concurrency control (`version`), immutable `ODApproval` log,
 * next-approver notifications, and audit events.
 */
export async function POST(request: NextRequest, { params }: Context) {
  const { admin, response } = await requireAuth();
  if (response) return response;

  try {
    const { id } = await params;
    const od = await prisma.oDRequest.findUnique({
      where: { id },
      include: { student: { select: { id: true, name: true } } },
    });
    if (!od) return notFound("OD request not found.");

    const parsed = decisionSchema.safeParse(await request.json());
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const check = resolveODDecisionTransition({
      currentStatus: od.status,
      decision: parsed.data.decision,
      actorRole: admin.role,
      actorId: admin.id,
      actorDepartment: admin.department,
      requestDepartment: od.department,
      assignedStaffId: od.assignedStaffId,
      assignedHodId: od.assignedHodId,
      comment: parsed.data.comment,
    });

    if (!check.ok) {
      if (check.status === 403) {
        await recordAuditLog({
          action: "ACCESS_DENIED_RBAC",
          actorId: admin.id,
          actorEmail: admin.email,
          actorRole: admin.role,
          metadata: {
            resource: `POST /api/faculty/od-approvals/${id}/decision`,
            currentStatus: od.status,
            error: check.error,
          },
        });
      }
      return new Response(JSON.stringify({ error: check.error }), {
        status: check.status,
        headers: { "Content-Type": "application/json" },
      });
    }

    const expectedVersion = parsed.data.expectedVersion ?? od.version;

    const committed = await prisma.$transaction(async (tx) => {
      const res = await tx.oDRequest.updateMany({
        where: { id, version: expectedVersion, status: od.status },
        data: { status: check.nextStatus, version: { increment: 1 } },
      });
      if (res.count !== 1) return false;

      await tx.oDApproval.create({
        data: {
          odRequestId: id,
          stage: check.stage,
          decision: parsed.data.decision,
          actorAdminId: admin.id,
          actorEmail: admin.email,
          actorRole: admin.role,
          comment: parsed.data.comment || null,
        },
      });

      await tx.notification.create({
        data: {
          type: "SYSTEM",
          category: "OD",
          userId: od.student.id,
          title: `OD ${check.stage} ${parsed.data.decision.replaceAll("_", " ").toLowerCase()}`,
          message: `Your OD request "${od.eventName}" moved to ${check.nextStatus.replaceAll("_", " ")}.${parsed.data.comment ? ` Note: ${parsed.data.comment}` : ""}`,
        },
      });

      // Notify the next stage approver(s) on approval forward.
      if (check.nextStatus === "PENDING_HOD" && od.assignedHodId) {
        await tx.notification.create({
          data: {
            type: "SYSTEM",
            category: "OD",
            adminRecipientId: od.assignedHodId,
            title: "OD request awaiting Stage 3 (HOD) review",
            message: `${od.student.name}'s OD "${od.eventName}" passed Stage 2.`,
          },
        });
      } else if (check.nextStatus === "PENDING_PRINCIPAL") {
        const principals = await tx.admin.findMany({
          where: { role: "PRINCIPAL", isActive: true },
          select: { id: true },
        });
        for (const p of principals) {
          await tx.notification.create({
            data: {
              type: "SYSTEM",
              category: "OD",
              adminRecipientId: p.id,
              title: "OD request awaiting Stage 4 (Principal) review",
              message: `${od.student.name}'s OD "${od.eventName}" (${od.department}) passed HOD review.`,
            },
          });
        }
      } else if (check.nextStatus === "PENDING_SUPER_ADMIN") {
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
              title: "OD request awaiting Stage 5 (Final) approval",
              message: `${od.student.name}'s OD "${od.eventName}" (${od.department}) passed Principal review.`,
            },
          });
        }
      }

      return true;
    });

    if (!committed) {
      return new Response(
        JSON.stringify({
          error: "This OD request was already updated by another action. Please refresh.",
        }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      );
    }

    await recordAuditLog({
      action: "OD_DECISION_RECORDED",
      actorId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      metadata: {
        odRequestId: id,
        stage: check.stage,
        decision: parsed.data.decision,
        nextStatus: check.nextStatus,
        department: od.department,
        superAdminOverride:
          admin.role === "SUPER_ADMIN" && check.stage !== "SUPER_ADMIN",
      },
    });

    return ok({ id, status: check.nextStatus, stage: check.stage });
  } catch (error) {
    return handleError(error);
  }
}
