import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { hashSessionToken } from "../lib/auth-adapter";
import {
  ENTRA_CONSUMER_TENANT_ID,
  extractTenantSegmentFromIssuer,
  formatEntraAccountKey,
  getEntraConfig,
  parseEntraAccountKey,
  validateEntraClaims,
} from "../lib/entra-config";
import {
  canAccessImport,
  canExportBackup,
  canManageAdmins,
  canManageSettings,
  canRestoreBackup,
  canViewSettings,
  canWriteData,
  hasRole,
  isSuperAdmin,
  sanitizeCallbackUrl,
} from "../lib/roles";

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const TENANT_B = "22222222-2222-4222-8222-222222222222";
const OTHER_TENANT = "99999999-9999-4999-8999-999999999999";
const OID_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const singleTenantEnv = {
  AUTH_MICROSOFT_ENTRA_ID_ID: "client-id-123",
  AUTH_MICROSOFT_ENTRA_ID_SECRET: "client-secret-456",
  AUTH_MICROSOFT_ENTRA_ID_ISSUER: `https://login.microsoftonline.com/${TENANT_A}/v2.0`,
};

const multiTenantEnv = {
  AUTH_MICROSOFT_ENTRA_ID_ID: "client-id-123",
  AUTH_MICROSOFT_ENTRA_ID_SECRET: "client-secret-456",
  AUTH_MICROSOFT_ENTRA_ID_ISSUER:
    "https://login.microsoftonline.com/organizations/v2.0",
  AUTH_MICROSOFT_ENTRA_ID_ALLOWED_TENANTS: `${TENANT_A}, ${TENANT_B}`,
};

describe("Entra ID issuer & tenant configuration", () => {
  it("extracts hyphenated tenant GUIDs properly (Auth.js regex fix)", () => {
    assert.equal(
      extractTenantSegmentFromIssuer(
        `https://login.microsoftonline.com/${TENANT_A}/v2.0/`,
      ),
      TENANT_A,
    );
    assert.equal(
      extractTenantSegmentFromIssuer(
        "https://login.microsoftonline.com/organizations/v2.0",
      ),
      "organizations",
    );
  });

  it("configures single-tenant mode with extracted tenant GUID allowlist", () => {
    const cfg = getEntraConfig(singleTenantEnv);
    assert.equal(cfg.configured, true);
    assert.equal(cfg.isMultiTenant, false);
    assert.deepEqual(cfg.allowedTenants, [TENANT_A]);
  });

  it("configures approved multitenant mode with explicit allowlist", () => {
    const cfg = getEntraConfig(multiTenantEnv);
    assert.equal(cfg.configured, true);
    assert.equal(cfg.isMultiTenant, true);
    assert.deepEqual(cfg.allowedTenants, [TENANT_A, TENANT_B]);
  });

  it("fails closed for multitenant issuer without ALLOWED_TENANTS", () => {
    const cfg = getEntraConfig({
      ...multiTenantEnv,
      AUTH_MICROSOFT_ENTRA_ID_ALLOWED_TENANTS: "",
    });
    assert.equal(cfg.configured, false);
    assert.ok(cfg.configError);
  });

  it("fails closed when required env vars are missing", () => {
    const cfg = getEntraConfig({});
    assert.equal(cfg.configured, false);
  });
});

describe("Entra ID claim validation (iss, tid, oid)", () => {
  it("accepts valid single-tenant claims and normalizes case", () => {
    const cfg = getEntraConfig(singleTenantEnv);
    const result = validateEntraClaims(
      {
        oid: OID_1.toUpperCase(),
        tid: TENANT_A.toUpperCase(),
        iss: `https://login.microsoftonline.com/${TENANT_A}/v2.0/`,
        email: "Admin@College.EDU",
        name: "Dr. Admin",
        xms_edov: true,
      },
      cfg,
    );
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.claims.oid, OID_1);
      assert.equal(result.claims.tid, TENANT_A);
      assert.equal(result.claims.email, "admin@college.edu");
      assert.equal(result.claims.emailDomainVerified, true);
    }
  });

  it("accepts approved tenant in multitenant mode and rejects unapproved tenant", () => {
    const cfg = getEntraConfig(multiTenantEnv);
    const allowed = validateEntraClaims(
      {
        oid: OID_1,
        tid: TENANT_B,
        iss: `https://login.microsoftonline.com/${TENANT_B}/v2.0`,
        preferred_username: "hod@partner.edu",
      },
      cfg,
    );
    assert.equal(allowed.ok, true);

    const denied = validateEntraClaims(
      {
        oid: OID_1,
        tid: OTHER_TENANT,
        iss: `https://login.microsoftonline.com/${OTHER_TENANT}/v2.0`,
        email: "stranger@evil.com",
      },
      cfg,
    );
    assert.equal(denied.ok, false);
    if (!denied.ok) assert.equal(denied.reason, "invalid_tenant");
  });

  it("rejects personal Microsoft consumer tenant accounts", () => {
    const cfg = getEntraConfig(multiTenantEnv);
    const result = validateEntraClaims(
      {
        oid: OID_1,
        tid: ENTRA_CONSUMER_TENANT_ID,
        iss: `https://login.microsoftonline.com/${ENTRA_CONSUMER_TENANT_ID}/v2.0`,
        email: "personal@outlook.com",
      },
      cfg,
    );
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.reason, "invalid_tenant");
  });

  it("rejects issuer mismatch (spoofed iss claim)", () => {
    const cfg = getEntraConfig(singleTenantEnv);
    const result = validateEntraClaims(
      {
        oid: OID_1,
        tid: TENANT_A,
        iss: `https://login.microsoftonline.com/${OTHER_TENANT}/v2.0`,
        email: "admin@college.edu",
      },
      cfg,
    );
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.reason, "invalid_claims");
  });

  it("rejects missing or malformed oid/tid claims", () => {
    const cfg = getEntraConfig(singleTenantEnv);
    const missingOid = validateEntraClaims(
      {
        tid: TENANT_A,
        iss: `https://login.microsoftonline.com/${TENANT_A}/v2.0`,
      },
      cfg,
    );
    assert.equal(missingOid.ok, false);
    if (!missingOid.ok) assert.equal(missingOid.reason, "invalid_claims");

    const badTid = validateEntraClaims(
      {
        oid: OID_1,
        tid: "not-a-guid",
        iss: "https://login.microsoftonline.com/not-a-guid/v2.0",
      },
      cfg,
    );
    assert.equal(badTid.ok, false);
    if (!badTid.ok) assert.equal(badTid.reason, "invalid_claims");
  });

  it("marks emailDomainVerified false when xms_edov is explicitly false", () => {
    const cfg = getEntraConfig(singleTenantEnv);
    const result = validateEntraClaims(
      {
        oid: OID_1,
        tid: TENANT_A,
        iss: `https://login.microsoftonline.com/${TENANT_A}/v2.0`,
        email: "spoofed@college.edu",
        xms_edov: false,
      },
      cfg,
    );
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.claims.emailDomainVerified, false);
  });
});

