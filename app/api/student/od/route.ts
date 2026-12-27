import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, ok } from "@/lib/api";
import { resolveStudentODRouting } from "@/lib/assignments";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { requireStudent } from "@/lib/student-auth";

export const dynamic = "force-dynamic";

/** GET /api/student/od — student's own OD requests + server-resolved routing preview. */
export async function GET() {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const [requests, routing] = await Promise.all([
      prisma.oDRequest.findMany({
        where: { studentId: student.userId },
        orderBy: { createdAt: "desc" },
        include: {
          class: { select: { label: true } },
          assignedStaff: { select: { id: true, name: true, email: true } },
          assignedHod: { select: { id: true, name: true, email: true } },
          approvals: {
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              stage: true,
              decision: true,
              actorEmail: true,
              actorRole: true,
              comment: true,
              createdAt: true,
            },
          },
        },
      }),
      resolveStudentODRouting(student.userId),
    ]);

    return ok({
      routing: routing.ok
        ? {
            ready: true,
            classLabel: routing.classLabel,
            department: routing.department,
            academicYearLabel: routing.academicYearLabel,
            primaryStaffName: routing.primaryStaff?.name ?? null,
            primaryStaffIsSuperAdminFallback: routing.primaryStaffIsSuperAdminFallback,
            hodName: routing.hod?.name ?? null,
            hodIsActing: routing.hod?.isActing ?? false,
            hodIsSuperAdminFallback: routing.hodIsSuperAdminFallback,
            superAdminFallbackAvailable: routing.superAdminFallbackAvailable,
          }
        : {
            ready: false,
            code: routing.code,
            message: routing.message,
            classLabel: routing.classLabel ?? null,
            department: routing.department ?? student.department,
            primaryStaffName: routing.primaryStaff?.name ?? null,
            primaryStaffIsSuperAdminFallback: false,
            hodName: routing.hod?.name ?? null,
            hodIsActing: routing.hod?.isActing ?? false,
            hodIsSuperAdminFallback: false,
            superAdminFallbackAvailable: false,
          },
      requests: requests.map((r) => ({
        ...r,
        classLabel: r.class?.label ?? null,
        startAt: r.startAt.toISOString(),
        endAt: r.endAt.toISOString(),
        submittedAt: r.submittedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
        approvals: r.approvals.map((a) => ({
          ...a,
          createdAt: a.createdAt.toISOString(),
        })),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

const createODSchema = z.object({
  eventName: z.string().trim().min(3).max(160),
  organizer: z.string().trim().min(2).max(160),
  category: z.string().trim().min(2).max(60),
  purpose: z.string().trim().min(10).max(1500),
  startAt: z.string().datetime(),
  endAt: z.string().datetime(),
  venue: z.string().trim().min(2).max(200),
  studentRemarks: z.string().trim().max(500).optional(),
  submitNow: z.boolean().default(true),
});

/** POST /api/student/od — creates and submits into Stage 1 (PENDING_STAFF). */
export async function POST(request: NextRequest) {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const parsed = createODSchema.safeParse(await request.json());
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const startAt = new Date(parsed.data.startAt);
    const endAt = new Date(parsed.data.endAt);
    if (endAt <= startAt) {
      return badRequest("End date/time must be after start date/time.");
    }

    // Server-only routing resolution — never trust client-supplied approver,
    // department, or class IDs. Fail closed if any required stage lacks assignment.
    const routing = await resolveStudentODRouting(student.userId);
    if (parsed.data.submitNow && !routing.ok) {
      return new Response(
        JSON.stringify({ error: routing.message, code: routing.code }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      );
    }

    const initialStatus = parsed.data.submitNow ? "PENDING_STAFF" : "DRAFT";
    const now = new Date();

    const created = await prisma.$transaction(async (tx) => {
      const od = await tx.oDRequest.create({
        data: {
          studentId: student.userId,
          department: routing.ok ? routing.department : student.department,
          classId: routing.ok ? routing.classId : null,
          eventName: parsed.data.eventName,
          organizer: parsed.data.organizer,
          category: parsed.data.category,
          purpose: parsed.data.purpose,
          startAt,
          endAt,
          venue: parsed.data.venue,
          studentRemarks: parsed.data.studentRemarks || null,
          assignedStaffId: routing.ok ? (routing.primaryStaff?.id ?? null) : null,
          assignedHodId: routing.ok ? (routing.hod?.id ?? null) : null,
          status: initialStatus,
          submittedAt: parsed.data.submitNow ? now : null,
        },
      });

      if (parsed.data.submitNow && routing.ok) {
        await tx.oDApproval.create({
          data: {
            odRequestId: od.id,
            stage: "SUBMIT",
            decision: "APPROVED",
            actorEmail: student.verifiedEmail ?? student.registerNo,
            comment:
              "Submitted for 4-stage approval: Student → Class Staff → Department HOD → Principal.",
          },
        });
        if (routing.primaryStaff) {
          await tx.notification.create({
            data: {
              type: "SYSTEM",
              category: "OD",
              adminRecipientId: routing.primaryStaff.id,
              title: "New OD request awaiting Stage 2 (Class Staff) review",
              message: `${student.name} (${routing.classLabel}) submitted "${parsed.data.eventName}".`,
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
                title: "New OD request awaiting Stage 2 review (Super Admin fallback)",
                message: `${student.name} (${routing.classLabel}) submitted "${parsed.data.eventName}". No primary Class Staff assigned.`,
              },
            });
          }
        }
      }

      return od;
    });

    if (parsed.data.submitNow && routing.ok) {
      await recordAuditLog({
        action: "OD_SUBMITTED",
        targetEmail: student.verifiedEmail,
        metadata: {
          odRequestId: created.id,
          userId: student.userId,
          classId: routing.classId,
          department: routing.department,
          assignedStaffId: routing.primaryStaff?.id ?? null,
          assignedHodId: routing.hod?.id ?? null,
          primaryStaffIsSuperAdminFallback: routing.primaryStaffIsSuperAdminFallback,
          hodIsSuperAdminFallback: routing.hodIsSuperAdminFallback,
        },
      });
    }

    return ok({ id: created.id, status: created.status }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
