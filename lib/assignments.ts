import { isOfficialDepartment } from "@/lib/departments";
import { prisma } from "@/lib/prisma";

/**
 * Centralized helpers for Academic Years, Class Registry, HOD/Staff Assignments,
 * and server-side 4-stage OD routing resolution:
 *   Student -> Class Staff -> Department HOD -> Principal
 *
 * When a primary Class Staff or Department HOD reviewer is not yet assigned,
 * an active SUPER_ADMIN serves as an authorized fallback approver so valid
 * student applications are never permanently blocked.
 */

export function normalizeSection(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

export function isValidSection(raw: string): boolean {
  const s = normalizeSection(raw);
  return /^[A-Z0-9-]{1,12}$/.test(s);
}

export function formatClassLabel(
  department: string,
  year: number,
  section: string,
): string {
  return `${department} / Year ${year} / Section ${normalizeSection(section)}`;
}

export function isValidClassInput(params: {
  department: string;
  year: number;
  section: string;
}): { ok: true; department: string; section: string; label: string } | { ok: false; error: string } {
  const department = params.department.trim().toUpperCase();
  if (!isOfficialDepartment(department)) {
    return {
      ok: false,
      error: `Department "${params.department}" is not one of the 7 official departments.`,
    };
  }
  if (!Number.isInteger(params.year) || params.year < 1 || params.year > 6) {
    return { ok: false, error: "Academic year must be an integer between 1 and 6." };
  }
  const section = normalizeSection(params.section);
  if (!isValidSection(section)) {
    return {
      ok: false,
      error: "Section must be 1–12 alphanumeric characters (e.g. A, B, E, S1).",
    };
  }
  return {
    ok: true,
    department,
    section,
    label: formatClassLabel(department, params.year, section),
  };
}

export type ODRoutingResolution =
  | {
      ok: true;
      classId: string;
      classLabel: string;
      department: string;
      academicYearLabel: string;
      primaryStaff: { id: string; name: string; email: string } | null;
      primaryStaffIsSuperAdminFallback: boolean;
      hod: { id: string; name: string; email: string; isActing: boolean } | null;
      hodIsSuperAdminFallback: boolean;
      superAdminFallbackAvailable: boolean;
    }
  | {
      ok: false;
      code: "MISSING_CLASS_MEMBERSHIP" | "MISSING_PRIMARY_STAFF" | "MISSING_DEPARTMENT_HOD";
      message: string;
      classLabel?: string;
      department?: string;
      primaryStaff?: { id: string; name: string; email: string } | null;
      hod?: { id: string; name: string; email: string; isActing: boolean } | null;
    };

/**
 * Pure helper evaluating whether an application can proceed using Super Admin fallback
 * when a regular primary Class Staff or Department HOD assignment is missing.
 */
export function evaluateRoutingWithFallback(params: {
  hasPrimaryStaff: boolean;
  hasHod: boolean;
  activeSuperAdminCount: number;
  classLabel: string;
  department: string;
}):
  | {
      allowed: true;
      primaryStaffIsSuperAdminFallback: boolean;
      hodIsSuperAdminFallback: boolean;
    }
  | {
      allowed: false;
      code: "MISSING_PRIMARY_STAFF" | "MISSING_DEPARTMENT_HOD";
      message: string;
    } {
  const hasFallback = params.activeSuperAdminCount > 0;
  if (!params.hasPrimaryStaff && !hasFallback) {
    return {
      allowed: false,
      code: "MISSING_PRIMARY_STAFF",
      message: `No active primary OD staff reviewer is assigned to ${params.classLabel} and no Super Admin fallback is available. Please contact your administrator.`,
    };
  }
  if (!params.hasHod && !hasFallback) {
    return {
      allowed: false,
      code: "MISSING_DEPARTMENT_HOD",
      message: `No active HOD is currently assigned to department ${params.department} and no Super Admin fallback is available. Please contact your administrator.`,
    };
  }
  return {
    allowed: true,
    primaryStaffIsSuperAdminFallback: !params.hasPrimaryStaff,
    hodIsSuperAdminFallback: !params.hasHod,
  };
}

/**
 * Resolves the trusted 4-stage OD approval chain strictly from canonical DB state:
 *   User.id -> active ClassMembership -> Class -> active PRIMARY_OD_REVIEWER (or Super Admin fallback)
 *                                              -> active DepartmentHODAssignment (or Super Admin fallback)
 *                                              -> Principal (final stage)
 */
export async function resolveStudentODRouting(
  userId: string,
): Promise<ODRoutingResolution> {
  const membership = await prisma.classMembership.findFirst({
    where: {
      userId,
      isActive: true,
      class: { isActive: true, academicYear: { isActive: true } },
    },
    include: {
      class: {
        include: {
          academicYear: { select: { label: true } },
          staffAssignments: {
            where: {
              isActive: true,
              assignmentRole: "PRIMARY_OD_REVIEWER",
              admin: { isActive: true, role: "STAFF" },
            },
            include: {
              admin: { select: { id: true, name: true, email: true } },
            },
            take: 1,
          },
        },
      },
    },
  });

  if (!membership) {
    return {
      ok: false,
      code: "MISSING_CLASS_MEMBERSHIP",
      message:
        "You are not assigned to an active class yet. Please contact your department coordinator to configure your class membership before submitting an OD request.",
    };
  }

  const cls = membership.class;
  const primaryAssignment = cls.staffAssignments[0] ?? null;

  const [hodAssignment, activeSuperAdminCount] = await Promise.all([
    prisma.departmentHODAssignment.findFirst({
      where: {
        department: cls.department,
        isActive: true,
        // The post is held by the HOD alone; the Assistant deputises for
        // approvals without holding it.
        admin: { isActive: true, role: "HOD" },
      },
      orderBy: [{ isActing: "desc" }, { effectiveFrom: "desc" }],
      include: {
        admin: { select: { id: true, name: true, email: true } },
      },
    }),
    prisma.admin.count({
      where: { role: "SUPER_ADMIN", isActive: true },
    }),
  ]);

  const fallbackCheck = evaluateRoutingWithFallback({
    hasPrimaryStaff: Boolean(primaryAssignment),
    hasHod: Boolean(hodAssignment),
    activeSuperAdminCount,
    classLabel: cls.label,
    department: cls.department,
  });

  if (!fallbackCheck.allowed) {
    return {
      ok: false,
      code: fallbackCheck.code,
      message: fallbackCheck.message,
      classLabel: cls.label,
      department: cls.department,
      primaryStaff: primaryAssignment?.admin ?? null,
      hod: hodAssignment
        ? {
            id: hodAssignment.admin.id,
            name: hodAssignment.admin.name,
            email: hodAssignment.admin.email,
            isActing: hodAssignment.isActing,
          }
        : null,
    };
  }

  return {
    ok: true,
    classId: cls.id,
    classLabel: cls.label,
    department: cls.department,
    academicYearLabel: cls.academicYear.label,
    primaryStaff: primaryAssignment?.admin ?? null,
    primaryStaffIsSuperAdminFallback: fallbackCheck.primaryStaffIsSuperAdminFallback,
    hod: hodAssignment
      ? {
          id: hodAssignment.admin.id,
          name: hodAssignment.admin.name,
          email: hodAssignment.admin.email,
          isActing: hodAssignment.isActing,
        }
      : null,
    hodIsSuperAdminFallback: fallbackCheck.hodIsSuperAdminFallback,
    superAdminFallbackAvailable: activeSuperAdminCount > 0,
  };
}
