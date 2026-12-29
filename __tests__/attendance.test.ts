import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { NormalizedAttendanceStatus } from "@prisma/client";

import {
  buildStatusLookup,
  buildStudentLookup,
  normalizeRows,
  sourceRowHash,
  type SourceAttendanceRow,
  type StatusMappingEntry,
} from "../lib/attendance-normalize";
import {
  DEFAULT_ATTENDANCE_POLICY,
  summarizeAttendance,
  summarizeCohort,
} from "../lib/attendance-calc";
import { buildPublicationPlan } from "../lib/attendance-publish";
import { pickMostSpecific } from "../lib/attendance-policy";
import {
  applyPermissionOverrides,
  OS_OFFICE_ATTENDANCE_BUNDLE,
  PERMISSION_CATALOG,
  DEFAULT_ROLE_PERMISSIONS,
  type RolePermissionEntry,
} from "../lib/permissions";

const MAPPINGS: StatusMappingEntry[] = [
  { sourceCode: "P", normalizedStatus: "PRESENT", isUnmapped: false },
  { sourceCode: "A", normalizedStatus: "ABSENT", isUnmapped: false },
  { sourceCode: "WO", normalizedStatus: "WEEKLY_OFF", isUnmapped: false },
  // Present in the catalogue but not yet confirmed by an administrator.
  { sourceCode: "HP", normalizedStatus: "UNMAPPED", isUnmapped: true },
];

const STUDENTS = [
  { id: "u1", registerNo: "723723104001" },
  { id: "u2", registerNo: "723723104002" },
];

function row(over: Partial<SourceAttendanceRow> = {}): SourceAttendanceRow {
  return {
    sourceEmployeeCode: "723723104001",
    attendanceDate: "2026-12-01",
    originalStatus: "P",
    deviceId: "DEV-01",
    ...over,
  };
}

function normalize(rows: SourceAttendanceRow[], seen?: Set<string>) {
  return normalizeRows(rows, {
    statusLookup: buildStatusLookup(MAPPINGS),
    studentLookup: buildStudentLookup(STUDENTS),
    seenHashes: seen,
  });
}

describe("attendance normalization", () => {
  it("never converts an unknown source code into Present or Absent (K.13)", () => {
    const result = normalize([row({ originalStatus: "ZZ" })]);
    const outcome = result.outcomes[0];
    assert.equal(outcome.kind, "unmapped");
    assert.equal(
      outcome.kind === "unmapped" ? outcome.row.normalizedStatus : null,
      "UNMAPPED",
    );
    assert.deepEqual(result.unknownStatusCodes, ["ZZ"]);
  });

  it("treats a catalogued-but-unconfirmed code as unmapped, not present", () => {
    const result = normalize([row({ originalStatus: "HP" })]);
    assert.equal(result.counts.unmapped, 1);
    assert.equal(result.counts.mapped, 0);
  });

  it("preserves the original eSSL status alongside the normalized one (K.13)", () => {
    const result = normalize([row({ originalStatus: "wo" })]);
    const outcome = result.outcomes[0];
    assert.equal(outcome.kind, "mapped");
    if (outcome.kind !== "mapped") return;
    assert.equal(outcome.row.originalStatus, "wo", "verbatim source code kept");
    assert.equal(outcome.row.normalizedStatus, "WEEKLY_OFF");
  });

  it("does not duplicate attendance when the same export is re-ingested (K.5)", () => {
    const first = normalize([row(), row({ attendanceDate: "2026-12-02" })]);
    assert.equal(first.counts.mapped, 2);
    assert.equal(first.counts.duplicates, 0);

    const seen = new Set(
      first.outcomes.flatMap((o) =>
        o.kind === "mapped" || o.kind === "unmapped" ? [o.row.sourceRowHash] : [],
      ),
    );
    const second = normalize([row(), row({ attendanceDate: "2026-12-02" })], seen);
    assert.equal(second.counts.duplicates, 2);
    assert.equal(second.counts.mapped, 0);
  });

  it("hashes identically regardless of casing and padding", () => {
    assert.equal(
      sourceRowHash(row()),
      sourceRowHash(row({ sourceEmployeeCode: " 723723104001 ", originalStatus: " p " })),
    );
  });

  it("keeps unresolved student codes instead of dropping them", () => {
    const result = normalize([row({ sourceEmployeeCode: "999999999999" })]);
    assert.equal(result.counts.unresolvedStudents, 1);
    const outcome = result.outcomes[0];
    assert.equal(outcome.kind === "mapped" ? outcome.row.userId : "x", null);
  });

  it("fails rows with no code or an unreadable date rather than guessing", () => {
    const result = normalize([
      row({ sourceEmployeeCode: "" }),
      row({ attendanceDate: "01-12-2026" }),
    ]);
    assert.equal(result.counts.failed, 2);
    assert.equal(result.counts.mapped, 0);
  });
});

