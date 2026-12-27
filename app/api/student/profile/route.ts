import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, ok } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { safeUrlOrNull } from "@/lib/student-activation";
import { requireStudent } from "@/lib/student-auth";

export const dynamic = "force-dynamic";

const profilePatchSchema = z.object({
  bio: z.string().trim().max(500).nullable().optional(),
  githubUrl: z.string().trim().max(300).nullable().optional(),
  linkedinUrl: z.string().trim().max(300).nullable().optional(),
});

/**
 * PATCH /api/student/profile — student may edit ONLY approved fields.
 * registerNo, name, department, year, section, role, and leetcodeUsername
 * remain locked and controlled by institutional administrators.
 */
export async function PATCH(request: NextRequest) {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const parsed = profilePatchSchema.safeParse(await request.json());
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten());
    }

    const data: {
      bio?: string | null;
      githubUrl?: string | null;
      linkedinUrl?: string | null;
    } = {};

    if (parsed.data.bio !== undefined) {
      data.bio = parsed.data.bio || null;
    }

    if (parsed.data.githubUrl !== undefined) {
      const raw = parsed.data.githubUrl?.trim() ?? "";
      if (!raw) {
        data.githubUrl = null;
      } else {
        const safe = safeUrlOrNull(raw);
        if (!safe || !/^https?:\/\/(www\.)?github\.com\/[A-Za-z0-9-]+(\/?)$/i.test(safe)) {
          return badRequest("Please enter a valid GitHub profile URL (https://github.com/<username>).");
        }
        data.githubUrl = safe;
      }
    }

    if (parsed.data.linkedinUrl !== undefined) {
      const raw = parsed.data.linkedinUrl?.trim() ?? "";
      if (!raw) {
        data.linkedinUrl = null;
      } else {
        const safe = safeUrlOrNull(raw);
        if (!safe || !/^https?:\/\/(www\.)?linkedin\.com\/in\/[A-Za-z0-9%-]+(\/?)$/i.test(safe)) {
          return badRequest("Please enter a valid LinkedIn profile URL (https://www.linkedin.com/in/<handle>).");
        }
        data.linkedinUrl = safe;
      }
    }

    if (Object.keys(data).length === 0) {
      return badRequest("No editable fields provided.");
    }

    const updated = await prisma.user.update({
      where: { id: student.userId },
      data,
      select: { bio: true, githubUrl: true, linkedinUrl: true, updatedAt: true },
    });

    await recordAuditLog({
      action: "STUDENT_PROFILE_UPDATED",
      targetEmail: student.verifiedEmail,
      metadata: {
        userId: student.userId,
        changedFields: Object.keys(data),
      },
    });

    return ok({
      ...updated,
      updatedAt: updated.updatedAt.toISOString(),
    });
  } catch (error) {
    return handleError(error);
  }
}