describe("RBAC role matrix (SUPER_ADMIN / ADMIN / VIEWER_ADMIN)", () => {
  it("grants SUPER_ADMIN full platform permissions", () => {
    assert.equal(isSuperAdmin("SUPER_ADMIN"), true);
    assert.equal(canManageAdmins("SUPER_ADMIN"), true);
    assert.equal(canManageSettings("SUPER_ADMIN"), true);
    assert.equal(canViewSettings("SUPER_ADMIN"), true);
    assert.equal(canWriteData("SUPER_ADMIN"), true);
    assert.equal(canAccessImport("SUPER_ADMIN"), true);
    assert.equal(canExportBackup("SUPER_ADMIN"), true);
    assert.equal(canRestoreBackup("SUPER_ADMIN"), true);
  });

  it("restricts ADMIN from managing admins, roles, settings writes, and backup restores", () => {
    assert.equal(isSuperAdmin("ADMIN"), false);
    assert.equal(canManageAdmins("ADMIN"), false);
    assert.equal(canManageSettings("ADMIN"), false);
    assert.equal(canRestoreBackup("ADMIN"), false);

    assert.equal(canViewSettings("ADMIN"), true);
    assert.equal(canWriteData("ADMIN"), true);
    assert.equal(canAccessImport("ADMIN"), true);
    assert.equal(canExportBackup("ADMIN"), true);
  });

  it("restricts VIEWER_ADMIN to read-only access only", () => {
    assert.equal(isSuperAdmin("VIEWER_ADMIN"), false);
    assert.equal(canManageAdmins("VIEWER_ADMIN"), false);
    assert.equal(canManageSettings("VIEWER_ADMIN"), false);
    assert.equal(canViewSettings("VIEWER_ADMIN"), false);
    assert.equal(canWriteData("VIEWER_ADMIN"), false);
    assert.equal(canAccessImport("VIEWER_ADMIN"), false);
    assert.equal(canExportBackup("VIEWER_ADMIN"), false);
    assert.equal(canRestoreBackup("VIEWER_ADMIN"), false);
    assert.equal(hasRole("VIEWER_ADMIN", ["SUPER_ADMIN", "ADMIN"]), false);
    assert.equal(hasRole(null, ["VIEWER_ADMIN"]), false);
  });
});

describe("Session token hashing, account keys & open redirect guards", () => {
  it("hashes opaque session tokens deterministically with SHA-256", () => {
    const tokenA = "opaque-session-token-1";
    const tokenB = "opaque-session-token-2";
    const hashA1 = hashSessionToken(tokenA);
    const hashA2 = hashSessionToken(tokenA);
    const hashB = hashSessionToken(tokenB);

    assert.equal(hashA1, hashA2);
    assert.notEqual(hashA1, hashB);
    assert.notEqual(hashA1, tokenA);
    assert.equal(hashA1.length, 64);
  });

  it("round-trips composite tenant:oid keys with strict GUID validation", () => {
    const key = formatEntraAccountKey(TENANT_A.toUpperCase(), OID_1.toUpperCase());
    assert.equal(key, `${TENANT_A}:${OID_1}`);
    assert.deepEqual(parseEntraAccountKey(key), { tid: TENANT_A, oid: OID_1 });
    assert.equal(parseEntraAccountKey("bad:key"), null);
    assert.equal(parseEntraAccountKey(""), null);
    assert.equal(parseEntraAccountKey(`${TENANT_A}:${OID_1}:extra`), null);
  });

  it("blocks open redirects and auth loops in callbackUrl", () => {
    assert.equal(sanitizeCallbackUrl("https://evil.com"), "/dashboard");
    assert.equal(sanitizeCallbackUrl("//evil.com/phish"), "/dashboard");
    assert.equal(sanitizeCallbackUrl("/\\evil.com"), "/dashboard");
    assert.equal(sanitizeCallbackUrl("/login"), "/dashboard");
    assert.equal(sanitizeCallbackUrl("/unauthorized"), "/dashboard");
    assert.equal(sanitizeCallbackUrl("/access-denied"), "/dashboard");
    assert.equal(sanitizeCallbackUrl("/api/admins"), "/dashboard");
    assert.equal(sanitizeCallbackUrl("/users?page=2"), "/users?page=2");
    assert.equal(sanitizeCallbackUrl("/settings/administrators"), "/settings/administrators");
  });
});