describe("attendance calculation (K.15)", () => {
  it("excludes unmapped days from both numerator and denominator", () => {
    const s = summarizeAttendance([
      { date: "2026-12-01", normalizedStatus: "PRESENT" },
      { date: "2026-12-02", normalizedStatus: "ABSENT" },
      { date: "2026-12-03", normalizedStatus: "UNMAPPED" },
    ]);
    assert.equal(s.countedDays, 2);
    assert.equal(s.unmappedDays, 1);
    assert.equal(s.percentage, 50);
  });

  it("excludes holidays and weekly offs as non-instructional days", () => {
    const s = summarizeAttendance([
      { date: "2026-12-01", normalizedStatus: "PRESENT" },
      { date: "2026-12-05", normalizedStatus: "WEEKLY_OFF" },
      { date: "2026-12-06", normalizedStatus: "HOLIDAY" },
    ]);
    assert.equal(s.countedDays, 1);
    assert.equal(s.excludedDays, 2);
    assert.equal(s.percentage, 100);
  });

  it("reports no percentage rather than zero when there are no instructional days", () => {
    const s = summarizeAttendance([{ date: "2026-12-05", normalizedStatus: "HOLIDAY" }]);
    assert.equal(s.percentage, null);
    assert.equal(s.isShort, false, "a student with no classes is not short");
  });

  it("counts an approved OD as attended only when policy says so", () => {
    const days = [
      { date: "2026-12-01", normalizedStatus: "ABSENT" as const, hasApprovedOd: true },
      { date: "2026-12-02", normalizedStatus: "PRESENT" as const },
    ];
    assert.equal(summarizeAttendance(days).percentage, 100);
    assert.equal(
      summarizeAttendance(days, {
        ...DEFAULT_ATTENDANCE_POLICY,
        approvedOdCountsPresent: false,
      }).percentage,
      50,
    );
  });

  it("flags shortage against the configured threshold", () => {
    const days = [
      { date: "2026-12-01", normalizedStatus: "PRESENT" as const },
      { date: "2026-12-02", normalizedStatus: "ABSENT" as const },
      { date: "2026-12-03", normalizedStatus: "ABSENT" as const },
    ];
    assert.equal(summarizeAttendance(days).isShort, true);
    assert.equal(
      summarizeAttendance(days, { ...DEFAULT_ATTENDANCE_POLICY, shortagePercent: 30 })
        .isShort,
      false,
    );
  });

  it("rolls a cohort up without letting no-data students skew the average", () => {
    const cohort = summarizeCohort([
      { userId: "u1", days: [{ date: "2026-12-01", normalizedStatus: "PRESENT" }] },
      { userId: "u2", days: [{ date: "2026-12-01", normalizedStatus: "ABSENT" }] },
      { userId: "u3", days: [{ date: "2026-12-05", normalizedStatus: "HOLIDAY" }] },
    ]);
    assert.equal(cohort.averagePercentage, 50);
    assert.equal(cohort.shortageCount, 1);
  });
});

