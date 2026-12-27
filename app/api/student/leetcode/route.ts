import type { NextRequest } from "next/server";

import { handleError, ok } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireStudent } from "@/lib/student-auth";
import { daysAgo, utcMidnight } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** GET /api/student/leetcode — own LeetCode stats & DailySnapshot history only. */
export async function GET(request: NextRequest) {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const range = Math.min(365, Math.max(7, Number(searchParams.get("days") ?? 90) || 90));
    const today = utcMidnight();

    const [snapshots, weekSum, monthSum, deptRank, deptTotal] = await Promise.all([
      prisma.dailySnapshot.findMany({
        where: { userId: student.userId, date: { gte: daysAgo(range) } },
        orderBy: { date: "asc" },
        select: {
          date: true,
          totalSolved: true,
          easySolved: true,
          mediumSolved: true,
          hardSolved: true,
          todaySolved: true,
          currentStreak: true,
          ranking: true,
          contestRating: true,
        },
      }),
      prisma.dailySnapshot.aggregate({
        _sum: { todaySolved: true },
        where: { userId: student.userId, date: { gte: daysAgo(6), lte: today } },
      }),
      prisma.dailySnapshot.aggregate({
        _sum: { todaySolved: true },
        where: { userId: student.userId, date: { gte: daysAgo(29), lte: today } },
      }),
      prisma.user.count({
        where: {
          department: student.department,
          totalSolved: { gt: student.totalSolved },
        },
      }),
      prisma.user.count({ where: { department: student.department } }),
    ]);

    return ok({
      leetcodeUsername: student.leetcodeUsername,
      stats: {
        totalSolved: student.totalSolved,
        easySolved: student.easySolved,
        mediumSolved: student.mediumSolved,
        hardSolved: student.hardSolved,
        todaySolved: student.todaySolved,
        currentStreak: student.currentStreak,
        maxStreak: student.maxStreak,
        ranking: student.ranking,
        contestRating: student.contestRating,
        contestsCount: student.contestsCount,
        totalActiveDays: student.totalActiveDays,
        acceptanceRate: student.acceptanceRate,
        lastSyncedAt: student.lastSyncedAt?.toISOString() ?? null,
      },
      periods: {
        today: student.todaySolved,
        week: weekSum._sum.todaySolved ?? 0,
        month: monthSum._sum.todaySolved ?? 0,
      },
      departmentRank: {
        rank: deptRank + 1,
        outOf: deptTotal,
        department: student.department,
      },
      snapshots: snapshots.map((s) => ({
        ...s,
        date: s.date.toISOString().slice(0, 10),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}
