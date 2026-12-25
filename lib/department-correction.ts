/**
 * Centralized, verifiable register-number parser & department correction engine.
 *
 * Register-number format (12 numeric digits):
 *   CCCC YY BBB SSS
 *   - collegeCode   (chars 0–3): e.g. 7237
 *   - batchYear     (chars 4–5): e.g. 25
 *   - branchCode    (chars 6–8): e.g. 205
 *   - studentNumber (chars 9–11): e.g. 040
 *
 * IMPORTANT:
 * Only verified mappings are configured below. Do NOT invent mappings for
 * unverified branch codes (e.g. 105, 234, 243). Unknown branch codes and
 * malformed register numbers MUST remain unchanged.
 */

import { VERIFIED_BRANCH_CODES as REGISTRY_BRANCH_CODES } from "./departments";

export const EXPECTED_COLLEGE_CODE = "7237";

/** Verified institutional branch-code mappings, sourced from `lib/departments.ts`. */
export const VERIFIED_BRANCH_CODES: Readonly<Record<string, string>> =
  REGISTRY_BRANCH_CODES;

export interface ParsedRegisterNumber {
  valid: true;
  raw: string;
  normalized: string;
  collegeCode: string;
  batchYear: string;
  branchCode: string;
  studentNumber: string;
}

export interface MalformedRegisterNumber {
  valid: false;
  raw: string;
  normalized: string;
  reason: "invalid_format" | "unexpected_college_code";
}

export type RegisterParseResult = ParsedRegisterNumber | MalformedRegisterNumber;

const TWELVE_DIGITS = /^\d{12}$/;

/**
 * Parses a 12-digit institutional register number.
 * Flags non-12-digit values or unexpected college prefixes as malformed so they
 * are never overwritten automatically.
 */
export function parseRegisterNumber(
  registerNo: string,
  options?: { expectedCollegeCode?: string | null },
): RegisterParseResult {
  const raw = registerNo ?? "";
  const normalized = raw.trim().replace(/\s+/g, "");

  if (!TWELVE_DIGITS.test(normalized)) {
    return {
      valid: false,
      raw,
      normalized,
      reason: "invalid_format",
    };
  }

  const collegeCode = normalized.slice(0, 4);
  const expected =
    options?.expectedCollegeCode === undefined
      ? EXPECTED_COLLEGE_CODE
      : options.expectedCollegeCode;

  if (expected && collegeCode !== expected) {
    return {
      valid: false,
      raw,
      normalized,
      reason: "unexpected_college_code",
    };
  }

  return {
    valid: true,
    raw,
    normalized,
    collegeCode,
    batchYear: normalized.slice(4, 6),
    branchCode: normalized.slice(6, 9),
    studentNumber: normalized.slice(9, 12),
  };
}

export function mapBranchCodeToDepartment(
  branchCode: string,
  mapping: Readonly<Record<string, string>> = VERIFIED_BRANCH_CODES,
): string | null {
  const code = branchCode.trim();
  return Object.prototype.hasOwnProperty.call(mapping, code)
    ? mapping[code]
    : null;
}

export interface CorrectionInputUser {
  id: string;
  registerNo: string;
  name: string;
  department: string;
  role: string;
}

export interface CorrectionChangeItem {
  id: string;
  registerNo: string;
  name: string;
  role: string;
  branchCode: string;
  oldDepartment: string;
  newDepartment: string;
}

export interface UnknownBranchItem {
  id: string;
  registerNo: string;
  name: string;
  role: string;
  branchCode: string;
  currentDepartment: string;
}

export interface MalformedRegisterItem {
  id: string;
  registerNo: string;
  name: string;
  role: string;
  currentDepartment: string;
  reason: "invalid_format" | "unexpected_college_code";
}

