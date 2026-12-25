import type { NextRequest } from "next/server";

import { handleError, notFound, ok, requireSuperAdmin } from "@/lib/api";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * GET /api/audit-logs/archives — SUPER_ADMIN ONLY.
 * Lists durable audit archive metadata, or downloads one archive JSON via `?id=...&download=true`.
 */
export async function GET(request: NextRequest) {
  const { response } = await requireSuperAdmin("GET /api/audit-logs/archives");
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id")?.trim();

    if (id) {
      const archive = await prisma.auditArchive.findUnique({ where: { id } });
      if (!archive) return notFound("Audit archive not found.");

      const payload = {
        id: archive.id,
        archivedAt: archive.archivedAt.toISOString(),
        clearedByEmail: archive.clearedByEmail,
        clearedByRole: archive.clearedByRole,
        reason: archive.reason,
        recordCount: archive.recordCount,
        filterSummary: archive.filterSummary,
        ipAddress: archive.ipAddress,
        archivedRecords: archive.archivedRecords,
      };

      if (searchParams.get("download") === "true") {
        return new Response(JSON.stringify(payload, null, 2), {
          headers: {
            "Content-Type": "application/json",
            "Content-Disposition": `attachment; filename="audit-archive-${archive.archivedAt.toISOString().slice(0, 10)}-${archive.id.slice(0, 8)}.json"`,
            "Cache-Control": "no-store",
          },
        });
      }

      return ok(payload);
    }

    const archives = await prisma.auditArchive.findMany({
      orderBy: { archivedAt: "desc" },
      take: 100,
      select: {
        id: true,
        archivedAt: true,
        clearedByEmail: true,
        clearedByRole: true,
        reason: true,
        recordCount: true,
        filterSummary: true,
        ipAddress: true,
      },
    });

    return ok({
      archives: archives.map((a) => ({
        ...a,
        archivedAt: a.archivedAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}
