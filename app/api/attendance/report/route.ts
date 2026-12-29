import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";

import { badRequest, forbidden, handleError, ok } from "@/lib/api";
import { summarizeCohort, type AttendanceDayInput } from "@/lib/attendance-calc";
import { resolveAttendancePolicy } from "@/lib/attendance-policy";
import { buildAttendanceUserFilter } from "@/lib/attendance-scope";
import { resolveDepartmentScope } from "@/lib/department-scope";
import { requirePermission } from "@/lib/permission-guard";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/attendance/report — the single read endpoint behind every dashboard.
 *
 * One route rather than four, because Class Staff / HOD / Principal differ only
 * in *which students* they may see. The scoping is enforced here so no caller
 * can widen it:
 *   - STAFF  → only classes they are actively assigned to
 *   - HOD    → only their assigned department
 *   - others → whatever they ask for, up to the whole college
 */
export async function GET(request: NextRequest) {
  const { admin, scope, response } = await requirePermission("attendance.read", {
    resource: "GET /api/attendance/report",
  });
  if (response) return response;

  try {
    const sp = new URL(request.url).searchParams;
    const from = sp.get("from");
    const to = sp.get("to");
    if (!from || !to || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      return badRequest("from and to (YYYY-MM-DD) are required.");
    }
    if (from > to) return badRequest("from must not be after to.");

    const requestedClassId = sp.get("classId");
    const requestedDepartment = sp.get("department");
    const requestedYear = sp.get("year");
    const requestedSection = sp.get("section");

    // Staff and students are different populations with different questions.
    // A student's attendance is asked class by class; a staff member has no
    // class, so theirs is asked department by department. Mixing them in one
    // table put lecturers in the student roll — the default is STUDENT.
    const roleParam = (sp.get("role") ?? "STUDENT").toUpperCase();
    if (roleParam !== "STUDENT" && roleParam !== "STAFF") {
      return badRequest("role must be STUDENT or STAFF.");
    }
    const role = roleParam as "STUDENT" | "STAFF";

    const deptScope = await resolveDepartmentScope(
      admin,
      requestedDepartment,
      "GET /api/attendance/report",
    );
    if (!deptScope.ok) return deptScope.response;

    // ── Work out exactly which people this viewer may see ───────────────
    // The decision itself lives in lib/attendance-scope.ts so it can be tested
    // without four sign-ins.
    let allowedClassIds: string[] = [];
    if (role === "STUDENT" && scope === "ASSIGNED") {
      const assigned = await prisma.facultyClassAssignment.findMany({
        where: { adminId: admin.id, isActive: true },
        select: { classId: true },
      });
      allowedClassIds = assigned.map((a) => a.classId);
    }

    const scoped = buildAttendanceUserFilter({
      role,
      scope,
      department: deptScope.department ?? null,
      allowedClassIds,
      requestedClassId: requestedClassId,
      requestedYear: requestedYear,
      requestedSection: requestedSection,
    });

    if (!scoped.ok) {
      if (scoped.kind === "forbidden") return forbidden(scoped.reason);
      return ok({
        scope,
        from,
        to,
        students: [],
        averagePercentage: null,
        shortageCount: 0,
        filters: {
          role,
          departments: [],
          classes: [],
          selected: { department: null, classId: null, year: null, section: null },
        },
        noClassesAssigned: true,
      });
    }
    const userFilter = scoped.where;

    // Options for the filter controls. Built from the viewer's own scope, so a
    // HOD's class list cannot name another department's sections and a class
    // teacher's list holds only their own classes.
    const classScope: Prisma.ClassWhereInput = { isActive: true };
    if (scope === "ASSIGNED") {
      const assigned = await prisma.facultyClassAssignment.findMany({
        where: { adminId: admin.id, isActive: true },
        select: { classId: true },
      });
      classScope.id = { in: assigned.map((a) => a.classId) };
    } else if (deptScope.department) {
      classScope.department = deptScope.department;
    }

    const [classRows, departmentRows] = await Promise.all([
      prisma.class.findMany({
        where: classScope,
        select: {
          id: true,
          department: true,
          year: true,
          section: true,
          label: true,
          _count: { select: { memberships: { where: { isActive: true } } } },
        },
        orderBy: [{ department: "asc" }, { year: "asc" }, { section: "asc" }],
      }),
      // A scoped viewer gets only their own department; nobody else's name
      // should appear in a dropdown they cannot open.
      deptScope.department
        ? Promise.resolve([{ department: deptScope.department }])
        : prisma.user.groupBy({ by: ["department"], orderBy: { department: "asc" } }),
    ]);

    const filters = {
      role,
      departments: departmentRows
        .map((d) => d.department)
        .filter((d): d is string => Boolean(d)),
      classes: classRows.map((c) => ({
        id: c.id,
        label: c.label,
        department: c.department,
        year: c.year,
        section: c.section,
        studentCount: c._count.memberships,
      })),
      selected: {
        department: deptScope.department ?? requestedDepartment ?? null,
        classId: requestedClassId,
        year: requestedYear,
        section: requestedSection,
      },
    };

    const students = await prisma.user.findMany({
      where: userFilter,
      select: {
        id: true,
        name: true,
        registerNo: true,
        department: true,
        year: true,
        section: true,
        role: true,
        // The table showed the department in a column headed "Class". Carry the
        // real class so a staff member can tell CSE-3A from CSE-3B.
        classMemberships: {
          where: { isActive: true },
          select: { class: { select: { id: true, label: true } } },
          take: 1,
        },
      },
      orderBy: { registerNo: "asc" },
      take: 5000,
    });
    if (students.length === 0) {
      return ok({
        scope,
        from,
        to,
        students: [],
        averagePercentage: null,
        shortageCount: 0,
        filters,
      });
    }

    const records = await prisma.attendanceDaily.findMany({
      where: {
        userId: { in: students.map((s) => s.id) },
        date: {
          gte: new Date(`${from}T00:00:00.000Z`),
          lte: new Date(`${to}T00:00:00.000Z`),
        },
      },
      select: {
        userId: true,
        date: true,
        normalizedStatus: true,
        originalStatus: true,
        odRequestId: true,
      },
    });

    const byStudent = new Map<string, AttendanceDayInput[]>();
    for (const r of records) {
      const list = byStudent.get(r.userId) ?? [];
      list.push({
        date: r.date.toISOString().slice(0, 10),
        normalizedStatus: r.normalizedStatus,
        hasApprovedOd: r.odRequestId !== null,
      });
      byStudent.set(r.userId, list);
    }

    const resolved = await resolveAttendancePolicy({
      department: deptScope.department ?? null,
      on: new Date(`${to}T00:00:00.000Z`),
    });

    const cohort = summarizeCohort(
      students.map((s) => ({ userId: s.id, days: byStudent.get(s.id) ?? [] })),
      resolved.policy,
    );
    const summaryById = new Map(cohort.students.map((s) => [s.userId, s.summary]));

    const lastPublished = await prisma.attendanceSyncJob.findFirst({
      where: { status: { in: ["SUCCESS", "PARTIAL"] } },
      orderBy: { finishedAt: "desc" },
      select: { finishedAt: true },
    });

    return ok({
      scope,
      from,
      to,
      department: deptScope.department ?? null,
      policy: {
        shortagePercent: resolved.policy.shortagePercent,
        approvedOdCountsPresent: resolved.policy.approvedOdCountsPresent,
        // False until the institution approves a policy; the UI must then
        // present every figure as provisional rather than official.
        isOfficial: resolved.isOfficial,
        source: resolved.source,
      },
      lastPublishedAt: lastPublished?.finishedAt?.toISOString() ?? null,
      filters,
      averagePercentage: cohort.averagePercentage,
      shortageCount: cohort.shortageCount,
      students: students.map(({ classMemberships, ...s }) => ({
        ...s,
        className: classMemberships[0]?.class.label ?? null,
        classId: classMemberships[0]?.class.id ?? null,
        summary: summaryById.get(s.id) ?? null,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}
