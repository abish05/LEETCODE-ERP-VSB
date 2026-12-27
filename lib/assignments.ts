import { isOfficialDepartment } from "@/lib/departments";
import { prisma } from "@/lib/prisma";

/**
 * Centralized helpers for Academic Years, Class Registry, HOD/Staff Assignments,
 * and server-side 5-stage OD routing resolution.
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
      primaryStaff: { id: string; name: string; email: string };
      hod: { id: string; name: string; email: string; isActing: boolean };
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
 * Resolves the trusted 5-stage OD approval chain strictly from canonical DB state:
 *   User.id -> active ClassMembership -> Class -> active PRIMARY_OD_REVIEWER
 *                                              -> active DepartmentHODAssignment (acting preferred)
 *
 * Never trusts client-supplied approver, department, or class IDs.
 * Never silently skips a missing approver stage.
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

  // Prefer active Acting HOD when one is designated; otherwise active primary HOD.
  const hodAssignment = await prisma.departmentHODAssignment.findFirst({
    where: {
      department: cls.department,
      isActive: true,
      admin: { isActive: true, role: "HOD" },
    },
    orderBy: [{ isActing: "desc" }, { effectiveFrom: "desc" }],
    include: {
      admin: { select: { id: true, name: true, email: true } },
    },
  });

  if (!primaryAssignment) {
    return {
      ok: false,
      code: "MISSING_PRIMARY_STAFF",
      message: `No active primary OD staff reviewer is assigned to ${cls.label}. Please contact your administrator before submitting an OD request.`,
      classLabel: cls.label,
      department: cls.department,
      primaryStaff: null,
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

  if (!hodAssignment) {
    return {
      ok: false,
      code: "MISSING_DEPARTMENT_HOD",
      message: `No active HOD is currently assigned to department ${cls.department}. Please contact your administrator before submitting an OD request.`,
      classLabel: cls.label,
      department: cls.department,
      primaryStaff: primaryAssignment.admin,
      hod: null,
    };
  }

  return {
    ok: true,
    classId: cls.id,
    classLabel: cls.label,
    department: cls.department,
    academicYearLabel: cls.academicYear.label,
    primaryStaff: primaryAssignment.admin,
    hod: {
      id: hodAssignment.admin.id,
      name: hodAssignment.admin.name,
      email: hodAssignment.admin.email,
      isActing: hodAssignment.isActing,
    },
  };
}
