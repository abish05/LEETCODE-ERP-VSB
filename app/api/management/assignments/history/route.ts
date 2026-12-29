import type { NextRequest } from "next/server";

import { handleError, ok, requireRole } from "@/lib/api";
import { buildSafeCsv } from "@/lib/audit-utils";
import { resolveDepartmentScope } from "@/lib/department-scope";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** GET /api/management/assignments/history — scoped immutable history + CSV export. */
export async function GET(request: NextRequest) {
  const { admin, response } = await requireRole(
    ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"],
    { resource: "GET /api/management/assignments/history" },
  );
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const scope = await resolveDepartmentScope(
      admin,
      searchParams.get("department"),
      "GET /api/management/assignments/history",
    );
    if (!scope.ok) return scope.response;

    const targetType = searchParams.get("targetType");
    const limit = Math.min(500, Math.max(10, Number(searchParams.get("limit") ?? 100) || 100));

    const rows = await prisma.assignmentHistory.findMany({
      where: {
        ...(scope.department ? { department: scope.department } : {}),
        ...(targetType && targetType !== "all" ? { targetType: targetType as never } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: limit,
    });

    if (searchParams.get("format") === "csv") {
      const csv = buildSafeCsv(
        ["Timestamp", "Target Type", "Action", "Department", "Actor Email", "Actor Role", "Reason"],
        rows.map((r) => [
          r.createdAt.toISOString(),
          r.targetType,
          r.action,
          r.department ?? "",
          r.actorEmail ?? "",
          r.actorRole ?? "",
          r.reason ?? "",
        ]),
      );
      return new Response(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="assignment-history.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }

    return ok({
      history: rows.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}