describe("attendance publication (K.6)", () => {
  const candidate = {
    sourceEmployeeCode: "723723104001",
    attendanceDate: "2026-12-01",
    originalStatus: "P",
    normalizedStatus: "PRESENT" as const,
    userId: "u1",
    sourceRowHash: "h1",
    firstPunch: null,
    lastPunch: null,
    deviceId: null,
    department: "CSE",
  };

  const base = {
    jobId: "job1",
    dateFrom: "2026-12-01",
    dateTo: "2026-12-01",
    expectedBatches: 2,
    receivedBatches: 2,
    reportedFetched: 1,
    candidates: [candidate],
    failedRecords: 0,
    deviceErrors: 0,
  };

  it("refuses to publish when batches are missing", () => {
    const plan = buildPublicationPlan({ ...base, receivedBatches: 1 });
    assert.equal(plan.ok, false);
    assert.equal(plan.ok === false ? plan.code : null, "INCOMPLETE_BATCHES");
  });

  it("refuses to publish when every record failed", () => {
    const plan = buildPublicationPlan({
      ...base,
      candidates: [],
      reportedFetched: 5,
      failedRecords: 5,
    });
    assert.equal(plan.ok, false);
  });

  it("refuses when nothing matched a student", () => {
    const plan = buildPublicationPlan({
      ...base,
      candidates: [{ ...candidate, userId: null }],
    });
    assert.equal(plan.ok, false);
    assert.equal(plan.ok === false ? plan.code : null, "NOTHING_TO_PUBLISH");
  });

  it("publishes mapped rows and reports unresolved ones separately", () => {
    const plan = buildPublicationPlan({
      ...base,
      reportedFetched: 2,
      candidates: [candidate, { ...candidate, userId: null, sourceRowHash: "h2" }],
    });
    assert.equal(plan.ok, true);
    if (!plan.ok) return;
    assert.equal(plan.rows.length, 1);
    assert.equal(plan.skippedUnresolved, 1);
  });

  it("lets a later reading supersede an earlier one for the same student-day", () => {
    const plan = buildPublicationPlan({
      ...base,
      reportedFetched: 2,
      candidates: [
        candidate,
        { ...candidate, normalizedStatus: "ABSENT", sourceRowHash: "h2" },
      ],
    });
    assert.equal(plan.ok, true);
    if (!plan.ok) return;
    assert.equal(plan.rows.length, 1);
    assert.equal(plan.rows[0].normalizedStatus, "ABSENT");
  });

  it("still publishes unmapped days, counted and reported", () => {
    const plan = buildPublicationPlan({
      ...base,
      candidates: [{ ...candidate, normalizedStatus: "UNMAPPED" }],
    });
    assert.equal(plan.ok, true);
    if (!plan.ok) return;
    assert.equal(plan.unmappedCount, 1);
  });
});

describe("OS Office attendance bundle (K.1–K.3, K.11)", () => {
  it("every bundle key exists in the permission catalogue", () => {
    const keys = new Set(PERMISSION_CATALOG.map((p) => p.key));
    for (const key of OS_OFFICE_ATTENDANCE_BUNDLE) {
      assert.ok(keys.has(key), `${key} missing from PERMISSION_CATALOG`);
    }
  });

  it("grants SUPER_ADMIN and ADMIN the ability to sync the whole college", () => {
    for (const role of ["SUPER_ADMIN", "ADMIN"] as const) {
      assert.equal(DEFAULT_ROLE_PERMISSIONS[role]["attendance.sync_execute"].granted, true);
      assert.equal(DEFAULT_ROLE_PERMISSIONS[role]["attendance.publish"].granted, true);
    }
  });

  it("does not let Principal, HOD or Staff sync or publish by default", () => {
    for (const role of ["PRINCIPAL", "HOD", "STAFF"] as const) {
      assert.equal(DEFAULT_ROLE_PERMISSIONS[role]["attendance.sync_execute"].granted, false);
      assert.equal(DEFAULT_ROLE_PERMISSIONS[role]["attendance.publish"].granted, false);
      assert.equal(DEFAULT_ROLE_PERMISSIONS[role]["attendance.read"].granted, true);
    }
  });

  it("scopes HOD to department and class staff to assigned classes (K.8, K.9)", () => {
    assert.equal(DEFAULT_ROLE_PERMISSIONS.HOD["attendance.read"].scope, "DEPARTMENT");
    assert.equal(DEFAULT_ROLE_PERMISSIONS.STAFF["attendance.read"].scope, "ASSIGNED");
    assert.equal(
      DEFAULT_ROLE_PERMISSIONS.PRINCIPAL["attendance.read"].scope,
      "INSTITUTION",
    );
  });

  it("an override grants the bundle without touching the base role", () => {
    const roleMap = new Map<string, RolePermissionEntry>(
      Object.entries(DEFAULT_ROLE_PERMISSIONS.STAFF),
    );
    const merged = applyPermissionOverrides(
      roleMap,
      OS_OFFICE_ATTENDANCE_BUNDLE.map((key) => ({
        key,
        granted: true,
        scope: "INSTITUTION" as const,
      })),
    );
    assert.equal(merged.get("attendance.sync_execute")?.granted, true);
    assert.equal(merged.get("attendance.sync_execute")?.scope, "INSTITUTION");
    // The shared role map must not be mutated.
    assert.equal(roleMap.get("attendance.sync_execute")?.granted, false);
    // And the override must not widen anything outside the bundle.
    assert.equal(merged.get("roles.manage")?.granted, false);
    assert.equal(merged.get("permissions.manage")?.granted, false);
  });

  it("ignores revoked and expired overrides", () => {
    const roleMap = new Map<string, RolePermissionEntry>(
      Object.entries(DEFAULT_ROLE_PERMISSIONS.STAFF),
    );
    const now = new Date("2026-12-28T00:00:00Z");
    const merged = applyPermissionOverrides(
      roleMap,
      [
        {
          key: "attendance.sync_execute",
          granted: true,
          scope: "INSTITUTION",
          revokedAt: new Date("2026-12-01T00:00:00Z"),
        },
        {
          key: "attendance.publish",
          granted: true,
          scope: "INSTITUTION",
          expiresAt: new Date("2026-12-27T00:00:00Z"),
        },
      ],
      now,
    );
    assert.equal(merged.get("attendance.sync_execute")?.granted, false);
    assert.equal(merged.get("attendance.publish")?.granted, false);
  });
});

