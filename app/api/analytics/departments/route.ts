import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";

import { handleError, ok, requireAdmin } from "@/lib/api";
import { applyDepartmentWhere, resolveDepartmentScope } from "@/lib/department-scope";
import { prisma } from "@/lib/prisma";
import { findInactiveUserIds } from "@/lib/queries";
import { INACTIVE_THRESHOLD_DAYS, SETTING_KEYS } from "@/lib/constants";
import {
  dedupeOfficialDepartments,
  normalizeDepartment,
  OFFICIAL_DEPARTMENT_CODES,
} from "@/lib/departments";
import { daysAgo, utcMidnight } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { admin, response } = await requireAdmin();
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const scope = await resolveDepartmentScope(
      admin,
      searchParams.get("department"),
      "GET /api/analytics/departments",
    );
    if (!scope.ok) return scope.response;

    const roleParam = searchParams.get("role");
    const role =
      roleParam === "STUDENT" || roleParam === "STAFF" ? roleParam : undefined;

    const where: Prisma.UserWhereInput = applyDepartmentWhere(
      role ? { role } : {},
      scope.department,
    );

    const inactiveSetting = await prisma.setting.findUnique({
      where: { key: SETTING_KEYS.INACTIVE_DAYS },
    });
    const inactiveDays =
      Number(inactiveSetting?.value) || INACTIVE_THRESHOLD_DAYS;

    const [grouped, roleCounts, inactiveIds, weekRows] = await Promise.all([
      prisma.user.groupBy({
        by: ["department"],
        where,
        _count: { _all: true },
        _sum: {
          totalSolved: true,
          easySolved: true,
          mediumSolved: true,
          hardSolved: true,
        },
        _avg: { totalSolved: true, currentStreak: true },
        orderBy: { department: "asc" },
      }),
      prisma.user.groupBy({
        by: ["department", "role"],
        where,
        _count: { _all: true },
      }),
      findInactiveUserIds(inactiveDays, scope.department),
      prisma.dailySnapshot.findMany({
        // The role & department filters must reach snapshots too.
        where: {
          date: { gte: daysAgo(6), lte: utcMidnight() },
          ...(role || scope.department
            ? {
                user: {
                  ...(role ? { role } : {}),
                  ...(scope.department ? { department: scope.department } : {}),
                },
              }
            : {}),
        },
        select: { todaySolved: true, user: { select: { department: true } } },
      }),
    ]);

    const inactiveSet = new Set(inactiveIds);

    // Per-department roll-ups that groupBy cannot express directly.
    const [activeTodayRows, inactiveRows] = await Promise.all([
      prisma.user.groupBy({
        by: ["department"],
        where: { ...where, todaySolved: { gt: 0 } },
        _count: { _all: true },
      }),
      prisma.user.findMany({
        where: { ...where, id: { in: [...inactiveSet] } },
        select: { department: true },
      }),
    ]);

    const activeTodayMap = new Map<string, number>();
    for (const row of activeTodayRows) {
      const dept = normalizeDepartment(row.department);
      activeTodayMap.set(dept, (activeTodayMap.get(dept) ?? 0) + row._count._all);
    }
    const inactiveMap = new Map<string, number>();
    for (const row of inactiveRows) {
      const dept = normalizeDepartment(row.department);
      inactiveMap.set(dept, (inactiveMap.get(dept) ?? 0) + 1);
    }
    const weekMap = new Map<string, number>();
    for (const row of weekRows) {
      const dept = normalizeDepartment(row.user.department);
      weekMap.set(dept, (weekMap.get(dept) ?? 0) + row.todaySolved);
    }

    const studentCounts = new Map<string, number>();
    const staffCounts = new Map<string, number>();
    for (const row of roleCounts) {
      const dept = normalizeDepartment(row.department);
      const target = row.role === "STAFF" ? staffCounts : studentCounts;
      target.set(dept, (target.get(dept) ?? 0) + row._count._all);
    }

    // Aggregate grouped DB rows under canonical normalized department codes so
    // aliases/casing can never produce duplicate cards or chart bars.
    const aggMap = new Map<
      string,
      {
        users: number;
        totalSolved: number;
        streakSum: number;
        easy: number;
        medium: number;
        hard: number;
      }
    >();
    const rawDeptsByCanonical = new Map<string, Set<string>>();

    for (const row of grouped) {
      const canonical = normalizeDepartment(row.department);
      if (!canonical) continue;
      const entry = aggMap.get(canonical) ?? {
        users: 0,
        totalSolved: 0,
        streakSum: 0,
        easy: 0,
        medium: 0,
        hard: 0,
      };
      entry.users += row._count._all;
      entry.totalSolved += row._sum.totalSolved ?? 0;
      entry.streakSum += (row._avg.currentStreak ?? 0) * row._count._all;
      entry.easy += row._sum.easySolved ?? 0;
      entry.medium += row._sum.mediumSolved ?? 0;
      entry.hard += row._sum.hardSolved ?? 0;
      aggMap.set(canonical, entry);

      const rawSet = rawDeptsByCanonical.get(canonical) ?? new Set<string>();
      rawSet.add(row.department);
      rawDeptsByCanonical.set(canonical, rawSet);
    }

    // Always include all 7 official departments (even with 0 students) for
    // institution-wide roles; strictly keep assigned department for HOD/STAFF.
    const departments =
      scope.isScoped && scope.department
        ? [scope.department]
        : dedupeOfficialDepartments(
            [...OFFICIAL_DEPARTMENT_CODES, ...aggMap.keys()],
            { includeAllOfficial: true, includeUnknown: true },
          );

    // Top / most-active / least-active per department (skip zero-user depts).
    const highlights = await Promise.all(
      departments.map(async (department) => {
        const entry = aggMap.get(department);
        if (!entry || entry.users === 0) {
          return { department, top: null, active: null, least: null };
        }
        const rawNames = [...(rawDeptsByCanonical.get(department) ?? [department])];
        const deptScope: Prisma.UserWhereInput = {
          ...where,
          department: rawNames.length === 1 ? rawNames[0] : { in: rawNames },
        };
        const [top, active, least] = await Promise.all([
          prisma.user.findFirst({
            where: deptScope,
            orderBy: [{ totalSolved: "desc" }, { name: "asc" }],
            select: { name: true, registerNo: true, totalSolved: true },
          }),
          prisma.user.findFirst({
            where: { ...deptScope, todaySolved: { gt: 0 } },
            orderBy: [{ todaySolved: "desc" }, { name: "asc" }],
            select: { name: true, registerNo: true, todaySolved: true },
          }),
          prisma.user.findFirst({
            where: deptScope,
            orderBy: [{ totalSolved: "asc" }, { name: "asc" }],
            select: { name: true, registerNo: true, totalSolved: true },
          }),
        ]);
        return { department, top, active, least };
      }),
    );
    const highlightMap = new Map(
      highlights.map((row) => [row.department, row]),
    );

    const rows = departments.map((department) => {
      const entry = aggMap.get(department) ?? {
        users: 0,
        totalSolved: 0,
        streakSum: 0,
        easy: 0,
        medium: 0,
        hard: 0,
      };
      const highlight = highlightMap.get(department);
      return {
        department,
        users: entry.users,
        students: studentCounts.get(department) ?? 0,
        staff: staffCounts.get(department) ?? 0,
        totalSolved: entry.totalSolved,
        averageSolved:
          entry.users > 0
            ? Math.round((entry.totalSolved / entry.users) * 10) / 10
            : 0,
        averageStreak:
          entry.users > 0
            ? Math.round((entry.streakSum / entry.users) * 10) / 10
            : 0,
        easy: entry.easy,
        medium: entry.medium,
        hard: entry.hard,
        activeToday: activeTodayMap.get(department) ?? 0,
        inactive: inactiveMap.get(department) ?? 0,
        solvedThisWeek: weekMap.get(department) ?? 0,
        topPerformer: highlight?.top ?? null,
        mostActive: highlight?.active ?? null,
        leastActive: highlight?.least ?? null,
      };
    });

    return ok({ rows, inactiveDays });
  } catch (error) {
    return handleError(error);
  }
}
