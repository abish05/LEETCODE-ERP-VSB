import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { validateEntraClaims, getEntraConfig } from "../lib/entra-config";
import { classifyHost, getHostAllowlist, sanitizePortalCallbackUrl } from "../lib/hosts";
import {
  evaluateAutoEmailBind,
  evaluateDirectoryCandidateConflicts,
  hasEntraBindingMismatch,
  isVerifiedEmailAutoBindEnabled,
  type DirectoryCandidateSnapshot,
} from "../lib/student-binding-policy";

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const TENANT_B = "22222222-2222-4222-8222-222222222222";
const OID_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OID_2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const entraConfig = getEntraConfig({
  AUTH_MICROSOFT_ENTRA_ID_ID: "synthetic-client-id",
  AUTH_MICROSOFT_ENTRA_ID_SECRET: "synthetic-client-secret",
  AUTH_MICROSOFT_ENTRA_ID_ISSUER: `https://login.microsoftonline.com/${TENANT_A}/v2.0`,
});

function baseCandidate(
  overrides: Partial<DirectoryCandidateSnapshot> = {},
): DirectoryCandidateSnapshot {
  return {
    entraTenantId: TENANT_A,
    entraOid: OID_1,
    upn: "student.test@example.invalid",
    mail: "student.test@example.invalid",
    accountEnabled: true,
    matchStatus: "AUTO_MATCHED",
    suggestedUserId: "user-1",
    suggestedAdminId: null,
    resolution: null,
    ...overrides,
  };
}

describe("Audit Fix 1 — VERIFIED_EMAIL auto-bind feature gate (fail closed)", () => {
  it("disables VERIFIED_EMAIL auto-binding unless env flag is strictly 'true'", () => {
    assert.equal(isVerifiedEmailAutoBindEnabled({}), false);
    assert.equal(
      isVerifiedEmailAutoBindEnabled({ ENABLE_STUDENT_VERIFIED_EMAIL_AUTO_BIND: "" }),
      false,
    );
    assert.equal(
      isVerifiedEmailAutoBindEnabled({ ENABLE_STUDENT_VERIFIED_EMAIL_AUTO_BIND: "false" }),
      false,
    );
    assert.equal(
      isVerifiedEmailAutoBindEnabled({ ENABLE_STUDENT_VERIFIED_EMAIL_AUTO_BIND: "1" }),
      false,
    );
    assert.equal(
      isVerifiedEmailAutoBindEnabled({ ENABLE_STUDENT_VERIFIED_EMAIL_AUTO_BIND: "TRUE" }),
      false,
    );
    assert.equal(
      isVerifiedEmailAutoBindEnabled({ ENABLE_STUDENT_VERIFIED_EMAIL_AUTO_BIND: "true" }),
      true,
    );
    assert.equal(
      isVerifiedEmailAutoBindEnabled({ ENABLE_STUDENT_VERIFIED_EMAIL_AUTO_BIND: " true " }),
      true,
    );
  });

  it("forces unresolved/wrong-person/swap emails to activation code when gate is disabled", () => {
    const decision = evaluateAutoEmailBind({
      autoBindEnabled: false,
      email: "colliding@example.invalid",
      emailDomainVerified: true,
      matchedUserCount: 1,
      existingAccount: null,
      tid: TENANT_A,
      oid: OID_1,
    });
    assert.deepEqual(decision, {
      allowed: false,
      outcome: "require_activation_code",
      reason: "auto_bind_disabled",
    });
  });

  it("rejects unmatched (0) and ambiguous (>=2) email matches even when enabled", () => {
    for (const count of [0, 2, 5]) {
      const decision = evaluateAutoEmailBind({
        autoBindEnabled: true,
        email: "dup@example.invalid",
        emailDomainVerified: true,
        matchedUserCount: count,
        existingAccount: null,
        tid: TENANT_A,
        oid: OID_1,
      });
      assert.deepEqual(decision, {
        allowed: false,
        outcome: "require_activation_code",
        reason: "ambiguous_or_unmatched_user",
      });
    }
  });
});

