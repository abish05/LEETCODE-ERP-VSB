import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";

import { badRequest, forbidden, handleError, ok } from "@/lib/api";
import { summarizeCohort, type AttendanceDayInput } from "@/lib/attendance-calc";
import { resolveAttendancePolicy } from "@/lib/attendance-policy";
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

    const deptScope = await resolveDepartmentScope(
      admin,
      requestedDepartment,
      "GET /api/attendance/report",
    );
    if (!deptScope.ok) return deptScope.response;

    // ── Work out exactly which students this principal may see ──────────
    let userFilter: Prisma.UserWhereInput = {};

    if (scope === "ASSIGNED") {
      // Class staff: restricted to their own active class assignments.
      const assigned = await prisma.facultyClassAssignment.findMany({
        where: { adminId: admin.id, isActive: true },
        select: { classId: true },
      });
      const allowedClassIds = assigned.map((a) => a.classId);
      if (allowedClassIds.length === 0) {
        return ok({ scope, students: [], averagePercentage: null, shortageCount: 0, classes: [] });
      }
      if (requestedClassId && !allowedClassIds.includes(requestedClassId)) {
        return forbidden("Forbidden: that class is not assigned to you.");
      }
      const classIds = requestedClassId ? [requestedClassId] : allowedClassIds;
      userFilter = {
        classMemberships: { some: { classId: { in: classIds }, isActive: true } },
      };
    } else {
      if (deptScope.department) userFilter.department = deptScope.department;
      if (requestedClassId) {
        userFilter.classMemberships = {
          some: { classId: requestedClassId, isActive: true },
        };
      }
    }

    const students = await prisma.user.findMany({
      where: userFilter,
      select: {
        id: true,
        name: true,
        registerNo: true,
        department: true,
        year: true,
        section: true,
      },
      orderBy: { registerNo: "asc" },
      take: 5000,
    });
    if (students.length === 0) {
      return ok({ scope, students: [], averagePercentage: null, shortageCount: 0 });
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
      averagePercentage: cohort.averagePercentage,
      shortageCount: cohort.shortageCount,
      students: students.map((s) => ({
        ...s,
        summary: summaryById.get(s.id) ?? null,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}
