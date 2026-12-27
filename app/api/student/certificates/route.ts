import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, ok } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { safeUrlOrNull } from "@/lib/student-activation";
import { requireStudent } from "@/lib/student-auth";

export const dynamic = "force-dynamic";

/** GET /api/student/certificates — student's own certificates & achievements. */
export async function GET() {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const [certificates, achievements] = await Promise.all([
      prisma.studentCertificate.findMany({
        where: { userId: student.userId, deletedAt: null },
        orderBy: { issuedOn: "desc" },
      }),
      prisma.studentAchievement.findMany({
        where: { userId: student.userId },
        orderBy: { achievedOn: "desc" },
      }),
    ]);

    return ok({
      certificates: certificates.map((c) => ({
        ...c,
        issuedOn: c.issuedOn.toISOString(),
        verifiedAt: c.verifiedAt?.toISOString() ?? null,
        createdAt: c.createdAt.toISOString(),
      })),
      achievements: achievements.map((a) => ({
        ...a,
        achievedOn: a.achievedOn.toISOString(),
        verifiedAt: a.verifiedAt?.toISOString() ?? null,
        createdAt: a.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

const certSchema = z.object({
  kind: z.literal("CERTIFICATE"),
  title: z.string().trim().min(3).max(160),
  issuer: z.string().trim().min(2).max(120),
  category: z.enum(["COURSE", "INTERNSHIP", "HACKATHON", "COMPETITION", "OTHER"]),
  issuedOn: z.string().min(8),
  credentialUrl: z.string().trim().max(400).optional().or(z.literal("")),
});

const achievementSchema = z.object({
  kind: z.literal("ACHIEVEMENT"),
  title: z.string().trim().min(3).max(160),
  eventName: z.string().trim().min(2).max(160),
  position: z.string().trim().max(80).optional(),
  achievedOn: z.string().min(8),
  description: z.string().trim().max(1000).optional(),
  proofUrl: z.string().trim().max(400).optional().or(z.literal("")),
});

export async function POST(request: NextRequest) {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const body = await request.json();

    if (body?.kind === "ACHIEVEMENT") {
      const parsed = achievementSchema.safeParse(body);
      if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());
      const proofUrl = parsed.data.proofUrl ? safeUrlOrNull(parsed.data.proofUrl) : null;
      if (parsed.data.proofUrl && !proofUrl) return badRequest("Invalid proof URL.");

      const saved = await prisma.studentAchievement.create({
        data: {
          userId: student.userId,
          title: parsed.data.title,
          eventName: parsed.data.eventName,
          position: parsed.data.position || null,
          achievedOn: new Date(parsed.data.achievedOn),
          description: parsed.data.description || null,
          proofUrl,
          verificationStatus: "PENDING",
        },
      });
      return ok({ id: saved.id }, { status: 201 });
    }

    const parsed = certSchema.safeParse({ ...body, kind: "CERTIFICATE" });
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());
    const credentialUrl = parsed.data.credentialUrl
      ? safeUrlOrNull(parsed.data.credentialUrl)
      : null;
    if (parsed.data.credentialUrl && !credentialUrl) {
      return badRequest("Invalid credential URL.");
    }

    const saved = await prisma.studentCertificate.create({
      data: {
        userId: student.userId,
        title: parsed.data.title,
        issuer: parsed.data.issuer,
        category: parsed.data.category,
        issuedOn: new Date(parsed.data.issuedOn),
        credentialUrl,
        verificationStatus: "PENDING",
      },
    });
    return ok({ id: saved.id }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
