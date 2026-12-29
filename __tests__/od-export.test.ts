import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import * as XLSX from "xlsx";

import { checkDepartmentAccess } from "../lib/department-scope";
import {
  buildOdExportCsv,
  buildOdExportExcel,
  buildOdExportFilename,
  buildOdExportMeta,
  buildOdExportPdf,
  computeOdHours,
  formatIstDate,
  formatIstDateTime,
  formatIstTime,
  istDateRangeToUtc,
  mapApprovedOdRows,
  OD_EXPORT_COLUMNS,
  parseOdExportFilters,
  resolveFinalApproval,
  type OdExportSourceRecord,
} from "../lib/od-export";

function makeRecord(overrides: Partial<OdExportSourceRecord> = {}): OdExportSourceRecord {
  return {
    id: "od-approved-1",
    status: "APPROVED",
    department: "CSE",
    eventName: "Inter-College Hackathon",
    purpose: "Participated in national hackathon",
    // 2026-12-28 09:00 IST -> 17:30 IST (8.5 hours)
    startAt: "2026-12-28T03:30:00.000Z",
    endAt: "2026-12-28T12:00:00.000Z",
    student: {
      registerNo: "723723104999",
      name: "Synthetic Student A",
      department: "CSE",
      year: "4",
      section: "A",
    },
    approvals: [
      {
        stage: "SUBMIT",
        decision: "APPROVED",
        actorEmail: "student@example.invalid",
        actorRole: null,
        createdAt: "2026-12-27T04:00:00.000Z",
      },
      {
        stage: "STAFF",
        decision: "APPROVED",
        actorEmail: "staff@example.invalid",
        actorRole: "STAFF",
        actorAdmin: { name: "Faculty One", email: "staff@example.invalid" },
        createdAt: "2026-12-27T05:00:00.000Z",
      },
      {
        stage: "PRINCIPAL",
        decision: "APPROVED",
        actorEmail: "principal@example.invalid",
        actorRole: "PRINCIPAL",
        actorAdmin: { name: "Principal One", email: "principal@example.invalid" },
        createdAt: "2026-12-27T06:30:00.000Z",
      },
    ],
    ...overrides,
  };
}

describe("lib/od-export — filter validation & security rules", () => {
  it("accepts valid APPROVED filters and defaults format to json", () => {
    const res = parseOdExportFilters(
      new URLSearchParams({
        startDate: "2026-12-01",
        endDate: "2026-12-31",
        department: "cse",
        year: "4",
        section: "a",
        registerNo: "723723",
        studentName: "Test",
      }),
    );
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.filters.format, "json");
      assert.equal(res.filters.department, "CSE");
      assert.equal(res.filters.year, "4");
      assert.equal(res.filters.section, "A");
      assert.equal(res.filters.registerNo, "723723");
      assert.equal(res.filters.studentName, "Test");
    }
  });

  it("rejects any non-APPROVED status parameter explicitly", () => {
    for (const status of ["PENDING_STAFF", "PENDING_HOD", "REJECTED", "WITHDRAWN", "DRAFT", "ALL"]) {
      const res = parseOdExportFilters(new URLSearchParams({ status }));
      assert.equal(res.ok, false, `Expected rejection for status=${status}`);
    }
  });

  it("rejects invalid dates, reversed ranges, ranges > 366 days, and unknown departments", () => {
    assert.equal(
      parseOdExportFilters(new URLSearchParams({ startDate: "2026-02-30" })).ok,
      false,
    );
    assert.equal(
      parseOdExportFilters(
        new URLSearchParams({ startDate: "2026-12-20", endDate: "2026-12-10" }),
      ).ok,
      false,
    );
    assert.equal(
      parseOdExportFilters(
        new URLSearchParams({ startDate: "2025-01-01", endDate: "2026-06-01" }),
      ).ok,
      false,
    );
    assert.equal(
      parseOdExportFilters(new URLSearchParams({ department: "UNKNOWN_DEPT" })).ok,
      false,
    );
    assert.equal(
      parseOdExportFilters(new URLSearchParams({ format: "xml" })).ok,
      false,
    );
    assert.equal(
      parseOdExportFilters(new URLSearchParams({ year: "9" })).ok,
      false,
    );
  });

  it("enforces HOD department scope isolation and allows institution-wide roles", () => {
    assert.deepEqual(checkDepartmentAccess({ role: "HOD", department: "CSE" }, "IT"), {
      allowed: false,
      reason: "cross_department",
    });
    assert.deepEqual(checkDepartmentAccess({ role: "HOD", department: "CSE" }, undefined), {
      allowed: true,
      effectiveDepartment: "CSE",
      isScoped: true,
    });
    assert.deepEqual(checkDepartmentAccess({ role: "PRINCIPAL", department: null }, "IT"), {
      allowed: true,
      effectiveDepartment: "IT",
      isScoped: false,
    });
  });
});

