import type { NextRequest } from "next/server";

import { handleError, ok } from "@/lib/api";
import {
  summarizeAccreditation,
  summarizeByDepartment,
  summarizePlacements,
  type OfferRecord,
} from "@/lib/placement-stats";
import { requirePermission } from "@/lib/permission-guard";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/analytics/institutional — the figures an accreditation return asks
 * for, derived from live records rather than typed in by hand.
 *
 * Denominators are read from the student roster, not inferred from how many
 * students happened to apply for a placement. Everything this cannot establish
 * from data is returned as null and named in `incomplete`, so a reader can see
 * which cells still need an authoritative source.
 */
export async function GET(request: NextRequest) {
  const { admin, response } = await requirePermission("placements.read", {
    minScope: "INSTITUTION",
    resource: "GET /api/analytics/institutional",
  });
  if (response) return response;
  void admin;

  try {
    const sp = new URL(request.url).searchParams;
    const placementYear = sp.get("placementYear");

    const [offers, rosterByDepartment, totalActive] = await Promise.all([
      prisma.placementOffer.findMany({
        where: placementYear ? { placementYear } : {},
        select: {
          userId: true,
          ctcAnnual: true,
          status: true,
          companyId: true,
          user: { select: { department: true } },
        },
      }),
      prisma.user.groupBy({
        by: ["department"],
        where: { role: "STUDENT", status: "ACTIVE" },
        _count: { _all: true },
      }),
      prisma.user.count({ where: { role: "STUDENT", status: "ACTIVE" } }),
    ]);

    const records: OfferRecord[] = offers.map((o) => ({
      userId: o.userId,
      department: o.user.department,
      ctcAnnual: o.ctcAnnual,
      status: o.status,
      companyId: o.companyId,
    }));

    const eligibleByDepartment = Object.fromEntries(
      rosterByDepartment.map((r) => [r.department, r._count._all]),
    );

    const placement = summarizePlacements(records, totalActive);

    // Graduating cohort, higher studies and entrepreneurship have no
    // authoritative source in this system yet. They are reported as zero
    // inputs, which summarizeAccreditation turns into nulls plus an explicit
    // `incomplete` list rather than into a figure nobody can defend.
    const accreditation = summarizeAccreditation({
      placement,
      graduatingStudents: 0,
      passedInStipulatedTime: 0,
      higherStudies: 0,
      entrepreneurs: 0,
    });

    return ok({
      placementYear: placementYear ?? "all",
      placement,
      byDepartment: summarizeByDepartment(records, eligibleByDepartment),
      accreditation,
      provenance: {
        eligibleStudents: "Active students on the roster",
        offers: "placement_offers recorded by the placement office",
        unavailable: [
          "graduatingStudents",
          "passedInStipulatedTime",
          "higherStudies",
          "entrepreneurs",
        ],
        note:
          "Progression and success-rate figures need an examination result set and a graduate-outcome survey. Until those exist they are returned as null, never as zero.",
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
