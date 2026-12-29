import type { NormalizedAttendanceStatus } from "@prisma/client";

/**
 * Attendance percentage and shortage rules.
 *
 * The college's official calculation rules are not yet confirmed, so the policy
 * is an argument rather than a constant. Nothing here should be treated as the
 * institution's regulation until someone with authority signs off on the policy
 * object being passed in.
 */

export interface AttendancePolicy {
  /** Statuses that count as attended in the numerator. */
  presentStatuses: readonly NormalizedAttendanceStatus[];
  /** Statuses that count in the denominator (i.e. an instructional day). */
  countableStatuses: readonly NormalizedAttendanceStatus[];
  /** Percentage below which a student is short of attendance. */
  shortagePercent: number;
  /** Whether an approved OD day counts as attended. */
  approvedOdCountsPresent: boolean;
  /**
   * Fraction of a day a HALF_DAY status earns, 0..1.
   *
   * eSSL's "HP" is a half-day present. Mapping it to PRESENT would credit a
   * full day and quietly lift a student over the shortage threshold, so it maps
   * to HALF_DAY and earns this fraction instead.
   */
  halfDayCredit: number;
}

/**
 * Conservative default: holidays and weekly offs are not instructional days,
 * and UNMAPPED is excluded from both numerator and denominator so an
 * unconfirmed source code can never move a student's percentage.
 */
export const DEFAULT_ATTENDANCE_POLICY: AttendancePolicy = {
  presentStatuses: ["PRESENT", "ON_DUTY", "HALF_DAY"],
  countableStatuses: ["PRESENT", "ABSENT", "LEAVE", "ON_DUTY", "HALF_DAY"],
  shortagePercent: 75,
  approvedOdCountsPresent: true,
  halfDayCredit: 0.5,
};

export interface AttendanceDayInput {
  date: string;
  normalizedStatus: NormalizedAttendanceStatus;
  /** Set when an approved OD request covers this date. */
  hasApprovedOd?: boolean;
}

export interface AttendanceSummary {
  countedDays: number;
  /** Credit earned, so a half-day contributes halfDayCredit — may be fractional. */
  presentDays: number;
  /** countedDays - presentDays, so the two always reconcile. May be fractional. */
  absentDays: number;
  /** How many of countedDays were half-days, for display and reconciliation. */
  halfDays: number;
  /** Days excluded from the calculation because the source code is unmapped. */
  unmappedDays: number;
  /** Days excluded as non-instructional (holiday / weekly off). */
  excludedDays: number;
  percentage: number | null;
  isShort: boolean;
}

export function summarizeAttendance(
  days: readonly AttendanceDayInput[],
  policy: AttendancePolicy = DEFAULT_ATTENDANCE_POLICY,
): AttendanceSummary {
  const present = new Set(policy.presentStatuses);
  const countable = new Set(policy.countableStatuses);

  // Clamped: a credit above 1 would let a half-day outscore a full day, and a
  // negative one would subtract attendance a student actually earned.
  const halfCredit = Math.min(1, Math.max(0, policy.halfDayCredit));

  let countedDays = 0;
  let credit = 0;
  let halfDays = 0;
  let unmappedDays = 0;
  let excludedDays = 0;

  for (const day of days) {
    if (day.normalizedStatus === "UNMAPPED") {
      unmappedDays++;
      continue;
    }
    if (!countable.has(day.normalizedStatus)) {
      excludedDays++;
      continue;
    }

    countedDays++;
    const odCounts = policy.approvedOdCountsPresent && day.hasApprovedOd === true;

    if (day.normalizedStatus === "HALF_DAY") {
      halfDays++;
      // An approved OD covering a half-day restores the whole day; without one
      // the student keeps only the fraction the policy allows.
      credit += odCounts ? 1 : halfCredit;
      continue;
    }

    if (present.has(day.normalizedStatus) || odCounts) {
      credit += 1;
    }
  }

  // Keep one decimal: a half-day makes whole numbers wrong, and more precision
  // than that is noise.
  const presentDays = Math.round(credit * 10) / 10;
  const absentDays = Math.round((countedDays - credit) * 10) / 10;

  // No instructional days means no percentage — not zero percent.
  const percentage =
    countedDays === 0
      ? null
      : Math.round((credit / countedDays) * 10000) / 100;

  return {
    countedDays,
    presentDays,
    absentDays,
    halfDays,
    unmappedDays,
    excludedDays,
    percentage,
    isShort: percentage !== null && percentage < policy.shortagePercent,
  };
}

/** Per-student roll-up, for class / department / college dashboards. */
export function summarizeCohort(
  perStudent: ReadonlyArray<{ userId: string; days: readonly AttendanceDayInput[] }>,
  policy: AttendancePolicy = DEFAULT_ATTENDANCE_POLICY,
): {
  students: Array<{ userId: string; summary: AttendanceSummary }>;
  averagePercentage: number | null;
  shortageCount: number;
} {
  const students = perStudent.map((entry) => ({
    userId: entry.userId,
    summary: summarizeAttendance(entry.days, policy),
  }));

  const withPercentage = students.filter((s) => s.summary.percentage !== null);
  const averagePercentage =
    withPercentage.length === 0
      ? null
      : Math.round(
          (withPercentage.reduce((sum, s) => sum + (s.summary.percentage ?? 0), 0) /
            withPercentage.length) *
            100,
        ) / 100;

  return {
    students,
    averagePercentage,
    shortageCount: students.filter((s) => s.summary.isShort).length,
  };
}
