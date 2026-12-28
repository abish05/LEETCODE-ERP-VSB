import type { NextRequest } from "next/server";

import { handleError, ok } from "@/lib/api";
import { summarizeAttendance, type AttendanceDayInput } from "@/lib/attendance-calc";
import { resolveAttendancePolicy } from "@/lib/attendance-policy";
import { prisma } from "@/lib/prisma";
import { requireStudent } from "@/lib/student-auth";

export const dynamic = "force-dynamic";

/**
 * GET /api/student/attendance — the signed-in student's own attendance only.
 *
 * Every query is pinned to `student.userId`, so there is no parameter a student
 * could supply to read somebody else's record. Biometric device identifiers are
 * deliberately not returned.
 */
export async function GET(request: NextRequest) {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const sp = new URL(request.url).searchParams;
    const month = sp.get("month"); // YYYY-MM

    const now = new Date(Date.now() + 5.5 * 3600_000);
    const anchor = month && /^\d{4}-\d{2}$/.test(month) ? month : now.toISOString().slice(0, 7);
    const [y, m] = anchor.split("-").map(Number);
    const monthStart = new Date(Date.UTC(y, m - 1, 1));
    const monthEnd = new Date(Date.UTC(y, m, 0));
    // Academic-year window for the headline percentage (June → May in India).
    const yearStart = new Date(Date.UTC(now.getUTCMonth() + 1 >= 6 ? y : y - 1, 5, 1));

    const [monthRows, yearRows, lastPublished] = await Promise.all([
      prisma.attendanceDaily.findMany({
        where: { userId: student.userId, date: { gte: monthStart, lte: monthEnd } },
        orderBy: { date: "asc" },
        select: {
          date: true,
          normalizedStatus: true,
          originalStatus: true,
          odRequestId: true,
          odRequest: { select: { eventName: true, status: true } },
        },
      }),
      prisma.attendanceDaily.findMany({
        where: { userId: student.userId, date: { gte: yearStart } },
        select: { date: true, normalizedStatus: true, odRequestId: true },
      }),
      prisma.attendanceSyncJob.findFirst({
        where: { status: { in: ["SUCCESS", "PARTIAL"] } },
        orderBy: { finishedAt: "desc" },
        select: { finishedAt: true },
      }),
    ]);

    const toDays = (
      rows: Array<{ date: Date; normalizedStatus: AttendanceDayInput["normalizedStatus"]; odRequestId: string | null }>,
    ): AttendanceDayInput[] =>
      rows.map((r) => ({
        date: r.date.toISOString().slice(0, 10),
        normalizedStatus: r.normalizedStatus,
        hasApprovedOd: r.odRequestId !== null,
      }));

    const resolved = await resolveAttendancePolicy({
      department: student.department ?? null,
      year: student.year ?? null,
    });
    const monthSummary = summarizeAttendance(toDays(monthRows), resolved.policy);
    const yearSummary = summarizeAttendance(toDays(yearRows), resolved.policy);

    return ok({
      month: anchor,
      lastUpdatedAt: lastPublished?.finishedAt?.toISOString() ?? null,
      policy: {
        shortagePercent: resolved.policy.shortagePercent,
        approvedOdCountsPresent: resolved.policy.approvedOdCountsPresent,
        isOfficial: resolved.isOfficial,
        note: "Days whose source status is not yet confirmed are excluded from this calculation.",
      },
      // Suppress the shortage warning until a policy is actually approved —
      // telling a student they are short against a provisional rule is worse
      // than telling them nothing.
      shortageWarningSuppressed: !resolved.isOfficial,
      monthSummary,
      yearSummary,
      shortageWarning: yearSummary.isShort,
      days: monthRows.map((r) => ({
        date: r.date.toISOString().slice(0, 10),
        status: r.normalizedStatus,
        sourceStatus: r.originalStatus,
        onDuty: r.odRequestId !== null,
        odEvent: r.odRequest?.eventName ?? null,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}
