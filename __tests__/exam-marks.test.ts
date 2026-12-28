import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  canVerify,
  examStatistics,
  gradeFor,
  internalTotal,
  validateMarks,
  type MarkRecord,
} from "../lib/exam-marks";
import { DEFAULT_ROLE_PERMISSIONS } from "../lib/permissions";

const exam = { maxMarks: 50 };
const mk = (o: Partial<MarkRecord> = {}): MarkRecord => ({
  userId: "u1",
  marksObtained: 40,
  isAbsent: false,
  status: "DRAFT",
  ...o,
});

describe("mark validation", () => {
  it("rejects a mark above the maximum", () => {
    const r = validateMarks([mk({ marksObtained: 51 })], exam);
    assert.equal(r.ok, false);
    assert.match(r.errors[0].reason, /exceeds the maximum/);
  });

  it("rejects negative and non-numeric marks", () => {
    assert.equal(validateMarks([mk({ marksObtained: -1 })], exam).ok, false);
    assert.equal(validateMarks([mk({ marksObtained: NaN })], exam).ok, false);
  });

  it("rejects a missing mark for a student who is not absent", () => {
    const r = validateMarks([mk({ marksObtained: null })], exam);
    assert.equal(r.ok, false);
    assert.match(r.errors[0].reason, /No mark entered/);
  });

  it("rejects a student who is both absent and scored", () => {
    const r = validateMarks([mk({ isAbsent: true, marksObtained: 10 })], exam);
    assert.equal(r.ok, false);
  });

  it("accepts a clean absence and a valid mark", () => {
    assert.equal(
      validateMarks(
        [mk({ isAbsent: true, marksObtained: null }), mk({ marksObtained: 0 })],
        exam,
      ).ok,
      true,
      "zero is a legitimate score",
    );
  });
});

describe("separation of duties", () => {
  it("refuses to let the enterer verify their own marks", () => {
    const r = canVerify({ enteredById: "a1", verifierId: "a1", status: "SUBMITTED" });
    assert.equal(r.allowed, false);
    assert.match(r.reason ?? "", /other than the person who entered/);
  });

  it("allows a different verifier on submitted marks", () => {
    assert.equal(
      canVerify({ enteredById: "a1", verifierId: "a2", status: "SUBMITTED" }).allowed,
      true,
    );
  });

  it("refuses to verify anything not yet submitted", () => {
    assert.equal(
      canVerify({ enteredById: "a1", verifierId: "a2", status: "DRAFT" }).allowed,
      false,
    );
  });
});

describe("statistics", () => {
  it("excludes absentees from the average rather than scoring them zero", () => {
    const s = examStatistics(
      [
        mk({ userId: "a", marksObtained: 40 }),
        mk({ userId: "b", marksObtained: 30 }),
        mk({ userId: "c", isAbsent: true, marksObtained: null }),
      ],
      exam,
    );
    assert.equal(s.average, 35, "not 23.33 — absence is not a zero");
    assert.equal(s.absent, 1);
    assert.equal(s.entered, 2);
  });

  it("reports students with neither a mark nor an absence as missing", () => {
    const s = examStatistics([mk({ marksObtained: null })], exam);
    assert.equal(s.missing, 1);
    assert.equal(s.average, null);
  });

  it("counts passes against a threshold when one is supplied", () => {
    const s = examStatistics(
      [mk({ userId: "a", marksObtained: 25 }), mk({ userId: "b", marksObtained: 24 })],
      exam,
      50,
    );
    assert.equal(s.passCount, 1);
  });
});

describe("internal total", () => {
  const e1 = { examId: "e1", maxMarks: 50, weightage: 0.6 };
  const e2 = { examId: "e2", maxMarks: 100, weightage: 0.4 };

  it("weights each assessment and normalises to 100", () => {
    const total = internalTotal([
      { exam: e1, mark: mk({ marksObtained: 50, status: "VERIFIED" }) },
      { exam: e2, mark: mk({ marksObtained: 50, status: "VERIFIED" }) },
    ]);
    // (1.0 × 0.6 + 0.5 × 0.4) / 1.0 = 0.8
    assert.equal(total, 80);
  });

  it("ignores marks that have not been verified", () => {
    assert.equal(
      internalTotal([
        { exam: e1, mark: mk({ marksObtained: 50, status: "SUBMITTED" }) },
      ]),
      null,
      "unverified marks must not reach a total",
    );
  });

  it("returns null when nothing has been assessed, not zero", () => {
    assert.equal(internalTotal([]), null);
  });
});

describe("grading", () => {
  const bands = [
    { grade: "O", min: 91, max: 100, point: 10 },
    { grade: "A+", min: 81, max: 90, point: 9 },
    { grade: "U", min: 0, max: 49, point: 0 },
  ];

  it("uses the regulation's bands", () => {
    assert.equal(gradeFor(95, bands)?.grade, "O");
    assert.equal(gradeFor(85, bands)?.grade, "A+");
    assert.equal(gradeFor(10, bands)?.grade, "U");
  });

  it("produces no grade when the university has supplied no bands", () => {
    assert.equal(gradeFor(95, null), null);
    assert.equal(gradeFor(95, []), null);
  });

  it("produces no grade for a percentage outside every band", () => {
    assert.equal(gradeFor(60, bands), null, "never guesses an unmapped range");
  });
});

describe("examination RBAC defaults", () => {
  it("never lets class staff verify marks or publish results", () => {
    assert.equal(DEFAULT_ROLE_PERMISSIONS.STAFF["exams.marks_verify"].granted, false);
    assert.equal(DEFAULT_ROLE_PERMISSIONS.STAFF["results.publish"].granted, false);
    assert.equal(DEFAULT_ROLE_PERMISSIONS.HOD["results.publish"].granted, false);
  });

  it("lets class staff mark their own assigned sessions only", () => {
    assert.equal(DEFAULT_ROLE_PERMISSIONS.STAFF["sessions.attendance_mark"].granted, true);
    assert.equal(DEFAULT_ROLE_PERMISSIONS.STAFF["sessions.attendance_mark"].scope, "ASSIGNED");
  });

  it("keeps regulation changes with institution-wide authority", () => {
    for (const role of ["HOD", "STAFF"] as const) {
      assert.equal(DEFAULT_ROLE_PERMISSIONS[role]["regulations.manage"].granted, false);
    }
    assert.equal(DEFAULT_ROLE_PERMISSIONS.PRINCIPAL["regulations.manage"].scope, "INSTITUTION");
  });

  it("separates entering from verifying at the role level too", () => {
    // HOD verifies but does not enter; staff enter but do not verify.
    assert.equal(DEFAULT_ROLE_PERMISSIONS.HOD["exams.marks_enter"].granted, false);
    assert.equal(DEFAULT_ROLE_PERMISSIONS.HOD["exams.marks_verify"].granted, true);
    assert.equal(DEFAULT_ROLE_PERMISSIONS.STAFF["exams.marks_enter"].granted, true);
  });
});