describe("Audit Fix 2 — PENDING_REVERIFICATION & SUSPENDED cannot auto-rebind", () => {
  it("blocks PENDING_REVERIFICATION accounts from auto-rebinding even with flag enabled", () => {
    const decision = evaluateAutoEmailBind({
      autoBindEnabled: true,
      email: "student@example.invalid",
      emailDomainVerified: true,
      matchedUserCount: 1,
      existingAccount: {
        id: "acc-1",
        userId: "user-1",
        entraTenantId: null,
        entraOid: null,
        status: "PENDING_REVERIFICATION",
      },
      tid: TENANT_A,
      oid: OID_1,
    });
    assert.deepEqual(decision, {
      allowed: false,
      outcome: "require_activation_code",
      reason: "reverification_required",
    });
  });

  it("denies SUSPENDED accounts even when unbound and flag enabled", () => {
    const decision = evaluateAutoEmailBind({
      autoBindEnabled: true,
      email: "student@example.invalid",
      emailDomainVerified: true,
      matchedUserCount: 1,
      existingAccount: {
        id: "acc-1",
        userId: "user-1",
        entraTenantId: null,
        entraOid: null,
        status: "SUSPENDED",
      },
      tid: TENANT_A,
      oid: OID_1,
    });
    assert.deepEqual(decision, {
      allowed: false,
      outcome: "deny_inactive",
      reason: "account_suspended",
    });
  });

  it("allows PENDING_ACTIVATION unbound account only when enabled, verified, and matching", () => {
    const decision = evaluateAutoEmailBind({
      autoBindEnabled: true,
      email: "student@example.invalid",
      emailDomainVerified: true,
      matchedUserCount: 1,
      existingAccount: {
        id: "acc-1",
        userId: "user-1",
        entraTenantId: null,
        entraOid: null,
        status: "PENDING_ACTIVATION",
      },
      tid: TENANT_A,
      oid: OID_1,
    });
    assert.deepEqual(decision, { allowed: true });
  });

  it("blocks ACTIVE account with null OID from falling into auto-rebind", () => {
    const decision = evaluateAutoEmailBind({
      autoBindEnabled: true,
      email: "student@example.invalid",
      emailDomainVerified: true,
      matchedUserCount: 1,
      existingAccount: {
        id: "acc-1",
        userId: "user-1",
        entraTenantId: null,
        entraOid: null,
        status: "ACTIVE",
      },
      tid: TENANT_A,
      oid: OID_1,
    });
    assert.deepEqual(decision, {
      allowed: false,
      outcome: "require_activation_code",
      reason: "already_bound_to_other_state",
    });
  });
});

describe("Audit Fix 3 — xms_edov claim fails closed", () => {
  const baseProfile = {
    oid: OID_1,
    tid: TENANT_A,
    iss: `https://login.microsoftonline.com/${TENANT_A}/v2.0`,
    email: "student@example.invalid",
  };

  it("sets emailDomainVerified=false when xms_edov is missing, null, false, or non-boolean", () => {
    for (const badValue of [undefined, null, false, "true", 1]) {
      const profile =
        badValue === undefined ? { ...baseProfile } : { ...baseProfile, xms_edov: badValue };
      const res = validateEntraClaims(profile, entraConfig);
      assert.equal(res.ok, true);
      if (res.ok) {
        assert.equal(
          res.claims.emailDomainVerified,
          false,
          `Expected false for xms_edov=${String(badValue)}`,
        );
      }
    }
  });

  it("sets emailDomainVerified=true only when profile.xms_edov === true", () => {
    const res = validateEntraClaims({ ...baseProfile, xms_edov: true }, entraConfig);
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.claims.emailDomainVerified, true);
    }
  });

  it("blocks auto-bind when emailDomainVerified is false", () => {
    const decision = evaluateAutoEmailBind({
      autoBindEnabled: true,
      email: "student@example.invalid",
      emailDomainVerified: false,
      matchedUserCount: 1,
      existingAccount: null,
      tid: TENANT_A,
      oid: OID_1,
    });
    assert.deepEqual(decision, {
      allowed: false,
      outcome: "require_activation_code",
      reason: "email_missing_or_unverified",
    });
  });
});

