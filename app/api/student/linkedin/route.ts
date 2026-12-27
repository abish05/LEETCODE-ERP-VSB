import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { z } from "zod";

import { badRequest, handleError, ok } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { safeUrlOrNull } from "@/lib/student-activation";
import { requireStudent } from "@/lib/student-auth";

export const dynamic = "force-dynamic";

/** GET /api/student/linkedin — student-entered profile + provenance labels. */
export async function GET() {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const profile = await prisma.studentLinkedInProfile.findUnique({
      where: { userId: student.userId },
      include: {
        verifiedBy: { select: { name: true, role: true } },
      },
    });

    return ok({
      profile: profile
        ? {
            id: profile.id,
            profileUrl: profile.profileUrl,
            headline: profile.headline,
            summary: profile.summary,
            skills: profile.skills ?? [],
            education: profile.education ?? [],
            experience: profile.experience ?? [],
            certifications: profile.certifications ?? [],
            achievements: profile.achievements ?? [],
            fieldProvenance: profile.fieldProvenance ?? {},
            consentGivenAt: profile.consentGivenAt?.toISOString() ?? null,
            verifiedAt: profile.verifiedAt?.toISOString() ?? null,
            verifiedBy: profile.verifiedBy,
            verificationNote: profile.verificationNote,
          }
        : null,
    });
  } catch (error) {
    return handleError(error);
  }
}

const linkedInSchema = z.object({
  profileUrl: z.string().trim().max(300).optional().or(z.literal("")),
  headline: z.string().trim().max(220).optional().or(z.literal("")),
  summary: z.string().trim().max(1500).optional().or(z.literal("")),
  skills: z.array(z.string().trim().min(1).max(60)).max(40).optional(),
  certifications: z.array(z.string().trim().min(1).max(160)).max(30).optional(),
  achievements: z.array(z.string().trim().min(1).max(200)).max(30).optional(),
  consent: z.boolean().optional(),
});

/** PUT /api/student/linkedin — saves student-submitted data (NO scraping). */
export async function PUT(request: NextRequest) {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const parsed = linkedInSchema.safeParse(await request.json());
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten());
    }

    let profileUrl: string | null = null;
    if (parsed.data.profileUrl) {
      const safe = safeUrlOrNull(parsed.data.profileUrl);
      if (!safe || !/^https?:\/\/(www\.)?linkedin\.com\/in\/[A-Za-z0-9%-]+(\/?)$/i.test(safe)) {
        return badRequest(
          "Please enter a valid LinkedIn URL (https://www.linkedin.com/in/<handle>).",
        );
      }
      profileUrl = safe;
    }

    const fieldProvenance: Record<string, string> = {};
    if (profileUrl) fieldProvenance.profileUrl = "STUDENT_SUBMITTED";
    if (parsed.data.headline) fieldProvenance.headline = "STUDENT_SUBMITTED";
    if (parsed.data.summary) fieldProvenance.summary = "STUDENT_SUBMITTED";
    if (parsed.data.skills?.length) fieldProvenance.skills = "STUDENT_SUBMITTED";
    if (parsed.data.certifications?.length) {
      fieldProvenance.certifications = "STUDENT_SUBMITTED";
    }
    if (parsed.data.achievements?.length) {
      fieldProvenance.achievements = "STUDENT_SUBMITTED";
    }

    const saved = await prisma.$transaction(async (tx) => {
      const row = await tx.studentLinkedInProfile.upsert({
        where: { userId: student.userId },
        create: {
          userId: student.userId,
          profileUrl,
          headline: parsed.data.headline || null,
          summary: parsed.data.summary || null,
          skills: (parsed.data.skills ?? []) as unknown as Prisma.InputJsonValue,
          certifications: (parsed.data.certifications ?? []) as unknown as Prisma.InputJsonValue,
          achievements: (parsed.data.achievements ?? []) as unknown as Prisma.InputJsonValue,
          fieldProvenance: fieldProvenance as unknown as Prisma.InputJsonValue,
          consentGivenAt: parsed.data.consent ? new Date() : null,
        },
        update: {
          profileUrl,
          headline: parsed.data.headline || null,
          summary: parsed.data.summary || null,
          skills: (parsed.data.skills ?? []) as unknown as Prisma.InputJsonValue,
          certifications: (parsed.data.certifications ?? []) as unknown as Prisma.InputJsonValue,
          achievements: (parsed.data.achievements ?? []) as unknown as Prisma.InputJsonValue,
          fieldProvenance: fieldProvenance as unknown as Prisma.InputJsonValue,
          // Reset faculty verification whenever student edits submitted profile.
          verifiedAt: null,
          verifiedById: null,
          ...(parsed.data.consent ? { consentGivenAt: new Date() } : {}),
        },
      });

      await tx.user.update({
        where: { id: student.userId },
        data: { linkedinUrl: profileUrl },
      });

      return row;
    });

    await recordAuditLog({
      action: "LINKEDIN_UPDATED",
      targetEmail: student.verifiedEmail,
      metadata: { userId: student.userId, hasUrl: Boolean(profileUrl) },
    });

    return ok({ id: saved.id, saved: true });
  } catch (error) {
    return handleError(error);
  }
}
