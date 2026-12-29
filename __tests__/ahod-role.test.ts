import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
  ADMIN_ROLES,
  DEPARTMENT_SCOPED_ROLES,
  INSTITUTION_WIDE_ROLES,
  ROLE_META,
  isDepartmentHead,
  isDepartmentScoped,
  isInstitutionWide,
  isSuperAdmin,
  requiresDepartment,
} from "../lib/roles";
import { DEFAULT_ROLE_PERMISSIONS, PERMISSION_CATALOG } from "../lib/permissions";
import { resolveODDecisionTransition } from "../lib/workflows";
import { checkDepartmentAccess } from "../lib/department-scope";

describe("AHOD — the role itself", () => {
  it("is a known role with display metadata", () => {
    assert.ok(ADMIN_ROLES.includes("AHOD"));
    assert.equal(ROLE_META.AHOD.shortLabel, "AHOD");
    assert.ok(ROLE_META.AHOD.label.length > 0);
  });

  it("is department-scoped, never institution-wide", () => {
    // The escalation this guards: a role missing from DEPARTMENT_SCOPED_ROLES
    // is treated as unscoped by resolveDepartmentScope — every department.
    assert.equal(isDepartmentScoped("AHOD"), true);
    assert.equal(requiresDepartment("AHOD"), true);
    assert.equal(isInstitutionWide("AHOD"), false);
    assert.equal(isSuperAdmin("AHOD"), false);
    assert.ok(DEPARTMENT_SCOPED_ROLES.includes("AHOD"));
    assert.ok(!INSTITUTION_WIDE_ROLES.includes("AHOD"));
  });

  it("counts as a department head, and STAFF does not", () => {
    assert.equal(isDepartmentHead("AHOD"), true);
    assert.equal(isDepartmentHead("HOD"), true);
    assert.equal(isDepartmentHead("STAFF"), false);
    assert.equal(isDepartmentHead("PRINCIPAL"), false);
  });

  it("every role is either department-scoped or institution-wide", () => {
    // Catches the next role added, not just this one.
    for (const role of ADMIN_ROLES) {
      assert.equal(
        isDepartmentScoped(role) !== isInstitutionWide(role),
        true,
        `${role} must be exactly one of department-scoped or institution-wide`,
      );
    }
  });
});

describe("AHOD — permissions", () => {
  it("holds exactly the HOD grants, key for key", () => {
    assert.deepEqual(DEFAULT_ROLE_PERMISSIONS.AHOD, DEFAULT_ROLE_PERMISSIONS.HOD);
  });

  it("resolves every permission in the catalogue", () => {
    for (const entry of PERMISSION_CATALOG) {
      assert.ok(
        DEFAULT_ROLE_PERMISSIONS.AHOD[entry.key],
        `AHOD has no entry for ${entry.key}`,
      );
    }
  });

  it("is not given super-admin authority by the back door", () => {
    const ahod = DEFAULT_ROLE_PERMISSIONS.AHOD as Record<string, { granted: boolean }>;
    for (const key of ["roles.manage", "permissions.manage", "system_settings.manage"]) {
      if (ahod[key]) assert.equal(ahod[key].granted, false, `${key} must stay denied`);
    }
  });
});

describe("AHOD — department boundary", () => {
  const ahod = { role: "AHOD" as const, department: "CSE" };

  it("sees its own department", () => {
    assert.equal(checkDepartmentAccess(ahod, "CSE").allowed, true);
    assert.equal(checkDepartmentAccess(ahod, "cse").allowed, true);
  });

  it("is refused another department", () => {
    assert.equal(checkDepartmentAccess(ahod, "ECE").allowed, false);
    assert.equal(checkDepartmentAccess(ahod, "IT").allowed, false);
  });

  it("is pinned to its own department when it asks for everything", () => {
    const r = checkDepartmentAccess(ahod, null);
    assert.equal(r.allowed, true);
    assert.equal(r.effectiveDepartment, "CSE");
    assert.equal(r.isScoped, true);
  });
});

