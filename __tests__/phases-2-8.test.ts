import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  evaluateRoutingWithFallback,
  formatClassLabel,
  isValidClassInput,
  normalizeSection,
} from "../lib/assignments";
import {
  parseGitHubUsername,
  signGitHubOAuthState,
  verifyGitHubOAuthState,
} from "../lib/github";
import {
  inferHostingProvider,
  isBlockedIPv4,
  isBlockedIPv6,
  validateDeploymentUrlSyntax,
} from "../lib/ssrf";
import {
  generateObjectKey,
  MAX_UPLOAD_BYTES,
  validateUploadMetadata,
} from "../lib/storage";
import {
  decryptToken,
  encryptToken,
  isTokenEncryptionConfigured,
} from "../lib/token-crypto";
import {
  canStudentWithdrawOD,
  canTransitionProject,
  formatActingCapacityTag,
  requiredCapacityForStatus,
  resolveODDecisionTransition,
  validateProjectDecision,
} from "../lib/workflows";

const TEST_KEY = "test-token-encryption-key-with-more-than-32-chars!!";

describe("lib/token-crypto", () => {
  it("encrypts and decrypts OAuth tokens using AES-256-GCM", () => {
    const token = "synthetic-oauth-token-fixture-value-123456";
    const { ciphertext, keyVersion } = encryptToken(token, TEST_KEY);
    assert.equal(keyVersion, "v1");
    assert.ok(ciphertext.startsWith("v1:"));
    assert.ok(!ciphertext.includes(token));
    assert.equal(decryptToken(ciphertext, TEST_KEY), token);
  });

  it("rejects wrong keys and tampered ciphertext", () => {
    const { ciphertext } = encryptToken("synthetic-oauth-secret-fixture", TEST_KEY);
    assert.throws(() =>
      decryptToken(ciphertext, "another-completely-different-key-at-least-32-chars"),
    );
    const tampered = `${ciphertext.slice(0, -2)}AA`;
    assert.throws(() => decryptToken(tampered, TEST_KEY));
    assert.throws(() => decryptToken("invalid-format", TEST_KEY));
  });

  it("requires a secret of at least 32 characters", () => {
    assert.equal(isTokenEncryptionConfigured({ TOKEN_ENCRYPTION_KEY: "short" }), false);
    assert.equal(isTokenEncryptionConfigured({ TOKEN_ENCRYPTION_KEY: TEST_KEY }), true);
    assert.throws(() => encryptToken("abc", "too-short"));
  });
});

describe("lib/ssrf", () => {
  it("blocks internal, loopback, metadata, RFC1918, and reserved IPv4 addresses", () => {
    for (const ip of [
      "0.0.0.0",
      "10.0.0.1",
      "100.64.0.1",
      "127.0.0.1",
      "169.254.169.254",
      "172.16.0.1",
      "192.168.1.1",
      "224.0.0.1",
      "255.255.255.255",
    ]) {
      assert.equal(isBlockedIPv4(ip), true, `Expected IPv4 ${ip} to be blocked`);
    }
    assert.equal(isBlockedIPv4("8.8.8.8"), false);
    assert.equal(isBlockedIPv4("76.76.21.21"), false);
  });

  it("blocks loopback, unique-local, link-local, and IPv4-mapped internal IPv6 addresses", () => {
    for (const ip of [
      "::1",
      "::",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
      "::ffff:7f00:1",
      "fc00::1",
      "fd12::1",
      "fe80::1",
      "ff02::1",
    ]) {
      assert.equal(isBlockedIPv6(ip), true, `Expected IPv6 ${ip} to be blocked`);
    }
    assert.equal(isBlockedIPv6("2606:4700:4700::1111"), false);
  });

  it("rejects unsafe deployment URLs and accepts clean public HTTPS URLs", () => {
    const blocked = [
      "http://my-app.vercel.app",
      "https://localhost/health",
      "https://127.0.0.1",
      "https://10.0.0.5",
      "https://169.254.169.254/latest/meta-data/",
      "https://[::1]/",
      "https://user:pass@my-app.vercel.app",
      "https://my-app.vercel.app:8080",
      "https://service.internal",
      "https://printer.local",
      "javascript:alert(1)",
    ];
    for (const url of blocked) {
      const res = validateDeploymentUrlSyntax(url);
      assert.equal(res.ok, false, `Expected URL ${url} to be blocked`);
    }

    const okRes = validateDeploymentUrlSyntax("https://my-app.vercel.app/demo");
    assert.equal(okRes.ok, true);
    if (okRes.ok) {
      assert.equal(okRes.hostname, "my-app.vercel.app");
    }
  });

  it("infers common hosting providers correctly", () => {
    assert.equal(inferHostingProvider("https://demo.vercel.app"), "VERCEL");
    assert.equal(inferHostingProvider("https://demo.onrender.com"), "RENDER");
    assert.equal(inferHostingProvider("https://demo.netlify.app"), "NETLIFY");
    assert.equal(inferHostingProvider("https://d123.cloudfront.net"), "AWS");
    assert.equal(inferHostingProvider("https://example.edu"), "OTHER");
  });
});

