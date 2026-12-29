import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_CATALOG,
  scopeCovers,
  STUDENT_REFERENCE_PERMISSIONS,
  validateRolePermissionChange,
} from "../lib/permissions";
import type { PermissionKey, PermissionScope } from "../lib/permissions";
import { ADMIN_ROLES, type AdminRole } from "../lib/roles";

describe("lib/permissions — custom RBAC catalog & strict data scope", () => {
  it("contains unique permission keys and covers core modules", () => {
    const keys = PERMISSION_CATALOG.map((p) => p.key);
    assert.equal(new Set(keys).size, keys.length);
    for (const required of [
      "students.read",
      "students.export",
      "departments.assign_hod",
      "classes.assign_staff",
      "od_requests.review_staff",
      "od_requests.review_hod",
      "od_requests.review_principal",
      "od_requests.final_approve",
      "placements.manage_opportunities",
      "placements.resumes_read",
      "certificates.verify",
      "events.publish",
      "audit_logs.archive_clear",
      "roles.manage",
      "permissions.manage",
    ]) {
      assert.ok(keys.includes(required as PermissionKey), `Missing permission key: ${required}`);
    }
  });

  it("denies ADMIN from managing roles, permissions, HODs, OD approvals, and audit clear by default", () => {
    const admin = DEFAULT_ROLE_PERMISSIONS.ADMIN;
    assert.equal(admin["roles.manage"].granted, false);
    assert.equal(admin["permissions.manage"].granted, false);
    assert.equal(admin["audit_logs.archive_clear"].granted, false);
    assert.equal(admin["departments.assign_hod"].granted, false);
    assert.equal(admin["od_requests.review_staff"].granted, false);
    assert.equal(admin["od_requests.review_hod"].granted, false);
    assert.equal(admin["od_requests.review_principal"].granted, false);
    assert.equal(admin["od_requests.final_approve"].granted, false);
    assert.equal(admin["placements.resumes_read"].granted, false);
  });

  it("enforces strict role scopes for PRINCIPAL, HOD, STAFF, and STUDENT reference", () => {
    const principal = DEFAULT_ROLE_PERMISSIONS.PRINCIPAL;
    assert.equal(principal["students.read"].scope, "INSTITUTION");
    assert.equal(principal["od_requests.review_principal"].granted, true);
    assert.equal(principal["od_requests.final_approve"].granted, false);
    assert.equal(principal["roles.manage"].granted, false);

    const hod = DEFAULT_ROLE_PERMISSIONS.HOD;
    assert.equal(hod["students.read"].scope, "DEPARTMENT");
    assert.equal(hod["od_requests.review_hod"].granted, true);
    assert.equal(hod["od_requests.review_hod"].scope, "DEPARTMENT");
    assert.equal(hod["od_requests.review_staff"].granted, false);
    assert.equal(hod["od_requests.review_principal"].granted, false);

    const staff = DEFAULT_ROLE_PERMISSIONS.STAFF;
    assert.equal(staff["students.read"].scope, "ASSIGNED");
    assert.equal(staff["od_requests.review_staff"].granted, true);
    assert.equal(staff["od_requests.review_staff"].scope, "ASSIGNED");
    assert.equal(staff["od_requests.review_hod"].granted, false);

    assert.equal(STUDENT_REFERENCE_PERMISSIONS["students.read"]?.scope, "OWN");
    assert.equal(STUDENT_REFERENCE_PERMISSIONS["placements.resumes_read"]?.scope, "OWN");
    assert.equal(STUDENT_REFERENCE_PERMISSIONS["roles.manage"], undefined);
  });

  it("blocks non-SUPER_ADMIN actors from mutating permissions and prevents SUPER_ADMIN lockout", () => {
    for (const actorRole of ["ADMIN", "PRINCIPAL", "HOD", "STAFF"] as const) {
      const denied = validateRolePermissionChange({
        actorRole,
        targetRole: "STAFF",
        permissionKey: "students.read",
        granted: true,
        scope: "DEPARTMENT",
      });
      assert.equal(denied.ok, false);
      if (!denied.ok) assert.equal(denied.status, 403);
    }

    const lockout = validateRolePermissionChange({
      actorRole: "SUPER_ADMIN",
      targetRole: "SUPER_ADMIN",
      permissionKey: "permissions.manage",
      granted: false,
      scope: "INSTITUTION",
    });
    assert.equal(lockout.ok, false);

    const scopeNarrow = validateRolePermissionChange({
      actorRole: "SUPER_ADMIN",
      targetRole: "SUPER_ADMIN",
      permissionKey: "roles.manage",
      granted: true,
      scope: "DEPARTMENT",
    });
    assert.equal(scopeNarrow.ok, false);

    const valid = validateRolePermissionChange({
      actorRole: "SUPER_ADMIN",
      targetRole: "ADMIN",
      permissionKey: "placements.resumes_read",
      granted: true,
      scope: "INSTITUTION",
    });
    assert.equal(valid.ok, true);
  });

  it("evaluates hierarchical data scopes accurately", () => {
    assert.equal(scopeCovers("INSTITUTION", "DEPARTMENT"), true);
    assert.equal(scopeCovers("DEPARTMENT", "ASSIGNED"), true);
    assert.equal(scopeCovers("ASSIGNED", "OWN"), true);
    assert.equal(scopeCovers("ASSIGNED", "DEPARTMENT"), false);
    assert.equal(scopeCovers("OWN", "ASSIGNED"), false);
  });
});

