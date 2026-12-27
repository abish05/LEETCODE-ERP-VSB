import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NextRequest } from "next/server";

import {
  classifyHost,
  getHostAllowlist,
  isFacultyPath,
  isSharedPath,
  isStudentPath,
  normalizeHost,
  sanitizePortalCallbackUrl,
} from "../lib/hosts";
import { proxy } from "../proxy";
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
  ALLOWED_ADMIN_HOSTS: "controlunit.vsbcetc.org,leetcodemonitor.vsbcetc.org",
  ALLOWED_STUDENT_HOSTS: "students.vsbcetc.org",
});

const defaultProdConfig = getHostAllowlist({
  NODE_ENV: "production",
});

const devConfig = getHostAllowlist({
  NODE_ENV: "development",
});

describe("Two-domain hostname allowlisting", () => {
  it("normalizes ports, case, and rejects malformed or spoofed hosts", () => {
    assert.equal(normalizeHost("Students.VSBCETC.org:443"), "students.vsbcetc.org");
    assert.equal(normalizeHost("controlunit.vsbcetc.org:443"), "controlunit.vsbcetc.org");
    assert.equal(normalizeHost("leetcodemonitor.vsbcetc.org, evil.com"), "leetcodemonitor.vsbcetc.org");
    assert.equal(normalizeHost("evil.com/path"), "");
    assert.equal(normalizeHost("evil.com@good.com"), "");
    assert.equal(normalizeHost(".evil.com"), "");
    assert.equal(normalizeHost(""), "");
  });

  it("classifies production student and management hosts (including controlunit primary & transition host) strictly", () => {
    assert.deepEqual(classifyHost("students.vsbcetc.org", prodConfig), {
      portal: "student",
      hostname: "students.vsbcetc.org",
      isLocalDev: false,
      isPreviewHost: false,
    });
    assert.deepEqual(classifyHost("controlunit.vsbcetc.org", prodConfig), {
      portal: "management",
      hostname: "controlunit.vsbcetc.org",
      isLocalDev: false,
      isPreviewHost: false,
    });
    assert.deepEqual(classifyHost("leetcodemonitor.vsbcetc.org", prodConfig), {
      portal: "management",
      hostname: "leetcodemonitor.vsbcetc.org",
      isLocalDev: false,
      isPreviewHost: false,
    });
    // Default fallback allowlist recognizes all three official domains without env override
    assert.equal(classifyHost("controlunit.vsbcetc.org", defaultProdConfig).portal, "management");
    assert.equal(classifyHost("leetcodemonitor.vsbcetc.org", defaultProdConfig).portal, "management");
    assert.equal(classifyHost("students.vsbcetc.org", defaultProdConfig).portal, "student");
  });

  it("recognizes exact VERCEL_URL only when VERCEL_ENV === 'preview' (never wildcard, never production)", () => {
    const previewUrl = "leetcode-erp-vsb-git-feat-preview-1234.vercel.app";
    const previewConfig = getHostAllowlist({
      NODE_ENV: "production",
      VERCEL_ENV: "preview",
      VERCEL_URL: previewUrl.toUpperCase(),
      ALLOWED_ADMIN_HOSTS: "leetcodemonitor.vsbcetc.org",
      ALLOWED_STUDENT_HOSTS: "students.vsbcetc.org",
    });

    assert.deepEqual(classifyHost(previewUrl, previewConfig), {
      portal: "management",
      hostname: previewUrl,
      isLocalDev: false,
      isPreviewHost: true,
    });
    assert.equal(classifyHost("other-deploy.vercel.app", previewConfig).portal, "unknown");
    assert.equal(classifyHost("*.vercel.app", previewConfig).portal, "unknown");
    assert.equal(classifyHost(`${previewUrl}.evil.com`, previewConfig).portal, "unknown");

    // Malformed or wildcard VERCEL_URL is ignored.
    const wildcardConfig = getHostAllowlist({
      NODE_ENV: "production",
      VERCEL_ENV: "preview",
      VERCEL_URL: "*.vercel.app",
    });
    assert.equal(wildcardConfig.previewHost, "");
    assert.equal(classifyHost("anything.vercel.app", wildcardConfig).portal, "unknown");

    // Production NEVER enables VERCEL_URL preview bypass.
    const prodWithVercelUrl = getHostAllowlist({
      NODE_ENV: "production",
      VERCEL_ENV: "production",
      VERCEL_URL: previewUrl,
      ALLOWED_ADMIN_HOSTS: "leetcodemonitor.vsbcetc.org",
      ALLOWED_STUDENT_HOSTS: "students.vsbcetc.org",
    });
    assert.equal(prodWithVercelUrl.previewHost, "");
    assert.equal(classifyHost(previewUrl, prodWithVercelUrl).portal, "unknown");

    // Unset VERCEL_ENV never enables VERCEL_URL preview bypass.
    const unsetEnv = getHostAllowlist({
      NODE_ENV: "production",
      VERCEL_URL: previewUrl,
    });
    assert.equal(unsetEnv.previewHost, "");
    assert.equal(classifyHost(previewUrl, unsetEnv).portal, "unknown");
  });

  it("enforces cookie & portal route separation in proxy() for Preview and Production", () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevVercelEnv = process.env.VERCEL_ENV;
    const prevVercelUrl = process.env.VERCEL_URL;
    const prevAdminHosts = process.env.ALLOWED_ADMIN_HOSTS;
    const prevStudentHosts = process.env.ALLOWED_STUDENT_HOSTS;
    const previewHost = "leetcode-erp-vsb-git-preview-abc123.vercel.app";

    const restore = () => {
      if (prevNodeEnv === undefined) delete (process.env as Record<string, string | undefined>).NODE_ENV;
      else (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
      if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = prevVercelEnv;
      if (prevVercelUrl === undefined) delete process.env.VERCEL_URL;
      else process.env.VERCEL_URL = prevVercelUrl;
      if (prevAdminHosts === undefined) delete process.env.ALLOWED_ADMIN_HOSTS;
      else process.env.ALLOWED_ADMIN_HOSTS = prevAdminHosts;
      if (prevStudentHosts === undefined) delete process.env.ALLOWED_STUDENT_HOSTS;
      else process.env.ALLOWED_STUDENT_HOSTS = prevStudentHosts;
    };

    const req = (host: string, path: string, cookie?: string) =>
      new NextRequest(`https://${host}${path}`, {
        headers: {
          host,
          ...(cookie ? { cookie } : {}),
        },
      });

    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      process.env.ALLOWED_ADMIN_HOSTS = "leetcodemonitor.vsbcetc.org";
      process.env.ALLOWED_STUDENT_HOSTS = "students.vsbcetc.org";
      process.env.VERCEL_ENV = "preview";
      process.env.VERCEL_URL = previewHost;

      // Unknown host is rejected even in Preview.
      assert.equal(proxy(req("evil.example.com", "/login")).status, 400);
      assert.equal(proxy(req("other-preview.vercel.app", "/dashboard")).status, 400);

      // Preview allows student public activation route.
      assert.equal(proxy(req(previewHost, "/student/activate")).status, 200);

      // Preview enforces student cookie on student routes & rejects admin-only cookie.
      const stuPageRes = proxy(req(previewHost, "/student/dashboard"));
      assert.equal(stuPageRes.status, 307);
      assert.ok(stuPageRes.headers.get("location")?.includes("/login?callbackUrl=%2Fstudent%2Fdashboard"));
      assert.equal(proxy(req(previewHost, "/api/student/me")).status, 401);
      assert.equal(
        proxy(req(previewHost, "/api/student/me", "__Secure-authjs.session-token=adm")).status,
        401,
      );
      assert.equal(
        proxy(req(previewHost, "/api/student/me", "__Secure-lt.student-session=stu")).status,
        200,
      );

      // Preview enforces admin cookie on management routes & rejects student-only cookie.
      assert.equal(proxy(req(previewHost, "/dashboard")).status, 307);
      assert.equal(proxy(req(previewHost, "/api/users")).status, 401);
      assert.equal(
        proxy(req(previewHost, "/api/users", "__Secure-lt.student-session=stu")).status,
        401,
      );
      assert.equal(
        proxy(req(previewHost, "/api/users", "__Secure-authjs.session-token=adm")).status,
        200,
      );

      // Production rejects VERCEL_URL and preserves custom-domain isolation.
      process.env.VERCEL_ENV = "production";
      assert.equal(proxy(req(previewHost, "/login")).status, 400);
      assert.equal(
        proxy(req("leetcodemonitor.vsbcetc.org", "/api/student/me", "__Secure-lt.student-session=stu")).status,
        403,
      );
      assert.equal(
        proxy(req("students.vsbcetc.org", "/api/users", "__Secure-authjs.session-token=adm")).status,
        403,
      );
    } finally {
      restore();
    }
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
