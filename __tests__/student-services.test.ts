import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  calculateFine,
  canViewGrievance,
  redactGrievance,
  type GrievanceView,
  type Viewer,
} from "../lib/student-services";

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe("library fines", () => {
  it("charges nothing when returned on or before the due date", () => {
    assert.equal(calculateFine({ dueAt: d("2026-12-10"), returnedAt: d("2026-12-10") }).amount, 0);
    assert.equal(calculateFine({ dueAt: d("2026-12-10"), returnedAt: d("2026-12-01") }).amount, 0);
  });

  it("charges per day late", () => {
    const f = calculateFine({ dueAt: d("2026-12-10"), returnedAt: d("2026-12-13") });
    assert.equal(f.daysLate, 3);
    assert.equal(f.amount, 3);
  });

  it("honours a grace period", () => {
    const rules = { perDayAmount: 2, graceDays: 2, maxAmount: null };
    assert.equal(calculateFine({ dueAt: d("2026-12-10"), returnedAt: d("2026-12-12"), rules }).amount, 0);
    assert.equal(calculateFine({ dueAt: d("2026-12-10"), returnedAt: d("2026-12-14"), rules }).amount, 4);
  });

  it("never charges for days the library was shut", () => {
    const f = calculateFine({
      dueAt: d("2026-12-10"),
      returnedAt: d("2026-12-14"),
      closedDays: ["2026-12-12", "2026-12-13"],
    });
    assert.equal(f.daysLate, 4);
    assert.equal(f.chargeableDays, 2, "two of the four days the library was closed");
    assert.equal(f.amount, 2);
  });

  it("caps the fine so a lost book cannot accrue without limit", () => {
    const f = calculateFine({
      dueAt: d("2026-01-01"),
      returnedAt: d("2026-12-31"),
      rules: { perDayAmount: 5, graceDays: 0, maxAmount: 100 },
    });
    assert.equal(f.amount, 100);
  });
});

describe("grievance visibility", () => {
  const base: GrievanceView = {
    id: "g1",
    userId: "student-1",
    isAnonymous: false,
    isSensitive: false,
    department: "CSE",
    assignedToId: null,
  };
  const viewer = (o: Partial<Viewer>): Viewer => ({
    adminId: "a1",
    role: "HOD",
    department: "CSE",
    canSeeSensitive: false,
    ...o,
  });

  it("lets institution-wide roles read ordinary grievances", () => {
    for (const role of ["SUPER_ADMIN", "ADMIN", "PRINCIPAL"] as const) {
      assert.equal(canViewGrievance(base, viewer({ role })).allowed, true);
    }
  });

  it("confines an HOD to their own department", () => {
    assert.equal(canViewGrievance(base, viewer({ department: "CSE" })).allowed, true);
    assert.equal(canViewGrievance(base, viewer({ department: "ECE" })).allowed, false);
  });

  it("fails closed for an HOD with no department assigned", () => {
    assert.equal(canViewGrievance(base, viewer({ department: null })).allowed, false);
  });

  it("hides a sensitive grievance even from a Super Admin without the grant", () => {
    const sensitive = { ...base, isSensitive: true };
    assert.equal(
      canViewGrievance(sensitive, viewer({ role: "SUPER_ADMIN", canSeeSensitive: false })).allowed,
      false,
      "harassment complaints are not readable by default",
    );
    assert.equal(
      canViewGrievance(sensitive, viewer({ role: "SUPER_ADMIN", canSeeSensitive: true })).allowed,
      true,
    );
  });

  it("keeps a sensitive grievance from the HOD who may be its subject", () => {
    const sensitive = { ...base, isSensitive: true };
    assert.equal(canViewGrievance(sensitive, viewer({ role: "HOD" })).allowed, false);
  });

  it("lets the explicitly assigned handler act on it", () => {
    const assigned = { ...base, department: "ECE", assignedToId: "a1" };
    assert.equal(canViewGrievance(assigned, viewer({ department: "CSE" })).allowed, true);
  });

  it("refuses class staff by default", () => {
    assert.equal(canViewGrievance(base, viewer({ role: "STAFF" })).allowed, false);
  });
});

describe("anonymity", () => {
  const anon: GrievanceView = {
    id: "g2",
    userId: "student-9",
    isAnonymous: true,
    isSensitive: false,
    department: "CSE",
    assignedToId: "a1",
  };

  it("strips the complainant's identity from an anonymous grievance", () => {
    const v = { adminId: "a1", role: "SUPER_ADMIN" as const, department: null, canSeeSensitive: true };
    assert.equal(redactGrievance(anon, v).userId, null, "anonymity must survive the handler");
  });

  it("keeps identity when the student did not ask to be anonymous", () => {
    const named = { ...anon, isAnonymous: false };
    const v = { adminId: "a1", role: "ADMIN" as const, department: null, canSeeSensitive: true };
    assert.equal(redactGrievance(named, v).userId, "student-9");
  });
});
