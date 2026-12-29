import { OFFICIAL_DEPARTMENT_CODES } from "./departments";

export const APP_NAME = "CONTROL UNIT";
export const APP_TAGLINE = "Enterprise Academic Control Platform";
export const COLLEGE_NAME = "V.S.B. College of Engineering Technical Campus";
export const COLLEGE_SHORT = "VSBCETC";
export const COLLEGE_LOCATION = "Coimbatore – 642109";
export const COLLEGE_MOTTO = "Hard Work Is Key To Success";

/** Buckets used by the Split Report. `max: null` means "and above". */
export const SPLIT_BUCKETS = [
  { id: "b1", label: "1–10", min: 1, max: 10 },
  { id: "b2", label: "11–25", min: 11, max: 25 },
  { id: "b3", label: "26–50", min: 26, max: 50 },
  { id: "b4", label: "51–100", min: 51, max: 100 },
  { id: "b5", label: "101–200", min: 101, max: 200 },
  { id: "b6", label: "201–500", min: 201, max: 500 },
  { id: "b7", label: "501–1000", min: 501, max: 1000 },
  { id: "b8", label: "1000+", min: 1001, max: null },
] as const;

/** Users with zero solved are reported separately so they never hide in "1–10". */
export const ZERO_BUCKET = { id: "b0", label: "0 (Not Started)", min: 0, max: 0 };

/** Official seven departments, sourced from centralized `lib/departments.ts`. */
export const DEPARTMENTS = OFFICIAL_DEPARTMENT_CODES;

export const YEARS = ["1", "2", "3", "4"] as const;
export const SECTIONS = ["A", "B", "C", "D", "E"] as const;

export const DIFFICULTY_COLORS = {
  easy: "#00b8a3",
  medium: "#ffb800",
  hard: "#ff375f",
} as const;

/** Brand palette, mirrored in `app/globals.css` as CSS custom properties. */
export const CHART_COLORS = [
  "#2563eb",
  "#0b1f3a",
  "#1d4ed8",
  "#16a34a",
  "#0284c7",
  "#dc2626",
  "#d97706",
  "#475569",
  "#0f766e",
  "#6366f1",
] as const;

/** Days without a solve before a user is flagged inactive. */
export const INACTIVE_THRESHOLD_DAYS = 7;

export const SETTING_KEYS = {
  SYNC_HOUR_IST: "sync_hour_ist",
  SYNC_MINUTE_IST: "sync_minute_ist",
  INACTIVE_DAYS: "inactive_threshold_days",
  COLLEGE_NAME: "college_name",
  LAST_SYNC_AT: "last_sync_at",
} as const;

export const DEFAULT_SETTINGS: Record<string, string> = {
  [SETTING_KEYS.SYNC_HOUR_IST]: "19",
  [SETTING_KEYS.SYNC_MINUTE_IST]: "0",
  [SETTING_KEYS.INACTIVE_DAYS]: String(INACTIVE_THRESHOLD_DAYS),
  [SETTING_KEYS.COLLEGE_NAME]: COLLEGE_NAME,
};

/** Column headers accepted by the bulk importer (case/spacing insensitive). */
export const IMPORT_COLUMNS = {
  registerNo: [
    "register no",
    "registerno",
    "register number",
    "regno",
    "reg no",
    "roll no",
    "rollno",
    "roll number",
    "student id",
    "reg num",
    "register num",
    "id number",
    "id no",
    "id",
  ],
  name: [
    "name of the student",
    "name of student",
    "student name",
    "full name",
    "staff name",
    "name",
  ],
  department: ["department", "dept", "branch", "course", "stream", "program", "programme"],
  year: ["year of study", "study year", "current year", "cur year", "year", "yr"],
  section: ["class section", "section", "sec", "class"],
  role: ["role", "type", "category", "user type", "user role"],
  leetcodeUsername: [
    "leetcode username",
    "leetcodeusername",
    "leetcode id",
    "leetcode url",
    "leetcode link",
    "leetcode profile",
    "leetcode handle",
    "leetcode",
    "username",
    "handle",
    "lc username",
    "lc id",
    "lc handle",
    "lc",
  ],
  email: [
    "email id",
    "email",
    "mail id",
    "mail",
    "e-mail",
    "student email",
    "staff email",
    "college email",
    "official email",
    "institutional email",
    "microsoft 365 email",
    "microsoft email",
    "m365 email",
  ],
  githubUrl: ["github url", "github link", "github profile", "github id", "github"],
  linkedinUrl: ["linkedin url", "linkedin link", "linkedin profile", "linkedin"],
  status: ["status", "user status", "account status", "active", "state"],
  /// Must be matched BEFORE registerNo: several of its aliases contain
  /// "roll no" and "id no", which registerNo would otherwise claim by
  /// substring and leave the ID card column unread.
  idCardNo: [
    "id card roll no",
    "id card roll number",
    "id card no",
    "id card number",
    "idcardno",
    "id card",
    "card no",
    "card number",
    "college id no",
    "college id",
    "biometric id",
    "biometric no",
    "punch id",
    "punch no",
    "employee code",
    "emp code",
  ],
  dateOfBirth: [
    "date of birth",
    "dateofbirth",
    "birth date",
    "birthdate",
    "dob",
    "d.o.b",
    "born on",
  ],
  phone: [
    "phone number",
    "phone no",
    "mobile number",
    "mobile no",
    "contact number",
    "contact no",
    "phone",
    "mobile",
    "contact",
    "cell",
  ],
  /// Not a User field. Chooses which academic year's classes a row enrols into;
  /// blank means the active academic year.
  academicYear: [
    "academic year",
    "academic yr",
    "batch",
    "batch year",
    "admission batch",
    "ay",
  ],
} as const;

export const IMPORT_TEMPLATE_HEADERS = [
  "Register No",
  "Name",
  "Department",
  "Year",
  "Section",
  "Role",
  "LeetCode Username",
  "Email",
  "GitHub URL",
  "LinkedIn URL",
  "Status",
  "Academic Year",
  "ID Card Roll No",
  "Date of Birth",
  "Phone Number",
] as const;
