import type { NextRequest } from "next/server";

import { handleError, ok, requireRole } from "@/lib/api";
import { resolveDepartmentScope } from "@/lib/department-scope";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * GET /api/management/classes/candidates
 * Filterable student list for bulk class assignment.
 * Query params: department, year ("all" | "missing" | "1".."6"), section ("all" | "missing" | "A"..),
 *               search, onlyUnassigned ("true" | "false"), limit (max 300).
 */
export async function GET(request: NextRequest) {
  const { admin, response } = await requireRole(
    ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"],
    { resource: "GET /api/management/classes/candidates" },
  );
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const scope = await resolveDepartmentScope(
      admin,
      searchParams.get("department"),
      "GET /api/management/classes/candidates",
    );
    if (!scope.ok) return scope.response;

    const year = searchParams.get("year")?.trim() ?? "all";
    const section = searchParams.get("section")?.trim() ?? "all";
    const search = searchParams.get("search")?.trim() ?? "";
    const rawFrom = searchParams.get("regFrom")?.trim().toUpperCase() ?? "";
    const rawTo = searchParams.get("regTo")?.trim().toUpperCase() ?? "";
    const regFrom = rawFrom && rawTo && rawFrom > rawTo ? rawTo : rawFrom;
    const regTo = rawFrom && rawTo && rawFrom > rawTo ? rawFrom : rawTo;
    const onlyUnassigned = searchParams.get("onlyUnassigned") !== "false";
    const limit = Math.min(300, Math.max(25, Number(searchParams.get("limit") ?? 200) || 200));

    const registerNoRange =
      regFrom || regTo
        ? {
            ...(regFrom ? { gte: regFrom } : {}),
            ...(regTo ? { lte: regTo } : {}),
          }
        : undefined;

    const where = {
      role: "STUDENT" as const,
      ...(scope.department ? { department: scope.department } : {}),
      ...(year === "missing" ? { year: null } : year !== "all" ? { year } : {}),
      ...(section === "missing"
        ? { section: null }
        : section !== "all"
          ? { section: section.toUpperCase() }
          : {}),
      ...(onlyUnassigned
        ? { classMemberships: { none: { isActive: true } } }
        : {}),
      ...(registerNoRange ? { registerNo: registerNoRange } : {}),
      ...(search
        ? {
            OR: [
              { registerNo: { contains: search, mode: "insensitive" as const } },
              { name: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const [students, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: [{ registerNo: "asc" }],
        take: limit,
        select: {
          id: true,
          registerNo: true,
          name: true,
          department: true,
          year: true,
          section: true,
          classMemberships: {
            where: { isActive: true },
            take: 1,
            select: { class: { select: { id: true, label: true } } },
          },
        },
      }),
      prisma.user.count({ where }),
    ]);

    return ok({
      total,
      truncated: total > students.length,
      students: students.map((s) => ({
        id: s.id,
        registerNo: s.registerNo,
        name: s.name,
        department: s.department,
        year: s.year,
        section: s.section,
        activeClassId: s.classMemberships[0]?.class.id ?? null,
        activeClassLabel: s.classMemberships[0]?.class.label ?? null,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}
