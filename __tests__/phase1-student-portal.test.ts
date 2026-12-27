import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  classifyHost,
  getHostAllowlist,
  isFacultyPath,
  isSharedPath,
  isStudentPath,
  normalizeHost,
  sanitizePortalCallbackUrl,
} from "../lib/hosts";
import {
  generateActivationCode,
  hashActivationCode,
  hashOpaqueToken,
  normalizeActivationCode,
  safeUrlOrNull,
  signPendingIdentity,
  verifyPendingIdentity,
} from "../lib/student-activation";

const prodConfig = getHostAllowlist({
  NODE_ENV: "production",
  ALLOWED_ADMIN_HOSTS: "leetcodemonitor.vsbcetc.org",
  ALLOWED_STUDENT_HOSTS: "students.vsbcetc.org",
});

const devConfig = getHostAllowlist({
  NODE_ENV: "development",
});

describe("Two-domain hostname allowlisting", () => {
  it("normalizes ports, case, and rejects malformed or spoofed hosts", () => {
    assert.equal(normalizeHost("Students.VSBCETC.org:443"), "students.vsbcetc.org");
    assert.equal(normalizeHost("leetcodemonitor.vsbcetc.org, evil.com"), "leetcodemonitor.vsbcetc.org");
    assert.equal(normalizeHost("evil.com/path"), "");
    assert.equal(normalizeHost("evil.com@good.com"), "");
    assert.equal(normalizeHost(".evil.com"), "");
    assert.equal(normalizeHost(""), "");
  });

  it("classifies production student and management hosts strictly", () => {
    assert.deepEqual(classifyHost("students.vsbcetc.org", prodConfig), {
      portal: "student",
      hostname: "students.vsbcetc.org",
      isLocalDev: false,
    });
    assert.deepEqual(classifyHost("leetcodemonitor.vsbcetc.org", prodConfig), {
      portal: "management",
      hostname: "leetcodemonitor.vsbcetc.org",
      isLocalDev: false,
    });
  });

  it("rejects unknown hosts and localhost in production", () => {
    assert.equal(classifyHost("evil.example.com", prodConfig).portal, "unknown");
    assert.equal(classifyHost("students.vsbcetc.org.evil.com", prodConfig).portal, "unknown");
    assert.equal(classifyHost("localhost:3000", prodConfig).portal, "unknown");
  });

  it("allows localhost only in development mode", () => {
    const dev = classifyHost("localhost:3000", devConfig);
    assert.equal(dev.portal, "management");
    assert.equal(dev.isLocalDev, true);
  });

  it("classifies portal path prefixes accurately", () => {
    assert.equal(isStudentPath("/student/dashboard"), true);
    assert.equal(isStudentPath("/api/student/me"), true);
    assert.equal(isStudentPath("/students"), false);
    assert.equal(isFacultyPath("/faculty/students"), true);
    assert.equal(isFacultyPath("/api/faculty/students"), true);
    assert.equal(isSharedPath("/login"), true);
    assert.equal(isSharedPath("/api/auth/callback/microsoft-entra-id"), true);
    assert.equal(isSharedPath("/dashboard"), false);
  });

  it("sanitizes callbackUrl per portal and blocks cross-portal/open redirects", () => {
    assert.equal(
      sanitizePortalCallbackUrl("/student/leetcode", "student"),
      "/student/leetcode",
    );
    assert.equal(
      sanitizePortalCallbackUrl("/dashboard", "student"),
      "/student/dashboard",
    );
    assert.equal(
      sanitizePortalCallbackUrl("https://evil.com", "student"),
      "/student/dashboard",
    );
    assert.equal(
      sanitizePortalCallbackUrl("//evil.com", "management"),
      "/dashboard",
    );
    assert.equal(
      sanitizePortalCallbackUrl("/student/dashboard", "management"),
      "/dashboard",
    );
    assert.equal(
      sanitizePortalCallbackUrl("/faculty/students", "management"),
      "/faculty/students",
    );
  });
});

describe("Student activation codes & pending identity signing", () => {
  it("generates formatted CSPRNG activation codes and hashes case/hyphen-insensitively", () => {
    const code1 = generateActivationCode();
    const code2 = generateActivationCode();
    assert.match(code1, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    assert.notEqual(code1, code2);

    const compact = normalizeActivationCode(code1.toLowerCase());
    assert.equal(hashActivationCode(code1), hashActivationCode(compact));
    assert.notEqual(hashActivationCode(code1), hashActivationCode(code2));
  });

  it("hashes opaque tokens deterministically with SHA-256", () => {
    assert.equal(hashOpaqueToken("abc").length, 64);
    assert.notEqual(hashOpaqueToken("abc"), hashOpaqueToken("abd"));
  });

  it("signs, verifies, and rejects tampered/expired pending identities", () => {
    process.env.AUTH_SECRET = "test-secret-key-with-plenty-of-entropy-1234";
    const token = signPendingIdentity({
      tid: "11111111-1111-4111-8111-111111111111",
      oid: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      email: "student@vsbcetc.org",
      name: "Test Student",
    });

    const verified = verifyPendingIdentity(token);
    assert.ok(verified);
    assert.equal(verified.email, "student@vsbcetc.org");

    // Tamper signature
    assert.equal(verifyPendingIdentity(`${token}x`), null);

    // Expired token
    const expired = signPendingIdentity(
      {
        tid: "11111111-1111-4111-8111-111111111111",
        oid: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        email: null,
        name: "Expired",
      },
      -1000,
    );
    assert.equal(verifyPendingIdentity(expired), null);
  });

  it("rejects unsafe URL schemes", () => {
    assert.equal(safeUrlOrNull("javascript:alert(1)"), null);
    assert.equal(safeUrlOrNull("data:text/html,hi"), null);
    assert.equal(safeUrlOrNull("ftp://example.com"), null);
    assert.equal(safeUrlOrNull("https://github.com/abish05"), "https://github.com/abish05");
  });
});
