import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  classKey,
  classLabel,
  planClassEnrolment,
  type AcademicYearRef,
  type ClassRef,
  type EnrolmentRow,
} from "../lib/import-enrolment";

const YEARS: AcademicYearRef[] = [
  { id: "ay_active", label: "2023-2027", isActive: true },
  { id: "ay_old", label: "2022-2026", isActive: false },
];

function row(overrides: Partial<EnrolmentRow> = {}): EnrolmentRow {
  return {
    rowNumber: 2,
    registerNo: "723723104001",
    department: "CSE",
    year: "4",
    section: "A",
    role: "STUDENT",
    academicYear: null,
    ...overrides,
  };
}

const plan = (
  rows: readonly EnrolmentRow[],
  existingClasses: readonly ClassRef[] = [],
  memberships: ReadonlyMap<string, { membershipId: string; classId: string }> = new Map(),
) =>
  planClassEnrolment({
    rows,
    academicYears: YEARS,
    existingClasses,
    activeMembershipByRegisterNo: memberships,
  });

describe("lib/import-enrolment", () => {
  it("creates the class and enrols a student who has none", () => {
    const result = plan([row()]);
    assert.equal(result.classesToCreate.length, 1);
    assert.equal(result.classesToCreate[0].label, "CSE / Year 4 / Section A");
    assert.equal(result.classesToCreate[0].academicYearId, "ay_active");
    assert.equal(result.summary.enrol, 1);
    assert.equal(result.summary.skipped, 0);
  });

  it("reuses an existing class instead of creating a duplicate", () => {
    const existing: ClassRef[] = [
      { id: "c1", academicYearId: "ay_active", department: "CSE", year: 4, section: "A" },
    ];
    const result = plan([row()], existing);
    assert.equal(result.classesToCreate.length, 0);
    assert.equal(result.summary.enrol, 1);
  });

  it("creates each distinct class once across many rows", () => {
    const rows = [
      row({ rowNumber: 2, registerNo: "A1" }),
      row({ rowNumber: 3, registerNo: "A2" }),
      row({ rowNumber: 4, registerNo: "A3", section: "B" }),
    ];
    const result = plan(rows);
    assert.equal(result.classesToCreate.length, 2);
    assert.equal(result.summary.enrol, 3);
  });

  it("leaves a student already in the right class alone", () => {
    const existing: ClassRef[] = [
      { id: "c1", academicYearId: "ay_active", department: "CSE", year: 4, section: "A" },
    ];
    const memberships = new Map([
      ["723723104001", { membershipId: "m1", classId: "c1" }],
    ]);
    const result = plan([row()], existing, memberships);
    assert.equal(result.summary.alreadyCorrect, 1);
    assert.equal(result.summary.enrol, 0);
    assert.equal(result.summary.move, 0);
  });

  it("moves a student whose section changed, naming the class being left", () => {
    const existing: ClassRef[] = [
      { id: "c1", academicYearId: "ay_active", department: "CSE", year: 4, section: "A" },
      { id: "c2", academicYearId: "ay_active", department: "CSE", year: 4, section: "B" },
    ];
    const memberships = new Map([
      ["723723104001", { membershipId: "m1", classId: "c1" }],
    ]);
    const result = plan([row({ section: "B" })], existing, memberships);
    assert.equal(result.summary.move, 1);
    assert.equal(result.enrolments[0].kind, "move");
    assert.equal(result.enrolments[0].fromClassId, "c1");
  });

  it("never enrols staff", () => {
    const result = plan([row({ role: "STAFF", year: null, section: null })]);
    assert.equal(result.summary.enrol, 0);
    assert.equal(result.summary.skipped, 0);
    assert.equal(result.classesToCreate.length, 0);
  });

  it("skips a row with no section and says which column is missing", () => {
    const result = plan([row({ section: null })]);
    assert.equal(result.summary.enrol, 0);
    assert.equal(result.summary.skipped, 1);
    assert.match(result.skipped[0].reason, /missing Section/);
    // The class must NOT be invented from partial data.
    assert.equal(result.classesToCreate.length, 0);
  });

  it("names every missing column at once", () => {
    const result = plan([row({ year: null, section: null })]);
    assert.match(result.skipped[0].reason, /missing Year, Section/);
  });

  it("rejects a year outside 1-5 rather than coercing it", () => {
    const result = plan([row({ year: "9" })]);
    assert.equal(result.summary.skipped, 1);
    assert.match(result.skipped[0].reason, /not 1–5/);
  });

  it("honours an explicit academic year and tolerates an en-dash", () => {
    const result = plan([row({ academicYear: "2022 – 2026" })]);
    assert.equal(result.classesToCreate[0].academicYearId, "ay_old");
  });

  it("skips rather than guessing when the named academic year does not exist", () => {
    const result = plan([row({ academicYear: "1999-2003" })]);
    assert.equal(result.summary.skipped, 1);
    assert.match(result.skipped[0].reason, /no academic year named/);
  });

  it("skips every row when no academic year is active and none is named", () => {
    const result = planClassEnrolment({
      rows: [row()],
      academicYears: [{ id: "ay_old", label: "2022-2026", isActive: false }],
      existingClasses: [],
      activeMembershipByRegisterNo: new Map(),
    });
    assert.equal(result.summary.skipped, 1);
    assert.match(result.skipped[0].reason, /no active academic year/);
  });

  it("matches classes case-insensitively on department and section", () => {
    const existing: ClassRef[] = [
      { id: "c1", academicYearId: "ay_active", department: "CSE", year: 4, section: "A" },
    ];
    const result = plan([row({ department: "cse", section: "a" })], existing);
    assert.equal(result.classesToCreate.length, 0);
    assert.equal(result.summary.enrol, 1);
  });

  it("builds a label and key consistent with the stored format", () => {
    const target = { academicYearId: "ay_active", department: "CSE", year: 4, section: "A" };
    assert.equal(classLabel(target), "CSE / Year 4 / Section A");
    assert.equal(classKey(target), classKey({ ...target, department: "cse", section: "a" }));
  });
});
