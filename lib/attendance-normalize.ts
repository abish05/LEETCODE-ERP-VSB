import { createHash } from "node:crypto";

import type { NormalizedAttendanceStatus } from "@prisma/client";

/**
 * Pure normalization layer for biometric attendance.
 *
 * Deliberately free of Prisma and I/O so the rules that decide what a student's
 * attendance *means* can be tested directly. The governing constraint, from the
 * specification: an unrecognised source code is never silently turned into
 * Present or Absent — it becomes UNMAPPED and is reported for an administrator
 * to map.
 */

/** One row as the agent read it out of eTimeTrackLite. */
export interface SourceAttendanceRow {
  sourceEmployeeCode: string;
  sourceName?: string | null;
  sourceDepartment?: string | null;
  /** `YYYY-MM-DD`. */
  attendanceDate: string;
  /** Verbatim eSSL code, e.g. "P", "A", "WO". */
  originalStatus: string;
  firstPunch?: string | null;
  lastPunch?: string | null;
  deviceId?: string | null;
  workedHours?: string | null;
}

export interface StatusMappingEntry {
  sourceCode: string;
  normalizedStatus: NormalizedAttendanceStatus;
  isUnmapped: boolean;
}

export type RowOutcome =
  | { kind: "mapped"; row: NormalizedRow }
  | { kind: "duplicate"; sourceRowHash: string; reason: string }
  | { kind: "unmapped"; row: NormalizedRow; reason: string }
  | { kind: "failed"; sourceEmployeeCode: string; reason: string };

export interface NormalizedRow {
  sourceEmployeeCode: string;
  attendanceDate: string;
  originalStatus: string;
  normalizedStatus: NormalizedAttendanceStatus;
  userId: string | null;
  sourceRowHash: string;
  firstPunch: string | null;
  lastPunch: string | null;
  deviceId: string | null;
}

export interface NormalizeResult {
  outcomes: RowOutcome[];
  counts: {
    fetched: number;
    mapped: number;
    duplicates: number;
    unmapped: number;
    failed: number;
    unresolvedStudents: number;
  };
  /** Distinct source codes with no mapping — surfaced for the admin to map. */
  unknownStatusCodes: string[];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Stable identity of a source row. Re-ingesting the same export must not
 * create a second attendance record, so the hash covers exactly the fields
 * that make a row the same observation.
 */
export function sourceRowHash(row: SourceAttendanceRow): string {
  return createHash("sha256")
    .update(
      [
        row.sourceEmployeeCode.trim().toUpperCase(),
        row.attendanceDate.trim(),
        row.originalStatus.trim().toUpperCase(),
        (row.deviceId ?? "").trim(),
      ].join("|"),
    )
    .digest("hex");
}

/** eSSL codes are matched case-insensitively and whitespace-trimmed. */
export function buildStatusLookup(
  mappings: readonly StatusMappingEntry[],
): Map<string, StatusMappingEntry> {
  const lookup = new Map<string, StatusMappingEntry>();
  for (const entry of mappings) {
    lookup.set(entry.sourceCode.trim().toUpperCase(), entry);
  }
  return lookup;
}

/**
 * Resolves an eSSL employee code to a user.
 *
 * **The ID card number is the biometric code** — that is what the devices
 * enrol people under, so it is the authoritative key.
 *
 * The register number is accepted as a fallback, but only for people who have
 * no ID card number on file. Two rules make that safe:
 *
 *  - An ID card number always wins. A code that is one person's card can
 *    never be claimed by another person's register number.
 *  - Once someone's card number is known, their register number stops being a
 *    key for them. Their real code is on record and it is a different string,
 *    so a device row carrying their register number is a coincidence, not
 *    them — and crediting it would put one student's attendance on another.
 *
 * The fallback exists because the card numbers are still being collected. As
 * the column fills in, it narrows to nothing on its own.
 *
 * Compared case-insensitively with surrounding whitespace removed, because
 * device exports are consistent about neither.
 */
export function buildStudentLookup(
  students: ReadonlyArray<{
    id: string;
    registerNo: string;
    idCardNo?: string | null;
  }>,
): Map<string, string> {
  const lookup = new Map<string, string>();

  // Pass 1: register numbers, for people with no card number recorded.
  for (const s of students) {
    if (s.idCardNo?.trim()) continue;
    const key = s.registerNo.trim().toUpperCase();
    if (key) lookup.set(key, s.id);
  }

  // Pass 2: card numbers, overwriting any register number that collides.
  for (const s of students) {
    const key = s.idCardNo?.trim().toUpperCase();
    if (key) lookup.set(key, s.id);
  }

  return lookup;
}

export function normalizeRows(
  rows: readonly SourceAttendanceRow[],
  options: {
    statusLookup: Map<string, StatusMappingEntry>;
    studentLookup: Map<string, string>;
    /** Hashes already stored for this job, so re-pushed batches are skipped. */
    seenHashes?: Set<string>;
  },
): NormalizeResult {
  const seen = new Set(options.seenHashes ?? []);
  const outcomes: RowOutcome[] = [];
  const unknownCodes = new Set<string>();
  let mapped = 0;
  let duplicates = 0;
  let unmapped = 0;
  let failed = 0;
  let unresolvedStudents = 0;

  for (const row of rows) {
    const code = row.sourceEmployeeCode?.trim();
    if (!code) {
      failed++;
      outcomes.push({
        kind: "failed",
        sourceEmployeeCode: "",
        reason: "Source row has no employee/student code",
      });
      continue;
    }
    if (!ISO_DATE.test(row.attendanceDate?.trim() ?? "")) {
      failed++;
      outcomes.push({
        kind: "failed",
        sourceEmployeeCode: code,
        reason: `Unreadable attendance date "${row.attendanceDate}"`,
      });
      continue;
    }

    const hash = sourceRowHash(row);
    if (seen.has(hash)) {
      duplicates++;
      outcomes.push({
        kind: "duplicate",
        sourceRowHash: hash,
        reason: "Identical source row already ingested",
      });
      continue;
    }
    seen.add(hash);

    const rawStatus = (row.originalStatus ?? "").trim();
    const mapping = options.statusLookup.get(rawStatus.toUpperCase());
    const userId = options.studentLookup.get(code.toUpperCase()) ?? null;
    if (!userId) unresolvedStudents++;

    const normalized: NormalizedRow = {
      sourceEmployeeCode: code,
      attendanceDate: row.attendanceDate.trim(),
      // Preserved verbatim for reconciliation against the source report.
      originalStatus: rawStatus,
      normalizedStatus:
        mapping && !mapping.isUnmapped ? mapping.normalizedStatus : "UNMAPPED",
      userId,
      sourceRowHash: hash,
      firstPunch: row.firstPunch ?? null,
      lastPunch: row.lastPunch ?? null,
      deviceId: row.deviceId ?? null,
    };

    if (!mapping || mapping.isUnmapped) {
      if (rawStatus) unknownCodes.add(rawStatus.toUpperCase());
      unmapped++;
      outcomes.push({
        kind: "unmapped",
        row: normalized,
        reason: rawStatus
          ? `Source status "${rawStatus}" has no confirmed mapping`
          : "Source row has no status code",
      });
      continue;
    }

    mapped++;
    outcomes.push({ kind: "mapped", row: normalized });
  }

  return {
    outcomes,
    counts: {
      fetched: rows.length,
      mapped,
      duplicates,
      unmapped,
      failed,
      unresolvedStudents,
    },
    unknownStatusCodes: [...unknownCodes].sort(),
  };
}
