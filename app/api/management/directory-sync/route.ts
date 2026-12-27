import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, notFound, ok, requireRole, requireSuperAdmin } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { isGraphSyncConfigured } from "@/lib/m365-graph";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** GET /api/management/directory-sync — M365 Graph sync readiness, runs & staged candidates. */
export async function GET() {
  const { response } = await requireRole(
    ["SUPER_ADMIN", "ADMIN", "PRINCIPAL"],
    { resource: "GET /api/management/directory-sync" },
  );
  if (response) return response;

  try {
    const [runs, candidates] = await Promise.all([
      prisma.directorySyncRun.findMany({ orderBy: { startedAt: "desc" }, take: 15 }),
      prisma.directoryMatchCandidate.findMany({
        where: { resolution: null },
        orderBy: [{ matchStatus: "asc" }, { updatedAt: "desc" }],
        take: 100,
      }),
    ]);

    return ok({
      configured: isGraphSyncConfigured(),
      runs: runs.map((r) => ({
        ...r,
        deltaTokenEncrypted: undefined,
        startedAt: r.startedAt.toISOString(),
        finishedAt: r.finishedAt?.toISOString() ?? null,
      })),
      candidates: candidates.map((c) => ({
        ...c,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

const resolveSchema = z.object({
  candidateId: z.string().min(1),
  resolution: z.enum(["APPROVED", "REJECTED", "IGNORED"]),
});

/** POST /api/management/directory-sync — SUPER_ADMIN reviews staged M365 match candidates. */
export async function POST(request: NextRequest) {
  const { admin: actor, response } = await requireSuperAdmin(
    "POST /api/management/directory-sync",
  );
  if (response) return response;

  try {
    const parsed = resolveSchema.safeParse(await request.json());
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const candidate = await prisma.directoryMatchCandidate.findUnique({
      where: { id: parsed.data.candidateId },
    });
    if (!candidate) return notFound("Directory candidate not found.");

    await prisma.directoryMatchCandidate.update({
      where: { id: candidate.id },
      data: {
        resolution: parsed.data.resolution,
        reviewedById: actor.id,
        reviewedAt: new Date(),
      },
    });

    await recordAuditLog({
      action: "DIRECTORY_MATCH_APPROVED",
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      targetEmail: candidate.mail ?? candidate.upn,
      metadata: {
        candidateId: candidate.id,
        entraOid: candidate.entraOid,
        resolution: parsed.data.resolution,
      },
    });

    return ok({ id: candidate.id, resolution: parsed.data.resolution });
  } catch (error) {
    return handleError(error);
  }
}
