import type { Prisma } from "@prisma/client";

/**
 * Decides which people an attendance request may read.
 *
 * Pure, and separate from the route, because this is the boundary that stops a
 * class teacher reading another section and a HOD reading another department.
 * A boundary that can only be exercised by signing in as four different people
 * is a boundary nobody checks; here it is a unit test.
 */

export type AttendanceRole = "STUDENT" | "STAFF";

export interface AttendanceScopeRequest {
  role: AttendanceRole;
  /** The caller's permission scope for attendance.read. */
  scope: string;
  /** Department the caller is pinned to, or null for institution-wide. */
  department: string | null;
  /** Classes actively assigned to the caller. Only consulted at ASSIGNED scope. */
  allowedClassIds: readonly string[];
  requestedClassId?: string | null;
  requestedYear?: string | null;
  requestedSection?: string | null;
}

export type AttendanceScopeResult =
  | { ok: true; where: Prisma.UserWhereInput }
  | { ok: false; reason: string; kind: "forbidden" | "empty" };

export function buildAttendanceUserFilter(
  req: AttendanceScopeRequest,
): AttendanceScopeResult {
  const { role, scope, department, allowedClassIds } = req;

  // Classes contain students. A class teacher has no window onto colleagues.
  if (role === "STAFF" && scope === "ASSIGNED") {
    return {
      ok: false,
      kind: "forbidden",
      reason: "Forbidden: staff attendance is not available at class scope.",
    };
  }

  const where: Prisma.UserWhereInput = { role };

  if (role === "STAFF") {
    // Staff hold no class membership, so department is the only axis.
    if (department) where.department = department;
    return { ok: true, where };
  }

  if (scope === "ASSIGNED") {
    if (allowedClassIds.length === 0) {
      return {
        ok: false,
        kind: "empty",
        reason: "No class is assigned to you yet.",
      };
    }
    if (req.requestedClassId && !allowedClassIds.includes(req.requestedClassId)) {
      return {
        ok: false,
        kind: "forbidden",
        reason: "Forbidden: that class is not assigned to you.",
      };
    }
    const classIds = req.requestedClassId
      ? [req.requestedClassId]
      : [...allowedClassIds];
    where.classMemberships = {
      some: { classId: { in: classIds }, isActive: true },
    };
  } else {
    if (department) where.department = department;
    if (req.requestedClassId) {
      where.classMemberships = {
        some: { classId: req.requestedClassId, isActive: true },
      };
    }
  }

  // Year and section narrow further, and work even where no class row exists
  // yet for that combination.
  if (req.requestedYear) where.year = req.requestedYear;
  if (req.requestedSection) where.section = req.requestedSection.toUpperCase();

  return { ok: true, where };
}