describe("lib/workflows", () => {
  it("enforces valid project transitions and mandatory feedback comments", () => {
    assert.equal(canTransitionProject("DRAFT", "SUBMITTED"), true);
    assert.equal(canTransitionProject("DRAFT", "FACULTY_APPROVED"), false);
    assert.equal(canTransitionProject("ARCHIVED", "SUBMITTED"), false);

    assert.equal(validateProjectDecision("SUBMITTED", "CHANGES_REQUESTED", "ok").ok, false);
    assert.equal(
      validateProjectDecision("SUBMITTED", "CHANGES_REQUESTED", "Add deployment proof.").ok,
      true,
    );
    assert.equal(validateProjectDecision("SUBMITTED", "REJECTED", "").ok, false);
    assert.equal(validateProjectDecision("SUBMITTED", "FACULTY_APPROVED", "").ok, true);
  });

  it("enforces strict 4-stage sequential OD approvals with Super Admin acting-capacity authority", () => {
    // Stage 2: only assigned STAFF (or SUPER_ADMIN acting as Class Staff)
    for (const badRole of ["HOD", "PRINCIPAL", "ADMIN"] as const) {
      assert.equal(
        resolveODDecisionTransition({
          currentStatus: "PENDING_STAFF",
          decision: "APPROVED",
          actorRole: badRole,
          actorId: "actor-1",
          actorDepartment: "CSE",
          requestDepartment: "CSE",
          assignedStaffId: "staff-1",
          assignedHodId: "hod-cse",
        }).ok,
        false,
        `Expected ${badRole} to be blocked at PENDING_STAFF`,
      );
    }
    assert.deepEqual(
      resolveODDecisionTransition({
        currentStatus: "PENDING_STAFF",
        decision: "APPROVED",
        actorRole: "SUPER_ADMIN",
        actorId: "sa-1",
        actorDepartment: null,
        requestDepartment: "CSE",
        assignedStaffId: null, // works even when primary staff is unassigned
        assignedHodId: "hod-cse",
        actingRole: "STAFF",
      }),
      {
        ok: true,
        nextStatus: "PENDING_HOD",
        stage: "STAFF",
        actingRole: "STAFF",
        isSuperAdminActing: true,
      },
    );
    // SUPER_ADMIN cannot skip ahead by passing a mismatched actingRole
    assert.equal(
      resolveODDecisionTransition({
        currentStatus: "PENDING_STAFF",
        decision: "APPROVED",
        actorRole: "SUPER_ADMIN",
        actorId: "sa-1",
        actorDepartment: null,
        requestDepartment: "CSE",
        assignedStaffId: "staff-1",
        actingRole: "PRINCIPAL",
      }).ok,
      false,
    );
    assert.equal(
      resolveODDecisionTransition({
        currentStatus: "PENDING_STAFF",
        decision: "APPROVED",
        actorRole: "STAFF",
        actorId: "other-staff",
        actorDepartment: "CSE",
        requestDepartment: "CSE",
        assignedStaffId: "staff-1",
        assignedHodId: "hod-cse",
      }).ok,
      false,
    );
    assert.deepEqual(
      resolveODDecisionTransition({
        currentStatus: "PENDING_STAFF",
        decision: "APPROVED",
        actorRole: "STAFF",
        actorId: "staff-1",
        actorDepartment: "CSE",
        requestDepartment: "CSE",
        assignedStaffId: "staff-1",
        assignedHodId: "hod-cse",
      }),
      {
        ok: true,
        nextStatus: "PENDING_HOD",
        stage: "STAFF",
        actingRole: "STAFF",
        isSuperAdminActing: false,
      },
    );

    // Stage 3: only matching department & assigned HOD (or SUPER_ADMIN acting as Department HOD)
    for (const badRole of ["STAFF", "PRINCIPAL", "ADMIN"] as const) {
      assert.equal(
        resolveODDecisionTransition({
          currentStatus: "PENDING_HOD",
          decision: "APPROVED",
          actorRole: badRole,
          actorId: "actor-1",
          actorDepartment: "CSE",
          requestDepartment: "CSE",
          assignedStaffId: "staff-1",
          assignedHodId: "hod-cse",
        }).ok,
        false,
      );
    }
    assert.deepEqual(
      resolveODDecisionTransition({
        currentStatus: "PENDING_HOD",
        decision: "APPROVED",
        actorRole: "SUPER_ADMIN",
        actorId: "sa-1",
        actorDepartment: null,
        requestDepartment: "IT",
        assignedStaffId: null,
        assignedHodId: null,
        actingRole: "HOD",
      }),
      {
        ok: true,
        nextStatus: "PENDING_PRINCIPAL",
        stage: "HOD",
        actingRole: "HOD",
        isSuperAdminActing: true,
      },
    );
    assert.equal(
      resolveODDecisionTransition({
        currentStatus: "PENDING_HOD",
        decision: "APPROVED",
        actorRole: "HOD",
        actorId: "hod-it",
        actorDepartment: "IT",
        requestDepartment: "CSE",
        assignedStaffId: "staff-1",
        assignedHodId: "hod-cse",
      }).ok,
      false,
    );
    assert.equal(
      resolveODDecisionTransition({
        currentStatus: "PENDING_HOD",
        decision: "APPROVED",
        actorRole: "HOD",
        actorId: "hod-other-cse",
        actorDepartment: "CSE",
        requestDepartment: "CSE",
        assignedStaffId: "staff-1",
        assignedHodId: "hod-cse",
      }).ok,
      false,
    );
    assert.deepEqual(
      resolveODDecisionTransition({
        currentStatus: "PENDING_HOD",
        decision: "APPROVED",
        actorRole: "HOD",
        actorId: "hod-cse",
        actorDepartment: "CSE",
        requestDepartment: "CSE",
        assignedStaffId: "staff-1",
        assignedHodId: "hod-cse",
      }),
      {
        ok: true,
        nextStatus: "PENDING_PRINCIPAL",
        stage: "HOD",
        actingRole: "HOD",
        isSuperAdminActing: false,
      },
    );

    // Stage 4 (FINAL): only PRINCIPAL (or SUPER_ADMIN acting as Principal) -> APPROVED
    for (const badRole of ["STAFF", "HOD", "ADMIN"] as const) {
      assert.equal(
        resolveODDecisionTransition({
          currentStatus: "PENDING_PRINCIPAL",
          decision: "APPROVED",
          actorRole: badRole,
          actorId: "actor-1",
          actorDepartment: "CSE",
          requestDepartment: "CSE",
          assignedStaffId: "staff-1",
          assignedHodId: "hod-cse",
        }).ok,
        false,
      );
    }
    assert.deepEqual(
      resolveODDecisionTransition({
        currentStatus: "PENDING_PRINCIPAL",
        decision: "APPROVED",
        actorRole: "SUPER_ADMIN",
        actorId: "sa-1",
        actorDepartment: null,
        requestDepartment: "CSE",
        assignedStaffId: "staff-1",
        assignedHodId: "hod-cse",
        actingRole: "PRINCIPAL",
      }),
      {
        ok: true,
        nextStatus: "APPROVED",
        stage: "PRINCIPAL",
        actingRole: "PRINCIPAL",
        isSuperAdminActing: true,
      },
    );
    assert.deepEqual(
      resolveODDecisionTransition({
        currentStatus: "PENDING_PRINCIPAL",
        decision: "APPROVED",
        actorRole: "PRINCIPAL",
        actorId: "principal-1",
        actorDepartment: null,
        requestDepartment: "CSE",
        assignedStaffId: "staff-1",
        assignedHodId: "hod-cse",
      }),
      {
        ok: true,
        nextStatus: "APPROVED",
        stage: "PRINCIPAL",
        actingRole: "PRINCIPAL",
        isSuperAdminActing: false,
      },
    );

    // Legacy Stage 5 (PENDING_SUPER_ADMIN) is removed and rejected
    const stage5Result = resolveODDecisionTransition({
      currentStatus: "PENDING_SUPER_ADMIN",
      decision: "APPROVED",
      actorRole: "SUPER_ADMIN",
      actorId: "sa-1",
      actorDepartment: null,
      requestDepartment: "CSE",
      assignedStaffId: "staff-1",
    });
    assert.equal(stage5Result.ok, false);
    if (!stage5Result.ok) assert.equal(stage5Result.status, 400);

    // Reject & Changes Requested require comment (>= 5 chars)
    assert.equal(
      resolveODDecisionTransition({
        currentStatus: "PENDING_PRINCIPAL",
        decision: "REJECTED",
        actorRole: "PRINCIPAL",
        actorId: "principal-1",
        actorDepartment: null,
        requestDepartment: "CSE",
        assignedStaffId: "staff-1",
        comment: "no",
      }).ok,
      false,
    );
    assert.equal(
      resolveODDecisionTransition({
        currentStatus: "PENDING_HOD",
        decision: "CHANGES_REQUESTED",
        actorRole: "SUPER_ADMIN",
        actorId: "sa-1",
        actorDepartment: null,
        requestDepartment: "CSE",
        assignedStaffId: "staff-1",
        actingRole: "HOD",
        comment: "Attach event brochure.",
      }).ok,
      true,
    );

    // Audit capacity helpers
    assert.equal(requiredCapacityForStatus("PENDING_STAFF"), "STAFF");
    assert.equal(requiredCapacityForStatus("PENDING_HOD"), "HOD");
    assert.equal(requiredCapacityForStatus("PENDING_PRINCIPAL"), "PRINCIPAL");
    assert.equal(requiredCapacityForStatus("PENDING_SUPER_ADMIN"), null);
    assert.equal(formatActingCapacityTag("STAFF"), "[Acting as Class Staff]");
    assert.equal(formatActingCapacityTag("HOD"), "[Acting as Department HOD]");
    assert.equal(formatActingCapacityTag("PRINCIPAL"), "[Acting as Principal]");

    // Fallback routing when primary Class Staff or HOD is missing
    assert.deepEqual(
      evaluateRoutingWithFallback({
        hasPrimaryStaff: false,
        hasHod: false,
        activeSuperAdminCount: 1,
        classLabel: "CSE / Year 4 / Section A",
        department: "CSE",
      }),
      {
        allowed: true,
        primaryStaffIsSuperAdminFallback: true,
        hodIsSuperAdminFallback: true,
      },
    );
    assert.equal(
      evaluateRoutingWithFallback({
        hasPrimaryStaff: false,
        hasHod: true,
        activeSuperAdminCount: 0,
        classLabel: "CSE / Year 4 / Section A",
        department: "CSE",
      }).allowed,
      false,
    );

    // Faculty endpoint rejects student withdrawal
    const withdrawCheck = resolveODDecisionTransition({
      currentStatus: "PENDING_STAFF",
      decision: "WITHDRAWN",
      actorRole: "STAFF",
      actorId: "staff-1",
      actorDepartment: "CSE",
      requestDepartment: "CSE",
      assignedStaffId: "staff-1",
    });
    assert.equal(withdrawCheck.ok, false);
    if (!withdrawCheck.ok) assert.equal(withdrawCheck.status, 403);

    // Withdrawal rules
    assert.equal(canStudentWithdrawOD("PENDING_STAFF"), true);
    assert.equal(canStudentWithdrawOD("PENDING_HOD"), true);
    assert.equal(canStudentWithdrawOD("PENDING_PRINCIPAL"), false);
    assert.equal(canStudentWithdrawOD("PENDING_SUPER_ADMIN"), false);
    assert.equal(canStudentWithdrawOD("APPROVED"), false);
  });

  it("validates class registry inputs including sections A-E and official departments", () => {
    assert.equal(normalizeSection("  e "), "E");
    assert.equal(formatClassLabel("CSE", 3, "a"), "CSE / Year 3 / Section A");
    assert.equal(isValidClassInput({ department: "AI&DS", year: 2, section: "E" }).ok, true);
    assert.equal(isValidClassInput({ department: "AIML", year: 1, section: "S1" }).ok, true);
    assert.equal(isValidClassInput({ department: "CIVIL", year: 2, section: "A" }).ok, false);
    assert.equal(isValidClassInput({ department: "CSE", year: 0, section: "A" }).ok, false);
    assert.equal(isValidClassInput({ department: "CSE", year: 7, section: "A" }).ok, false);
    assert.equal(isValidClassInput({ department: "CSE", year: 2, section: "A/B" }).ok, false);
  });
});

