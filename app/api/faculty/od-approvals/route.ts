import type { NextRequest } from "next/server";

import { handleError, ok, requireAuth } from "@/lib/api";
import { resolveDepartmentScope } from "@/lib/department-scope";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** GET /api/faculty/od-approvals — stage & scope-filtered OD queue. */
export async function GET(request: NextRequest) {
  const { admin, response } = await requireAuth();
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const scope = await resolveDepartmentScope(
      admin,
      searchParams.get("department"),
      "GET /api/faculty/od-approvals",
    );
    if (!scope.ok) return scope.response;

    const where =
      admin.role === "STAFF"
        ? { assignedStaffId: admin.id, department: scope.department }
        : admin.role === "HOD"
          ? { department: scope.department }
          : admin.role === "PRINCIPAL"
            ? {
                status: {
                  in: [
                    "PENDING_PRINCIPAL",
                    "PENDING_SUPER_ADMIN",
                    "APPROVED",
                    "REJECTED",
                  ] as never,
                },
              }
            : scope.department
              ? { department: scope.department }
              : {};

    const requests = await prisma.oDRequest.findMany({
      where,
      orderBy: [{ submittedAt: "desc" }, { createdAt: "desc" }],
      take: 150,
      include: {
        class: { select: { label: true } },
        student: { select: { id: true, registerNo: true, name: true, department: true, year: true, section: true } },
        assignedStaff: { select: { id: true, name: true, email: true } },
        assignedHod: { select: { id: true, name: true, email: true } },
        approvals: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            stage: true,
            decision: true,
            actorEmail: true,
            actorRole: true,
            comment: true,
            createdAt: true,
          },
        },
      },
    });

    return ok({
      requests: requests.map((r) => ({
        ...r,
        classLabel: r.class?.label ?? null,
        startAt: r.startAt.toISOString(),
        endAt: r.endAt.toISOString(),
        submittedAt: r.submittedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
        approvals: r.approvals.map((a) => ({
          ...a,
          createdAt: a.createdAt.toISOString(),
        })),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}