describe("lib/od-export — Asia/Kolkata timezone, duration & status filtering", () => {
  it("converts IST calendar day boundaries accurately to UTC", () => {
    const { startUtc, endUtc } = istDateRangeToUtc("2026-12-28", "2026-12-28");
    assert.equal(startUtc?.toISOString(), "2026-12-27T18:30:00.000Z");
    assert.equal(endUtc?.toISOString(), "2026-12-28T18:29:59.999Z");
  });

  it("formats dates, times, and durations accurately in Asia/Kolkata", () => {
    // 2026-12-27T20:00:00Z is 2026-12-28 01:30 IST (next calendar day in IST!)
    assert.equal(formatIstDate("2026-12-27T20:00:00.000Z"), "2026-12-28");
    assert.equal(formatIstTime("2026-12-27T20:00:00.000Z"), "01:30 IST");
    assert.equal(formatIstDateTime("2026-12-27T20:00:00.000Z"), "2026-12-28 01:30 IST");
    assert.equal(computeOdHours("2026-12-28T03:30:00.000Z", "2026-12-28T12:00:00.000Z"), 8.5);
    assert.equal(computeOdHours("2026-12-28T12:00:00.000Z", "2026-12-28T03:30:00.000Z"), 0);
  });

  it("includes ONLY APPROVED records and excludes pending, rejected, withdrawn, draft, changes_requested", () => {
    const records: OdExportSourceRecord[] = [
      makeRecord({ id: "od-1", status: "APPROVED" }),
      makeRecord({ id: "od-2", status: "PENDING_STAFF" }),
      makeRecord({ id: "od-3", status: "PENDING_HOD" }),
      makeRecord({ id: "od-4", status: "PENDING_PRINCIPAL" }),
      makeRecord({ id: "od-5", status: "PENDING_SUPER_ADMIN" }),
      makeRecord({ id: "od-6", status: "REJECTED" }),
      makeRecord({ id: "od-7", status: "WITHDRAWN" }),
      makeRecord({ id: "od-8", status: "DRAFT" }),
      makeRecord({ id: "od-9", status: "CHANGES_REQUESTED" }),
    ];

    const rows = mapApprovedOdRows(records);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]["OD Application ID"], "od-1");
    assert.equal(rows[0]["Serial Number"], 1);
    assert.equal(rows[0]["Approval Status"], "APPROVED");
    assert.equal(rows[0]["OD Date"], "2026-12-28");
    assert.equal(rows[0]["OD Start Time"], "09:00 IST");
    assert.equal(rows[0]["OD End Time"], "17:30 IST");
    assert.equal(rows[0]["Total OD Hours"], 8.5);
    assert.equal(rows[0]["Approved By"], "Principal One (PRINCIPAL)");
  });

  it("preserves multiple separate approved applications from the same student without merging dates", () => {
    const rows = mapApprovedOdRows([
      makeRecord({
        id: "od-day-1",
        startAt: "2026-12-28T03:30:00.000Z",
        endAt: "2026-12-28T07:30:00.000Z",
      }),
      makeRecord({
        id: "od-day-2",
        startAt: "2026-12-30T03:30:00.000Z",
        endAt: "2026-12-31T10:30:00.000Z",
      }),
    ]);
    assert.equal(rows.length, 2);
    assert.equal(rows[0]["OD Date"], "2026-12-28");
    assert.equal(rows[0]["Total OD Hours"], 4);
    assert.equal(rows[1]["OD Date"], "2026-12-30 to 2026-12-31");
    assert.equal(rows[1]["Total OD Hours"], 31);
  });

  it("handles empty results and ignores SUBMIT/WITHDRAW approvals when resolving approver", () => {
    assert.deepEqual(mapApprovedOdRows([]), []);
    const info = resolveFinalApproval([
      {
        stage: "SUBMIT",
        decision: "APPROVED",
        actorEmail: "student@example.invalid",
        actorRole: null,
        createdAt: "2026-12-27T04:00:00.000Z",
      },
    ]);
    assert.equal(info.approvedBy, "System / Verified");
    assert.equal(info.approvalDate, "");
  });

  it("formats SUPER_ADMIN final approval with explicit acting capacity label", () => {
    const info = resolveFinalApproval([
      {
        stage: "PRINCIPAL",
        decision: "APPROVED",
        actorEmail: "super@example.invalid",
        actorRole: "SUPER_ADMIN",
        actorAdmin: { name: "Super One", email: "super@example.invalid" },
        createdAt: "2026-12-27T08:00:00.000Z",
      },
    ]);
    assert.equal(info.approvedBy, "Super One (SUPER_ADMIN — Acting as Principal)");
    assert.equal(info.approvalDate, "2026-12-27 13:30 IST");
  });
});

