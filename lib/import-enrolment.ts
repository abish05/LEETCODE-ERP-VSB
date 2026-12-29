import type { Role } from "@prisma/client";

/**
 * Turns imported department/year/section cells into real class membership.
 *
 * The import used to write those three values onto the user and stop there, so
 * `Class` and `ClassMembership` stayed empty and every class-scoped screen — the
 * Class Staff dashboard, HOD roll-ups, a student's own class — had nothing to
 * show. This module closes that gap: it is the only place that decides which
 * class a row belongs to, and it is pure so the decision can be tested without
 * a database.
 *
 * It never guesses. A row that cannot be placed is returned as `skipped` with
 * the reason, so the importer can report it instead of inventing a class.
 */

export interface EnrolmentRow {
  rowNumber: number;
  registerNo: string;
  department: string | null;
  year: string | null;
  section: string | null;
  role: Role | null;
  /** Blank means "the active academic year". */
  academicYear: string | null;
}

export interface AcademicYearRef {
  id: string;
  label: string;
  isActive: boolean;
}

export interface ClassRef {
  id: string;
  academicYearId: string;
  department: string;
  year: number;
  section: string;
}

/** The class a row resolves to, before it is known to exist. */
export interface ClassTarget {
  academicYearId: string;
  department: string;
  year: number;
  section: string;
}

export interface PlannedEnrolment {
  rowNumber: number;
  registerNo: string;
  target: ClassTarget;
  /** "enrol" when the student has no active class, "move" when they change class. */
  kind: "enrol" | "move";
  /** Set on a move: the membership being closed. */
  fromClassId?: string;
}

export interface SkippedEnrolment {
  rowNumber: number;
  registerNo: string;
  reason: string;
}

export interface EnrolmentPlan {
  /** Distinct classes that do not exist yet and must be created first. */
  classesToCreate: Array<ClassTarget & { label: string }>;
  enrolments: PlannedEnrolment[];
  skipped: SkippedEnrolment[];
  summary: {
    enrol: number;
    move: number;
    alreadyCorrect: number;
    skipped: number;
    classesToCreate: number;
  };
}

/** "CSE / Year 4 / Section A" — matches the labels already in the database. */
export function classLabel(target: ClassTarget): string {
  return `${target.department} / Year ${target.year} / Section ${target.section}`;
}

export function classKey(target: ClassTarget): string {
  return [
    target.academicYearId,
    target.department.toUpperCase(),
    target.year,
    target.section.toUpperCase(),
  ].join("|");
}

/** Tolerates "2023-2027", "2023 – 2027" and case differences. */
function normalizeYearLabel(label: string): string {
  return label
    .toLowerCase()
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s*-\s*/g, "-")
    .trim();
}

export function planClassEnrolment(input: {
  rows: readonly EnrolmentRow[];
  academicYears: readonly AcademicYearRef[];
  existingClasses: readonly ClassRef[];
  /** Active membership per student, keyed by upper-cased register number. */
  activeMembershipByRegisterNo: ReadonlyMap<
    string,
    { membershipId: string; classId: string }
  >;
}): EnrolmentPlan {
  const { rows, academicYears, existingClasses, activeMembershipByRegisterNo } = input;

  const activeYear = academicYears.find((y) => y.isActive) ?? null;
  const yearByLabel = new Map(
    academicYears.map((y) => [normalizeYearLabel(y.label), y] as const),
  );

  const classByKey = new Map(existingClasses.map((c) => [classKey(c), c] as const));
  const classById = new Map(existingClasses.map((c) => [c.id, c] as const));

  const classesToCreate = new Map<string, ClassTarget & { label: string }>();
  const enrolments: PlannedEnrolment[] = [];
  const skipped: SkippedEnrolment[] = [];
  let alreadyCorrect = 0;

  for (const row of rows) {
    const skip = (reason: string) =>
      skipped.push({ rowNumber: row.rowNumber, registerNo: row.registerNo, reason });

    // Staff hold no class membership — they are assigned to classes as faculty,
    // which is a different relation entirely.
    if (row.role === "STAFF") continue;

    const missing: string[] = [];
    if (!row.department?.trim()) missing.push("Department");
    if (!row.year?.trim()) missing.push("Year");
    if (!row.section?.trim()) missing.push("Section");
    if (missing.length > 0) {
      skip(`Not enrolled in a class — missing ${missing.join(", ")}`);
      continue;
    }

    const yearNumber = Number.parseInt(row.year!.trim(), 10);
    if (!Number.isInteger(yearNumber) || yearNumber < 1 || yearNumber > 5) {
      skip(`Not enrolled in a class — Year "${row.year}" is not 1–5`);
      continue;
    }

    const resolvedYear = row.academicYear
      ? yearByLabel.get(normalizeYearLabel(row.academicYear))
      : activeYear;

    if (!resolvedYear) {
      skip(
        row.academicYear
          ? `Not enrolled in a class — no academic year named "${row.academicYear}"`
          : "Not enrolled in a class — no active academic year is configured",
      );
      continue;
    }

    const target: ClassTarget = {
      academicYearId: resolvedYear.id,
      department: row.department!.trim().toUpperCase(),
      year: yearNumber,
      section: row.section!.trim().toUpperCase(),
    };
    const key = classKey(target);

    if (!classByKey.has(key) && !classesToCreate.has(key)) {
      classesToCreate.set(key, { ...target, label: classLabel(target) });
    }

    const current = activeMembershipByRegisterNo.get(row.registerNo.toUpperCase());
    if (current) {
      const currentClass = classById.get(current.classId);
      if (currentClass && classKey(currentClass) === key) {
        alreadyCorrect++;
        continue;
      }
      enrolments.push({
        rowNumber: row.rowNumber,
        registerNo: row.registerNo,
        target,
        kind: "move",
        fromClassId: current.classId,
      });
      continue;
    }

    enrolments.push({
      rowNumber: row.rowNumber,
      registerNo: row.registerNo,
      target,
      kind: "enrol",
    });
  }

  return {
    classesToCreate: [...classesToCreate.values()],
    enrolments,
    skipped,
    summary: {
      enrol: enrolments.filter((e) => e.kind === "enrol").length,
      move: enrolments.filter((e) => e.kind === "move").length,
      alreadyCorrect,
      skipped: skipped.length,
      classesToCreate: classesToCreate.size,
    },
  };
}
