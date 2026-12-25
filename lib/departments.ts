/**
 * Centralized Official Department Registry for LeetTrack AI (VSBCETC).
 *
 * Single source of truth for both frontend and backend components.
 * Supports exactly the seven official institutional departments — including
 * departments that currently have zero students (e.g. AIML, MECH).
 *
 * Only the four approved legacy aliases and the three verified register-number
 * branch codes are mapped. Do NOT invent additional mappings.
 */

export type DepartmentCode =
  | "AI&DS"
  | "AIML"
  | "CSE"
  | "ECE"
  | "EEE"
  | "IT"
  | "MECH";

export interface OfficialDepartment {
  code: DepartmentCode;
  name: string;
  label: string;
  aliases: readonly string[];
  verifiedBranchCodes: readonly string[];
}

export const OFFICIAL_DEPARTMENTS: readonly OfficialDepartment[] = Object.freeze([
  {
    code: "AI&DS",
    name: "Artificial Intelligence and Data Science",
    label: "AI&DS — Artificial Intelligence and Data Science",
    aliases: ["AIDS"],
    verifiedBranchCodes: [],
  },
  {
    code: "AIML",
    name: "Artificial Intelligence and Machine Learning",
    label: "AIML — Artificial Intelligence and Machine Learning",
    aliases: [],
    verifiedBranchCodes: [],
  },
  {
    code: "CSE",
    name: "Computer Science and Engineering",
    label: "CSE — Computer Science and Engineering",
    aliases: ["III"],
    verifiedBranchCodes: ["104"],
  },
  {
    code: "ECE",
    name: "Electronics and Communication Engineering",
    label: "ECE — Electronics and Communication Engineering",
    aliases: ["ECE+D266:D318"],
    verifiedBranchCodes: ["106"],
  },
  {
    code: "EEE",
    name: "Electrical and Electronics Engineering",
    label: "EEE — Electrical and Electronics Engineering",
    aliases: [],
    verifiedBranchCodes: [],
  },
  {
    code: "IT",
    name: "Information Technology",
    label: "IT — Information Technology",
    aliases: ["B.TECH IT"],
    verifiedBranchCodes: ["205"],
  },
  {
    code: "MECH",
    name: "Mechanical Engineering",
    label: "MECH — Mechanical Engineering",
    aliases: [],
    verifiedBranchCodes: [],
  },
]);

/** Canonical ordered list of all seven official department codes. */
export const OFFICIAL_DEPARTMENT_CODES: readonly DepartmentCode[] = Object.freeze(
  OFFICIAL_DEPARTMENTS.map((d) => d.code),
);

const OFFICIAL_CODE_SET = new Set<string>(OFFICIAL_DEPARTMENT_CODES);

/**
 * Approved legacy alias lookup (normalized uppercase key -> official code).
 * Strictly limited to the four confirmed mappings:
 *   AIDS -> AI&DS
 *   B.TECH IT -> IT
 *   III -> CSE
 *   ECE+D266:D318 -> ECE
 */
export const APPROVED_DEPARTMENT_ALIASES: Readonly<Record<string, DepartmentCode>> =
  Object.freeze(
    Object.fromEntries(
      OFFICIAL_DEPARTMENTS.flatMap((dept) =>
        dept.aliases.map((alias) => [canonicalizeSpacing(alias), dept.code]),
      ),
    ) as Record<string, DepartmentCode>,
  );

/** Verified register-number branch codes ONLY (104 -> CSE, 106 -> ECE, 205 -> IT). */
export const VERIFIED_BRANCH_CODES: Readonly<Record<string, DepartmentCode>> =
  Object.freeze(
    Object.fromEntries(
      OFFICIAL_DEPARTMENTS.flatMap((dept) =>
        dept.verifiedBranchCodes.map((code) => [code, dept.code]),
      ),
    ) as Record<string, DepartmentCode>,
  );

const DEPARTMENT_MAP: ReadonlyMap<DepartmentCode, OfficialDepartment> = new Map(
  OFFICIAL_DEPARTMENTS.map((d) => [d.code, d]),
);

function canonicalizeSpacing(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, " ");
}

/**
 * Normalizes whitespace/casing and maps ONLY the four approved legacy aliases
 * to their official department code.
 *
 * Unknown values are preserved (trimmed/uppercased) for investigation — they
 * are NEVER silently reassigned to another department.
 */
export function normalizeDepartment(value: string): string {
  const cleaned = canonicalizeSpacing(value ?? "");
  if (!cleaned) return "";
  if (OFFICIAL_CODE_SET.has(cleaned)) return cleaned;
  if (Object.prototype.hasOwnProperty.call(APPROVED_DEPARTMENT_ALIASES, cleaned)) {
    return APPROVED_DEPARTMENT_ALIASES[cleaned];
  }
  return cleaned;
}

/**
 * Returns the canonical `DepartmentCode` if `value` is one of the 7 official
 * departments or one of the 4 approved legacy aliases; otherwise returns `null`.
 */
export function resolveOfficialDepartment(
  value: string | null | undefined,
): DepartmentCode | null {
  if (!value) return null;
  const normalized = normalizeDepartment(value);
  return OFFICIAL_CODE_SET.has(normalized)
    ? (normalized as DepartmentCode)
    : null;
}

/** Validates whether `value` resolves to one of the seven official departments. */
export function isOfficialDepartment(
  value: string | null | undefined,
): value is DepartmentCode {
  return resolveOfficialDepartment(value) !== null;
}

/** Returns metadata for an official department code (or approved alias). */
export function getDepartmentInfo(
  value: string | null | undefined,
): OfficialDepartment | null {
  const code = resolveOfficialDepartment(value);
  return code ? (DEPARTMENT_MAP.get(code) ?? null) : null;
}

/** Returns the full official department name, falling back to the raw value. */
export function getDepartmentName(value: string): string {
  const info = getDepartmentInfo(value);
  return info ? info.name : value;
}

/**
 * Normalizes and deduplicates an array of department values against the official
 * registry. Returns canonical official codes first (in registry order), optionally
 * excluding unknowns (default: official codes only so dropdowns never show aliases
 * or duplicates).
 */
export function dedupeOfficialDepartments(
  values: readonly (string | null | undefined)[],
  options?: { includeAllOfficial?: boolean; includeUnknown?: boolean },
): string[] {
  const seenOfficial = new Set<DepartmentCode>();
  const seenUnknown = new Set<string>();

  if (options?.includeAllOfficial) {
    for (const code of OFFICIAL_DEPARTMENT_CODES) {
      seenOfficial.add(code);
    }
  }

  for (const raw of values) {
    if (!raw) continue;
    const normalized = normalizeDepartment(raw);
    if (!normalized) continue;
    if (OFFICIAL_CODE_SET.has(normalized)) {
      seenOfficial.add(normalized as DepartmentCode);
    } else if (options?.includeUnknown) {
      seenUnknown.add(normalized);
    }
  }

  const orderedOfficial = OFFICIAL_DEPARTMENT_CODES.filter((code) =>
    seenOfficial.has(code),
  );
  if (!options?.includeUnknown || seenUnknown.size === 0) {
    return orderedOfficial;
  }
  return [...orderedOfficial, ...[...seenUnknown].sort()];
}

/** Always returns a fresh copy of the seven official department codes. */
export function getAllOfficialDepartmentCodes(): DepartmentCode[] {
  return [...OFFICIAL_DEPARTMENT_CODES];
}
