import { handleError, ok, requireAdmin } from "@/lib/api";
import { resolveDepartmentScope } from "@/lib/department-scope";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** Distinct filter values — restricted to assigned department for HOD and STAFF. */
export async function GET() {
  const { admin, response } = await requireAdmin();
  if (response) return response;

  try {
    const scope = await resolveDepartmentScope(admin, undefined, "GET /api/meta");
    if (!scope.ok) return scope.response;

    const deptWhere = scope.department ? { department: scope.department } : {};

    const [departments, years, sections] = await Promise.all([
      scope.isScoped && scope.department
        ? Promise.resolve([{ department: scope.department }])
        : prisma.user.findMany({
            distinct: ["department"],
            select: { department: true },
            orderBy: { department: "asc" },
          }),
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

    return ok({
      departments: departments.map((row) => row.department),
      years: years.map((row) => row.year).filter(Boolean) as string[],
      sections: sections.map((row) => row.section).filter(Boolean) as string[],
      scopedDepartment: scope.isScoped ? (scope.department ?? null) : null,
    });
  } catch (error) {
    return handleError(error);
  }
}
