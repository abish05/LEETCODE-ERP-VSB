import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, notFound, ok, requireAuth } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { ensureCanAccessRecordDepartment } from "@/lib/department-scope";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const verifySchema = z.object({
  status: z.enum(["VERIFIED", "REJECTED"]),
  note: z.string().trim().max(500).optional(),
});

/** POST /api/faculty/certificates/[id]/verify — scoped faculty verification of student certificates. */
export async function POST(request: NextRequest, { params }: Context) {
  const { admin, response } = await requireAuth();
  if (response) return response;

  try {
    const { id } = await params;
    const cert = await prisma.studentCertificate.findUnique({
      where: { id },
      include: { user: { select: { id: true, department: true } } },
    });
    if (!cert || cert.deletedAt) return notFound("Certificate not found.");

    const denied = await ensureCanAccessRecordDepartment(
      admin,
      cert.user.department,
      `POST /api/faculty/certificates/${id}/verify`,
    );
    if (denied) return denied;

    const parsed = verifySchema.safeParse(await request.json());
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());
    if (
      parsed.data.status === "REJECTED" &&
      (!parsed.data.note || parsed.data.note.trim().length < 5)
    ) {
      return badRequest("A rejection reason (at least 5 characters) is required.");
    }

    await prisma.studentCertificate.update({
      where: { id },
      data: {
        verificationStatus: parsed.data.status,
        verifiedById: admin.id,
        verifiedAt: new Date(),
        verificationNote: parsed.data.note || null,
      },
    });

    await recordAuditLog({
      action: "CERTIFICATE_VERIFIED",
      actorId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      metadata: {
        certificateId: id,
        studentUserId: cert.user.id,
        status: parsed.data.status,
      },
    });

    return ok({ id, verificationStatus: parsed.data.status });
  } catch (error) {
    return handleError(error);
  }
}
