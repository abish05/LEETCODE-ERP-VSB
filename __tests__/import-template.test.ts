import assert from "node:assert/strict";
import { describe, it } from "node:test";

import * as XLSX from "xlsx";

import { IMPORT_TEMPLATE_HEADERS } from "../lib/constants";
import { buildTemplateWorkbook, parseSpreadsheet } from "../lib/import";

function sheetFrom(rows: Array<Record<string, string>>): Buffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Users");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

const BASE = {
  "Register No": "723723104001",
  Name: "Abish A",
  Department: "CSE",
  Year: "4",
  Section: "A",
  Role: "Student",
  "LeetCode Username": "abish05",
};

describe("import template", () => {
  it("ships the three sheets an admin needs", () => {
    const wb = XLSX.read(buildTemplateWorkbook(), { type: "buffer" });
    assert.deepEqual(wb.SheetNames, ["Users", "Instructions", "Reference"]);
  });

  it("header row matches the columns the parser recognises", () => {
    const wb = XLSX.read(buildTemplateWorkbook(), { type: "buffer" });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets["Users"], { header: 1 }) as string[][];
    assert.deepEqual(rows[0], [...IMPORT_TEMPLATE_HEADERS]);
  });

  it("every template column round-trips back through the parser", () => {
    // The template is only useful if a file filled in from it parses cleanly.
    const wb = XLSX.read(buildTemplateWorkbook(), { type: "buffer" });
    const filled = XLSX.utils.sheet_to_json(wb.Sheets["Users"]) as Record<string, string>[];
    const result = parseSpreadsheet(sheetFrom(filled), "template.xlsx");
    assert.equal(result.issues.length, 0);
    assert.equal(result.valid.length, filled.length);
    assert.equal(result.missingColumns.length, 0);
  });

  it("lists the active academic year so blanks are predictable", () => {
    const wb = XLSX.read(
      buildTemplateWorkbook({
        academicYears: [
          { label: "2023-2027", isActive: true },
          { label: "2022-2026", isActive: false },
        ],
        classes: [{ department: "CSE", year: 4, section: "A" }],
      }),
      { type: "buffer" },
    );
    const ref = XLSX.utils.sheet_to_json(wb.Sheets["Reference"]) as Record<string, string>[];
    const active = ref.find((r) => r.Type === "Academic Year" && r.Value === "2023-2027");
    assert.ok(active, "active academic year should be listed");
    assert.match(String(active!.Notes), /ACTIVE/);
    assert.ok(ref.some((r) => r.Type === "Existing class" && r.Value.includes("Section A")));
  });

  it("says plainly when no academic year exists, instead of leaving it blank", () => {
    const wb = XLSX.read(buildTemplateWorkbook({ academicYears: [] }), { type: "buffer" });
    const ref = XLSX.utils.sheet_to_json(wb.Sheets["Reference"]) as Record<string, string>[];
    const row = ref.find((r) => r.Type === "Academic Year");
    assert.match(String(row!.Notes), /no student can be enrolled/i);
  });
});

describe("import parser — Status and Academic Year", () => {
  it("reads the common spellings of an active status", () => {
    for (const value of ["Active", "active", "YES", "1", "true"]) {
      const r = parseSpreadsheet(sheetFrom([{ ...BASE, Status: value }]), "t.xlsx");
      assert.equal(r.valid[0].status, "ACTIVE", `"${value}" should read as ACTIVE`);
    }
  });

  it("reads the common spellings of an inactive status", () => {
    for (const value of ["Inactive", "No", "0", "left", "Alumni"]) {
      const r = parseSpreadsheet(sheetFrom([{ ...BASE, Status: value }]), "t.xlsx");
      assert.equal(r.valid[0].status, "INACTIVE", `"${value}" should read as INACTIVE`);
    }
  });

  it("leaves status null when the cell is blank or unrecognised", () => {
    // Null means "the sheet did not say", so an update preserves what is stored
    // rather than disabling or reactivating a real person by accident.
    for (const value of ["", "   ", "-", "whatever"]) {
      const r = parseSpreadsheet(sheetFrom([{ ...BASE, Status: value }]), "t.xlsx");
      assert.equal(r.valid[0].status, null, `"${value}" should leave status unset`);
    }
  });

  it("normalises academic year spacing and dashes", () => {
    const r = parseSpreadsheet(
      sheetFrom([{ ...BASE, "Academic Year": "2023 \u2013 2027" }]),
      "t.xlsx",
    );
    assert.equal(r.valid[0].academicYear, "2023-2027");
  });

  it("accepts Batch as an alias for Academic Year", () => {
    const r = parseSpreadsheet(sheetFrom([{ ...BASE, Batch: "2023-2027" }]), "t.xlsx");
    assert.equal(r.valid[0].academicYear, "2023-2027");
  });

  it("does not let Academic Year swallow the student's Year of study", () => {
    // Regression: header matching falls back to substring, so "year" matched
    // "Academic Year" and the year of study came back empty — which would have
    // silently excluded the student from class enrolment.
    const r = parseSpreadsheet(
      sheetFrom([{ ...BASE, Year: "3", "Academic Year": "2023-2027" }]),
      "t.xlsx",
    );
    assert.equal(r.valid[0].year, "3");
    assert.equal(r.valid[0].academicYear, "2023-2027");
  });

  it("still parses a sheet that omits both new columns", () => {
    const r = parseSpreadsheet(sheetFrom([BASE]), "t.xlsx");
    assert.equal(r.issues.length, 0);
    assert.equal(r.valid[0].status, null);
    assert.equal(r.valid[0].academicYear, null);
  });
});
