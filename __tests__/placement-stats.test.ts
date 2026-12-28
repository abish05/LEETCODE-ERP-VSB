import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  countsAsPlaced,
  summarizeAccreditation,
  summarizeByDepartment,
  summarizePlacements,
  type OfferRecord,
} from "../lib/placement-stats";

const offer = (o: Partial<OfferRecord> = {}): OfferRecord => ({
  userId: "u1",
  department: "CSE",
  ctcAnnual: 600000,
  status: "OFFERED",
  companyId: "c1",
  ...o,
});

describe("placement counting", () => {
  it("counts a student with three offers once", () => {
    const s = summarizePlacements(
      [
        offer({ userId: "u1", companyId: "c1" }),
        offer({ userId: "u1", companyId: "c2" }),
        offer({ userId: "u1", companyId: "c3" }),
      ],
      10,
    );
    assert.equal(s.placedStudents, 1, "three offers is still one placed student");
    assert.equal(s.totalOffers, 3);
    assert.equal(s.multipleOfferStudents, 1);
    assert.equal(s.placementPercentage, 10);
  });

  it("excludes declined and withdrawn offers from placed counts", () => {
    assert.equal(countsAsPlaced("DECLINED"), false);
    assert.equal(countsAsPlaced("WITHDRAWN_BY_COMPANY"), false);
    assert.equal(countsAsPlaced("JOINED"), true);

    const s = summarizePlacements(
      [
        offer({ userId: "u1", status: "DECLINED" }),
        offer({ userId: "u2", status: "WITHDRAWN_BY_COMPANY" }),
        offer({ userId: "u3", status: "ACCEPTED" }),
      ],
      3,
    );
    assert.equal(s.placedStudents, 1);
  });

  it("excludes an undisclosed package instead of counting it as zero", () => {
    const s = summarizePlacements(
      [
        offer({ userId: "u1", ctcAnnual: 1_000_000 }),
        offer({ userId: "u2", ctcAnnual: null }),
      ],
      2,
    );
    assert.equal(s.averageCtc, 1_000_000, "a null package must not halve the average");
    assert.equal(s.undisclosedPackages, 1);
    assert.equal(s.placedStudents, 2, "but the student is still placed");
  });

  it("computes the median, not just the mean", () => {
    const s = summarizePlacements(
      [
        offer({ userId: "u1", ctcAnnual: 300_000 }),
        offer({ userId: "u2", ctcAnnual: 400_000 }),
        offer({ userId: "u3", ctcAnnual: 5_000_000 }),
      ],
      3,
    );
    assert.equal(s.medianCtc, 400_000, "one outlier must not define the typical package");
    assert.equal(s.highestCtc, 5_000_000);
  });

  it("averages the middle pair for an even count", () => {
    const s = summarizePlacements(
      [
        offer({ userId: "u1", ctcAnnual: 200_000 }),
        offer({ userId: "u2", ctcAnnual: 400_000 }),
      ],
      2,
    );
    assert.equal(s.medianCtc, 300_000);
  });

  it("gives no percentage when no eligible count is supplied", () => {
    const s = summarizePlacements([offer()], 0);
    assert.equal(s.placementPercentage, null, "never divide by an assumed denominator");
  });

  it("caps at 100 rather than reporting an impossible rate", () => {
    const s = summarizePlacements(
      [offer({ userId: "u1" }), offer({ userId: "u2" }), offer({ userId: "u3" })],
      2,
    );
    assert.equal(s.placementPercentage, 100);
  });

  it("counts distinct recruiters", () => {
    const s = summarizePlacements(
      [
        offer({ userId: "u1", companyId: "c1" }),
        offer({ userId: "u2", companyId: "c1" }),
        offer({ userId: "u3", companyId: "c2" }),
      ],
      3,
    );
    assert.equal(s.distinctRecruiters, 2);
  });
});

describe("department breakdown", () => {
  it("computes each department against its own eligible count", () => {
    const rows = summarizeByDepartment(
      [
        offer({ userId: "u1", department: "CSE" }),
        offer({ userId: "u2", department: "CSE" }),
        offer({ userId: "u3", department: "ECE" }),
      ],
      { CSE: 4, ECE: 10 },
    );
    const cse = rows.find((r) => r.department === "CSE");
    const ece = rows.find((r) => r.department === "ECE");
    assert.equal(cse?.summary.placementPercentage, 50);
    assert.equal(ece?.summary.placementPercentage, 10);
  });

  it("includes a department with eligible students but no offers", () => {
    const rows = summarizeByDepartment([], { EEE: 30 });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].summary.placedStudents, 0);
    assert.equal(rows[0].summary.placementPercentage, 0);
  });
});

describe("accreditation return", () => {
  const placement = summarizePlacements(
    [offer({ userId: "u1" }), offer({ userId: "u2" })],
    4,
  );

  it("derives progression across placement, higher studies and entrepreneurship", () => {
    const a = summarizeAccreditation({
      placement,
      graduatingStudents: 10,
      passedInStipulatedTime: 9,
      higherStudies: 3,
      entrepreneurs: 1,
    });
    assert.equal(a.progressionPercentage, 60, "(2 + 3 + 1) of 10");
    assert.equal(a.higherStudiesPercentage, 30);
    assert.equal(a.successRate, 90);
    assert.deepEqual(a.incomplete, []);
  });

  it("returns null and names the gap when an input is missing", () => {
    const a = summarizeAccreditation({
      placement: summarizePlacements([], 0),
      graduatingStudents: 0,
      passedInStipulatedTime: 0,
      higherStudies: 0,
      entrepreneurs: 0,
    });
    assert.equal(a.successRate, null, "a zero here would read as a measured result");
    assert.equal(a.progressionPercentage, null);
    assert.deepEqual(a.incomplete.sort(), ["eligibleStudents", "graduatingStudents"]);
  });
});
