/**
 * Placement statistics for management reporting and accreditation returns.
 *
 * These numbers get printed in an NBA/NAAC return and quoted to parents, so the
 * counting rules matter more than the arithmetic:
 *
 *   - a student holding three offers is one placed student, not three;
 *   - an undisclosed package is excluded, never counted as zero;
 *   - the denominator is students *eligible* for placement, which is supplied,
 *     never inferred from how many happened to apply.
 */

export interface OfferRecord {
  userId: string;
  department: string;
  ctcAnnual: number | null;
  status: "OFFERED" | "ACCEPTED" | "DECLINED" | "WITHDRAWN_BY_COMPANY" | "JOINED";
  companyId: string;
}

/** Which offer states count a student as placed. */
export const PLACED_STATUSES: ReadonlySet<OfferRecord["status"]> = new Set([
  "OFFERED",
  "ACCEPTED",
  "JOINED",
]);

export function countsAsPlaced(status: OfferRecord["status"]): boolean {
  return PLACED_STATUSES.has(status);
}

export interface PlacementSummary {
  eligibleStudents: number;
  /** Distinct students with at least one qualifying offer. */
  placedStudents: number;
  totalOffers: number;
  /** Students holding more than one qualifying offer. */
  multipleOfferStudents: number;
  placementPercentage: number | null;
  highestCtc: number | null;
  medianCtc: number | null;
  averageCtc: number | null;
  /** Offers whose package the company did not disclose. */
  undisclosedPackages: number;
  distinctRecruiters: number;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const value =
    sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  return Math.round(value * 100) / 100;
}

export function summarizePlacements(
  offers: readonly OfferRecord[],
  eligibleStudents: number,
): PlacementSummary {
  const qualifying = offers.filter((o) => countsAsPlaced(o.status));

  const perStudent = new Map<string, number>();
  for (const o of qualifying) {
    perStudent.set(o.userId, (perStudent.get(o.userId) ?? 0) + 1);
  }

  const packages = qualifying
    .map((o) => o.ctcAnnual)
    .filter((c): c is number => c !== null && Number.isFinite(c) && c > 0);

  const placedStudents = perStudent.size;

  return {
    eligibleStudents,
    placedStudents,
    totalOffers: qualifying.length,
    multipleOfferStudents: [...perStudent.values()].filter((n) => n > 1).length,
    // Capped at 100: more offers than eligible students is a data problem, not
    // a 140% placement rate.
    placementPercentage:
      eligibleStudents <= 0
        ? null
        : Math.min(100, Math.round((placedStudents / eligibleStudents) * 10000) / 100),
    highestCtc: packages.length > 0 ? Math.max(...packages) : null,
    medianCtc: median(packages),
    averageCtc:
      packages.length > 0
        ? Math.round((packages.reduce((a, b) => a + b, 0) / packages.length) * 100) / 100
        : null,
    undisclosedPackages: qualifying.length - packages.length,
    distinctRecruiters: new Set(qualifying.map((o) => o.companyId)).size,
  };
}

/** Per-department breakdown, each computed against its own eligible count. */
export function summarizeByDepartment(
  offers: readonly OfferRecord[],
  eligibleByDepartment: Readonly<Record<string, number>>,
): Array<{ department: string; summary: PlacementSummary }> {
  const departments = new Set([
    ...Object.keys(eligibleByDepartment),
    ...offers.map((o) => o.department),
  ]);

  return [...departments]
    .sort()
    .map((department) => ({
      department,
      summary: summarizePlacements(
        offers.filter((o) => o.department === department),
        eligibleByDepartment[department] ?? 0,
      ),
    }));
}

/* ── Accreditation evidence ───────────────────────────────────────────── */

export interface AccreditationInput {
  placement: PlacementSummary;
  /** Students who sat the final examination of the programme. */
  graduatingStudents: number;
  /** Students who passed within the stipulated duration. */
  passedInStipulatedTime: number;
  higherStudies: number;
  entrepreneurs: number;
}

export interface AccreditationSummary {
  placementPercentage: number | null;
  higherStudiesPercentage: number | null;
  /** Placement, higher studies and entrepreneurship together. */
  progressionPercentage: number | null;
  successRate: number | null;
  /** Fields whose inputs were missing, so a reader knows what is incomplete. */
  incomplete: string[];
}

/**
 * Derives the progression figures an accreditation return asks for.
 *
 * Every ratio returns null rather than zero when its denominator is missing. A
 * zero in an accreditation table reads as a measured result; null forces the
 * gap to be shown as a gap.
 */
export function summarizeAccreditation(input: AccreditationInput): AccreditationSummary {
  const incomplete: string[] = [];
  if (input.graduatingStudents <= 0) incomplete.push("graduatingStudents");
  if (input.placement.eligibleStudents <= 0) incomplete.push("eligibleStudents");

  const pct = (n: number, d: number) =>
    d <= 0 ? null : Math.min(100, Math.round((n / d) * 10000) / 100);

  const progressed =
    input.placement.placedStudents + input.higherStudies + input.entrepreneurs;

  return {
    placementPercentage: input.placement.placementPercentage,
    higherStudiesPercentage: pct(input.higherStudies, input.graduatingStudents),
    progressionPercentage: pct(progressed, input.graduatingStudents),
    successRate: pct(input.passedInStipulatedTime, input.graduatingStudents),
    incomplete,
  };
}
