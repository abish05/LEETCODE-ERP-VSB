import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, forbidden, handleError, notFound, ok, requireAuth } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { ensureCanAccessRecordDepartment } from "@/lib/department-scope";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const verifySchema = z.object({
  note: z.string().trim().max(500).optional(),
});

type Context = { params: Promise<{ userId: string }> };

/** POST /api/faculty/linkedin/[userId]/verify — marks student-entered LinkedIn profile as faculty-verified. */
export async function POST(request: NextRequest, { params }: Context) {
  const { admin, response } = await requireAuth();
  if (response) return response;

  try {
    const { userId } = await params;
    const profile = await prisma.studentLinkedInProfile.findUnique({
      where: { userId },
      include: { user: { select: { department: true, name: true } } },
    });
    if (!profile) return notFound("Student LinkedIn profile not found.");

    const denied = await ensureCanAccessRecordDepartment(
      admin,
      profile.user.department,
      `POST /api/faculty/linkedin/${userId}/verify`,
    );
    if (denied) return denied;

    if (
      process.env.ENFORCE_FACULTY_ASSIGNMENTS === "true" &&
      admin.role === "STAFF"
    ) {
      const assigned = await prisma.facultyStudentAssignment.findFirst({
        where: { adminId: admin.id, userId, active: true },
        select: { id: true },
      });
      if (!assigned) {
        await recordAuditLog({
          action: "ACCESS_DENIED_RBAC",
          actorId: admin.id,
          actorEmail: admin.email,
          actorRole: admin.role,
          metadata: {
            resource: `POST /api/faculty/linkedin/${userId}/verify`,
            reason: "not_assigned_student",
          },
        });
        return forbidden("You can only verify LinkedIn profiles for your assigned students.");
      }
    }

    const parsed = verifySchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return badRequest("Validation failed");

    await prisma.studentLinkedInProfile.update({
      where: { userId },
      data: {
        verifiedById: admin.id,
        verifiedAt: new Date(),
        verificationNote: parsed.data.note ?? "Verified by faculty.",
      },
    });

    await recordAuditLog({
      action: "LINKEDIN_VERIFIED",
      actorId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      metadata: { userId, department: profile.user.department },
    });

    return ok({ verified: true });
  } catch (error) {
    return handleError(error);
  }
}