describe("Audit Fix 4 — Immutable (entraTenantId, entraOid) verification", () => {
  it("detects both tenant-only and OID-only mismatches case-insensitively", () => {
    assert.equal(
      hasEntraBindingMismatch({ entraTenantId: TENANT_A, entraOid: OID_1 }, TENANT_A.toUpperCase(), OID_1.toUpperCase()),
      false,
    );
    assert.equal(
      hasEntraBindingMismatch({ entraTenantId: TENANT_A, entraOid: null }, TENANT_B, OID_1),
      true,
    );
    assert.equal(
      hasEntraBindingMismatch({ entraTenantId: TENANT_A, entraOid: OID_1 }, TENANT_A, OID_2),
      true,
    );
    assert.equal(
      hasEntraBindingMismatch({ entraTenantId: null, entraOid: null }, TENANT_A, OID_1),
      false,
    );
  });

  it("denies auto-bind on tenant mismatch even when OID is null", () => {
    const decision = evaluateAutoEmailBind({
      autoBindEnabled: true,
      email: "student@example.invalid",
      emailDomainVerified: true,
      matchedUserCount: 1,
      existingAccount: {
        id: "acc-1",
        userId: "user-1",
        entraTenantId: TENANT_B,
        entraOid: null,
        status: "PENDING_ACTIVATION",
      },
      tid: TENANT_A,
      oid: OID_1,
    });
    assert.deepEqual(decision, {
      allowed: false,
      outcome: "deny_identity_mismatch",
      reason: "identity_mismatch",
    });
  });
});

