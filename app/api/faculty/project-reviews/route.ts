import type { NextRequest } from "next/server";

import { handleError, ok, requireAuth } from "@/lib/api";
import { resolveDepartmentScope } from "@/lib/department-scope";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** GET /api/faculty/project-reviews — scoped project review queue. */
export async function GET(request: NextRequest) {
  const { admin, response } = await requireAuth();
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const scope = await resolveDepartmentScope(
      admin,
      searchParams.get("department"),
      "GET /api/faculty/project-reviews",
    );
    if (!scope.ok) return scope.response;

    const statusParam = searchParams.get("status");
    const enforceAssignments =
      process.env.ENFORCE_FACULTY_ASSIGNMENTS === "true" &&
      admin.role === "STAFF";

    const projects = await prisma.studentProject.findMany({
      where: {
        status:
          statusParam && statusParam !== "all"
            ? (statusParam as never)
            : { not: "DRAFT" },
        ...(scope.department ? { owner: { department: scope.department } } : {}),
        ...(enforceAssignments ? { mentorId: admin.id } : {}),
      },
      orderBy: [{ submittedAt: "desc" }, { updatedAt: "desc" }],
      take: 100,
      include: {
        owner: { select: { id: true, registerNo: true, name: true, department: true } },
        verifications: { select: { dimension: true, source: true, verified: true } },
        deployments: {
          select: { id: true, url: true, state: true, provider: true, lastCheckedAt: true },
        },
      },
    });

    return ok({
      projects: projects.map((p) => ({
        ...p,
        submittedAt: p.submittedAt?.toISOString() ?? null,
        updatedAt: p.updatedAt.toISOString(),
        deployments: p.deployments.map((d) => ({
          ...d,
          lastCheckedAt: d.lastCheckedAt?.toISOString() ?? null,
        })),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}