describe("attendance policy resolution (M3)", () => {
  const base = { effectiveFrom: new Date("2026-06-01"), version: 1 };

  it("prefers department+year over department over institution-wide", () => {
    const rows = [
      { ...base, name: "institution", department: null, year: null },
      { ...base, name: "cse", department: "CSE", year: null },
      { ...base, name: "cse-y3", department: "CSE", year: "3" },
    ];
    assert.equal(pickMostSpecific(rows, "CSE", "3")?.name, "cse-y3");
    assert.equal(pickMostSpecific(rows, "CSE", "1")?.name, "cse");
    assert.equal(pickMostSpecific(rows, "ECE", "3")?.name, "institution");
  });

  it("ignores policies scoped to a different cohort", () => {
    const rows = [{ ...base, name: "ece-only", department: "ECE", year: null }];
    assert.equal(pickMostSpecific(rows, "CSE", "3"), null);
  });

  it("breaks ties on the later effective date, then the higher version", () => {
    const rows = [
      { name: "old", department: "CSE", year: null, effectiveFrom: new Date("2026-01-01"), version: 9 },
      { name: "new", department: "CSE", year: null, effectiveFrom: new Date("2026-06-01"), version: 1 },
    ];
    assert.equal(pickMostSpecific(rows, "CSE", null)?.name, "new");

    const sameDate = [
      { name: "v1", department: "CSE", year: null, effectiveFrom: new Date("2026-06-01"), version: 1 },
      { name: "v2", department: "CSE", year: null, effectiveFrom: new Date("2026-06-01"), version: 2 },
    ];
    assert.equal(pickMostSpecific(sameDate, "CSE", null)?.name, "v2");
  });

  it("returns nothing when no policy has been approved at all", () => {
    assert.equal(pickMostSpecific([], "CSE", "3"), null);
  });
});

