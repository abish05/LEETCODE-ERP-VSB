import type { NextRequest } from "next/server";

import { handleError, ok, requireAdmin } from "@/lib/api";
import { resolveDepartmentScope } from "@/lib/department-scope";
import { prisma } from "@/lib/prisma";
import { findInactiveUserIds, solvedBetween } from "@/lib/queries";
import { INACTIVE_THRESHOLD_DAYS, SETTING_KEYS } from "@/lib/constants";
import {
  dedupeOfficialDepartments,
  normalizeDepartment,
  OFFICIAL_DEPARTMENT_CODES,
} from "@/lib/departments";
import { daysAgo, growth, utcMidnight } from "@/lib/utils";

export const dynamic = "force-dynamic";

interface TopRow {
  id: string;
  name: string;
  registerNo: string;
  department: string;
  leetcodeUsername: string;
  avatarUrl: string | null;
}

function toTopUser(row: TopRow | null, value: number | null | undefined) {
  if (!row) return null;
  return { ...row, value: value ?? 0 };
}

export async function GET(request: NextRequest) {
  const { admin, response } = await requireAdmin();
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const scope = await resolveDepartmentScope(
      admin,
      searchParams.get("department"),
      "GET /api/dashboard",
    );
    if (!scope.ok) return scope.response;

    const deptWhere = scope.department ? { department: scope.department } : {};
    const snapshotDeptWhere = scope.department
      ? { user: { department: scope.department } }
      : {};

    const trendDays = Math.min(
      180,
      Math.max(7, Number(searchParams.get("days") ?? 30) || 30),
    );

    const today = utcMidnight();
    const topSelect = {
      id: true,
      name: true,
      registerNo: true,
      department: true,
      leetcodeUsername: true,
      avatarUrl: true,
    };

    const inactiveSetting = await prisma.setting.findUnique({
      where: { key: SETTING_KEYS.INACTIVE_DAYS },
    });
    const inactiveDays =
      Number(inactiveSetting?.value) || INACTIVE_THRESHOLD_DAYS;

    const scopedUserIds = scope.department
      ? (
          await prisma.user.findMany({
            where: deptWhere,
            select: { id: true },
          })
        ).map((u) => u.id)
      : undefined;

    const [
      totalUsers,
      students,
      staff,
      invalidProfiles,
      aggregates,
      activeToday,
      solvedTodayAgg,
      topPerformer,
      mostActiveToday,
      longestStreak,
      trendRows,
      departmentRows,
      lastSync,
      inactiveIds,
    ] = await Promise.all([
      prisma.user.count({ where: deptWhere }),
      prisma.user.count({ where: { ...deptWhere, role: "STUDENT" } }),
      prisma.user.count({ where: { ...deptWhere, role: "STAFF" } }),
      prisma.user.count({ where: { ...deptWhere, status: "INVALID_PROFILE" } }),
      prisma.user.aggregate({
        where: deptWhere,
        _avg: {
          totalSolved: true,
          easySolved: true,
          mediumSolved: true,
          hardSolved: true,
          currentStreak: true,
        },
        _sum: {
          totalSolved: true,
          easySolved: true,
          mediumSolved: true,
          hardSolved: true,
        },
        _max: { currentStreak: true },
      }),
      prisma.user.count({ where: { ...deptWhere, todaySolved: { gt: 0 } } }),
      prisma.user.aggregate({
        where: deptWhere,
        _sum: { todaySolved: true },
      }),
      prisma.user.findFirst({
        where: deptWhere,
        orderBy: { totalSolved: "desc" },
        select: { ...topSelect, totalSolved: true },
      }),
      prisma.user.findFirst({
        where: { ...deptWhere, todaySolved: { gt: 0 } },
        orderBy: { todaySolved: "desc" },
        select: { ...topSelect, todaySolved: true },
      }),
      prisma.user.findFirst({
        where: deptWhere,
        orderBy: { currentStreak: "desc" },
        select: { ...topSelect, currentStreak: true },
      }),
      prisma.dailySnapshot.groupBy({
        by: ["date"],
        where: { date: { gte: daysAgo(trendDays - 1) }, ...snapshotDeptWhere },
        _sum: { todaySolved: true, totalSolved: true },
        _count: { _all: true },
        orderBy: { date: "asc" },
      }),
      prisma.user.groupBy({
        by: ["department"],
        where: deptWhere,
        _count: { _all: true },
        _sum: { totalSolved: true },
        _avg: { totalSolved: true },
        orderBy: { department: "asc" },
      }),
      prisma.syncLog.findFirst({ orderBy: { startedAt: "desc" } }),
      findInactiveUserIds(inactiveDays, scope.department),
    ]);

    // Active-user counts per day need a second pass: groupBy cannot express
    // "count rows where todaySolved > 0" alongside the sums above.
    const activePerDay = await prisma.dailySnapshot.groupBy({
      by: ["date"],
      where: {
        date: { gte: daysAgo(trendDays - 1) },
        todaySolved: { gt: 0 },
        ...snapshotDeptWhere,
      },
      _count: { _all: true },
    });
    const activeMap = new Map(
      activePerDay.map((row) => [
        row.date.toISOString().slice(0, 10),
        row._count._all,
      ]),
    );

    const [weekSolved, prevWeekSolved, monthSolved, prevMonthSolved] =
      scope.department && (!scopedUserIds || scopedUserIds.length === 0)
        ? [0, 0, 0, 0]
        : await Promise.all([
            solvedBetween(daysAgo(6), today, scopedUserIds),
            solvedBetween(daysAgo(13), daysAgo(7), scopedUserIds),
            solvedBetween(daysAgo(29), today, scopedUserIds),
            solvedBetween(daysAgo(59), daysAgo(30), scopedUserIds),
          ]);

    const trend = trendRows.map((row) => {
      const date = row.date.toISOString().slice(0, 10);
      return {
        date,
        solved: row._sum.todaySolved ?? 0,
        activeUsers: activeMap.get(date) ?? 0,
        cumulative: row._sum.totalSolved ?? 0,
      };
    });

    // Normalize & merge department rows so all 7 official departments always
    // appear (including zero-student AIML & MECH), with no duplicate aliases.
    const deptBucketMap = new Map<string, { users: number; total: number }>();
    for (const row of departmentRows) {
      const canonical = normalizeDepartment(row.department);
      if (!canonical) continue;
      const existing = deptBucketMap.get(canonical) ?? { users: 0, total: 0 };
      existing.users += row._count._all;
      existing.total += row._sum.totalSolved ?? 0;
      deptBucketMap.set(canonical, existing);
    }

    const orderedDepartments =
      scope.isScoped && scope.department
        ? [scope.department]
        : dedupeOfficialDepartments(
            [...OFFICIAL_DEPARTMENT_CODES, ...deptBucketMap.keys()],
            { includeAllOfficial: true, includeUnknown: true },
          );

    const departments = orderedDepartments.map((department) => {
      const entry = deptBucketMap.get(department) ?? { users: 0, total: 0 };
      return {
        department,
        users: entry.users,
        total: entry.total,
        average:
          entry.users > 0
            ? Math.round((entry.total / entry.users) * 10) / 10
            : 0,
      };
    });

    return ok({
      totals: {
        users: totalUsers,
        students,
        staff,
        activeToday,
        solvedToday: solvedTodayAgg._sum.todaySolved ?? 0,
        highestStreak: aggregates._max.currentStreak ?? 0,
        inactiveUsers: inactiveIds.length,
        invalidProfiles,
        problemsSolved: aggregates._sum.totalSolved ?? 0,
      },
      averages: {
        total: aggregates._avg.totalSolved ?? 0,
        easy: aggregates._avg.easySolved ?? 0,
        medium: aggregates._avg.mediumSolved ?? 0,
        hard: aggregates._avg.hardSolved ?? 0,
        streak: aggregates._avg.currentStreak ?? 0,
      },
      difficulty: {
        easy: aggregates._sum.easySolved ?? 0,
        medium: aggregates._sum.mediumSolved ?? 0,
        hard: aggregates._sum.hardSolved ?? 0,
      },
      growth: {
        weekly: growth(weekSolved, prevWeekSolved),
        monthly: growth(monthSolved, prevMonthSolved),
        weeklySolved: weekSolved,
        monthlySolved: monthSolved,
      },
      topPerformer: toTopUser(topPerformer, topPerformer?.totalSolved),
      mostActiveToday: toTopUser(mostActiveToday, mostActiveToday?.todaySolved),
      longestStreak: toTopUser(longestStreak, longestStreak?.currentStreak),
      trend,
      departments,
      lastSync: lastSync
        ? {
            at: (lastSync.finishedAt ?? lastSync.startedAt).toISOString(),
            status: lastSync.status,
            succeeded: lastSync.succeeded,
            failed: lastSync.failed,
            durationMs: lastSync.durationMs,
          }
        : null,
    });
  } catch (error) {
    return handleError(error);
  }
}
