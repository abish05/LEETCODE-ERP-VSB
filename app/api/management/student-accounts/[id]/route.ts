import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, notFound, ok, requireSuperAdmin } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  action: z.enum(["SUSPEND", "ACTIVATE", "REVOKE_IDENTITY"]),
});

type Context = { params: Promise<{ id: string }> };

/**
 * PATCH /api/management/student-accounts/[id] — SUPER_ADMIN ONLY.
 * Suspends/reactivates a student account or revokes its Microsoft Entra binding.
 * Revocation & suspension immediately delete all active `StudentSession` rows.
 */
export async function PATCH(request: NextRequest, { params }: Context) {
  const { admin: actor, response } = await requireSuperAdmin(
    "PATCH /api/management/student-accounts/[id]",
  );
  if (response) return response;

  try {
    const { id } = await params;
    const parsed = patchSchema.safeParse(await request.json());
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten());
    }

    const account = await prisma.studentAccount.findUnique({ where: { id } });
    if (!account) return notFound("Student account not found.");

    const { action } = parsed.data;

    if (action === "SUSPEND") {
      await prisma.$transaction([
        prisma.studentAccount.update({
          where: { id },
          data: { status: "SUSPENDED" },
        }),
        prisma.studentSession.deleteMany({ where: { studentAccountId: id } }),
      ]);
      await recordAuditLog({
        action: "STUDENT_ACCOUNT_SUSPENDED",
        actorId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        targetEmail: account.verifiedEmail,
        metadata: { studentAccountId: id, userId: account.userId },
      });
      return ok({ id, status: "SUSPENDED" });
    }

    if (action === "ACTIVATE") {
      if (!account.entraOid) {
        return badRequest("Cannot activate an account without a bound Entra identity.");
      }
      await prisma.studentAccount.update({
        where: { id },
        data: { status: "ACTIVE" },
      });
      await recordAuditLog({
        action: "STUDENT_ACCOUNT_ACTIVATED",
        actorId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        targetEmail: account.verifiedEmail,
        metadata: { studentAccountId: id, userId: account.userId },
      });
      return ok({ id, status: "ACTIVE" });
    }

    // REVOKE_IDENTITY — forces re-verification with a FRESH activation code.
    await prisma.$transaction([
      prisma.studentAccount.update({
        where: { id },
        data: {
          entraOid: null,
          entraTenantId: null,
          status: "PENDING_REVERIFICATION",
        },
      }),
      prisma.studentSession.deleteMany({ where: { studentAccountId: id } }),
      prisma.studentActivationCode.updateMany({
        where: { userId: account.userId, usedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await recordAuditLog({
      action: "STUDENT_IDENTITY_REVOKED",
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      targetEmail: account.verifiedEmail,
      metadata: { studentAccountId: id, userId: account.userId },
    });

    return ok({ id, status: "PENDING_REVERIFICATION" });
  } catch (error) {
    return handleError(error);
  }
}
