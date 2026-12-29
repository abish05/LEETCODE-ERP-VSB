import assert from "node:assert/strict";
import { describe, it } from "node:test";

import * as XLSX from "xlsx";

import { IMPORT_TEMPLATE_HEADERS } from "../lib/constants";
import { buildTemplateWorkbook, parseSpreadsheet } from "../lib/import";
import {
  computeUserMergePlan,
  type ExistingUserSnapshot,
  type IncomingUserRow,
} from "../lib/import-merge";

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

const parse = (rows: Array<Record<string, string>>) =>
  parseSpreadsheet(sheetFrom(rows), "t.xlsx", { requireCoreColumns: true });

describe("import: ID card, date of birth and phone", () => {
  it("the template carries all three columns", () => {
    for (const h of ["ID Card Roll No", "Date of Birth", "Phone Number"]) {
      assert.ok(
        (IMPORT_TEMPLATE_HEADERS as readonly string[]).includes(h),
        `template is missing "${h}"`,
      );
    }
    const wb = XLSX.read(buildTemplateWorkbook(), { type: "buffer" });
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      wb.Sheets["Users"],
    );
    assert.ok(rows.length > 0, "template has no sample rows");
    assert.equal(rows[0]["ID Card Roll No"], "VSB23CS001");
    assert.equal(rows[0]["Date of Birth"], "14/03/2005");
    assert.equal(rows[0]["Phone Number"], "9876543210");

    // The Instructions sheet must explain the day-first convention, or an
    // admin typing 03/04/2005 has no way to know which month it lands in.
    const notes = XLSX.utils
      .sheet_to_json<Record<string, string>>(wb.Sheets["Instructions"])
      .map((r) => `${r.Field} ${r.Notes}`)
      .join(" ");
    assert.match(notes, /DD\/MM\/YYYY/);
    assert.match(notes, /NOT the Register No/i);
  });

  it("reads the ID card column without the register number stealing it", () => {
    // registerNo's aliases include "roll no" and "id no", both substrings of
    // "ID Card Roll No". Priority order is what keeps them apart.
    const r = parse([{ ...BASE, "ID Card Roll No": "vsb23cs001" }]);
    assert.deepEqual(r.missingColumns, []);
    assert.equal(r.valid[0].registerNo, "723723104001");
    assert.equal(r.valid[0].idCardNo, "VSB23CS001");
  });

  it("reads day-first dates and normalises them to ISO", () => {
    for (const given of ["14/03/2005", "14-03-2005", "14.03.2005", "2005-03-14"]) {
      const r = parse([{ ...BASE, "Date of Birth": given }]);
      assert.equal(r.valid.length, 1, `${given} was rejected`);
      assert.equal(r.valid[0].dateOfBirth, "2005-03-14", `${given} parsed wrong`);
    }
  });

  it("reads a two-digit year as the century that makes it a birth date", () => {
    assert.equal(parse([{ ...BASE, "Date of Birth": "14/03/05" }]).valid[0].dateOfBirth, "2005-03-14");
    assert.equal(parse([{ ...BASE, "Date of Birth": "14/03/85" }]).valid[0].dateOfBirth, "1985-03-14");
  });

  it("rejects a date it cannot read instead of guessing one", () => {
    for (const bad of ["31/02/2005", "2005/13/01", "yesterday", "14/03/2099"]) {
      const r = parse([{ ...BASE, "Date of Birth": bad }]);
      assert.equal(r.valid.length, 0, `"${bad}" was accepted`);
      assert.equal(r.issues.length, 1);
      assert.match(r.issues[0].reason, /Date of birth/);
    }
  });

  it("stores one phone number one way, however it was typed", () => {
    for (const given of [
      "9876543210",
      "+91 98765 43210",
      "098765-43210",
      "+91-9876543210",
      " 98765 43210 ",
    ]) {
      const r = parse([{ ...BASE, "Phone Number": given }]);
      assert.equal(r.valid.length, 1, `"${given}" was rejected`);
      assert.equal(r.valid[0].phone, "9876543210", `"${given}" normalised wrong`);
    }
  });

  it("rejects a phone number that is not ten digits", () => {
    for (const bad of ["12345", "98765432100000", "not a number"]) {
      const r = parse([{ ...BASE, "Phone Number": bad }]);
      assert.equal(r.valid.length, 0, `"${bad}" was accepted`);
      assert.match(r.issues[0].reason, /Phone number/);
    }
  });

  it("an empty cell yields null, so an import never blanks a stored value", () => {
    const r = parse([
      { ...BASE, "ID Card Roll No": "", "Date of Birth": "", "Phone Number": "" },
    ]);
    assert.equal(r.valid[0].idCardNo, null);
    assert.equal(r.valid[0].dateOfBirth, null);
    assert.equal(r.valid[0].phone, null);
  });

  it("rejects the second row that repeats an ID card number", () => {
    const r = parse([
      { ...BASE, "ID Card Roll No": "VSB001" },
      {
        ...BASE,
        "Register No": "723723104002",
        "LeetCode Username": "other",
        "ID Card Roll No": "vsb001",
      },
    ]);
    assert.equal(r.valid.length, 1);
    assert.equal(r.issues.length, 1);
    assert.equal(r.issues[0].kind, "duplicate");
    assert.match(r.issues[0].reason, /ID card number VSB001 appears more than once/);
  });
});

