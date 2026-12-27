import * as XLSX from "xlsx";
import type { Role } from "@prisma/client";

import { IMPORT_COLUMNS, IMPORT_TEMPLATE_HEADERS } from "./constants";
import {
  OFFICIAL_DEPARTMENT_CODES,
  resolveOfficialDepartment,
} from "./departments";
import { isValidUsername, sanitizeUsername } from "./leetcode";
import { safeUrlOrNull } from "./student-activation";

const SIMPLE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ParsedRow {
  rowNumber: number;
  registerNo: string;
  name: string | null;
  department: string | null;
  year: string | null;
  section: string | null;
  /** `null` when Role cell is absent/blank so updates preserve existing role. */
  role: Role | null;
  leetcodeUsername: string | null;
  email: string | null;
  githubUrl: string | null;
  linkedinUrl: string | null;
}

export interface RowIssue {
  rowNumber: number;
  registerNo: string;
  leetcodeUsername: string;
  reason: string;
  kind: "invalid" | "duplicate";
}

export interface ParseResult {
  fileName: string;
  totalRows: number;
  valid: ParsedRow[];
  issues: RowIssue[];
  missingColumns: string[];
  detectedColumns: Record<string, string>;
}

/** "Register No." / "register_no" / " REGISTER NO " all collapse to "register no". */
function normalizeHeader(header: string): string {
  return String(header)
    .toLowerCase()
    .replace(/[._-]+/g, " ")
    .replace(/[^a-z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).trim();
}

function parseRole(value: string): Role | null {
  const v = value.trim().toLowerCase();
  if (!v || v === "-" || v === "—") return null;
  if (v.startsWith("staff") || v.startsWith("faculty") || v.startsWith("prof")) {
    return "STAFF";
  }
  return "STUDENT";
}

/** Accepts "4", "IV", "4th year", "Year 4"; returns null for staff placeholders. */
function parseYear(value: string): string | null {
  const raw = value.trim();
  if (!raw || raw === "-" || raw === "—" || raw.toLowerCase() === "na") {
    return null;
  }
  const roman: Record<string, string> = { i: "1", ii: "2", iii: "3", iv: "4" };
  const lower = raw.toLowerCase().replace(/\s|year|yr|st|nd|rd|th/g, "");
  if (roman[lower]) return roman[lower];
  const digits = raw.match(/[1-5]/);
  return digits ? digits[0] : null;
}

function parseSection(value: string): string | null {
  const raw = value.trim();
  if (!raw || raw === "-" || raw === "—" || raw.toLowerCase() === "na") {
    return null;
  }
  return raw.toUpperCase().slice(0, 4);
}

/**
 * Parses an XLSX / XLS / CSV buffer into validated rows.
 *
 * Header matching is fuzzy (see IMPORT_COLUMNS) because real college
 * spreadsheets are never formatted the way a template asks them to be.
 */
export function parseSpreadsheet(
  buffer: ArrayBuffer | Buffer,
  fileName: string,
  options?: { requireCoreColumns?: boolean },
): ParseResult {
  const requireCoreColumns = options?.requireCoreColumns ?? true;
  const workbook = XLSX.read(buffer, {
    type: "buffer",
    cellDates: true,
    raw: false,
  });

  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    return {
      fileName,
      totalRows: 0,
      valid: [],
      issues: [],
      missingColumns: ["The workbook contains no sheets."],
      detectedColumns: {},
    };
  }

  const sheet = workbook.Sheets[sheetName];
  const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: "",
    raw: false,
  });

  if (rawMatrix.length === 0) {
    return {
      fileName,
      totalRows: 0,
      valid: [],
      issues: [],
      missingColumns: ["The first sheet has no data rows."],
      detectedColumns: {},
    };
  }

  // ── Search up to the first 25 rows for the true header row ──────────────
  let headerRowIdx = 0;
  let maxMatchedCount = -1;
  let bestHeaderMap = new Map<string, { colIndex: number; headerName: string }>();
  const detectedColumns: Record<string, string> = {};

  // We match highly specific fields first before generic words like "name" or "role".
  const priorityFields: (keyof typeof IMPORT_COLUMNS)[] = [
    "leetcodeUsername",
    "registerNo",
    "email",
    "githubUrl",
    "linkedinUrl",
    "department",
    "year",
    "section",
    "role",
    "name",
  ];

  const searchLimit = Math.min(25, rawMatrix.length);
  for (let r = 0; r < searchLimit; r++) {
    const row = rawMatrix[r] || [];
    if (!Array.isArray(row) || row.length === 0) continue;

    const usedIndices = new Set<number>();
    const candidateMap = new Map<
      string,
      { colIndex: number; headerName: string }
    >();

    for (const field of priorityFields) {
      const aliases = IMPORT_COLUMNS[field];

      // 1) Try exact match
      let matchIndex = row.findIndex((cellVal, idx) => {
        if (usedIndices.has(idx)) return false;
        return (aliases as readonly string[]).includes(
          normalizeHeader(String(cellVal)),
        );
      });

      // 2) Try startsWith match (e.g. "name of the student (initial at the last)")
      if (matchIndex === -1) {
        matchIndex = row.findIndex((cellVal, idx) => {
          if (usedIndices.has(idx)) return false;
          const norm = normalizeHeader(String(cellVal));
          if (!norm) return false;
          return aliases.some((alias) => norm.startsWith(alias));
        });
      }

      // 3) Try substring/word inclusion match (e.g. "student leetcode id url")
      if (matchIndex === -1) {
        matchIndex = row.findIndex((cellVal, idx) => {
          if (usedIndices.has(idx)) return false;
          const norm = ` ${normalizeHeader(String(cellVal))} `;
          if (norm.trim() === "") return false;
          return aliases.some((alias) => norm.includes(` ${alias} `));
        });
      }

      if (matchIndex !== -1) {
        usedIndices.add(matchIndex);
        candidateMap.set(field, {
          colIndex: matchIndex,
          headerName: String(row[matchIndex] || field).trim(),
        });
      }
    }

    // Prefer the row that matches the greatest number of target columns.
    if (candidateMap.size > maxMatchedCount) {
      maxMatchedCount = candidateMap.size;
      headerRowIdx = r;
      bestHeaderMap = candidateMap;
    }
  }

  for (const [field, meta] of bestHeaderMap.entries()) {
    detectedColumns[field] = meta.headerName;
  }

  const required: (keyof typeof IMPORT_COLUMNS)[] = requireCoreColumns
    ? ["registerNo", "name", "department", "leetcodeUsername"]
    : ["registerNo"];
  const missingColumns = required
    .filter((field) => !bestHeaderMap.has(field))
    .map((field) => {
      const label = IMPORT_TEMPLATE_HEADERS.find(
        (h) => normalizeHeader(h) === IMPORT_COLUMNS[field][0],
      );
      return label ?? field;
    });

  const totalDataRows = Math.max(0, rawMatrix.length - (headerRowIdx + 1));

  if (missingColumns.length > 0) {
    return {
      fileName,
      totalRows: totalDataRows,
      valid: [],
      issues: [],
      missingColumns,
      detectedColumns,
    };
  }

  const get = (row: unknown[], field: keyof typeof IMPORT_COLUMNS): string => {
    const meta = bestHeaderMap.get(field);
    return meta ? cell(row[meta.colIndex]) : "";
  };

  const valid: ParsedRow[] = [];
  const issues: RowIssue[] = [];

  const seenRegisterNos = new Set<string>();
  const seenUsernames = new Set<string>();

  for (let r = headerRowIdx + 1; r < rawMatrix.length; r++) {
    const row = rawMatrix[r];
    if (!Array.isArray(row)) continue;

    const rowNumber = r + 1; // 1-based line number in Excel

    const registerNo = get(row, "registerNo").toUpperCase();
    const name = get(row, "name");
    const rawDepartment = get(row, "department").trim();
    const canonicalDepartment = resolveOfficialDepartment(rawDepartment);
    const department = canonicalDepartment ?? rawDepartment;
    const rawUsername = get(row, "leetcodeUsername");
    const leetcodeUsername = sanitizeUsername(rawUsername);

    // Skip fully blank rows — trailing empties are extremely common in Excel.
    if (!registerNo && !name && !rawUsername && !rawDepartment) continue;

    const reject = (reason: string, kind: RowIssue["kind"] = "invalid") => {
      issues.push({
        rowNumber,
        registerNo,
        leetcodeUsername: rawUsername,
        reason,
        kind,
      });
    };

    if (!registerNo) {
      reject("Register number is empty");
      continue;
    }
    if (requireCoreColumns && !name) {
      reject("Name is empty");
      continue;
    }
    if (requireCoreColumns && !rawDepartment) {
      reject("Department is empty");
      continue;
    }
    if (rawDepartment && !canonicalDepartment) {
      reject(
        `Unknown department "${rawDepartment}". Allowed values: ${OFFICIAL_DEPARTMENT_CODES.join(", ")}`,
      );
      continue;
    }
    if (requireCoreColumns && !rawUsername) {
      reject("LeetCode username is empty");
      continue;
    }
    if (rawUsername && !isValidUsername(leetcodeUsername)) {
      reject(
        `"${rawUsername}" is not a valid LeetCode username (letters, digits, . _ - only)`,
      );
      continue;
    }

    if (seenRegisterNos.has(registerNo)) {
      reject(
        `Register number ${registerNo} appears more than once in this file`,
        "duplicate",
      );
      continue;
    }
    if (rawUsername) {
      const usernameKey = leetcodeUsername.toLowerCase();
      if (seenUsernames.has(usernameKey)) {
        reject(
          `LeetCode username "${leetcodeUsername}" appears more than once in this file`,
          "duplicate",
        );
        continue;
      }
      seenUsernames.add(usernameKey);
    }

    seenRegisterNos.add(registerNo);

    const role = parseRole(get(row, "role"));
    const rawEmail = get(row, "email").trim().toLowerCase();
    if (rawEmail && !SIMPLE_EMAIL_REGEX.test(rawEmail)) {
      reject(`Invalid email address "${rawEmail}"`);
      continue;
    }

    const rawGithub = get(row, "githubUrl").trim();
    const githubUrl = rawGithub ? safeUrlOrNull(rawGithub) : null;
    if (rawGithub && !githubUrl) {
      reject(`Invalid GitHub URL "${rawGithub}"`);
      continue;
    }

    const rawLinkedin = get(row, "linkedinUrl").trim();
    const linkedinUrl = rawLinkedin ? safeUrlOrNull(rawLinkedin) : null;
    if (rawLinkedin && !linkedinUrl) {
      reject(`Invalid LinkedIn URL "${rawLinkedin}"`);
      continue;
    }

    valid.push({
      rowNumber,
      registerNo,
      name: name || null,
      department: rawDepartment ? department : null,
      year: role === "STAFF" ? null : parseYear(get(row, "year")),
      section: role === "STAFF" ? null : parseSection(get(row, "section")),
      role,
      leetcodeUsername: rawUsername ? leetcodeUsername : null,
      email: rawEmail || null,
      githubUrl,
      linkedinUrl,
    });
  }

  return {
    fileName,
    totalRows: totalDataRows,
    valid,
    issues,
    missingColumns: [],
    detectedColumns,
  };
}

