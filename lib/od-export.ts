import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { z } from "zod";

import { safeCsvCell } from "./audit-utils";
import { APP_NAME, COLLEGE_LOCATION, COLLEGE_NAME } from "./constants";
import { isOfficialDepartment, normalizeDepartment } from "./departments";

export const OD_TIMEZONE = "Asia/Kolkata";
export const OD_EXPORT_MAX_ROWS = 5_000;
export const OD_EXPORT_MAX_RANGE_DAYS = 366;

export const OD_EXPORT_COLUMNS = [
  "Serial Number",
  "Register Number",
  "Student Name",
  "Department",
  "Year",
  "Section",
  "OD Application ID",
  "OD Date",
  "OD Start Time",
  "OD End Time",
  "Total OD Hours",
  "OD Reason",
  "Event / Activity Name",
  "Approval Status",
  "Approved By",
  "Approval Date",
] as const;

export type OdExportFormat = "json" | "csv" | "xlsx" | "pdf";

export interface OdExportFilters {
  format: OdExportFormat;
  startDate: string | null; // YYYY-MM-DD (IST)
  endDate: string | null; // YYYY-MM-DD (IST)
  department: string | null;
  year: string | null;
  section: string | null;
  registerNo: string | null;
  studentName: string | null;
}

export interface OdApprovalRecord {
  stage: string;
  decision: string;
  actorEmail: string | null;
  actorRole: string | null;
  actorAdmin?: { name: string | null; email: string | null } | null;
  createdAt: Date | string;
}

export interface OdExportSourceRecord {
  id: string;
  status: string;
  department: string;
  eventName: string;
  purpose: string;
  startAt: Date | string;
  endAt: Date | string;
  student: {
    registerNo: string;
    name: string;
    department: string;
    year: string | null;
    section: string | null;
  };
  approvals: readonly OdApprovalRecord[];
}

export interface OdExportRow {
  "Serial Number": number;
  "Register Number": string;
  "Student Name": string;
  Department: string;
  Year: string;
  Section: string;
  "OD Application ID": string;
  "OD Date": string;
  "OD Start Time": string;
  "OD End Time": string;
  "Total OD Hours": number;
  "OD Reason": string;
  "Event / Activity Name": string;
  "Approval Status": "APPROVED";
  "Approved By": string;
  "Approval Date": string;
}

