import { handleError, ok, requireAdmin } from "@/lib/api";
import { getAllOfficialDepartmentCodes } from "@/lib/departments";
import { resolveDepartmentScope } from "@/lib/department-scope";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * Distinct filter values.
 * Institution-wide roles always receive all 7 official departments (including
 * zero-student departments like AIML and MECH). HOD and STAFF strictly receive
 * only their assigned department.
 */
export async function GET() {
  const { admin, response } = await requireAdmin();
  if (response) return response;

  try {
    const scope = await resolveDepartmentScope(admin, undefined, "GET /api/meta");
    if (!scope.ok) return scope.response;

    const deptWhere = scope.department ? { department: scope.department } : {};

    const [years, sections] = await Promise.all([
      prisma.user.findMany({
        distinct: ["year"],
        select: { year: true },
        where: { ...deptWhere, year: { not: null } },
        orderBy: { year: "asc" },
      }),
      prisma.user.findMany({
        distinct: ["section"],
        select: { section: true },
        where: { ...deptWhere, section: { not: null } },
        orderBy: { section: "asc" },
      }),
    ]);

    const departments =
      scope.isScoped && scope.department
        ? [scope.department]
        : getAllOfficialDepartmentCodes();

    return ok({
      departments,
      years: years.map((row) => row.year).filter(Boolean) as string[],
      sections: sections.map((row) => row.section).filter(Boolean) as string[],
      scopedDepartment: scope.isScoped ? (scope.department ?? null) : null,
    });
  } catch (error) {
    return handleError(error);
  }
}
