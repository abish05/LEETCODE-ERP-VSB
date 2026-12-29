import * as XLSX from "xlsx";
import type { Role, UserStatus } from "@prisma/client";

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
  /** `null` when the Status cell is absent/blank, so updates preserve it. */
  status: UserStatus | null;
  /** Not a User field — picks the academic year whose class the row enrols into. */
  academicYear: string | null;
  /** The college ID card number, distinct from registerNo. */
  idCardNo: string | null;
  /** ISO `YYYY-MM-DD`, or null when absent. */
  dateOfBirth: string | null;
  /** Ten digits, country code and separators already stripped. */
  phone: string | null;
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

/**
 * Accepts "Active", "Inactive", "Yes"/"No", "1"/"0". Returns null when the cell
 * is blank so an import never silently reactivates or disables someone whose
 * status the sheet did not mention.
 */
function parseStatus(value: string): UserStatus | null {
  const v = value.trim().toLowerCase();
  if (!v || v === "-" || v === "\u2014" || v === "na") return null;
  if (["active", "yes", "y", "true", "1", "enabled"].includes(v)) return "ACTIVE";
  if (["inactive", "no", "n", "false", "0", "disabled", "left", "alumni"].includes(v)) {
    return "INACTIVE";
  }
  if (v.startsWith("invalid")) return "INVALID_PROFILE";
  return null;
}

/** Free text matched against AcademicYear.label at enrolment time, e.g. "2023-2027". */
function parseAcademicYear(value: string): string | null {
  const raw = value.trim();
  if (!raw || raw === "-" || raw === "\u2014" || raw.toLowerCase() === "na") return null;
  // Tolerate en-dashes and spacing: "2023 – 2027" becomes "2023-2027".
  return raw.replace(/[\u2013\u2014]/g, "-").replace(/\s*-\s*/g, "-").slice(0, 32);
}

/**
 * Accepts what people actually type. Excel hands us a Date when the cell is
 * date-formatted (cellDates), but CSV and text-formatted cells arrive as
 * strings, and in India those are written day-first.
 *
 * Day-first is assumed for the ambiguous "03/04/2005" case, because that is
 * the local convention and the template says so. A date that cannot be read,
 * or that is not a plausible birth date, is rejected rather than guessed —
 * a wrong date of birth on a real student is worse than a blank one.
 */
function parseDateOfBirth(value: string): { date: string | null; error?: string } {
  const raw = value.trim();
  if (!raw || raw === "-" || raw === "—") return { date: null };

  let y: number, m: number, d: number;

  const iso = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  const dmy = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);

  if (iso) {
    y = Number(iso[1]);
    m = Number(iso[2]);
    d = Number(iso[3]);
  } else if (dmy) {
    d = Number(dmy[1]);
    m = Number(dmy[2]);
    y = Number(dmy[3]);
    // A two-digit year in a birth date is last century far more often than
    // this one: "05" is 2005, but "85" is 1985.
    if (y < 100) y += y <= 30 ? 2000 : 1900;
  } else {
    return { date: null, error: `Date of birth "${raw}" is not a date we can read (use DD/MM/YYYY)` };
  }

  if (m < 1 || m > 12 || d < 1 || d > 31) {
    return { date: null, error: `Date of birth "${raw}" is not a real date` };
  }

  // Round-trip through UTC so a day that does not exist (31 February) is
  // caught instead of silently rolling into the next month.
  const parsed = new Date(Date.UTC(y, m - 1, d));
  if (
    parsed.getUTCFullYear() !== y ||
    parsed.getUTCMonth() !== m - 1 ||
    parsed.getUTCDate() !== d
  ) {
    return { date: null, error: `Date of birth "${raw}" is not a real date` };
  }

  const year = parsed.getUTCFullYear();
  if (parsed.getTime() > Date.now()) {
    return { date: null, error: `Date of birth "${raw}" is in the future` };
  }
  if (year < 1900) {
    return { date: null, error: `Date of birth "${raw}" is before 1900` };
  }

  return { date: parsed.toISOString().slice(0, 10) };
}

/**
 * Normalises to ten digits so "+91 98765 43210", "09876543210" and
 * "98765-43210" cannot be stored as three different numbers for one person.
 */
function parsePhone(value: string): { phone: string | null; error?: string } {
  const raw = value.trim();
  if (!raw || raw === "-" || raw === "—") return { phone: null };

  let digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);

  if (digits.length !== 10) {
    return { phone: null, error: `Phone number "${raw}" is not 10 digits` };
  }
  return { phone: digits };
}