describe("Audit Fix 5 — Duplicate Entra identities & DirectoryMatchCandidate conflicts", () => {
  it("blocks disabled M365 accounts in both auto_email and activation_code modes", () => {
    for (const mode of ["auto_email", "activation_code"] as const) {
      const res = evaluateDirectoryCandidateConflicts({
        mode,
        tid: TENANT_A,
        oid: OID_1,
        targetUserId: "user-1",
        email: "student.test@example.invalid",
        candidates: [baseCandidate({ accountEnabled: false, matchStatus: "DISABLED" })],
      });
      assert.equal(res.blocked, true);
      if (res.blocked) assert.equal(res.reason, "directory_account_disabled");
    }
  });

  it("blocks rejected candidates and cross-account Admin/User OID collisions", () => {
    const rejected = evaluateDirectoryCandidateConflicts({
      mode: "activation_code",
      tid: TENANT_A,
      oid: OID_1,
      targetUserId: "user-1",
      email: "student.test@example.invalid",
      candidates: [baseCandidate({ resolution: "REJECTED" })],
    });
    assert.equal(rejected.blocked, true);
    if (rejected.blocked) assert.equal(rejected.reason, "directory_candidate_rejected");

    const otherUser = evaluateDirectoryCandidateConflicts({
      mode: "activation_code",
      tid: TENANT_A,
      oid: OID_1,
      targetUserId: "user-1",
      email: "student.test@example.invalid",
      candidates: [baseCandidate({ suggestedUserId: "user-2" })],
    });
    assert.equal(otherUser.blocked, true);
    if (otherUser.blocked) assert.equal(otherUser.reason, "directory_oid_linked_to_other_record");

    const adminMatch = evaluateDirectoryCandidateConflicts({
      mode: "auto_email",
      tid: TENANT_A,
      oid: OID_1,
      targetUserId: "user-1",
      email: "student.test@example.invalid",
      candidates: [baseCandidate({ suggestedAdminId: "admin-1" })],
    });
    assert.equal(adminMatch.blocked, true);
    if (adminMatch.blocked) assert.equal(adminMatch.reason, "directory_oid_linked_to_other_record");
  });

  it("blocks unresolved CONFLICT candidates in both modes, and NEEDS_REVIEW in auto_email mode", () => {
    for (const mode of ["auto_email", "activation_code"] as const) {
      const conflict = evaluateDirectoryCandidateConflicts({
        mode,
        tid: TENANT_A,
        oid: OID_1,
        targetUserId: "user-1",
        email: "student.test@example.invalid",
        candidates: [baseCandidate({ matchStatus: "CONFLICT", resolution: null })],
      });
      assert.equal(conflict.blocked, true);
      if (conflict.blocked) assert.equal(conflict.reason, "directory_conflict_unresolved");
    }

    const reviewAuto = evaluateDirectoryCandidateConflicts({
      mode: "auto_email",
      tid: TENANT_A,
      oid: OID_1,
      targetUserId: "user-1",
      email: "student.test@example.invalid",
      candidates: [baseCandidate({ matchStatus: "NEEDS_REVIEW", resolution: null })],
    });
    assert.equal(reviewAuto.blocked, true);
    if (reviewAuto.blocked) assert.equal(reviewAuto.reason, "directory_review_pending");

    // Approved or activation-code flow for single non-conflicting NEEDS_REVIEW passes.
    const reviewCode = evaluateDirectoryCandidateConflicts({
      mode: "activation_code",
      tid: TENANT_A,
      oid: OID_1,
      targetUserId: "user-1",
      email: "student.test@example.invalid",
      candidates: [baseCandidate({ matchStatus: "NEEDS_REVIEW", resolution: null })],
    });
    assert.equal(reviewCode.blocked, false);
  });

  it("blocks duplicate active Entra identities targeting the same student or email", () => {
    const duplicate = evaluateDirectoryCandidateConflicts({
      mode: "activation_code",
      tid: TENANT_A,
      oid: OID_1,
      targetUserId: "user-1",
      email: "student.test@example.invalid",
      candidates: [
        baseCandidate({ entraOid: OID_1, matchStatus: "AUTO_MATCHED" }),
        baseCandidate({ entraOid: OID_2, matchStatus: "NEEDS_REVIEW", resolution: null }),
      ],
    });
    assert.equal(duplicate.blocked, true);
    if (duplicate.blocked) assert.equal(duplicate.reason, "duplicate_entra_identity");

    // Once the alternate duplicate is explicitly REJECTED, binding the verified identity succeeds.
    const resolved = evaluateDirectoryCandidateConflicts({
      mode: "activation_code",
      tid: TENANT_A,
      oid: OID_1,
      targetUserId: "user-1",
      email: "student.test@example.invalid",
      candidates: [
        baseCandidate({ entraOid: OID_1, matchStatus: "AUTO_MATCHED", resolution: "APPROVED" }),
        baseCandidate({ entraOid: OID_2, matchStatus: "CONFLICT", resolution: "REJECTED" }),
      ],
    });
    assert.equal(resolved.blocked, false);
  });

  it("blocks when exactly one active non-rejected candidate exists for a different OID/tenant", () => {
    for (const mode of ["auto_email", "activation_code"] as const) {
      const foreignOid = evaluateDirectoryCandidateConflicts({
        mode,
        tid: TENANT_A,
        oid: OID_1,
        targetUserId: "user-1",
        email: "student.test@example.invalid",
        candidates: [
          baseCandidate({
            entraTenantId: TENANT_A,
            entraOid: OID_2,
            matchStatus: "AUTO_MATCHED",
            suggestedUserId: "user-1",
            resolution: null,
          }),
        ],
      });
      assert.equal(foreignOid.blocked, true);
      if (foreignOid.blocked) {
        assert.equal(foreignOid.reason, "directory_oid_linked_to_other_record");
      }

      const foreignTenant = evaluateDirectoryCandidateConflicts({
        mode,
        tid: TENANT_A,
        oid: OID_1,
        targetUserId: "user-1",
        email: "student.test@example.invalid",
        candidates: [
          baseCandidate({
            entraTenantId: TENANT_B,
            entraOid: OID_1,
            matchStatus: "AUTO_MATCHED",
            suggestedUserId: "user-1",
            resolution: null,
          }),
        ],
      });
      assert.equal(foreignTenant.blocked, true);
      if (foreignTenant.blocked) {
        assert.equal(foreignTenant.reason, "directory_oid_linked_to_other_record");
      }
    }

    // Matching OID (case-insensitive) preserves expected non-blocked behavior.
    assert.equal(
      evaluateDirectoryCandidateConflicts({
        mode: "activation_code",
        tid: TENANT_A.toUpperCase(),
        oid: OID_1.toUpperCase(),
        targetUserId: "user-1",
        email: "student.test@example.invalid",
        candidates: [
          baseCandidate({
            entraTenantId: TENANT_A.toLowerCase(),
            entraOid: OID_1.toLowerCase(),
            matchStatus: "AUTO_MATCHED",
          }),
        ],
      }).blocked,
      false,
    );

    // Explicitly rejected foreign candidate does not block binding.
    assert.equal(
      evaluateDirectoryCandidateConflicts({
        mode: "activation_code",
        tid: TENANT_A,
        oid: OID_1,
        targetUserId: "user-1",
        email: "student.test@example.invalid",
        candidates: [
          baseCandidate({
            entraOid: OID_2,
            matchStatus: "AUTO_MATCHED",
            resolution: "REJECTED",
          }),
        ],
      }).blocked,
      false,
    );
  });

  it("allows clean single candidate or empty candidate list", () => {
    assert.equal(
      evaluateDirectoryCandidateConflicts({
        mode: "auto_email",
        tid: TENANT_A,
        oid: OID_1,
        targetUserId: "user-1",
        email: "student.test@example.invalid",
        candidates: [],
      }).blocked,
      false,
    );
    assert.equal(
      evaluateDirectoryCandidateConflicts({
        mode: "auto_email",
        tid: TENANT_A,
        oid: OID_1,
        targetUserId: "user-1",
        email: "student.test@example.invalid",
        candidates: [baseCandidate()],
      }).blocked,
      false,
    );
  });
});