/** Builds the downloadable starter template with sample rows and an Instructions sheet. */
export function buildTemplateWorkbook(): Buffer {
  const sample = [
    {
      "Register No": "723723104001",
      Name: "Abish A",
      Department: "CSE",
      Year: "4",
      Section: "A",
      Role: "Student",
      "LeetCode Username": "abish05",
      Email: "723723104001@vsbcetc.org",
      "GitHub URL": "https://github.com/abish05",
      "LinkedIn URL": "https://www.linkedin.com/in/abish05",
    },
    {
      "Register No": "723724205012",
      Name: "Arun K",
      Department: "IT",
      Year: "2",
      Section: "B",
      Role: "Student",
      "LeetCode Username": "arun_codes",
      Email: "723724205012@vsbcetc.org",
      "GitHub URL": "",
      "LinkedIn URL": "",
    },
    {
      "Register No": "723724106045",
      Name: "Priya S",
      Department: "ECE",
      Year: "3",
      Section: "E",
      Role: "Student",
      "LeetCode Username": "priya_ec",
      Email: "",
      "GitHub URL": "",
      "LinkedIn URL": "",
    },
    {
      "Register No": "1001",
      Name: "Dr. Kumar",
      Department: "CSE",
      Year: "-",
      Section: "-",
      Role: "Staff",
      "LeetCode Username": "drkumar",
      Email: "kumar@vsbcetc.org",
      "GitHub URL": "",
      "LinkedIn URL": "",
    },
  ];

  const sheet = XLSX.utils.json_to_sheet(sample, {
    header: [...IMPORT_TEMPLATE_HEADERS],
  });
  sheet["!cols"] = [
    { wch: 16 },
    { wch: 24 },
    { wch: 14 },
    { wch: 8 },
    { wch: 10 },
    { wch: 10 },
    { wch: 22 },
    { wch: 28 },
    { wch: 30 },
    { wch: 34 },
  ];

  const instructions = XLSX.utils.json_to_sheet([
    { Field: "Register No", Required: "Yes", Notes: "Unique student register number or staff ID (e.g. 723723104001 or 1001)." },
    { Field: "Name", Required: "Yes", Notes: "Full name of the student or staff member." },
    { Field: "Department", Required: "Yes", Notes: `Official codes only: ${OFFICIAL_DEPARTMENT_CODES.join(", ")}.` },
    { Field: "Year", Required: "Optional", Notes: "1–4 (or I–IV) for students; leave blank or '-' for staff." },
    { Field: "Section", Required: "Optional", Notes: "Section (A, B, C, D, E, etc.) for students; blank or '-' for staff." },
    { Field: "Role", Required: "Optional", Notes: "Student or Staff (defaults to Student)." },
    { Field: "LeetCode Username", Required: "Yes", Notes: "LeetCode handle or full leetcode.com/u/<username> URL." },
    { Field: "Email", Required: "Optional", Notes: "Microsoft 365 institutional email (enables email-based portal linking)." },
    { Field: "GitHub URL", Required: "Optional", Notes: "Full https://github.com/<username> profile URL." },
    { Field: "LinkedIn URL", Required: "Optional", Notes: "Full https://www.linkedin.com/in/<handle> profile URL." },
  ]);
  instructions["!cols"] = [{ wch: 20 }, { wch: 12 }, { wch: 68 }];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Users");
  XLSX.utils.book_append_sheet(workbook, instructions, "Instructions");

  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

/** Serialises arbitrary report rows to an .xlsx buffer (used by every export). */
export function buildWorkbook(
  rows: Record<string, unknown>[],
  sheetName = "Report",
): Buffer {
  const sheet = XLSX.utils.json_to_sheet(rows);

  if (rows.length > 0) {
    sheet["!cols"] = Object.keys(rows[0]).map((key) => ({
      wch: Math.min(
        40,
        Math.max(
          key.length + 2,
          ...rows.slice(0, 200).map((row) => String(row[key] ?? "").length + 2),
        ),
      ),
    }));
  }

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, sheetName.slice(0, 31));
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