export interface DepartmentCorrectionPlan {
  mappings: Record<string, string>;
  expectedCollegeCode: string | null;
  summary: {
    totalUsers: number;
    toUpdate: number;
    alreadyCorrect: number;
    unknownBranchCount: number;
    malformedCount: number;
  };
  /** Affected counts grouped by `oldDepartment -> newDepartment`. */
  changesByTransition: Array<{
    oldDepartment: string;
    newDepartment: string;
    count: number;
  }>;
  /** Affected counts grouped by target department. */
  affectedByTargetDepartment: Array<{
    department: string;
    count: number;
  }>;
  /** Counts of unverified branch codes (left untouched). */
  unknownBranchSummary: Array<{
    branchCode: string;
    count: number;
  }>;
  changes: CorrectionChangeItem[];
  unknownBranches: UnknownBranchItem[];
  malformed: MalformedRegisterItem[];
}

/**
 * Pure planner: classifies every user row without modifying the database.
 * Guarantees unknown branch codes and malformed register numbers are NEVER
 * added to `changes`.
 */
export function buildDepartmentCorrectionPlan(
  users: readonly CorrectionInputUser[],
  options?: {
    mapping?: Readonly<Record<string, string>>;
    expectedCollegeCode?: string | null;
  },
): DepartmentCorrectionPlan {
  const mapping = options?.mapping ?? VERIFIED_BRANCH_CODES;
  const expectedCollegeCode =
    options?.expectedCollegeCode === undefined
      ? EXPECTED_COLLEGE_CODE
      : options.expectedCollegeCode;

  const changes: CorrectionChangeItem[] = [];
  const unknownBranches: UnknownBranchItem[] = [];
  const malformed: MalformedRegisterItem[] = [];
  let alreadyCorrect = 0;

  const transitionCounts = new Map<string, number>();
  const targetCounts = new Map<string, number>();
  const unknownCounts = new Map<string, number>();

  for (const user of users) {
    const parsed = parseRegisterNumber(user.registerNo, { expectedCollegeCode });

    if (!parsed.valid) {
      malformed.push({
        id: user.id,
        registerNo: user.registerNo,
        name: user.name,
        role: user.role,
        currentDepartment: user.department,
        reason: parsed.reason,
      });
      continue;
    }

    const mappedDept = mapBranchCodeToDepartment(parsed.branchCode, mapping);
    if (!mappedDept) {
      unknownBranches.push({
        id: user.id,
        registerNo: user.registerNo,
        name: user.name,
        role: user.role,
        branchCode: parsed.branchCode,
        currentDepartment: user.department,
      });
      unknownCounts.set(
        parsed.branchCode,
        (unknownCounts.get(parsed.branchCode) ?? 0) + 1,
      );
      continue;
    }

    if (user.department === mappedDept) {
      alreadyCorrect++;
      continue;
    }

    changes.push({
      id: user.id,
      registerNo: user.registerNo,
      name: user.name,
      role: user.role,
      branchCode: parsed.branchCode,
      oldDepartment: user.department,
      newDepartment: mappedDept,
    });

    const tKey = `${user.department}\0${mappedDept}`;
    transitionCounts.set(tKey, (transitionCounts.get(tKey) ?? 0) + 1);
    targetCounts.set(mappedDept, (targetCounts.get(mappedDept) ?? 0) + 1);
  }

  const changesByTransition = [...transitionCounts.entries()]
    .map(([key, count]) => {
      const [oldDepartment, newDepartment] = key.split("\0");
      return { oldDepartment, newDepartment, count };
    })
    .sort((a, b) => b.count - a.count || a.oldDepartment.localeCompare(b.oldDepartment));

  const affectedByTargetDepartment = [...targetCounts.entries()]
    .map(([department, count]) => ({ department, count }))
    .sort((a, b) => b.count - a.count || a.department.localeCompare(b.department));

  const unknownBranchSummary = [...unknownCounts.entries()]
    .map(([branchCode, count]) => ({ branchCode, count }))
    .sort((a, b) => b.count - a.count || a.branchCode.localeCompare(b.branchCode));

  return {
    mappings: { ...mapping },
    expectedCollegeCode,
    summary: {
      totalUsers: users.length,
      toUpdate: changes.length,
      alreadyCorrect,
      unknownBranchCount: unknownBranches.length,
      malformedCount: malformed.length,
    },
    changesByTransition,
    affectedByTargetDepartment,
    unknownBranchSummary,
    changes,
    unknownBranches,
    malformed,
  };
}
