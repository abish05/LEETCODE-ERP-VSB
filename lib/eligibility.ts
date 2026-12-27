/**
 * Pure placement opportunity eligibility evaluator.
 */

export interface EligibilityRules {
  departments: string[];
  years: number[];
  minLeetCodeSolved: number | null;
  requireActivePortfolio: boolean;
}

export interface StudentEligibilityInput {
  department: string;
  year: string | null;
  totalSolved: number;
  hasActiveProject: boolean;
}

export function evaluateOpportunityEligibility(
  student: StudentEligibilityInput,
  rules: EligibilityRules | null | undefined,
): { eligible: boolean; reasons: string[] } {
  if (!rules) return { eligible: true, reasons: [] };

  const reasons: string[] = [];

  if (rules.departments.length > 0) {
    const allowed = new Set(rules.departments.map((d) => d.trim().toUpperCase()));
    if (!allowed.has(student.department.trim().toUpperCase())) {
      reasons.push(`Restricted to departments: ${rules.departments.join(", ")}.`);
    }
  }

  if (rules.years.length > 0) {
    const studentYear = student.year ? Number(student.year) : NaN;
    if (!Number.isInteger(studentYear) || !rules.years.includes(studentYear)) {
      reasons.push(`Restricted to year(s): ${rules.years.join(", ")}.`);
    }
  }

  if (
    rules.minLeetCodeSolved !== null &&
    student.totalSolved < rules.minLeetCodeSolved
  ) {
    reasons.push(
      `Requires at least ${rules.minLeetCodeSolved} LeetCode problems solved (current: ${student.totalSolved}).`,
    );
  }

  if (rules.requireActivePortfolio && !student.hasActiveProject) {
    reasons.push("Requires at least one active project in your portfolio.");
  }

  return { eligible: reasons.length === 0, reasons };
}