describe("lib/od-export — real Excel, CSV & PDF binary generation & formula-injection safety", () => {
  const dangerous = makeRecord({
    id: "od-formula",
    eventName: '=CMD|" /C calc"!A0',
    purpose: "+HYPERLINK(\"https://evil.invalid\")",
    student: {
      registerNo: "723723104888",
      name: "@SUM(A1:A10)",
      department: "CSE",
      year: "4",
      section: "B",
    },
  });
  const rows = mapApprovedOdRows([makeRecord(), dangerous]);
  const filters = {
    format: "xlsx" as const,
    startDate: "2026-12-01",
    endDate: "2026-12-31",
    department: "CSE",
    year: "4",
    section: null,
    registerNo: null,
    studentName: null,
  };
  const meta = buildOdExportMeta(rows, filters, new Date("2026-12-27T11:30:00.000Z"));

  it("generates exact 16-column formula-safe CSV with UTF-8 BOM", () => {
    const csv = buildOdExportCsv(rows);
    assert.ok(csv.startsWith("\uFEFF"));
    const lines = csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n");
    assert.equal(lines.length, 3);
    assert.equal(lines[0], OD_EXPORT_COLUMNS.join(","));
    assert.ok(lines[2].includes("'@SUM(A1:A10)"));
    assert.ok(lines[2].includes("'=CMD|"));
    assert.ok(lines[2].includes("'+HYPERLINK"));
  });

  it("generates and round-trip parses a valid .xlsx workbook with metadata block & neutralized formulas", () => {
    const buf = buildOdExportExcel(rows, meta);
    assert.ok(buf.length > 500);

    const wb = XLSX.read(buf, { type: "buffer" });
    assert.deepEqual(wb.SheetNames, ["Approved OD Students"]);
    const ws = wb.Sheets["Approved OD Students"];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: "" });

    assert.match(String(matrix[0][0]), /V\.S\.B\.|VSB/i);
    assert.match(String(matrix[2][0]), /Approved On-Duty/i);
    assert.equal(matrix[4][3], 2); // Total Approved OD Records
    assert.deepEqual(matrix[7], [...OD_EXPORT_COLUMNS]);
    assert.equal(matrix.length, 10); // 7 metadata/spacer + 1 header + 2 data rows
    assert.equal(matrix[9][2], "'@SUM(A1:A10)");
    assert.equal(matrix[9][12], '\'=CMD|" /C calc"!A0');
    assert.equal(ws["C10"].t, "s");
    assert.equal(ws["C10"].f, undefined);
  });

  it("generates a valid PDF buffer starting with %PDF-", () => {
    const buf = buildOdExportPdf(rows, meta);
    assert.ok(buf.length > 1000);
    assert.equal(buf.subarray(0, 5).toString("ascii"), "%PDF-");
    assert.equal(
      buildOdExportFilename("xlsx", filters, new Date("2026-12-27T11:30:00.000Z")),
      "approved-od-students-CSE-2026-12-27.xlsx",
    );
  });
});

describe("OD Reports & Export — RBAC, route, and navigation security wiring", () => {
  it("enforces server-side RBAC, APPROVED-only DB query, audit logging, and safe headers", () => {
    const root = process.cwd();
    const apiSrc = readFileSync(join(root, "app/api/reports/od/route.ts"), "utf8");
    const pageSrc = readFileSync(join(root, "app/(admin)/reports/od/page.tsx"), "utf8");
    const navSrc = readFileSync(join(root, "components/layout/nav-items.ts"), "utf8");

    // API guards
    assert.match(apiSrc, /requireRole\(\s*\["SUPER_ADMIN",\s*"ADMIN",\s*"PRINCIPAL",\s*"HOD",\s*"AHOD"\]/);
    assert.match(apiSrc, /resolveDepartmentScope\(/);
    assert.match(apiSrc, /status:\s*"APPROVED"/);
    assert.match(apiSrc, /recordAuditLog\(/);
    assert.match(apiSrc, /OD_REPORT_EXPORTED/);
    assert.match(apiSrc, /X-Content-Type-Options":\s*"nosniff"/);
    assert.match(apiSrc, /Cache-Control":\s*"no-store"/);

    // Page guard excludes STAFF
    assert.match(pageSrc, /getCurrentAdmin\(/);
    assert.match(pageSrc, /hasRole\(admin\.role,\s*\["SUPER_ADMIN",\s*"ADMIN",\s*"PRINCIPAL",\s*"HOD",\s*"AHOD"\]\)/);

    // Sidebar nav entry matches role restriction
    assert.match(navSrc, /href:\s*"\/reports\/od"/);
    assert.match(navSrc, /label:\s*"OD Reports & Export"/);
  });
});