describe("half-day credit (eSSL HP)", () => {
  const days = (statuses: readonly NormalizedAttendanceStatus[]) =>
    statuses.map((normalizedStatus, i) => ({
      date: `2026-12-${String(i + 1).padStart(2, "0")}`,
      normalizedStatus,
    }));

  it("credits a half-day as half a day, not a whole one", () => {
    // 1 present + 1 half + 2 absent over 4 instructional days = 1.5 / 4.
    const s = summarizeAttendance(days(["PRESENT", "HALF_DAY", "ABSENT", "ABSENT"]));
    assert.equal(s.countedDays, 4);
    assert.equal(s.presentDays, 1.5);
    assert.equal(s.absentDays, 2.5);
    assert.equal(s.halfDays, 1);
    assert.equal(s.percentage, 37.5);
  });

  it("does not let a half-day lift a student over the shortage threshold", () => {
    // The regression this fixes: as PRESENT these four days read 75% and
    // cleared the threshold. As HALF_DAY they are 62.5% and still short.
    const asHalf = summarizeAttendance(days(["PRESENT", "PRESENT", "HALF_DAY", "ABSENT"]));
    assert.equal(asHalf.percentage, 62.5);
    assert.equal(asHalf.isShort, true);

    const asFull = summarizeAttendance(days(["PRESENT", "PRESENT", "PRESENT", "ABSENT"]));
    assert.equal(asFull.percentage, 75);
    assert.equal(asFull.isShort, false);
  });

  it("honours a policy that credits half-days differently", () => {
    const full = { ...DEFAULT_ATTENDANCE_POLICY, halfDayCredit: 1 };
    assert.equal(summarizeAttendance(days(["HALF_DAY", "ABSENT"]), full).percentage, 50);

    const none = { ...DEFAULT_ATTENDANCE_POLICY, halfDayCredit: 0 };
    assert.equal(summarizeAttendance(days(["HALF_DAY", "ABSENT"]), none).percentage, 0);
  });

  it("clamps a nonsensical credit instead of trusting it", () => {
    // A credit above 1 would make a half-day outscore a full day; below 0 would
    // subtract attendance the student earned. Both are clamped.
    const over = { ...DEFAULT_ATTENDANCE_POLICY, halfDayCredit: 5 };
    assert.equal(summarizeAttendance(days(["HALF_DAY", "ABSENT"]), over).percentage, 50);

    const under = { ...DEFAULT_ATTENDANCE_POLICY, halfDayCredit: -3 };
    assert.equal(summarizeAttendance(days(["HALF_DAY", "ABSENT"]), under).percentage, 0);
  });

  it("restores the full day when an approved OD covers a half-day", () => {
    const s = summarizeAttendance([
      { date: "2026-12-01", normalizedStatus: "HALF_DAY", hasApprovedOd: true },
      { date: "2026-12-02", normalizedStatus: "ABSENT" },
    ]);
    assert.equal(s.presentDays, 1);
    assert.equal(s.percentage, 50);
  });

  it("keeps presentDays and absentDays reconciling with countedDays", () => {
    const s = summarizeAttendance(
      days(["PRESENT", "HALF_DAY", "HALF_DAY", "ABSENT", "HOLIDAY", "UNMAPPED"]),
    );
    assert.equal(s.countedDays, 4);
    assert.equal(s.presentDays + s.absentDays, s.countedDays);
    assert.equal(s.halfDays, 2);
    assert.equal(s.excludedDays, 1);
    assert.equal(s.unmappedDays, 1);
  });
});

describe("attendance identity: the ID card number is the biometric code", () => {
  const lookup = (
    students: Array<{ id: string; registerNo: string; idCardNo?: string | null }>,
  ) => buildStudentLookup(students);

  it("resolves a device code against the ID card number", () => {
    const m = lookup([
      { id: "u1", registerNo: "723723104001", idCardNo: "VSB23CS001" },
    ]);
    assert.equal(m.get("VSB23CS001"), "u1");
  });

  it("matches case-insensitively and ignores surrounding whitespace", () => {
    const m = lookup([
      { id: "u1", registerNo: "723723104001", idCardNo: "  vsb23cs001 " },
    ]);
    assert.equal(m.get("VSB23CS001"), "u1");
  });

  it("falls back to the register number while no card is recorded", () => {
    const m = lookup([{ id: "u1", registerNo: "723723104001", idCardNo: null }]);
    assert.equal(m.get("723723104001"), "u1");
  });

  it("stops using the register number once a card is on file", () => {
    // Their real device code is known and is a different string, so a row
    // carrying their register number is a coincidence — crediting it would
    // put one student's attendance on another.
    const m = lookup([
      { id: "u1", registerNo: "723723104001", idCardNo: "VSB23CS001" },
    ]);
    assert.equal(m.get("723723104001"), undefined);
  });

  it("an ID card number always beats another person's register number", () => {
    const m = lookup([
      { id: "owner", registerNo: "999", idCardNo: "723723104001" },
      { id: "other", registerNo: "723723104001", idCardNo: null },
    ]);
    assert.equal(m.get("723723104001"), "owner");
  });

  it("the same holds whichever order the rows arrive in", () => {
    const m = lookup([
      { id: "other", registerNo: "723723104001", idCardNo: null },
      { id: "owner", registerNo: "999", idCardNo: "723723104001" },
    ]);
    assert.equal(m.get("723723104001"), "owner");
  });

  it("a blank card number is not a key", () => {
    const m = lookup([{ id: "u1", registerNo: "723723104001", idCardNo: "   " }]);
    assert.equal(m.get("   "), undefined);
    assert.equal(m.get(""), undefined);
    assert.equal(m.get("723723104001"), "u1");
  });

  it("an unknown device code resolves to nobody rather than to someone", () => {
    const m = lookup([
      { id: "u1", registerNo: "723723104001", idCardNo: "VSB23CS001" },
    ]);
    assert.equal(m.get("VSB99XX999"), undefined);
  });
});
