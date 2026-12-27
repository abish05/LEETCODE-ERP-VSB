import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { z } from "zod";

import { badRequest, forbidden, handleError, notFound, ok, requireAuth } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { ensureCanAccessRecordDepartment } from "@/lib/department-scope";
import { prisma } from "@/lib/prisma";
import { validateProjectDecision } from "@/lib/workflows";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const decisionSchema = z.object({
  decision: z.enum(["UNDER_REVIEW", "CHANGES_REQUESTED", "FACULTY_APPROVED", "REJECTED"]),
  comment: z.string().trim().max(1500).optional(),
});

/** POST /api/faculty/project-reviews/[id]/decision — faculty review with revision log. */
export async function POST(request: NextRequest, { params }: Context) {
  const { admin, response } = await requireAuth();
  if (response) return response;

  try {
    const { id } = await params;
    const project = await prisma.studentProject.findUnique({
      where: { id },
      include: { owner: { select: { id: true, department: true } } },
    });
    if (!project) return notFound("Project not found.");

    const denied = await ensureCanAccessRecordDepartment(
      admin,
      project.owner.department,
      `POST /api/faculty/project-reviews/${id}/decision`,
    );
    if (denied) return denied;

    if (
      process.env.ENFORCE_FACULTY_ASSIGNMENTS === "true" &&
      admin.role === "STAFF" &&
      project.mentorId !== admin.id
    ) {
      await recordAuditLog({
        action: "ACCESS_DENIED_RBAC",
        actorId: admin.id,
        actorEmail: admin.email,
        actorRole: admin.role,
        metadata: {
          resource: `POST /api/faculty/project-reviews/${id}/decision`,
          reason: "not_assigned_mentor",
        },
      });
      return forbidden("You can only review projects assigned to you.");
    }

    const parsed = decisionSchema.safeParse(await request.json());
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const check = validateProjectDecision(
      project.status,
      parsed.data.decision,
      parsed.data.comment,
    );
    if (!check.ok) return badRequest(check.error);

    const nextVersion = project.version + 1;
    await prisma.$transaction(async (tx) => {
      await tx.studentProject.update({
        where: { id },
        data: {
          status: parsed.data.decision,
          reviewComment: parsed.data.comment || null,
          mentorId: project.mentorId ?? admin.id,
          version: nextVersion,
        },
      });

      await tx.projectRevision.create({
        data: {
          projectId: id,
          version: nextVersion,
          event: `FACULTY_${parsed.data.decision}`,
          comment: parsed.data.comment || null,
          actorAdminId: admin.id,
          snapshot: {
            status: parsed.data.decision,
            reviewComment: parsed.data.comment || null,
          } as Prisma.InputJsonValue,
        },
      });

      if (parsed.data.decision === "FACULTY_APPROVED") {
        await tx.projectVerification.upsert({
          where: {
            projectId_dimension: { projectId: id, dimension: "FACULTY_APPROVED" },
          },
          create: {
            projectId: id,
            dimension: "FACULTY_APPROVED",
            source: "FACULTY_VERIFIED",
            verified: true,
            verifiedById: admin.id,
            note: parsed.data.comment || "Approved by faculty.",
          },
          update: {
            source: "FACULTY_VERIFIED",
            verified: true,
            verifiedById: admin.id,
            note: parsed.data.comment || "Approved by faculty.",
            verifiedAt: new Date(),
          },
        });
      }

      await tx.notification.create({
        data: {
          type: "SYSTEM",
          category: "PROJECT",
          userId: project.owner.id,
          title: `Project ${parsed.data.decision.replaceAll("_", " ").toLowerCase()}`,
          message: `"${project.title}" updated by ${admin.name}.${parsed.data.comment ? ` Note: ${parsed.data.comment}` : ""}`,
        },
      });
    });

    await recordAuditLog({
      action: "PROJECT_REVIEWED",
      actorId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      metadata: {
        projectId: id,
        decision: parsed.data.decision,
        department: project.owner.department,
      },
    });

    return ok({ id, status: parsed.data.decision, version: nextVersion });
  } catch (error) {
    return handleError(error);
  }
}