describe("lib/github", () => {
  it("parses valid GitHub usernames and URLs and rejects invalid values", () => {
    assert.equal(parseGitHubUsername("octocat"), "octocat");
    assert.equal(parseGitHubUsername("https://github.com/octocat"), "octocat");
    assert.equal(parseGitHubUsername("https://www.github.com/my-org-1/"), "my-org-1");
    assert.equal(parseGitHubUsername("https://evil.com/octocat"), null);
    assert.equal(parseGitHubUsername("-bad"), null);
    assert.equal(parseGitHubUsername("user/repo"), null);
  });

  it("signs and verifies GitHub OAuth state with tamper detection", () => {
    const prev = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = "test-auth-secret-for-github-oauth-state-signing";
    try {
      const state = signGitHubOAuthState("user_123");
      assert.equal(verifyGitHubOAuthState(state), "user_123");
      assert.equal(verifyGitHubOAuthState(`${state}x`), null);
      assert.equal(verifyGitHubOAuthState("bad.state"), null);
      assert.equal(verifyGitHubOAuthState(null), null);
    } finally {
      if (prev === undefined) delete process.env.AUTH_SECRET;
      else process.env.AUTH_SECRET = prev;
    }
  });
});

describe("lib/storage", () => {
  it("validates allowed MIME types, size limits, and strips path traversal", () => {
    const valid = validateUploadMetadata({
      fileName: "../../etc/passwd.png",
      mimeType: "image/png",
      sizeBytes: 1024,
    });
    assert.equal(valid.ok, true);
    if (valid.ok) {
      assert.equal(valid.safeExt, ".png");
      assert.equal(valid.sanitizedName, "passwd.png");
      assert.ok(!valid.sanitizedName.includes(".."));
    }

    assert.equal(
      validateUploadMetadata({
        fileName: "shell.exe",
        mimeType: "application/x-msdownload",
        sizeBytes: 1024,
      }).ok,
      false,
    );
    assert.equal(
      validateUploadMetadata({
        fileName: "huge.pdf",
        mimeType: "application/pdf",
        sizeBytes: MAX_UPLOAD_BYTES + 1,
      }).ok,
      false,
    );
    assert.equal(
      validateUploadMetadata({
        fileName: "empty.pdf",
        mimeType: "application/pdf",
        sizeBytes: 0,
      }).ok,
      false,
    );

    const key1 = generateObjectKey("projects", "proj_123", ".png");
    const key2 = generateObjectKey("projects", "proj_123", ".png");
    assert.ok(key1.startsWith("projects/proj_123/"));
    assert.ok(key1.endsWith(".png"));
    assert.notEqual(key1, key2);
  });
});
