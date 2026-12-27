import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { hashActivationCode } from "@/lib/student-activation";
import {
  createStudentSession,
  getPendingStudent,
  setStudentSessionCookie,
} from "@/lib/student-auth";

export const dynamic = "force-dynamic";

const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60_000;

const activateSchema = z.object({
  code: z.string().trim().min(8, "Activation code is required.").max(40),
});

/**
 * POST /api/student/activate
 * Links a verified Microsoft Entra ID identity (from HMAC-signed pending cookie)
 * to a canonical `User` record strictly via an institution-issued single-use
 * activation code. NEVER allows register-number-only claiming.
 */
export async function POST(request: NextRequest) {
  try {
    const pending = await getPendingStudent();
    if (!pending) {
      return NextResponse.json(
        {
          error:
            "Your verification session expired. Please sign in with Microsoft again.",
        },
        { status: 401 },
      );
    }

    const rateKey = `student-act:${pending.tid}:${pending.oid}`;
    const recentFailures = await prisma.loginAttempt.count({
      where: { key: rateKey, createdAt: { gte: new Date(Date.now() - WINDOW_MS) } },
    });
    if (recentFailures >= MAX_ATTEMPTS) {
      return NextResponse.json(
        {
          error: "Too many invalid activation attempts. Please wait 15 minutes and try again.",
        },
        { status: 429 },
      );
    }

    const parsed = activateSchema.safeParse(await request.json());
    if (!parsed.success) {
      return badRequest("Please enter a valid activation code.");
    }

    const codeHash = hashActivationCode(parsed.data.code);

    const outcome = await prisma.$transaction(async (tx) => {
      const codeRecord = await tx.studentActivationCode.findUnique({
        where: { codeHash },
        include: {
          user: { include: { studentAccount: true } },
        },
      });

      if (
        !codeRecord ||
        codeRecord.usedAt !== null ||
        codeRecord.revokedAt !== null ||
        codeRecord.expiresAt <= new Date()
      ) {
        if (codeRecord) {
          await tx.studentActivationCode.update({
            where: { id: codeRecord.id },
            data: { attemptCount: { increment: 1 } },
          });
        }
        return { ok: false as const, reason: "invalid_or_expired_code" };
      }

      // Ensure this Entra (tid, oid) isn't already linked to another student.
      const oidInUse = await tx.studentAccount.findUnique({
        where: {
          entraTenantId_entraOid: {
            entraTenantId: pending.tid,
            entraOid: pending.oid,
          },
        },
      });
      if (oidInUse && oidInUse.userId !== codeRecord.userId) {
        return { ok: false as const, reason: "entra_already_linked" };
      }

      const existingAcc = codeRecord.user.studentAccount;
      if (existingAcc?.entraOid && existingAcc.entraOid !== pending.oid) {
        return { ok: false as const, reason: "user_already_linked" };
      }

      const now = new Date();

      // Atomic conditional consume prevents concurrent double-use race.
      const consumed = await tx.studentActivationCode.updateMany({
        where: { id: codeRecord.id, usedAt: null, revokedAt: null },
        data: { usedAt: now, usedByOid: pending.oid },
      });
      if (consumed.count !== 1) {
        return { ok: false as const, reason: "invalid_or_expired_code" };
      }

      const account = existingAcc
        ? await tx.studentAccount.update({
            where: { id: existingAcc.id },
            data: {
              entraTenantId: pending.tid,
              entraOid: pending.oid,
              verifiedEmail: pending.email ?? existingAcc.verifiedEmail,
              status: "ACTIVE",
              activationMethod: "ACTIVATION_CODE",
              activatedAt: existingAcc.activatedAt ?? now,
              lastLoginAt: now,
              lastActive: now,
            },
          })
        : await tx.studentAccount.create({
            data: {
              userId: codeRecord.userId,
              entraTenantId: pending.tid,
              entraOid: pending.oid,
              verifiedEmail: pending.email,
              status: "ACTIVE",
              activationMethod: "ACTIVATION_CODE",
              activatedAt: now,
              lastLoginAt: now,
              lastActive: now,
            },
          });

      // Optionally revoke any other unused codes for this user.
      await tx.studentActivationCode.updateMany({
        where: { userId: codeRecord.userId, usedAt: null, revokedAt: null },
        data: { revokedAt: now },
      });

      return {
        ok: true as const,
        accountId: account.id,
        userId: codeRecord.userId,
        registerNo: codeRecord.user.registerNo,
      };
    });

    if (!outcome.ok) {
      await prisma.loginAttempt.create({ data: { key: rateKey } });
      await recordAuditLog({
        action: "STUDENT_ACTIVATION_FAILED",
        targetEmail: pending.email,
        metadata: { reason: outcome.reason, tid: pending.tid, oid: pending.oid },
      });

      const msg =
        outcome.reason === "entra_already_linked"
          ? "This Microsoft account is already linked to another student record."
          : outcome.reason === "user_already_linked"
            ? "This student record is already linked to another Microsoft account."
            : "Invalid, expired, or already-used activation code.";
      return NextResponse.json({ error: msg }, { status: 403 });
    }

    await prisma.loginAttempt.deleteMany({ where: { key: rateKey } });

    await recordAuditLog({
      action: "STUDENT_IDENTITY_BOUND",
      targetEmail: pending.email,
      metadata: {
        userId: outcome.userId,
        studentAccountId: outcome.accountId,
        registerNo: outcome.registerNo,
        method: "ACTIVATION_CODE",
        tid: pending.tid,
        oid: pending.oid,
      },
    });

    const { token, expires } = await createStudentSession(outcome.accountId);
    const response = NextResponse.json({
      activated: true,
      redirectTo: "/student/dashboard",
    });
    setStudentSessionCookie(response, token, expires);
    return response;
  } catch (error) {
    return handleError(error);
  }
}