export interface OdExportMeta {
  reportTitle: string;
  institutionName: string;
  institutionLocation: string;
  dateRangeLabel: string;
  generatedAtIst: string;
  filtersLabel: string;
  totalRecords: number;
  totalHours: number;
  uniqueStudents: number;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const rawFilterSchema = z.object({
  format: z.enum(["json", "csv", "xlsx", "pdf"]).default("json"),
  status: z.string().trim().optional(),
  startDate: z.string().trim().optional(),
  endDate: z.string().trim().optional(),
  department: z.string().trim().max(60).optional(),
  year: z.string().trim().max(10).optional(),
  section: z.string().trim().max(12).optional(),
  registerNo: z.string().trim().max(40).optional(),
  studentName: z.string().trim().max(100).optional(),
});

function isValidCalendarDate(ymd: string): boolean {
  if (!DATE_RE.test(ymd)) return false;
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/** Validates and normalizes server-side OD export query parameters. */
export function parseOdExportFilters(
  searchParams: URLSearchParams,
): { ok: true; filters: OdExportFilters } | { ok: false; error: string } {
  const raw = rawFilterSchema.safeParse({
    format: searchParams.get("format") || "json",
    status: searchParams.get("status") ?? undefined,
    startDate: searchParams.get("startDate") ?? undefined,
    endDate: searchParams.get("endDate") ?? undefined,
    department: searchParams.get("department") ?? undefined,
    year: searchParams.get("year") ?? undefined,
    section: searchParams.get("section") ?? undefined,
    registerNo: searchParams.get("registerNo") ?? undefined,
    studentName: searchParams.get("studentName") ?? undefined,
  });

  if (!raw.success) {
    return {
      ok: false,
      error: "Invalid export filter parameters.",
    };
  }

  const d = raw.data;

  // Hard business rule: only APPROVED OD applications may ever be exported.
  if (d.status && d.status.toUpperCase() !== "APPROVED") {
    return {
      ok: false,
      error: "Only APPROVED OD applications can be exported.",
    };
  }

  const startDate = d.startDate && d.startDate !== "" ? d.startDate : null;
  const endDate = d.endDate && d.endDate !== "" ? d.endDate : null;

  if (startDate && !isValidCalendarDate(startDate)) {
    return { ok: false, error: "Invalid startDate. Use YYYY-MM-DD." };
  }
  if (endDate && !isValidCalendarDate(endDate)) {
    return { ok: false, error: "Invalid endDate. Use YYYY-MM-DD." };
  }
  if (startDate && endDate) {
    if (startDate > endDate) {
      return { ok: false, error: "startDate cannot be after endDate." };
    }
    const startMs = Date.parse(`${startDate}T00:00:00+05:30`);
    const endMs = Date.parse(`${endDate}T00:00:00+05:30`);
    const diffDays = Math.floor((endMs - startMs) / 86_400_000) + 1;
    if (diffDays > OD_EXPORT_MAX_RANGE_DAYS) {
      return {
        ok: false,
        error: `Date range cannot exceed ${OD_EXPORT_MAX_RANGE_DAYS} days.`,
      };
    }
  }

  let department: string | null = null;
  if (d.department && d.department !== "all") {
    const normalized = normalizeDepartment(d.department);
    if (!normalized || !isOfficialDepartment(normalized)) {
      return {
        ok: false,
        error: `Invalid department "${d.department}".`,
      };
    }
    department = normalized;
  }

  let year: string | null = null;
  if (d.year && d.year !== "all") {
    if (!/^[1-6]$/.test(d.year)) {
      return { ok: false, error: "Year must be between 1 and 6." };
    }
    year = d.year;
  }

  let section: string | null = null;
  if (d.section && d.section !== "all") {
    const cleaned = d.section.toUpperCase().replace(/\s+/g, "");
    if (!/^[A-Z0-9-]{1,12}$/.test(cleaned)) {
      return { ok: false, error: "Invalid section filter." };
    }
    section = cleaned;
  }

  return {
    ok: true,
    filters: {
      format: d.format,
      startDate,
      endDate,
      department,
      year,
      section,
      registerNo: d.registerNo ? d.registerNo.toUpperCase() : null,
      studentName: d.studentName || null,
    },
  };
}

/** Converts IST calendar date bounds (`YYYY-MM-DD`) into exact UTC `Date` boundaries. */
export function istDateRangeToUtc(
  startDate: string | null,
  endDate: string | null,
): { startUtc: Date | null; endUtc: Date | null } {
  const startUtc = startDate ? new Date(`${startDate}T00:00:00.000+05:30`) : null;
  const endUtc = endDate ? new Date(`${endDate}T23:59:59.999+05:30`) : null;
  return { startUtc, endUtc };
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

/** Formats a UTC instant as `YYYY-MM-DD` in `Asia/Kolkata`. */
export function formatIstDate(value: Date | string): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: OD_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const y = parts.find((p) => p.type === "year")?.value ?? "";
  const m = parts.find((p) => p.type === "month")?.value ?? "";
  const day = parts.find((p) => p.type === "day")?.value ?? "";
  return `${y}-${m}-${day}`;
}

/** Formats a UTC instant as `HH:mm IST` (24-hour clock) in `Asia/Kolkata`. */
export function formatIstTime(value: Date | string): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return "";
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: OD_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
  return `${time} IST`;
}

/** Formats a UTC instant as `YYYY-MM-DD HH:mm IST` in `Asia/Kolkata`. */
export function formatIstDateTime(value: Date | string): string {
  const datePart = formatIstDate(value);
  const timePart = formatIstTime(value);
  return datePart && timePart ? `${datePart} ${timePart}` : "";
}

/** Computes duration in decimal hours rounded to 2 decimal places (never negative). */
export function computeOdHours(startAt: Date | string, endAt: Date | string): number {
  const diffMs = toDate(endAt).getTime() - toDate(startAt).getTime();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 0;
  return Math.round((diffMs / 3_600_000) * 100) / 100;
}

/** Neutralizes spreadsheet formula injection (leading = + - @ \t \r). */
export function neutralizeFormulaCell(value: string | null | undefined): string {
  const str = value ?? "";
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
}

const STAGE_PRIORITY: Record<string, number> = {
  PRINCIPAL: 4,
  HOD: 3,
  STAFF: 2,
};

/**
 * Resolves the authoritative final approver & approval timestamp from `ODApproval` rows.
 * Ignores `SUBMIT` / `WITHDRAW` and non-`APPROVED` decisions.
 */
export function resolveFinalApproval(
  approvals: readonly OdApprovalRecord[],
): { approvedBy: string; approvalDate: string } {
  const eligible = approvals.filter(
    (a) => a.decision === "APPROVED" && a.stage !== "SUBMIT" && a.stage !== "WITHDRAW",
  );
  if (eligible.length === 0) {
    return { approvedBy: "System / Verified", approvalDate: "" };
  }

  const sorted = [...eligible].sort((a, b) => {
    const timeDiff = toDate(b.createdAt).getTime() - toDate(a.createdAt).getTime();
    if (timeDiff !== 0) return timeDiff;
    return (STAGE_PRIORITY[b.stage] ?? 0) - (STAGE_PRIORITY[a.stage] ?? 0);
  });
  const latest = sorted[0];

  const actorName = latest.actorAdmin?.name?.trim() || "";
  const actorEmail = latest.actorAdmin?.email?.trim() || latest.actorEmail?.trim() || "";
  const stageCapacity =
    latest.stage === "STAFF"
      ? "Class Staff"
      : latest.stage === "HOD"
        ? "Department HOD"
        : latest.stage === "PRINCIPAL"
          ? "Principal"
          : latest.stage;
  const roleLabel =
    latest.actorRole === "SUPER_ADMIN"
      ? `SUPER_ADMIN — Acting as ${stageCapacity}`
      : latest.actorRole || stageCapacity;

  let approvedBy = roleLabel;
  if (actorName && actorEmail) {
    approvedBy = `${actorName} (${roleLabel})`;
  } else if (actorName) {
    approvedBy = `${actorName} (${roleLabel})`;
  } else if (actorEmail) {
    approvedBy = `${actorEmail} (${roleLabel})`;
  }

  return {
    approvedBy,
    approvalDate: formatIstDateTime(latest.createdAt),
  };
}

/**
 * Transforms database OD records into exact 16-column attendance export rows.
 * Hard-filters to `status === "APPROVED"` ONLY — pending, rejected, withdrawn,
 * draft, and changes-requested applications can never appear in output.
 */
export function mapApprovedOdRows(
  records: readonly OdExportSourceRecord[],
): OdExportRow[] {
  const approvedOnly = records.filter((r) => r.status === "APPROVED");

  return approvedOnly.map((r, idx) => {
    const startDateIst = formatIstDate(r.startAt);
    const endDateIst = formatIstDate(r.endAt);
    const odDate =
      startDateIst && endDateIst && startDateIst !== endDateIst
        ? `${startDateIst} to ${endDateIst}`
        : startDateIst;

    const { approvedBy, approvalDate } = resolveFinalApproval(r.approvals);

    return {
      "Serial Number": idx + 1,
      "Register Number": r.student.registerNo,
      "Student Name": r.student.name,
      Department: r.department || r.student.department,
      Year: r.student.year ?? "—",
      Section: r.student.section ?? "—",
      "OD Application ID": r.id,
      "OD Date": odDate,
      "OD Start Time": formatIstTime(r.startAt),
      "OD End Time": formatIstTime(r.endAt),
      "Total OD Hours": computeOdHours(r.startAt, r.endAt),
      "OD Reason": r.purpose,
      "Event / Activity Name": r.eventName,
      "Approval Status": "APPROVED",
      "Approved By": approvedBy,
      "Approval Date": approvalDate,
    };
  });
}

export function buildOdExportMeta(
  rows: readonly OdExportRow[],
  filters: OdExportFilters,
  now: Date = new Date(),
): OdExportMeta {
  const dateRangeLabel =
    filters.startDate && filters.endDate
      ? `${filters.startDate} to ${filters.endDate} (IST)`
      : filters.startDate
        ? `From ${filters.startDate} (IST)`
        : filters.endDate
          ? `Up to ${filters.endDate} (IST)`
          : "All dates (IST)";

  const filterParts: string[] = ["Status: APPROVED"];
  if (filters.department) filterParts.push(`Dept: ${filters.department}`);
  if (filters.year) filterParts.push(`Year: ${filters.year}`);
  if (filters.section) filterParts.push(`Section: ${filters.section}`);
  if (filters.registerNo) filterParts.push(`RegNo contains: ${filters.registerNo}`);
  if (filters.studentName) filterParts.push(`Name contains: ${filters.studentName}`);

  const totalHours =
    Math.round(rows.reduce((sum, r) => sum + r["Total OD Hours"], 0) * 100) / 100;
  const uniqueStudents = new Set(rows.map((r) => r["Register Number"])).size;

  return {
    reportTitle: "Approved On-Duty (OD) Students Report — Attendance Copy",
    institutionName: COLLEGE_NAME,
    institutionLocation: COLLEGE_LOCATION,
    dateRangeLabel,
    generatedAtIst: formatIstDateTime(now),
    filtersLabel: filterParts.join(" | "),
    totalRecords: rows.length,
    totalHours,
    uniqueStudents,
  };
}

/** Builds a formula-safe UTF-8 BOM CSV string matching exact 16 required columns. */
export function buildOdExportCsv(rows: readonly OdExportRow[]): string {
  const headerLine = OD_EXPORT_COLUMNS.map(safeCsvCell).join(",");
  const dataLines = rows.map((row) =>
    OD_EXPORT_COLUMNS.map((col) => safeCsvCell(row[col])).join(","),
  );
  return `\uFEFF${[headerLine, ...dataLines].join("\r\n")}\r\n`;
}

/** Builds an official formatted `.xlsx` Buffer with metadata block + 16-column table. */
export function buildOdExportExcel(
  rows: readonly OdExportRow[],
  meta: OdExportMeta,
): Buffer {
  const aoa: (string | number)[][] = [
    [meta.institutionName],
    [meta.institutionLocation],
    [meta.reportTitle],
    ["Selected Date Range", meta.dateRangeLabel, "Generated At", meta.generatedAtIst],
    ["Applied Filters", neutralizeFormulaCell(meta.filtersLabel), "Total Approved OD Records", meta.totalRecords],
    ["Unique Students", meta.uniqueStudents, "Total OD Hours", meta.totalHours],
    [],
    [...OD_EXPORT_COLUMNS],
  ];

  for (const row of rows) {
    aoa.push(
      OD_EXPORT_COLUMNS.map((col) => {
        const val = row[col];
        return typeof val === "number" ? val : neutralizeFormulaCell(String(val));
      }),
    );
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  // Explicitly mark string cells as text so Excel never executes injected formulas.
  for (const addr of Object.keys(ws)) {
    if (addr.startsWith("!")) continue;
    const cell = ws[addr] as XLSX.CellObject;
    if (cell && cell.t === "s" && typeof cell.v === "string") {
      cell.z = "@";
    }
  }

  const headerRowIdx = 7; // 0-indexed row 8
  const lastColIdx = OD_EXPORT_COLUMNS.length - 1;
  ws["!merges"] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: lastColIdx } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: lastColIdx } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: lastColIdx } },
  ];
  ws["!cols"] = OD_EXPORT_COLUMNS.map((col) => {
    let maxLen = col.length;
    for (const r of rows.slice(0, 300)) {
      const len = String(r[col] ?? "").length;
      if (len > maxLen) maxLen = Math.min(len, 44);
    }
    return { wch: Math.max(12, Math.min(maxLen + 3, 46)) };
  });
  ws["!autofilter"] = {
    ref: XLSX.utils.encode_range({
      s: { r: headerRowIdx, c: 0 },
      e: { r: headerRowIdx + rows.length, c: lastColIdx },
    }),
  };

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Approved OD Students");
  return Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
}

