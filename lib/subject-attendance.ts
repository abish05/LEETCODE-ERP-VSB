import type {
  SessionStatus,
  SubjectAttendanceStatus,
} from "@prisma/client";

import type { AttendancePolicy } from "@/lib/attendance-calc";

/**
 * Subject-wise attendance, derived from sessions that were actually conducted.
 *
 * This is deliberately separate from day-level biometric attendance. A student
 * inside the campus gate is not thereby present in a lecture, so campus punches
 * can never produce these numbers.
 */

export interface SessionRecord {
  sessionId: string;
  status: SessionStatus;
  /** Absent entry means the student was not marked for this session. */
  studentStatus?: SubjectAttendanceStatus;
  hasApprovedOd?: boolean;
}

export interface SubjectSummary {
  heldSessions: number;
  /** Sessions excluded because they never took place. */
  notConducted: number;
  attended: number;
  absent: number;
  /** Held sessions with no mark recorded — a data gap, not an absence. */
  unmarked: number;
  percentage: number | null;
  isShort: boolean;
}

/**
 * Only HELD and SUBSTITUTED sessions count. A cancelled or rescheduled class
 * must never count against a student — that is the institution's failure to
 * conduct it, not the student's absence.
 */
export function isConducted(status: SessionStatus): boolean {
  return status === "HELD" || status === "SUBSTITUTED";
}

export function summarizeSubject(
  sessions: readonly SessionRecord[],
  policy: AttendancePolicy,
  options?: { medicalLeaveCountsPresent?: boolean },
): SubjectSummary {
  let held = 0;
  let notConducted = 0;
  let attended = 0;
  let absent = 0;
  let unmarked = 0;

  for (const s of sessions) {
    if (!isConducted(s.status)) {
      notConducted++;
      continue;
    }
    held++;

    if (!s.studentStatus) {
      // Held but never marked. Counted in the denominator — pretending the
      // session did not happen would quietly inflate everyone's percentage —
      // but reported separately so the gap is visible and fixable.
      unmarked++;
      absent++;
      continue;
    }

    const odCounts =
      policy.approvedOdCountsPresent &&
      (s.studentStatus === "ON_DUTY" || s.hasApprovedOd === true);
    const medicalCounts =
      options?.medicalLeaveCountsPresent === true &&
      s.studentStatus === "MEDICAL_LEAVE";

    if (
      s.studentStatus === "PRESENT" ||
      s.studentStatus === "EXCUSED" ||
      odCounts ||
      medicalCounts
    ) {
      attended++;
    } else {
      absent++;
    }
  }

  const percentage =
    held === 0 ? null : Math.round((attended / held) * 10000) / 100;

  return {
    heldSessions: held,
    notConducted,
    attended,
    absent,
    unmarked,
    percentage,
    isShort: percentage !== null && percentage < policy.shortagePercent,
  };
}

/** Roll several subjects into one overall figure for a student. */
export function summarizeAcrossSubjects(
  subjects: ReadonlyArray<{ subjectId: string; summary: SubjectSummary }>,
  // Accepted for symmetry and future use; the threshold was already applied
  // when each subject's summary was computed.
  _policy: AttendancePolicy,
): { overallPercentage: number | null; shortSubjects: string[] } {
  const held = subjects.reduce((n, s) => n + s.summary.heldSessions, 0);
  const attended = subjects.reduce((n, s) => n + s.summary.attended, 0);

  return {
    // Weighted by sessions held, not a mean of percentages — a 2-session
    // subject must not carry the same weight as a 40-session one.
    overallPercentage:
      held === 0 ? null : Math.round((attended / held) * 10000) / 100,
    shortSubjects: subjects
      .filter((s) => s.summary.isShort)
      .map((s) => s.subjectId),
  };
}