function existing(o: Partial<ExistingUserSnapshot> = {}): ExistingUserSnapshot {
  return {
    id: "u1",
    registerNo: "723723104001",
    name: "Abish A",
    department: "CSE",
    year: "4",
    section: "A",
    role: "STUDENT",
    leetcodeUsername: "abish05",
    email: null,
    githubUrl: null,
    linkedinUrl: null,
    status: "ACTIVE",
    idCardNo: null,
    dateOfBirth: null,
    phone: null,
    ...o,
  };
}

function incoming(o: Partial<IncomingUserRow> = {}): IncomingUserRow {
  return {
    rowNumber: 2,
    registerNo: "723723104001",
    name: null,
    department: null,
    year: null,
    section: null,
    role: null,
    leetcodeUsername: null,
    email: null,
    githubUrl: null,
    linkedinUrl: null,
    status: null,
    idCardNo: null,
    dateOfBirth: null,
    phone: null,
    ...o,
  };
}

const plan = (args: Partial<Parameters<typeof computeUserMergePlan>[0]> = {}) =>
  computeUserMergePlan({
    rows: [],
    existingByRegisterNo: new Map(),
    existingByUsername: new Map(),
    mode: "fill_missing",
    allowSensitiveOverwrite: false,
    ...args,
  });

describe("merge: the personal fields are not overwritten silently", () => {
  it("fills a blank date of birth", () => {
    const e = existing();
    const r = plan({
      rows: [incoming({ dateOfBirth: "2005-03-14" })],
      existingByRegisterNo: new Map([["723723104001", e]]),
    });
    assert.equal(r.planned[0].action, "enrich");
    assert.equal(r.planned[0].updateData?.dateOfBirth, "2005-03-14");
  });

  it("blocks changing a stored date of birth without explicit consent", () => {
    const e = existing({ dateOfBirth: "2005-03-14" });
    const r = plan({
      rows: [incoming({ dateOfBirth: "2006-01-01" })],
      existingByRegisterNo: new Map([["723723104001", e]]),
      mode: "update_provided",
    });
    assert.equal(r.planned[0].blockedConflicts.length, 1);
    assert.equal(r.planned[0].blockedConflicts[0].field, "dateOfBirth");
    assert.equal(r.planned[0].updateData?.dateOfBirth, undefined);
  });

  it("applies the same change once sensitive overwrite is allowed", () => {
    const e = existing({ phone: "9000000000" });
    const r = plan({
      rows: [incoming({ phone: "9876543210" })],
      existingByRegisterNo: new Map([["723723104001", e]]),
      mode: "update_provided",
      allowSensitiveOverwrite: true,
    });
    assert.equal(r.planned[0].updateData?.phone, "9876543210");
  });

  it("refuses an ID card number another student already holds", () => {
    const mine = existing();
    const theirs = existing({ id: "u2", registerNo: "723723104002" });
    const r = plan({
      rows: [incoming({ idCardNo: "VSB001" })],
      existingByRegisterNo: new Map([["723723104001", mine]]),
      existingByIdCardNo: new Map([["VSB001", theirs]]),
    });
    assert.equal(r.planned.length, 0);
    assert.equal(r.issues[0].kind, "duplicate");
    assert.match(r.issues[0].reason, /already assigned to 723723104002/);
  });

  it("lets a student keep the ID card number they already hold", () => {
    const mine = existing({ idCardNo: "VSB001" });
    const r = plan({
      rows: [incoming({ idCardNo: "VSB001", phone: "9876543210" })],
      existingByRegisterNo: new Map([["723723104001", mine]]),
      existingByIdCardNo: new Map([["VSB001", mine]]),
    });
    assert.equal(r.issues.length, 0);
    assert.equal(r.planned[0].updateData?.phone, "9876543210");
  });

  it("carries all three onto a newly created user", () => {
    const r = plan({
      rows: [
        incoming({
          registerNo: "723723104009",
          name: "New Student",
          department: "CSE",
          leetcodeUsername: "newone",
          idCardNo: "VSB009",
          dateOfBirth: "2006-07-20",
          phone: "9876500000",
        }),
      ],
      mode: "add_only",
    });
    assert.equal(r.planned[0].action, "create");
    assert.equal(r.planned[0].createData?.idCardNo, "VSB009");
    assert.equal(r.planned[0].createData?.dateOfBirth, "2006-07-20");
    assert.equal(r.planned[0].createData?.phone, "9876500000");
  });
});
