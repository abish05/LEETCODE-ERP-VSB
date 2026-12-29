import type { NormalizedAttendanceStatus } from "@prisma/client";

import { DEFAULT_ATTENDANCE_POLICY, type AttendancePolicy } from "@/lib/attendance-calc";
import { prisma } from "@/lib/prisma";

/**
 * Resolves which attendance policy governs a given cohort on a given date.
 *
 * The point of this module is that "75%" stops being a constant in the code and
 * becomes an institutional decision with an approver and an effective date. A
 * report produced before any policy is approved is explicitly marked
 * provisional, so nobody mistakes an engineering default for a regulation.
 */

export interface ResolvedPolicy {
  policy: AttendancePolicy;
  /** False when no approved policy covers this cohort — report is provisional. */
  isOfficial: boolean;
  source: { id: string; name: string; version: number } | null;
}

/**
 * Most specific match wins: department+year beats department beats institution.
 * Ties break on the later effectiveFrom, then the higher version.
 */
export function pickMostSpecific<
  T extends {
    department: string | null;
    year: string | null;
    effectiveFrom: Date;
    version: number;
  },
>(candidates: readonly T[], department?: string | null, year?: string | null): T | null {
  const applicable = candidates.filter(
    (c) =>
      (c.department === null || c.department === department) &&
      (c.year === null || c.year === year),
  );
  if (applicable.length === 0) return null;

  const specificity = (c: T) => (c.department ? 2 : 0) + (c.year ? 1 : 0);
  return [...applicable].sort(
    (a, b) =>
      specificity(b) - specificity(a) ||
      b.effectiveFrom.getTime() - a.effectiveFrom.getTime() ||
      b.version - a.version,
  )[0];
}

export async function resolveAttendancePolicy(options?: {
  department?: string | null;
  year?: string | null;
  on?: Date;
}): Promise<ResolvedPolicy> {
  const on = options?.on ?? new Date();

  const rows = await prisma.attendancePolicy.findMany({
    where: {
      status: "ACTIVE",
      effectiveFrom: { lte: on },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: on } }],
    },
  });

  const chosen = pickMostSpecific(rows, options?.department, options?.year);

  // No approved policy yet — fall back to the engineering default, but say so.
  if (!chosen) {
    return { policy: DEFAULT_ATTENDANCE_POLICY, isOfficial: false, source: null };
  }

  return {
    isOfficial: true,
    source: { id: chosen.id, name: chosen.name, version: chosen.version },
    policy: {
      presentStatuses: chosen.presentStatuses as NormalizedAttendanceStatus[],
      countableStatuses: chosen.countableStatuses as NormalizedAttendanceStatus[],
      shortagePercent: chosen.minimumPercent,
      approvedOdCountsPresent: chosen.approvedOdCountsPresent,
      halfDayCredit: chosen.halfDayCredit,
    },
  };
}
