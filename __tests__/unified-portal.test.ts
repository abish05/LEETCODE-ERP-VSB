import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { evaluateOpportunityEligibility } from "../lib/eligibility";
import { classifyDirectoryCandidate } from "../lib/m365-graph";

describe("lib/eligibility", () => {
  it("allows eligible students when all criteria match", () => {
    const res = evaluateOpportunityEligibility(
      { department: "CSE", year: "4", totalSolved: 250, hasActiveProject: true },
      {
        departments: ["CSE", "IT"],
        years: [3, 4],
        minLeetCodeSolved: 150,
        requireActivePortfolio: true,
      },
    );
    assert.deepEqual(res, { eligible: true, reasons: [] });
  });

  it("blocks ineligible students with clear reasons", () => {
    const res = evaluateOpportunityEligibility(
      { department: "ECE", year: "2", totalSolved: 40, hasActiveProject: false },
      {
        departments: ["CSE", "IT"],
        years: [4],
        minLeetCodeSolved: 100,
        requireActivePortfolio: true,
      },
    );
    assert.equal(res.eligible, false);
    assert.equal(res.reasons.length, 4);
  });

  it("allows everyone when no eligibility restrictions exist", () => {
    assert.deepEqual(
      evaluateOpportunityEligibility(
        { department: "MECH", year: null, totalSolved: 0, hasActiveProject: false },
        null,
      ),
      { eligible: true, reasons: [] },
    );
  });
});

describe("lib/m365-graph", () => {
  const baseUser = {
    entraTenantId: "11111111-1111-1111-1111-111111111111",
    entraOid: "22222222-2222-2222-2222-222222222222",
    upn: "student@vsbcetc.org",
    displayName: "Test Student",
    mail: "student@vsbcetc.org",
    departmentAttr: "CSE",
    accountEnabled: true,
  };

  it("never auto-creates unmatched accounts and flags email matches for review", () => {
    const unmatched = classifyDirectoryCandidate({
      directoryUser: baseUser,
      studentByOid: new Map(),
      adminByOid: new Map(),
      usersByEmail: new Map(),
      adminsByEmail: new Map(),
    });
    assert.equal(unmatched.matchStatus, "UNMATCHED");
    assert.equal(unmatched.suggestedUserId, null);

    const review = classifyDirectoryCandidate({
      directoryUser: baseUser,
      studentByOid: new Map(),
      adminByOid: new Map(),
      usersByEmail: new Map([["student@vsbcetc.org", ["u1"]]]),
      adminsByEmail: new Map(),
    });
    assert.equal(review.matchStatus, "NEEDS_REVIEW");
    assert.equal(review.suggestedUserId, "u1");
  });

  it("flags disabled accounts, ambiguous emails, and exact OID matches properly", () => {
    const key = `${baseUser.entraTenantId}:${baseUser.entraOid}`;
    assert.equal(
      classifyDirectoryCandidate({
        directoryUser: { ...baseUser, accountEnabled: false },
        studentByOid: new Map([[key, "u1"]]),
        adminByOid: new Map(),
        usersByEmail: new Map(),
        adminsByEmail: new Map(),
      }).matchStatus,
      "DISABLED",
    );

    assert.equal(
      classifyDirectoryCandidate({
        directoryUser: baseUser,
        studentByOid: new Map([[key, "u1"]]),
        adminByOid: new Map(),
        usersByEmail: new Map(),
        adminsByEmail: new Map(),
      }).matchStatus,
      "AUTO_MATCHED",
    );

    assert.equal(
      classifyDirectoryCandidate({
        directoryUser: baseUser,
        studentByOid: new Map(),
        adminByOid: new Map(),
        usersByEmail: new Map([["student@vsbcetc.org", ["u1", "u2"]]]),
        adminsByEmail: new Map(),
      }).matchStatus,
      "CONFLICT",
    );
  });
});