describe("Host isolation, cross-student guards & wiring assertions", () => {
  it("preserves strict production host separation between student and management portals", () => {
    const prod = getHostAllowlist({
      NODE_ENV: "production",
      ALLOWED_ADMIN_HOSTS: "leetcodemonitor.vsbcetc.org",
      ALLOWED_STUDENT_HOSTS: "students.vsbcetc.org",
    });
    assert.equal(classifyHost("students.vsbcetc.org", prod).portal, "student");
    assert.equal(classifyHost("leetcodemonitor.vsbcetc.org", prod).portal, "management");
    assert.equal(classifyHost("localhost:3000", prod).portal, "unknown");
    assert.equal(classifyHost("evil.example.invalid", prod).portal, "unknown");
    assert.equal(sanitizePortalCallbackUrl("/users", "student"), "/student/dashboard");
    assert.equal(sanitizePortalCallbackUrl("/student/dashboard", "management"), "/dashboard");
  });

  it("wires fail-closed atomic binding into auth.ts, activate route, and revoke route", () => {
    const root = process.cwd();
    const authSrc = readFileSync(join(root, "auth.ts"), "utf8");
    const activateSrc = readFileSync(join(root, "app/api/student/activate/route.ts"), "utf8");
    const revokeSrc = readFileSync(
      join(root, "app/api/management/student-accounts/[id]/route.ts"),
      "utf8",
    );

    // auth.ts gates auto-bind, checks DirectoryMatchCandidate, uses conditional updateMany
    assert.match(authSrc, /isVerifiedEmailAutoBindEnabled\(/);
    assert.match(authSrc, /evaluateAutoEmailBind\(/);
    assert.match(authSrc, /evaluateDirectoryCandidateConflicts\(/);
    assert.match(authSrc, /studentAccount\.updateMany\(/);
    assert.doesNotMatch(authSrc, /existingAcc\s*\?\s*await prisma\.studentAccount\.update\(/);

    // activate route checks tenant+OID, DirectoryMatchCandidate, atomic updateMany, 409 race
    assert.match(activateSrc, /hasEntraBindingMismatch\(/);
    assert.match(activateSrc, /evaluateDirectoryCandidateConflicts\(/);
    assert.match(activateSrc, /tx\.studentAccount\.updateMany\(/);
    assert.match(activateSrc, /CONCURRENT_BIND_CONFLICT/);

    // revoke route revokes pre-existing unused activation codes
    assert.match(revokeSrc, /studentActivationCode\.updateMany\(/);
  });

  it("enforces owner-only checks on student mutable resource routes", () => {
    const root = process.cwd();
    const odRoute = readFileSync(join(root, "app/api/student/od/[id]/route.ts"), "utf8");
    const projRoute = readFileSync(join(root, "app/api/student/projects/[id]/route.ts"), "utf8");
    const depRoute = readFileSync(
      join(root, "app/api/student/deployments/[id]/check/route.ts"),
      "utf8",
    );
    assert.match(odRoute, /od\.studentId\s*!==\s*student\.userId/);
    assert.match(projRoute, /project\.ownerId\s*!==\s*student\.userId/);
    assert.match(depRoute, /deployment\.project\.ownerId\s*!==\s*student\.userId/);
  });
});