/** The number on the college ID card. Case-folded so lookups are stable. */
function parseIdCardNo(value: string): string | null {
  const raw = value.trim().toUpperCase();
  if (!raw || raw === "-" || raw === "—") return null;
  return raw;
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
    // Must precede "registerNo": its aliases contain "roll no" and "id no",
    // which registerNo would claim by substring, swallowing the ID card
    // column and leaving the register number unread.
    "idCardNo",
    "registerNo",
    "dateOfBirth",
    "phone",
    "email",
    "githubUrl",
    "linkedinUrl",
    // Must precede "year": matching is substring-based at the last resort, and
    // "year" would otherwise claim an "Academic Year" column and leave the
    // student's year of study empty.
    "academicYear",
    "department",
    "year",
    "section",
    "status",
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
  const seenIdCardNos = new Set<string>();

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

    const dob = parseDateOfBirth(get(row, "dateOfBirth"));
    if (dob.error) {
      reject(dob.error);
      continue;
    }

    const tel = parsePhone(get(row, "phone"));
    if (tel.error) {
      reject(tel.error);
      continue;
    }

    const idCardNo = parseIdCardNo(get(row, "idCardNo"));
    if (idCardNo) {
      // The column is unique in the database, so a repeat inside one file
      // would fail the whole write. Catch it here where the row number can
      // be named instead.
      if (seenIdCardNos.has(idCardNo)) {
        reject(
          `ID card number ${idCardNo} appears more than once in this file`,
          "duplicate",
        );
        continue;
      }
      seenIdCardNos.add(idCardNo);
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
      status: parseStatus(get(row, "status")),
      academicYear: parseAcademicYear(get(row, "academicYear")),
      idCardNo,
      dateOfBirth: dob.date,
      phone: tel.phone,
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
export interface TemplateContext {
  /** Academic year labels that exist, so the sheet can list real values. */
  academicYears?: ReadonlyArray<{ label: string; isActive: boolean }>;
  /** Classes that already exist, so an admin can match sections exactly. */
  classes?: ReadonlyArray<{ department: string; year: number; section: string }>;
}

/**
 * The import template.
 *
 * Three sheets, because an admin filling this in for 1,500 students needs to
 * know what a column accepts without asking: `Users` to type into,
 * `Instructions` for what each column means, and `Reference` for the values the
 * system will actually accept — department codes, academic years and the
 * sections that already exist.
 */
export function buildTemplateWorkbook(context: TemplateContext = {}): Buffer {
  const activeYear =
    context.academicYears?.find((y) => y.isActive)?.label ?? "";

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
      Status: "Active",
      "Academic Year": activeYear,
      "ID Card Roll No": "VSB23CS001",
      "Date of Birth": "14/03/2005",
      "Phone Number": "9876543210",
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
      Status: "",
      "Academic Year": "",
      "ID Card Roll No": "VSB24IT012",
      "Date of Birth": "02/09/2007",
      "Phone Number": "9876501234",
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
      Status: "",
      "Academic Year": "",
      "ID Card Roll No": "VSB24EC045",
      "Date of Birth": "",
      "Phone Number": "",
    },
    {
      "Register No": "723723104099",
      Name: "Former Student",
      Department: "CSE",
      Year: "4",
      Section: "A",
      Role: "Student",
      "LeetCode Username": "left_college",
      Email: "",
      "GitHub URL": "",
      "LinkedIn URL": "",
      Status: "Inactive",
      "Academic Year": "",
      "ID Card Roll No": "",
      "Date of Birth": "",
      "Phone Number": "",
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
      Status: "Active",
      "Academic Year": "",
      "ID Card Roll No": "VSBSTAFF1001",
      "Date of Birth": "21/06/1979",
      "Phone Number": "9843012345",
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
    { wch: 12 },
    { wch: 16 },
    { wch: 18 },
    { wch: 14 },
    { wch: 16 },
  ];
  // Freeze the header row so it stays visible over 1,500 rows.
  sheet["!freeze"] = { xSplit: "0", ySplit: "1" };

  const instructions = XLSX.utils.json_to_sheet([
    { Field: "Register No", Required: "Yes", Notes: "Unique student register number or staff ID (e.g. 723723104001 or 1001). This is the key rows are matched on, so it must be correct." },
    { Field: "Name", Required: "Yes", Notes: "Full name of the student or staff member." },
    { Field: "Department", Required: "Yes", Notes: `Official codes only: ${OFFICIAL_DEPARTMENT_CODES.join(", ")}. See the Reference sheet.` },
    { Field: "Year", Required: "Yes for students", Notes: "1-4 (or I-IV) for students; leave blank or '-' for staff. REQUIRED for class enrolment - a student with no Year is imported but not placed in a class." },
    { Field: "Section", Required: "Yes for students", Notes: "A, B, C, D, E ... for students; blank or '-' for staff. REQUIRED for class enrolment - a student with no Section is imported but not placed in a class." },
    { Field: "Role", Required: "Optional", Notes: "Student or Staff. Defaults to Student. Staff are never enrolled in a class." },
    { Field: "LeetCode Username", Required: "Yes", Notes: "LeetCode handle or full leetcode.com/u/<username> URL. Must be unique across the college." },
    { Field: "Email", Required: "Optional", Notes: "Microsoft 365 institutional email. Needed before a student can sign in to the Student Portal." },
    { Field: "GitHub URL", Required: "Optional", Notes: "Full https://github.com/<username> profile URL." },
    { Field: "LinkedIn URL", Required: "Optional", Notes: "Full https://www.linkedin.com/in/<handle> profile URL." },
    { Field: "Status", Required: "Optional", Notes: "Active or Inactive. Blank leaves an existing user's status untouched; a new row defaults to Active. Inactive hides the user from reports and stops their LeetCode sync - use it for students who have left." },
    { Field: "Academic Year", Required: "Optional", Notes: `Which year's class to enrol into, e.g. ${activeYear || "2023-2027"}. Blank uses the active academic year. See the Reference sheet.` },
    { Field: "ID Card Roll No", Required: "Optional", Notes: "The number printed on the college ID card. This is NOT the Register No - keep both columns. Must be unique: if two rows carry the same one, the second is rejected and named in the preview." },
    { Field: "Date of Birth", Required: "Optional", Notes: "Day first: DD/MM/YYYY (e.g. 14/03/2005). DD-MM-YYYY and YYYY-MM-DD are also accepted. A date that cannot be read, or that is in the future, rejects the row rather than being guessed." },
    { Field: "Phone Number", Required: "Optional", Notes: "10 digits. +91, a leading 0, spaces and dashes are all fine and are stripped - 9876543210, +91 98765 43210 and 098765-43210 are stored identically. Anything that is not 10 digits rejects the row." },
    { Field: "", Required: "", Notes: "" },
    { Field: "HOW MATCHING WORKS", Required: "", Notes: "Rows are matched on Register No, then LeetCode Username, then Email. Pick an import mode on the Import page: Add only, Fill missing fields, or Update provided fields." },
    { Field: "SENSITIVE FIELDS", Required: "", Notes: "Department, Role, LeetCode Username, Status, ID Card Roll No, Date of Birth and Phone Number are never overwritten silently. Changes to them are listed in the preview and only applied if you tick 'allow sensitive overwrite'." },
    { Field: "CLASS ENROLMENT", Required: "", Notes: "Department + Year + Section together place a student in a class. Missing classes are created automatically. Changing a student's section moves them and closes the old membership - the history is kept." },
    { Field: "PREVIEW FIRST", Required: "", Notes: "Always use Preview before Import. It writes nothing and shows exactly what would change, including which rows cannot be placed in a class." },
  ]);
  instructions["!cols"] = [{ wch: 22 }, { wch: 18 }, { wch: 96 }];

  const referenceRows: Array<Record<string, string>> = [
    ...OFFICIAL_DEPARTMENT_CODES.map((code) => ({
      Type: "Department code",
      Value: code,
      Notes: "",
    })),
    { Type: "Role", Value: "Student", Notes: "Default when the cell is blank." },
    { Type: "Role", Value: "Staff", Notes: "No Year, Section or class enrolment." },
    { Type: "Status", Value: "Active", Notes: "Included in reports and synced." },
    { Type: "Status", Value: "Inactive", Notes: "Hidden from reports; not synced." },
    { Type: "Date of Birth", Value: "14/03/2005", Notes: "Day first. 14-03-2005 and 2005-03-14 also work." },
    { Type: "Phone Number", Value: "9876543210", Notes: "10 digits. +91 and a leading 0 are stripped." },
  ];

  if (context.academicYears?.length) {
    for (const y of context.academicYears) {
      referenceRows.push({
        Type: "Academic Year",
        Value: y.label,
        Notes: y.isActive ? "ACTIVE - used when Academic Year is blank" : "",
      });
    }
  } else {
    referenceRows.push({
      Type: "Academic Year",
      Value: "(none configured)",
      Notes: "No academic year exists yet, so no student can be enrolled in a class.",
    });
  }

  if (context.classes?.length) {
    const seen = new Set<string>();
    for (const c of context.classes) {
      const value = `${c.department} / Year ${c.year} / Section ${c.section}`;
      if (seen.has(value)) continue;
      seen.add(value);
      referenceRows.push({ Type: "Existing class", Value: value, Notes: "" });
    }
  } else {
    referenceRows.push({
      Type: "Existing class",
      Value: "(none yet)",
      Notes: "Classes are created automatically from Department + Year + Section.",
    });
  }

  const reference = XLSX.utils.json_to_sheet(referenceRows, {
    header: ["Type", "Value", "Notes"],
  });
  reference["!cols"] = [{ wch: 18 }, { wch: 34 }, { wch: 62 }];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Users");
  XLSX.utils.book_append_sheet(workbook, instructions, "Instructions");
  XLSX.utils.book_append_sheet(workbook, reference, "Reference");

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
