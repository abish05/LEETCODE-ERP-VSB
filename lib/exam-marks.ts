import type { MarkStatus } from "@prisma/client";

/**
 * Internal assessment aggregation and the rules guarding publication.
 *
 * Two rules drive everything here:
 *   - an absent student is not a student who scored zero, and the two must not
 *     be averaged together;
 *   - a mark is published only after somebody other than the enterer has
 *     verified it.
 */

export interface MarkRecord {
  userId: string;
  marksObtained: number | null;
  isAbsent: boolean;
  status: MarkStatus;
}

export interface ExamDefinition {
  examId: string;
  maxMarks: number;
  weightage: number;
}

export interface MarkValidation {
  ok: boolean;
  errors: Array<{ userId: string; reason: string }>;
}

/** Marks must be present, numeric and within range before submission. */
export function validateMarks(
  marks: readonly MarkRecord[],
  exam: Pick<ExamDefinition, "maxMarks">,
): MarkValidation {
  const errors: MarkValidation["errors"] = [];

  for (const m of marks) {
    if (m.isAbsent) {
      if (m.marksObtained !== null) {
        errors.push({
          userId: m.userId,
          reason: "A student marked absent cannot also carry a score.",
        });
      }
      continue;
    }
    if (m.marksObtained === null) {
      errors.push({ userId: m.userId, reason: "No mark entered." });
      continue;
    }
    if (!Number.isFinite(m.marksObtained)) {
      errors.push({ userId: m.userId, reason: "Mark is not a number." });
      continue;
    }
    if (m.marksObtained < 0) {
      errors.push({ userId: m.userId, reason: "Mark cannot be negative." });
      continue;
    }
    if (m.marksObtained > exam.maxMarks) {
      errors.push({
        userId: m.userId,
        reason: `Mark exceeds the maximum of ${exam.maxMarks}.`,
      });
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Separation of duties: whoever entered a mark may not verify it.
 * Without this, "verified" means nothing.
 */
export function canVerify(params: {
  enteredById: string | null;
  verifierId: string;
  status: MarkStatus;
}): { allowed: boolean; reason?: string } {
  if (params.status !== "SUBMITTED") {
    return { allowed: false, reason: `Marks are ${params.status}, not SUBMITTED.` };
  }
  if (params.enteredById && params.enteredById === params.verifierId) {
    return {
      allowed: false,
      reason: "Marks must be verified by someone other than the person who entered them.",
    };
  }
  return { allowed: true };
}

export interface ExamStatistics {
  entered: number;
  absent: number;
  /** Students with no mark and not marked absent — the exam is incomplete. */
  missing: number;
  average: number | null;
  highest: number | null;
  lowest: number | null;
  passCount: number | null;
}

/**
 * Absent students are excluded from the average entirely. Treating an absence
 * as a zero would understate the cohort and misrepresent the individual.
 */
export function examStatistics(
  marks: readonly MarkRecord[],
  exam: Pick<ExamDefinition, "maxMarks">,
  passPercent?: number,
): ExamStatistics {
  const scored = marks
    .filter((m) => !m.isAbsent && m.marksObtained !== null)
    .map((m) => m.marksObtained as number);

  const absent = marks.filter((m) => m.isAbsent).length;
  const missing = marks.filter(
    (m) => !m.isAbsent && m.marksObtained === null,
  ).length;

  if (scored.length === 0) {
    return {
      entered: 0,
      absent,
      missing,
      average: null,
      highest: null,
      lowest: null,
      passCount: null,
    };
  }

  const sum = scored.reduce((a, b) => a + b, 0);
  const threshold =
    passPercent === undefined ? null : (passPercent / 100) * exam.maxMarks;

  return {
    entered: scored.length,
    absent,
    missing,
    average: Math.round((sum / scored.length) * 100) / 100,
    highest: Math.max(...scored),
    lowest: Math.min(...scored),
    passCount:
      threshold === null ? null : scored.filter((s) => s >= threshold).length,
  };
}

/**
 * Weighted internal total across several assessments, normalised to 100.
 * Returns null when no verified assessment exists — an unassessed student has
 * no internal mark, which is not the same as a mark of zero.
 */
export function internalTotal(
  entries: ReadonlyArray<{ exam: ExamDefinition; mark: MarkRecord }>,
): number | null {
  const usable = entries.filter(
    (e) =>
      (e.mark.status === "VERIFIED" || e.mark.status === "PUBLISHED") &&
      e.exam.weightage > 0,
  );
  if (usable.length === 0) return null;

  const totalWeight = usable.reduce((n, e) => n + e.exam.weightage, 0);
  if (totalWeight <= 0) return null;

  const earned = usable.reduce((n, e) => {
    // An absence contributes nothing but still consumes its weight, which is
    // the conventional treatment for a missed internal assessment.
    const score = e.mark.isAbsent ? 0 : (e.mark.marksObtained ?? 0);
    return n + (score / e.exam.maxMarks) * e.exam.weightage;
  }, 0);

  return Math.round((earned / totalWeight) * 10000) / 100;
}

/**
 * Grade lookup from the regulation's own bands. Deliberately has no fallback:
 * if the university has not supplied bands, no grade is produced.
 */
export interface GradeBand {
  grade: string;
  min: number;
  max: number;
  point: number;
}

export function gradeFor(
  percentage: number,
  bands: readonly GradeBand[] | null | undefined,
): GradeBand | null {
  if (!bands || bands.length === 0) return null;
  return (
    bands.find((b) => percentage >= b.min && percentage <= b.max) ?? null
  );
}
