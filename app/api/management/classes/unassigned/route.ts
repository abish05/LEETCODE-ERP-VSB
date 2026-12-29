import type { NextRequest } from "next/server";

import { handleError, ok, requireRole } from "@/lib/api";
import { resolveDepartmentScope } from "@/lib/department-scope";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * GET /api/management/classes/unassigned
 * Diagnostic view returning:
 * - Active classes lacking an active PRIMARY_OD_REVIEWER
 * - Active STAFF accounts lacking any active class assignment
 * - Students with missing year/section metadata (490 incomplete records)
 */
export async function GET(request: NextRequest) {
  const { admin, response } = await requireRole(
    ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"],
    { resource: "GET /api/management/classes/unassigned" },
  );
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const scope = await resolveDepartmentScope(
      admin,
      searchParams.get("department"),
      "GET /api/management/classes/unassigned",
    );
    if (!scope.ok) return scope.response;

    const deptWhere = scope.department ? { department: scope.department } : {};

    const [
      classesWithoutPrimary,
      unassignedStaff,
      missingYearCount,
      missingSectionCount,
      missingBothCount,
      unassignedStudentsCount,
      incompleteSample,
    ] = await Promise.all([
      prisma.class.findMany({
        where: {
          ...deptWhere,
          isActive: true,
          academicYear: { isActive: true },
          staffAssignments: {
            none: { isActive: true, assignmentRole: "PRIMARY_OD_REVIEWER" },
          },
        },
        orderBy: [{ department: "asc" }, { year: "asc" }, { section: "asc" }],
        include: {
          academicYear: { select: { label: true } },
          _count: { select: { memberships: { where: { isActive: true } } } },
        },
      }),
      prisma.admin.findMany({
        where: {
          ...deptWhere,
          role: "STAFF",
          isActive: true,
          classAssignments: { none: { isActive: true } },
        },
        select: { id: true, name: true, email: true, department: true, lastLoginAt: true },
        orderBy: { name: "asc" },
      }),
      prisma.user.count({
        where: { ...deptWhere, role: "STUDENT", year: null, section: { not: null } },
      }),
      prisma.user.count({
        where: { ...deptWhere, role: "STUDENT", year: { not: null }, section: null },
      }),
      prisma.user.count({
        where: { ...deptWhere, role: "STUDENT", year: null, section: null },
      }),
      prisma.user.count({
        where: {
          ...deptWhere,
          role: "STUDENT",
          classMemberships: { none: { isActive: true } },
        },
      }),
      prisma.user.findMany({
        where: {
          ...deptWhere,
          role: "STUDENT",
          OR: [{ year: null }, { section: null }],
        },
        select: {
          id: true,
          registerNo: true,
          name: true,
          department: true,
          year: true,
          section: true,
        },
        orderBy: [{ department: "asc" }, { registerNo: "asc" }],
        take: 100,
      }),
    ]);

    return ok({
      classesWithoutPrimary: classesWithoutPrimary.map((c) => ({
        id: c.id,
        label: c.label,
        department: c.department,
        year: c.year,
        section: c.section,
        academicYearLabel: c.academicYear.label,
        studentCount: c._count.memberships,
      })),
      unassignedStaff: unassignedStaff.map((s) => ({
        ...s,
        lastLoginAt: s.lastLoginAt?.toISOString() ?? null,
      })),
      incompleteSummary: {
        missingYearOnly: missingYearCount,
        missingSectionOnly: missingSectionCount,
        missingBoth: missingBothCount,
        totalIncomplete: missingYearCount + missingSectionCount + missingBothCount,
        withoutActiveClassMembership: unassignedStudentsCount,
      },
      incompleteSample,
    });
  } catch (error) {
    return handleError(error);
  }
}