describe("AHOD — OD approval at stage 3", () => {
  const base = {
    currentStatus: "PENDING_HOD" as const,
    decision: "APPROVED" as const,
    actorId: "admin_ahod",
    actorDepartment: "CSE",
    requestDepartment: "CSE",
    assignedStaffId: null,
  };

  it("may approve, as the deputy to the HOD", () => {
    const r = resolveODDecisionTransition({ ...base, actorRole: "AHOD" });
    assert.equal(r.ok, true);
    assert.equal(r.ok && r.stage, "HOD");
    assert.equal(r.ok && r.nextStatus, "PENDING_PRINCIPAL");
  });

  it("records the stage as HOD, so the four-stage chain is unchanged", () => {
    // The chain stays Student → Class Staff → HOD → Principal. Who may act in
    // stage three widened; the number of stages did not.
    const r = resolveODDecisionTransition({ ...base, actorRole: "AHOD" });
    assert.equal(r.ok && r.actingRole, "HOD");
    assert.equal(r.ok && r.isSuperAdminActing, false);
  });

  it("cannot approve for another department", () => {
    const r = resolveODDecisionTransition({
      ...base,
      actorRole: "AHOD",
      actorDepartment: "ECE",
    });
    assert.equal(r.ok, false);
    assert.equal(r.ok === false && r.status, 403);
  });

  it("cannot jump into the Principal stage", () => {
    const r = resolveODDecisionTransition({
      ...base,
      currentStatus: "PENDING_PRINCIPAL",
      actorRole: "AHOD",
    });
    assert.equal(r.ok, false);
    assert.equal(r.ok === false && r.status, 403);
  });

  it("cannot act in the class-staff stage", () => {
    const r = resolveODDecisionTransition({
      ...base,
      currentStatus: "PENDING_STAFF",
      actorRole: "AHOD",
    });
    assert.equal(r.ok, false);
  });

  it("may act on a request routed to its own department's HOD", () => {
    // The HOD post is held by the HOD alone, so every request in the
    // department carries that HOD's id. Without this, the Assistant's stage-3
    // authority would be authority on paper only.
    const r = resolveODDecisionTransition({
      ...base,
      actorRole: "AHOD",
      actorId: "admin_ahod",
      assignedHodId: "admin_hod",
    });
    assert.equal(r.ok, true);
    assert.equal(r.ok && r.stage, "HOD");
  });

  it("still cannot reach a request from another department", () => {
    // Being an Assistant is not a way around the department boundary.
    const r = resolveODDecisionTransition({
      ...base,
      actorRole: "AHOD",
      actorDepartment: "ECE",
      assignedHodId: "admin_hod",
    });
    assert.equal(r.ok, false);
    assert.equal(r.ok === false && r.status, 403);
  });

  it("a HOD who is not the assigned approver is still refused", () => {
    // The relaxation is for the Assistant only; it must not widen to every HOD.
    const r = resolveODDecisionTransition({
      ...base,
      actorRole: "HOD",
      actorId: "admin_other_hod",
      assignedHodId: "admin_hod",
    });
    assert.equal(r.ok, false);
    assert.equal(r.ok === false && r.status, 403);
  });

  it("STAFF still cannot approve at stage 3", () => {
    const r = resolveODDecisionTransition({ ...base, actorRole: "STAFF" });
    assert.equal(r.ok, false);
    assert.equal(r.ok === false && r.status, 403);
  });
});

describe("the department HOD post", () => {
  it("can be held by a HOD only — AHOD is a deputy, not the head", () => {
    const src = readFileSync(
      join(process.cwd(), "app/api/management/departments/hods/route.ts"),
      "utf8",
    );
    // The candidate list and the assignment guard must stay HOD-only. The
    // route's read access may include AHOD — viewing who holds the post is not
    // holding it — and writing is Super Admin only regardless.
    assert.match(src, /where:\s*\{\s*role:\s*"HOD",\s*isActive:\s*true\s*\}/);
    assert.match(src, /if\s*\(target\.role\s*!==\s*"HOD"\)/);
    assert.ok(
      !/role:\s*\{\s*in:\s*\[[^\]]*AHOD/.test(src),
      "the candidate query must not widen to AHOD",
    );
    assert.match(src, /requireSuperAdmin\(/, "assigning the post stays Super Admin only");
  });
});
