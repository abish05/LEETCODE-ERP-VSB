import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, ok, requireWriter } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import {
  generateActivationCode,
  hashActivationCode,
} from "@/lib/student-activation";

export const dynamic = "force-dynamic";

/**
 * GET /api/management/student-activations — SUPER_ADMIN & ADMIN.
 * Lists student account linking statuses (never returns hashes or codes).
 */
export async function GET(request: NextRequest) {
  const { response } = await requireWriter("GET /api/management/student-activations");
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") ?? "").trim();

    const accounts = await prisma.studentAccount.findMany({
      where: q
        ? {
            OR: [
              { verifiedEmail: { contains: q, mode: "insensitive" } },
              { user: { name: { contains: q, mode: "insensitive" } } },
              { user: { registerNo: { contains: q, mode: "insensitive" } } },
            ],
          }
        : undefined,
      orderBy: { updatedAt: "desc" },
      take: 100,
      include: {
        user: {
          select: {
            id: true,
            registerNo: true,
            name: true,
            department: true,
            year: true,
            section: true,
          },
        },
      },
    });

    const totalStudents = await prisma.user.count({ where: { role: "STUDENT" } });
    const activeBound = await prisma.studentAccount.count({
      where: { status: "ACTIVE" },
    });

    return ok({
      summary: { totalStudents, activeBound },
      accounts: accounts.map((a) => ({
        id: a.id,
        userId: a.userId,
        registerNo: a.user.registerNo,
        name: a.user.name,
        department: a.user.department,
        year: a.user.year,
        section: a.user.section,
        verifiedEmail: a.verifiedEmail,
        entraTenantId: a.entraTenantId,
        entraOid: a.entraOid,
        status: a.status,
        activationMethod: a.activationMethod,
        activatedAt: a.activatedAt?.toISOString() ?? null,
        lastLoginAt: a.lastLoginAt?.toISOString() ?? null,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

const issueSchema = z.object({
  registerNo: z.string().trim().min(1, "Register number is required.").max(40),
  expiresInDays: z.number().int().min(1).max(90).default(14),
});

/**
 * POST /api/management/student-activations — SUPER_ADMIN & ADMIN.
 * Issues a single-use expiring activation code for a canonical student record.
 * Plaintext code is returned ONCE and NEVER persisted or logged.
 */
export async function POST(request: NextRequest) {
  const { admin: actor, response } = await requireWriter(
    "POST /api/management/student-activations",
  );
  if (response) return response;

  try {
    const parsed = issueSchema.safeParse(await request.json());
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten());
    }

    const registerNo = parsed.data.registerNo.toUpperCase();
    const user = await prisma.user.findUnique({
      where: { registerNo },
      include: { studentAccount: true },
    });

    if (!user || user.role !== "STUDENT") {
      return badRequest(`Student with register number "${registerNo}" was not found.`);
    }

    if (user.studentAccount?.entraOid && user.studentAccount.status === "ACTIVE") {
      return badRequest(
        "This student account is already active and bound to a Microsoft Entra identity.",
      );
    }

    const code = generateActivationCode();
    const codeHash = hashActivationCode(code);
    const expiresAt = new Date(Date.now() + parsed.data.expiresInDays * 86_400_000);

    await prisma.$transaction([
      prisma.studentActivationCode.updateMany({
        where: { userId: user.id, usedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      prisma.studentActivationCode.create({
        data: {
          userId: user.id,
          codeHash,
          issuedById: actor.id,
          expiresAt,
        },
      }),
    ]);

    await recordAuditLog({
      action: "STUDENT_ACTIVATION_CODE_ISSUED",
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      metadata: {
        userId: user.id,
        registerNo: user.registerNo,
        expiresAt: expiresAt.toISOString(),
      },
    });

    return ok(
      {
        userId: user.id,
        registerNo: user.registerNo,
        name: user.name,
        department: user.department,
        activationCode: code, // Shown ONCE — never stored in plaintext.
        expiresAt: expiresAt.toISOString(),
      },
      { status: 201 },
    );
  } catch (error) {
    return handleError(error);
  }
}