/** Builds an official landscape A4 `.pdf` Buffer with metadata block + 16-column table. */
export function buildOdExportPdf(
  rows: readonly OdExportRow[],
  meta: OdExportMeta,
): Buffer {
  const doc = new jsPDF({
    orientation: "landscape",
    unit: "pt",
    format: "a4",
  });
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(18, 41, 77);
  doc.text(meta.institutionName, pageWidth / 2, 30, { align: "center" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(100, 110, 125);
  doc.text(meta.institutionLocation, pageWidth / 2, 43, { align: "center" });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(200, 16, 46);
  doc.text(meta.reportTitle, pageWidth / 2, 59, { align: "center" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(70, 80, 95);
  doc.text(
    `Date Range: ${meta.dateRangeLabel}  |  Generated: ${meta.generatedAtIst}  |  Records: ${meta.totalRecords}  |  Unique Students: ${meta.uniqueStudents}  |  Total Hours: ${meta.totalHours}`,
    pageWidth / 2,
    73,
    { align: "center" },
  );
  doc.text(`Filters: ${meta.filtersLabel}`, pageWidth / 2, 85, {
    align: "center",
    maxWidth: pageWidth - 48,
  });

  autoTable(doc, {
    startY: 98,
    head: [[...OD_EXPORT_COLUMNS]],
    body: rows.map((row) =>
      OD_EXPORT_COLUMNS.map((col) => {
        const val = row[col];
        return typeof val === "number" ? String(val) : neutralizeFormulaCell(String(val));
      }),
    ),
    styles: { fontSize: 6.2, cellPadding: 2.8, overflow: "linebreak" },
    headStyles: {
      fillColor: [18, 41, 77],
      textColor: 255,
      fontStyle: "bold",
      fontSize: 6.2,
    },
    alternateRowStyles: { fillColor: [246, 248, 251] },
    margin: { top: 32, left: 18, right: 18, bottom: 28 },
    didDrawPage: () => {
      const pageHeight = doc.internal.pageSize.getHeight();
      const page = doc.getNumberOfPages();
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(140, 148, 160);
      doc.text(
        `Generated by ${APP_NAME} · ${meta.generatedAtIst}`,
        18,
        pageHeight - 12,
      );
      doc.text(`Page ${page}`, pageWidth - 18, pageHeight - 12, {
        align: "right",
      });
    },
  });

  return Buffer.from(doc.output("arraybuffer"));
}

export function buildOdExportFilename(
  format: Exclude<OdExportFormat, "json">,
  filters: OdExportFilters,
  now: Date = new Date(),
): string {
  const dept = (filters.department ?? "ALL").replace(/[^A-Z0-9]/g, "");
  const stamp = formatIstDate(now);
  return `approved-od-students-${dept}-${stamp}.${format}`;
}