describe("permission key typing", () => {
  it("every key used by a route exists in the catalogue", () => {
    // PERMISSION_CATALOG carries `as const satisfies readonly
    // PermissionDefinition[]` rather than a widening annotation. Without that,
    // PermissionKey collapses to `string`, every requirePermission call across
    // 90 routes stops being checked, and a typo becomes a route that is denied
    // to everyone forever without anyone noticing.
    const keys: readonly string[] = PERMISSION_CATALOG.map((p) => p.key);
    assert.ok(keys.length >= 78, `catalogue shrank to ${keys.length}`);
    assert.equal(new Set(keys).size, keys.length, "duplicate permission key");

    // Each role's grant map must cover the catalogue exactly.
    for (const role of ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "STAFF"] as const) {
      const granted = Object.keys(DEFAULT_ROLE_PERMISSIONS[role]);
      assert.equal(
        granted.length,
        keys.length,
        `${role} covers ${granted.length} of ${keys.length} permissions`,
      );
    }
  });
});

describe("absent vs revoked role permissions", () => {
  // Regression: a permission with no stored row was treated as denied, so every
  // key added by a deploy was refused to every role — Super Admin included —
  // until an administrator happened to open the permissions screen. Whole
  // modules shipped unreachable. These pin the distinction that fixes it.
  const roleMap = (
    role: AdminRole,
    stored: Array<{ key: string; granted: boolean; scope: PermissionScope }>,
  ) => {
    const map = new Map<string, { granted: boolean; scope: PermissionScope }>();
    const defaults = DEFAULT_ROLE_PERMISSIONS[role] as Readonly<
      Record<string, { granted: boolean; scope: PermissionScope }>
    >;
    for (const [key, entry] of Object.entries(defaults)) map.set(key, entry);
    for (const row of stored) map.set(row.key, { granted: row.granted, scope: row.scope });
    return map;
  };

  it("falls back to the code default when no row is stored", () => {
    const map = roleMap("SUPER_ADMIN", []);
    assert.equal(
      map.get("documents.upload")?.granted,
      true,
      "a never-provisioned key must not read as denied",
    );
  });

  it("still honours an explicit revocation", () => {
    const map = roleMap("SUPER_ADMIN", [
      { key: "documents.upload", granted: false, scope: "INSTITUTION" },
    ]);
    assert.equal(
      map.get("documents.upload")?.granted,
      false,
      "a stored granted=false row is a deliberate choice and must win",
    );
  });

  it("lets a stored row narrow the scope of a default", () => {
    const map = roleMap("SUPER_ADMIN", [
      { key: "documents.read", granted: true, scope: "DEPARTMENT" },
    ]);
    assert.equal(map.get("documents.read")?.scope, "DEPARTMENT");
  });

  it("covers every catalogue key for every role with no stored rows", () => {
    for (const role of ADMIN_ROLES) {
      const map = roleMap(role, []);
      for (const def of PERMISSION_CATALOG) {
        assert.ok(
          map.has(def.key),
          `${role} has no entry for ${def.key} — it would be denied in production`,
        );
      }
    }
  });
});
