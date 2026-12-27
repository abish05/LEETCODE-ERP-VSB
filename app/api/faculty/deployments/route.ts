import type { NextRequest } from "next/server";

import { handleError, ok, requireAuth } from "@/lib/api";
import { resolveDepartmentScope } from "@/lib/department-scope";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** GET /api/faculty/deployments — scoped deployment monitoring view. */
export async function GET(request: NextRequest) {
  const { admin, response } = await requireAuth();
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const scope = await resolveDepartmentScope(
      admin,
      searchParams.get("department"),
      "GET /api/faculty/deployments",
    );
    if (!scope.ok) return scope.response;

    const deployments = await prisma.projectDeployment.findMany({
      where: scope.department
        ? { project: { owner: { department: scope.department } } }
        : undefined,
      orderBy: [{ state: "asc" }, { lastCheckedAt: "desc" }],
      take: 150,
      include: {
        project: {
          select: {
            id: true,
            title: true,
            status: true,
            owner: { select: { name: true, registerNo: true, department: true } },
          },
        },
      },
    });

    return ok({
      deployments: deployments.map((d) => ({
        ...d,
        lastCheckedAt: d.lastCheckedAt?.toISOString() ?? null,
        updatedAt: d.updatedAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}
