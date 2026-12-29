import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildSafeCsv, safeCsvCell } from "../lib/audit-utils";
import { hashSessionToken } from "../lib/auth-adapter";
import {
  buildDepartmentCorrectionPlan,
  mapBranchCodeToDepartment,
  parseRegisterNumber,
  VERIFIED_BRANCH_CODES,
} from "../lib/department-correction";
import { checkDepartmentAccess } from "../lib/department-scope";
import {
  ENTRA_CONSUMER_TENANT_ID,
  extractTenantSegmentFromIssuer,
  formatEntraAccountKey,
  getEntraConfig,
  parseEntraAccountKey,
  validateEntraClaims,
} from "../lib/entra-config";
import {
  ADMIN_ROLES,
  canAccessImport,
  canArchiveAndClearAudit,
  canAssignRole,
  canExportBackup,
  canManageAdmins,
  canManageSettings,
  canRestoreBackup,
  canRunDepartmentCorrection,
  canViewAuditLogs,
  canViewSettings,
  canViewSyncLogs,
  canWriteData,
  hasRole,
  isDepartmentScoped,
  isInstitutionWide,
  isSuperAdmin,
  requiresDepartment,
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
  it("extracts hyphenated tenant GUIDs properly", () => {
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

  it("configures single-tenant and approved multitenant allowlists", () => {
    const single = getEntraConfig(singleTenantEnv);
    assert.equal(single.configured, true);
    assert.deepEqual(single.allowedTenants, [TENANT_A]);

    const multi = getEntraConfig(multiTenantEnv);
    assert.equal(multi.configured, true);
    assert.deepEqual(multi.allowedTenants, [TENANT_A, TENANT_B]);
  });

  it("fails closed when env vars or multitenant allowlist are missing", () => {
    assert.equal(getEntraConfig({}).configured, false);
    assert.equal(
      getEntraConfig({
        ...multiTenantEnv,
        AUTH_MICROSOFT_ENTRA_ID_ALLOWED_TENANTS: "",
      }).configured,
      false,
    );
  });
});

describe("Entra ID claim validation (iss, tid, oid)", () => {
  it("validates single-tenant and approved multitenant claims", () => {
    const single = getEntraConfig(singleTenantEnv);
    const okSingle = validateEntraClaims(
      {
        oid: OID_1.toUpperCase(),
        tid: TENANT_A.toUpperCase(),
        iss: `https://login.microsoftonline.com/${TENANT_A}/v2.0/`,
        email: "Admin@VSBCETC.ORG",
        xms_edov: true,
      },
      single,
    );
    assert.equal(okSingle.ok, true);
    if (okSingle.ok) {
      assert.equal(okSingle.claims.oid, OID_1);
      assert.equal(okSingle.claims.tid, TENANT_A);
      assert.equal(okSingle.claims.email, "admin@vsbcetc.org");
    }

    const multi = getEntraConfig(multiTenantEnv);
    const denied = validateEntraClaims(
      {
        oid: OID_1,
        tid: OTHER_TENANT,
        iss: `https://login.microsoftonline.com/${OTHER_TENANT}/v2.0`,
      },
      multi,
    );
    assert.equal(denied.ok, false);
    if (!denied.ok) assert.equal(denied.reason, "invalid_tenant");
  });

  it("rejects personal consumer tenant, spoofed issuer, and malformed oid/tid", () => {
    const multi = getEntraConfig(multiTenantEnv);
    assert.equal(
      validateEntraClaims(
        {
          oid: OID_1,
          tid: ENTRA_CONSUMER_TENANT_ID,
          iss: `https://login.microsoftonline.com/${ENTRA_CONSUMER_TENANT_ID}/v2.0`,
        },
        multi,
      ).ok,
      false,
    );

    const single = getEntraConfig(singleTenantEnv);
    assert.equal(
      validateEntraClaims(
        {
          oid: OID_1,
          tid: TENANT_A,
          iss: `https://login.microsoftonline.com/${OTHER_TENANT}/v2.0`,
        },
        single,
      ).ok,
      false,
    );

    assert.equal(
      validateEntraClaims(
        { tid: TENANT_A, iss: `https://login.microsoftonline.com/${TENANT_A}/v2.0` },
        single,
      ).ok,
      false,
    );
  });
});

describe("6-Role RBAC Matrix (SUPER_ADMIN, ADMIN, PRINCIPAL, HOD, AHOD, STAFF)", () => {
  it("defines exactly the 6 required roles", () => {
    assert.deepEqual([...ADMIN_ROLES], [
      "SUPER_ADMIN",
      "ADMIN",
      "PRINCIPAL",
      "HOD",
      "AHOD",
      "STAFF",
    ]);
  });

  it("grants SUPER_ADMIN full privileges", () => {
    assert.equal(isSuperAdmin("SUPER_ADMIN"), true);
    assert.equal(isInstitutionWide("SUPER_ADMIN"), true);
    assert.equal(isDepartmentScoped("SUPER_ADMIN"), false);
    assert.equal(requiresDepartment("SUPER_ADMIN"), false);
    assert.equal(canManageAdmins("SUPER_ADMIN"), true);
    assert.equal(canManageSettings("SUPER_ADMIN"), true);
    assert.equal(canViewSettings("SUPER_ADMIN"), true);
    assert.equal(canWriteData("SUPER_ADMIN"), true);
    assert.equal(canAccessImport("SUPER_ADMIN"), true);
    assert.equal(canExportBackup("SUPER_ADMIN"), true);
    assert.equal(canRestoreBackup("SUPER_ADMIN"), true);
    assert.equal(canViewAuditLogs("SUPER_ADMIN"), true);
    assert.equal(canArchiveAndClearAudit("SUPER_ADMIN"), true);
    assert.equal(canRunDepartmentCorrection("SUPER_ADMIN"), true);
    assert.equal(canViewSyncLogs("SUPER_ADMIN"), true);
    for (const r of ADMIN_ROLES) {
      assert.equal(canAssignRole("SUPER_ADMIN", r), true);
    }
  });

  it("restricts ADMIN from managing SUPER_ADMIN, assigning roles, clearing audits, settings writes, and dept correction", () => {
    assert.equal(isSuperAdmin("ADMIN"), false);
    assert.equal(isInstitutionWide("ADMIN"), true);
    assert.equal(canWriteData("ADMIN"), true);
    assert.equal(canAccessImport("ADMIN"), true);
    assert.equal(canViewSettings("ADMIN"), true);
    assert.equal(canExportBackup("ADMIN"), true);
    assert.equal(canViewAuditLogs("ADMIN"), true);
    assert.equal(canViewSyncLogs("ADMIN"), true);

    assert.equal(canManageAdmins("ADMIN"), false);
    assert.equal(canManageSettings("ADMIN"), false);
    assert.equal(canRestoreBackup("ADMIN"), false);
    assert.equal(canArchiveAndClearAudit("ADMIN"), false);
    assert.equal(canRunDepartmentCorrection("ADMIN"), false);
    for (const r of ADMIN_ROLES) {
      assert.equal(canAssignRole("ADMIN", r), false);
    }
  });

  it("grants PRINCIPAL institution-wide read-only access only", () => {
    assert.equal(isInstitutionWide("PRINCIPAL"), true);
    assert.equal(isDepartmentScoped("PRINCIPAL"), false);
    assert.equal(requiresDepartment("PRINCIPAL"), false);
    assert.equal(canViewSyncLogs("PRINCIPAL"), true);

    assert.equal(canWriteData("PRINCIPAL"), false);
    assert.equal(canManageAdmins("PRINCIPAL"), false);
    assert.equal(canManageSettings("PRINCIPAL"), false);
    assert.equal(canViewSettings("PRINCIPAL"), false);
    assert.equal(canAccessImport("PRINCIPAL"), false);
    assert.equal(canExportBackup("PRINCIPAL"), false);
    assert.equal(canRestoreBackup("PRINCIPAL"), false);
    assert.equal(canViewAuditLogs("PRINCIPAL"), false);
    assert.equal(canArchiveAndClearAudit("PRINCIPAL"), false);
    assert.equal(canRunDepartmentCorrection("PRINCIPAL"), false);
    assert.equal(canAssignRole("PRINCIPAL", "ADMIN"), false);
  });

  it("enforces department-scoped read-only restrictions on HOD and STAFF", () => {
    for (const role of ["HOD", "STAFF"] as const) {
      assert.equal(isDepartmentScoped(role), true);
      assert.equal(requiresDepartment(role), true);
      assert.equal(isInstitutionWide(role), false);
      assert.equal(canWriteData(role), false);
      assert.equal(canManageAdmins(role), false);
      assert.equal(canManageSettings(role), false);
      assert.equal(canViewSettings(role), false);
      assert.equal(canAccessImport(role), false);
      assert.equal(canViewAuditLogs(role), false);
      assert.equal(canArchiveAndClearAudit(role), false);
      assert.equal(canRunDepartmentCorrection(role), false);
      assert.equal(canViewSyncLogs(role), false);
      assert.equal(canAssignRole(role, "SUPER_ADMIN"), false);
    }
    assert.equal(hasRole(null, ADMIN_ROLES), false);
  });
});

describe("Department isolation (HOD, STAFF, PRINCIPAL, ADMIN, SUPER_ADMIN)", () => {
  it("isolates HOD strictly to their assigned department", () => {
    const hod = { role: "HOD" as const, department: "CSE" };

    // No department param -> locked to CSE
    assert.deepEqual(checkDepartmentAccess(hod, undefined), {
      allowed: true,
      effectiveDepartment: "CSE",
      isScoped: true,
    });

    // Own department (case-insensitive) -> allowed
    assert.deepEqual(checkDepartmentAccess(hod, "cse"), {
      allowed: true,
      effectiveDepartment: "CSE",
      isScoped: true,
    });

    // Other department -> denied
    assert.deepEqual(checkDepartmentAccess(hod, "IT"), {
      allowed: false,
      reason: "cross_department",
    });
  });

  it("isolates STAFF strictly to their assigned department and fails closed when unassigned", () => {
    const staff = { role: "STAFF" as const, department: "IT" };
    assert.deepEqual(checkDepartmentAccess(staff, "all"), {
      allowed: true,
      effectiveDepartment: "IT",
      isScoped: true,
    });
    assert.deepEqual(checkDepartmentAccess(staff, "CSE"), {
      allowed: false,
      reason: "cross_department",
    });

    // Unassigned HOD or STAFF -> fails closed
    assert.deepEqual(checkDepartmentAccess({ role: "HOD", department: null }), {
      allowed: false,
      reason: "missing_assignment",
    });
    assert.deepEqual(checkDepartmentAccess({ role: "STAFF", department: "" }), {
      allowed: false,
      reason: "missing_assignment",
    });
  });

  it("allows institution-wide access for PRINCIPAL, ADMIN, and SUPER_ADMIN", () => {
    for (const role of ["SUPER_ADMIN", "ADMIN", "PRINCIPAL"] as const) {
      assert.deepEqual(checkDepartmentAccess({ role, department: null }), {
        allowed: true,
        effectiveDepartment: undefined,
        isScoped: false,
      });
      assert.deepEqual(checkDepartmentAccess({ role, department: null }, "it"), {
        allowed: true,
        effectiveDepartment: "IT",
        isScoped: false,
      });
    }
  });
});

describe("Audit archive CSV export safety", () => {
  it("neutralizes spreadsheet formula injection in CSV exports", () => {
    assert.equal(safeCsvCell("=cmd|' /C calc'!A0"), "'=cmd|' /C calc'!A0");
    assert.equal(safeCsvCell("+1+1"), "'+1+1");
    assert.equal(safeCsvCell("-2+3"), "'-2+3");
    assert.equal(safeCsvCell("@SUM(A1)"), "'@SUM(A1)");
    assert.equal(safeCsvCell("normal,value"), '"normal,value"');
    const csv = buildSafeCsv(["Actor", "Note"], [["a@b.com", "=HYPERLINK(\"x\")"]]);
    assert.equal(csv, 'Actor,Note\na@b.com,"\'=HYPERLINK(""x"")"');
  });
});

describe("Register-number parsing & verified department correction engine", () => {
  it("exposes ONLY verified branch code mappings (104=CSE, 106=ECE, 205=IT)", () => {
    assert.deepEqual(
      { ...VERIFIED_BRANCH_CODES },
      { "104": "CSE", "106": "ECE", "205": "IT" },
    );
    assert.equal(mapBranchCodeToDepartment("104"), "CSE");
    assert.equal(mapBranchCodeToDepartment("106"), "ECE");
    assert.equal(mapBranchCodeToDepartment("205"), "IT");
    assert.equal(mapBranchCodeToDepartment("105"), null);
    assert.equal(mapBranchCodeToDepartment("243"), null);
    assert.equal(mapBranchCodeToDepartment("234"), null);
  });

  it("parses example register number 723725205040 accurately", () => {
    const parsed = parseRegisterNumber("723725205040");
    assert.equal(parsed.valid, true);
    if (parsed.valid) {
      assert.equal(parsed.collegeCode, "7237");
      assert.equal(parsed.batchYear, "25");
      assert.equal(parsed.branchCode, "205");
      assert.equal(parsed.studentNumber, "040");
      assert.equal(mapBranchCodeToDepartment(parsed.branchCode), "IT");
    }
  });

  it("flags malformed register numbers and unexpected college codes", () => {
    const shortReg = parseRegisterNumber("1234");
    assert.equal(shortReg.valid, false);
    if (!shortReg.valid) assert.equal(shortReg.reason, "invalid_format");

    const alphaReg = parseRegisterNumber("7237252050AB");
    assert.equal(alphaReg.valid, false);
    if (!alphaReg.valid) assert.equal(alphaReg.reason, "invalid_format");

    const wrongCollege = parseRegisterNumber("732725205040");
    assert.equal(wrongCollege.valid, false);
    if (!wrongCollege.valid) {
      assert.equal(wrongCollege.reason, "unexpected_college_code");
    }
  });

  it("builds preview plan without touching unknown codes or malformed rows", () => {
    const plan = buildDepartmentCorrectionPlan([
      {
        id: "u1",
        registerNo: "723725205040",
        name: "Student IT",
        department: "B.TECH IT",
        role: "STUDENT",
      },
      {
        id: "u2",
        registerNo: "723725104001",
        name: "Student CSE Wrong",
        department: "III",
        role: "STUDENT",
      },
      {
        id: "u3",
        registerNo: "723725104002",
        name: "Student CSE Correct",
        department: "CSE",
        role: "STUDENT",
      },
      {
        id: "u4",
        registerNo: "723725243010",
        name: "Unknown Branch 243",
        department: "AI&DS",
        role: "STUDENT",
      },
      {
        id: "u5",
        registerNo: "STAFF01",
        name: "Malformed Staff",
        department: "CSE",
        role: "STAFF",
      },
      {
        id: "u6",
        registerNo: "732725205001",
        name: "Wrong College Prefix",
        department: "IT",
        role: "STUDENT",
      },
    ]);

    assert.deepEqual(plan.summary, {
      totalUsers: 6,
      toUpdate: 2,
      alreadyCorrect: 1,
      unknownBranchCount: 1,
      malformedCount: 2,
    });

    assert.deepEqual(
      plan.changes.map((c) => [c.id, c.oldDepartment, c.newDepartment]),
      [
        ["u1", "B.TECH IT", "IT"],
        ["u2", "III", "CSE"],
      ],
    );

    assert.deepEqual(plan.unknownBranchSummary, [{ branchCode: "243", count: 1 }]);
    assert.deepEqual(
      plan.malformed.map((m) => [m.id, m.reason]),
      [
        ["u5", "invalid_format"],
        ["u6", "unexpected_college_code"],
      ],
    );
  });
});

describe("Session token hashing, account keys & open redirect guards", () => {
  it("hashes opaque tokens with SHA-256 and round-trips composite keys", () => {
    const h1 = hashSessionToken("tok-1");
    assert.equal(h1, hashSessionToken("tok-1"));
    assert.notEqual(h1, hashSessionToken("tok-2"));
    assert.equal(h1.length, 64);

    const key = formatEntraAccountKey(TENANT_A.toUpperCase(), OID_1.toUpperCase());
    assert.deepEqual(parseEntraAccountKey(key), { tid: TENANT_A, oid: OID_1 });
    assert.equal(parseEntraAccountKey("bad:key"), null);
  });

  it("blocks open redirects and auth loops", () => {
    assert.equal(sanitizeCallbackUrl("https://evil.com"), "/dashboard");
    assert.equal(sanitizeCallbackUrl("//evil.com"), "/dashboard");
    assert.equal(sanitizeCallbackUrl("/login"), "/dashboard");
    assert.equal(sanitizeCallbackUrl("/settings/administrators"), "/settings/administrators");
  });
});
