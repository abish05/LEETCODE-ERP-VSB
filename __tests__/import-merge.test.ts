import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  computeUserMergePlan,
  type ExistingUserSnapshot,
  type IncomingUserRow,
} from "../lib/import-merge";

function makeExisting(overrides: Partial<ExistingUserSnapshot> = {}): ExistingUserSnapshot {
  return {
    id: "user_1",
    registerNo: "723725205040",
    name: "Arun Kumar",
    department: "IT",
    year: null,
    section: "A",
    role: "STUDENT",
    leetcodeUsername: "arunkumar",
    email: null,
    githubUrl: "https://github.com/arun",
    linkedinUrl: null,
    status: "ACTIVE",
    idCardNo: null,
    dateOfBirth: null,
    phone: null,
    hasBoundStudentEmail: false,
    ...overrides,
  };
}

function makeIncoming(overrides: Partial<IncomingUserRow> = {}): IncomingUserRow {
  return {
    rowNumber: 2,
    registerNo: "723725205040",
    name: null,
    department: null,
    year: null,
    section: null,
    role: null,
    leetcodeUsername: null,
    email: null,
    githubUrl: null,
    linkedinUrl: null,
    status: null,
    idCardNo: null,
    dateOfBirth: null,
    phone: null,
    ...overrides,
  };
}

describe("lib/import-merge", () => {
  it("never overwrites populated DB fields with empty or whitespace values", () => {
    const existing = makeExisting({ year: "2", email: "arun@vsbcetc.org" });
    const res = computeUserMergePlan({
      rows: [
        makeIncoming({
          name: "   ",
          email: "",
          githubUrl: "  ",
          section: null,
        }),
      ],
      existingByRegisterNo: new Map([[existing.registerNo, existing]]),
      existingByUsername: new Map([[existing.leetcodeUsername, existing]]),
      mode: "update_provided",
      allowSensitiveOverwrite: true,
    });
    assert.equal(res.summary.skipped, 1);
    assert.equal(res.summary.toUpdate, 0);
    assert.equal(res.summary.toEnrich, 0);
  });

  it("fill_missing fills NULL fields and preserves conflicts without overwriting", () => {
    const existing = makeExisting({ year: null, section: "A", email: null });
    const res = computeUserMergePlan({
      rows: [
        makeIncoming({
          year: "2", // missing -> fill
          email: "arun@vsbcetc.org", // missing -> fill
          section: "B", // conflict -> preserve in fill_missing
          department: "CSE", // sensitive conflict -> preserve
        }),
      ],
      existingByRegisterNo: new Map([[existing.registerNo, existing]]),
      existingByUsername: new Map([[existing.leetcodeUsername, existing]]),
      mode: "fill_missing",
      allowSensitiveOverwrite: false,
    });
    assert.equal(res.summary.toEnrich, 1);
    assert.equal(res.summary.withConflicts, 1);
    assert.deepEqual(res.planned[0].updateData, {
      year: "2",
      email: "arun@vsbcetc.org",
    });
    assert.equal(res.planned[0].blockedConflicts.length, 2);
  });

  it("add_only skips existing register numbers cleanly", () => {
    const existing = makeExisting();
    const res = computeUserMergePlan({
      rows: [makeIncoming({ year: "3", email: "new@vsbcetc.org" })],
      existingByRegisterNo: new Map([[existing.registerNo, existing]]),
      existingByUsername: new Map([[existing.leetcodeUsername, existing]]),
      mode: "add_only",
      allowSensitiveOverwrite: false,
    });
    assert.equal(res.summary.skipped, 1);
    assert.equal(res.summary.toEnrich, 0);
    assert.equal(res.summary.toCreate, 0);
  });

  it("blocks sensitive overwrites unless allowSensitiveOverwrite is true", () => {
    const existing = makeExisting({
      role: "STAFF",
      department: "CSE",
      email: "old@vsbcetc.org",
      hasBoundStudentEmail: true,
    });
    const incoming = makeIncoming({
      role: "STUDENT",
      department: "IT",
      email: "new@vsbcetc.org",
      name: "Dr. Arun Kumar",
    });

    const blocked = computeUserMergePlan({
      rows: [incoming],
      existingByRegisterNo: new Map([[existing.registerNo, existing]]),
      existingByUsername: new Map([[existing.leetcodeUsername, existing]]),
      mode: "update_provided",
      allowSensitiveOverwrite: false,
    });
    assert.deepEqual(blocked.planned[0].updateData, { name: "Dr. Arun Kumar" });
    assert.equal(blocked.planned[0].blockedConflicts.length, 3);

    const allowed = computeUserMergePlan({
      rows: [incoming],
      existingByRegisterNo: new Map([[existing.registerNo, existing]]),
      existingByUsername: new Map([[existing.leetcodeUsername, existing]]),
      mode: "update_provided",
      allowSensitiveOverwrite: true,
    });
    assert.equal(allowed.planned[0].action, "update");
    assert.equal(allowed.planned[0].updateData?.department, "IT");
    assert.equal(allowed.planned[0].updateData?.role, "STUDENT");
    assert.equal(allowed.planned[0].updateData?.email, "new@vsbcetc.org");
  });

  it("preserves existing STAFF role when incoming Role cell is blank", () => {
    const existing = makeExisting({ role: "STAFF", year: null, section: null });
    const res = computeUserMergePlan({
      rows: [makeIncoming({ role: null, year: "2", section: "A", email: "staff@vsbcetc.org" })],
      existingByRegisterNo: new Map([[existing.registerNo, existing]]),
      existingByUsername: new Map([[existing.leetcodeUsername, existing]]),
      mode: "fill_missing",
      allowSensitiveOverwrite: false,
    });
    assert.deepEqual(res.planned[0].updateData, { email: "staff@vsbcetc.org" });
  });

  it("requires core columns for new users even in fill_missing mode", () => {
    const res = computeUserMergePlan({
      rows: [makeIncoming({ registerNo: "723725999999", email: "new@vsbcetc.org" })],
      existingByRegisterNo: new Map(),
      existingByUsername: new Map(),
      mode: "fill_missing",
      allowSensitiveOverwrite: false,
    });
    assert.equal(res.summary.invalid, 1);
    assert.equal(res.summary.toCreate, 0);
  });

  it("flags cross-user LeetCode handle and email collisions", () => {
    const existingA = makeExisting({ id: "u1", registerNo: "R1", leetcodeUsername: "alice", email: "alice@vsbcetc.org" });
    const existingB = makeExisting({ id: "u2", registerNo: "R2", leetcodeUsername: "bob", email: "bob@vsbcetc.org" });
    const res = computeUserMergePlan({
      rows: [
        makeIncoming({ registerNo: "R1", leetcodeUsername: "bob" }),
        makeIncoming({ rowNumber: 3, registerNo: "R2", email: "alice@vsbcetc.org" }),
      ],
      existingByRegisterNo: new Map([
        ["R1", existingA],
        ["R2", existingB],
      ]),
      existingByUsername: new Map([
        ["alice", existingA],
        ["bob", existingB],
      ]),
      existingByEmail: new Map([
        ["alice@vsbcetc.org", existingA],
        ["bob@vsbcetc.org", existingB],
      ]),
      mode: "update_provided",
      allowSensitiveOverwrite: true,
    });
    assert.equal(res.summary.duplicates, 2);
    assert.equal(res.summary.toUpdate, 0);
  });
});
