import type { NormalizedRow } from "@/lib/attendance-normalize";

/**
 * Decides whether a finished sync may be published, and what it would write.
 *
 * Two rules from the specification drive everything here:
 *   - a failed or incomplete synchronization must never be published as
 *     complete, and the previously published range stays untouched;
 *   - unmapped rows are still published, but as UNMAPPED, so an unconfirmed
 *     source code is never counted as Present or Absent.
 */

export interface PublicationCandidate extends NormalizedRow {
  department: string;
}

export interface PublicationInput {
  jobId: string;
  dateFrom: string;
  dateTo: string;
  /** Batches the agent said it would send, vs what actually arrived. */
  expectedBatches: number;
  receivedBatches: number;
  /** Rows the agent reported reading from the source. */
  reportedFetched: number;
  candidates: readonly PublicationCandidate[];
  failedRecords: number;
  deviceErrors: number;
}

export type PublicationPlan =
  | {
      ok: true;
      rows: PublicationCandidate[];
      skippedUnresolved: number;
      unmappedCount: number;
      dateFrom: string;
      dateTo: string;
    }
  | { ok: false; reason: string; code: PublicationRefusal };

export type PublicationRefusal =
  | "INCOMPLETE_BATCHES"
  | "ROW_COUNT_MISMATCH"
  | "NOTHING_TO_PUBLISH"
  | "ALL_RECORDS_FAILED";

export function buildPublicationPlan(input: PublicationInput): PublicationPlan {
  if (input.receivedBatches < input.expectedBatches) {
    return {
      ok: false,
      code: "INCOMPLETE_BATCHES",
      reason: `Only ${input.receivedBatches} of ${input.expectedBatches} batches arrived. Nothing published; the previously published range is unchanged.`,
    };
  }

  // Rows that resolved to a student are the only publishable ones; unresolved
  // source codes stay in staging for an administrator to map.
  const resolved = input.candidates.filter((row) => row.userId !== null);

  if (input.reportedFetched > 0 && input.candidates.length === 0) {
    return {
      ok: false,
      code: "ROW_COUNT_MISMATCH",
      reason: `The agent reported ${input.reportedFetched} source rows but none reached staging. Nothing published.`,
    };
  }

  if (input.reportedFetched > 0 && input.failedRecords >= input.reportedFetched) {
    return {
      ok: false,
      code: "ALL_RECORDS_FAILED",
      reason: `All ${input.reportedFetched} source rows failed validation. Nothing published.`,
    };
  }

  if (resolved.length === 0) {
    return {
      ok: false,
      code: "NOTHING_TO_PUBLISH",
      reason:
        "No source row could be matched to a student record. Resolve the mapping errors, then re-run.",
    };
  }

  // Last row wins per (student, date) — a later batch supersedes an earlier
  // reading of the same day.
  const byKey = new Map<string, PublicationCandidate>();
  for (const row of resolved) {
    byKey.set(`${row.userId}|${row.attendanceDate}`, row);
  }

  return {
    ok: true,
    rows: [...byKey.values()],
    skippedUnresolved: input.candidates.length - resolved.length,
    unmappedCount: resolved.filter((r) => r.normalizedStatus === "UNMAPPED").length,
    dateFrom: input.dateFrom,
    dateTo: input.dateTo,
  };
}
