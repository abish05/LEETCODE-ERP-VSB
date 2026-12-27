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
import {
  evaluateDirectoryCandidateConflicts,
  hasEntraBindingMismatch,
} from "@/lib/student-binding-policy";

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

      if (codeRecord.user.role !== "STUDENT") {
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
      if (existingAcc && hasEntraBindingMismatch(existingAcc, pending.tid, pending.oid)) {
        return { ok: false as const, reason: "user_already_linked" };
      }
      if (existingAcc?.status === "SUSPENDED") {
        return { ok: false as const, reason: "account_suspended" };
      }

      // Check staged DirectoryMatchCandidate conflicts & duplicate Entra identities.
      const lookupEmails = Array.from(
        new Set(
          [pending.email, codeRecord.user.email]
            .map((v) => v?.trim().toLowerCase())
            .filter((v): v is string => Boolean(v)),
        ),
      );
      const candidates = await tx.directoryMatchCandidate.findMany({
        where: {
          OR: [
            { entraTenantId: pending.tid, entraOid: pending.oid },
            { suggestedUserId: codeRecord.userId },
            ...lookupEmails.flatMap((em) => [
              { mail: { equals: em, mode: "insensitive" as const } },
              { upn: { equals: em, mode: "insensitive" as const } },
            ]),
          ],
        },
        select: {
          entraTenantId: true,
          entraOid: true,
          upn: true,
          mail: true,
          accountEnabled: true,
          matchStatus: true,
          suggestedUserId: true,
          suggestedAdminId: true,
          resolution: true,
        },
      });

      const conflictCheck = evaluateDirectoryCandidateConflicts({
        mode: "activation_code",
        tid: pending.tid,
        oid: pending.oid,
        targetUserId: codeRecord.userId,
        email: pending.email ?? codeRecord.user.email,
        candidates,
      });
      if (conflictCheck.blocked) {
        return { ok: false as const, reason: conflictCheck.reason };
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

      let boundAccountId: string;
      if (existingAcc) {
        const updated = await tx.studentAccount.updateMany({
          where: {
            id: existingAcc.id,
            entraOid: null,
            status: { in: ["PENDING_ACTIVATION", "PENDING_REVERIFICATION"] },
            OR: [{ entraTenantId: null }, { entraTenantId: pending.tid }],
          },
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
        });
        if (updated.count !== 1) {
          throw new Error("CONCURRENT_BIND_CONFLICT");
        }
        boundAccountId = existingAcc.id;
      } else {
        const created = await tx.studentAccount.create({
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
        boundAccountId = created.id;
      }

      // Optionally revoke any other unused codes for this user.
      await tx.studentActivationCode.updateMany({
        where: { userId: codeRecord.userId, usedAt: null, revokedAt: null },
        data: { revokedAt: now },
      });

      return {
        ok: true as const,
        accountId: boundAccountId,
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
            : outcome.reason === "account_suspended"
              ? "This student account is suspended. Contact your administrator."
              : outcome.reason === "directory_account_disabled"
                ? "This Microsoft 365 account is marked disabled in directory sync."
                : outcome.reason === "directory_candidate_rejected" ||
                    outcome.reason === "directory_oid_linked_to_other_record" ||
                    outcome.reason === "directory_conflict_unresolved" ||
                    outcome.reason === "duplicate_entra_identity"
                  ? "This identity has an unresolved directory conflict and requires administrator review before activation."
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
    if (error instanceof Error && error.message === "CONCURRENT_BIND_CONFLICT") {
      return NextResponse.json(
        { error: "This student record was modified concurrently. Please try again or contact your administrator." },
        { status: 409 },
      );
    }
    return handleError(error);
  }
}
