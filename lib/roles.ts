/**
 * Shared 6-role RBAC definitions and pure permission helpers.
 * Safe to import from both Server Components / API routes and Client Components.
 */
export type AdminRole =
  | "SUPER_ADMIN"
  | "ADMIN"
  | "PRINCIPAL"
  | "HOD"
  | "AHOD"
  | "STAFF";

export const ADMIN_ROLES: readonly AdminRole[] = [
  "SUPER_ADMIN",
  "ADMIN",
  "PRINCIPAL",
  "HOD",
  "AHOD",
  "STAFF",
] as const;

/**
 * Who sees the planned Campus Services modules (library, hostel, transport,
 * fees). They disclose no data — the pages only say the module is not built —
 * but the nav and the server guard read this same list so they cannot drift.
 */
export const PLANNED_MODULE_ROLES: readonly AdminRole[] = [
  "SUPER_ADMIN",
  "ADMIN",
  "PRINCIPAL",
];

export const DEPARTMENT_SCOPED_ROLES: readonly AdminRole[] = [
  "HOD",
  "AHOD",
  "STAFF",
] as const;

/**
 * True for the roles that run a department: the Head and their Assistant.
 *
 * They are deliberately interchangeable at every department boundary, so this
 * is one named check rather than `role === "HOD" || role === "AHOD"` repeated
 * across the codebase — the shape that let AHOD be forgotten somewhere.
 */
export function isDepartmentHead(role: AdminRole | string): boolean {
  return role === "HOD" || role === "AHOD";
}

export const INSTITUTION_WIDE_ROLES: readonly AdminRole[] = [
  "SUPER_ADMIN",
  "ADMIN",
  "PRINCIPAL",
] as const;

export const ROLE_META: Record<
  AdminRole,
  {
    label: string;
    shortLabel: string;
    description: string;
    scopeLabel: string;
    badgeVariant: "gold" | "navy" | "success" | "warning" | "muted";
  }
> = {
  SUPER_ADMIN: {
    label: "Super Admin",
    shortLabel: "Super Admin",
    description:
      "Full system access: manage administrators & roles, system settings, audit archive/clear, imports, syncs, reports, and department data correction.",
    scopeLabel: "Institution-wide",
    badgeVariant: "gold",
  },
  ADMIN: {
    label: "Admin",
    shortLabel: "Admin",
    description:
      "Manage students and staff, bulk imports, LeetCode sync, notifications, and view all reports/analytics. Cannot manage SUPER_ADMIN accounts or clear audit history.",
    scopeLabel: "Institution-wide",
    badgeVariant: "navy",
  },
  PRINCIPAL: {
    label: "Principal",
    shortLabel: "Principal",
    description:
      "Institution-wide read-only visibility across all dashboards, department analytics, student/staff performance, reports, and leaderboards.",
    scopeLabel: "Institution-wide (Read-only)",
    badgeVariant: "success",
  },
  HOD: {
    label: "HOD",
    shortLabel: "HOD",
    description:
      "Read-only access restricted strictly to the assigned department: students, staff, reports, analytics, and leaderboards.",
    scopeLabel: "Assigned department",
    badgeVariant: "warning",
  },
  AHOD: {
    label: "Assistant HOD",
    shortLabel: "AHOD",
    description:
      "Deputy to the Head of Department. Same department-scoped view as the HOD, and authorised to decide at the HOD stage of OD approval — every decision records who actually made it.",
    scopeLabel: "Assigned department",
    badgeVariant: "warning",
  },
  STAFF: {
    label: "Staff",
    shortLabel: "Staff",
    description:
      "Limited department-scoped read-only access to permitted student information and department reports.",
    scopeLabel: "Assigned department (Limited)",
    badgeVariant: "muted",
  },
};

export function hasRole(
  userRole: AdminRole | undefined | null,
  allowedRoles: readonly AdminRole[],
): boolean {
  if (!userRole) return false;
  return allowedRoles.includes(userRole);
}

export function isSuperAdmin(role: AdminRole | undefined | null): boolean {
  return role === "SUPER_ADMIN";
}

/**
 * Both of these read from DEPARTMENT_SCOPED_ROLES rather than repeating the
 * list. Hardcoding it is how a newly added role silently becomes
 * institution-wide: resolveDepartmentScope asks isDepartmentScoped whether to
 * pin someone to their department, and a `false` here means every department.
 * Adding a role to the list above is now enough.
 */
export function isDepartmentScoped(role: AdminRole | undefined | null): boolean {
  return role != null && DEPARTMENT_SCOPED_ROLES.includes(role);
}

export function requiresDepartment(role: AdminRole | undefined | null): boolean {
  return role != null && DEPARTMENT_SCOPED_ROLES.includes(role);
}

export function isInstitutionWide(role: AdminRole | undefined | null): boolean {
  return (
    role === "SUPER_ADMIN" || role === "ADMIN" || role === "PRINCIPAL"
  );
}

/** Can create/edit/delete tracked users, run bulk imports, trigger syncs, manage notifications. */
export function canWriteData(role: AdminRole | undefined | null): boolean {
  return role === "SUPER_ADMIN" || role === "ADMIN";
}

/** Full administrator lifecycle management (create, edit, deactivate, delete, assign all roles). */
export function canManageAdmins(role: AdminRole | undefined | null): boolean {
  return role === "SUPER_ADMIN";
}

/** Only SUPER_ADMIN may assign or promote any role, including SUPER_ADMIN. */
export function canAssignRole(
  actorRole: AdminRole | undefined | null,
  targetRole: AdminRole,
): boolean {
  if (actorRole === "SUPER_ADMIN") return true;
  // Explicitly block ADMIN, PRINCIPAL, HOD, and STAFF from creating/promoting anyone
  // (especially SUPER_ADMIN).
  void targetRole;
  return false;
}

export function canManageSettings(role: AdminRole | undefined | null): boolean {
  return role === "SUPER_ADMIN";
}

export function canViewSettings(role: AdminRole | undefined | null): boolean {
  return role === "SUPER_ADMIN" || role === "ADMIN";
}

export function canAccessImport(role: AdminRole | undefined | null): boolean {
  return role === "SUPER_ADMIN" || role === "ADMIN";
}

export function canRestoreBackup(role: AdminRole | undefined | null): boolean {
  return role === "SUPER_ADMIN";
}

export function canExportBackup(role: AdminRole | undefined | null): boolean {
  return role === "SUPER_ADMIN" || role === "ADMIN";
}

export function canViewAuditLogs(role: AdminRole | undefined | null): boolean {
  return role === "SUPER_ADMIN" || role === "ADMIN";
}

export function canArchiveAndClearAudit(role: AdminRole | undefined | null): boolean {
  return role === "SUPER_ADMIN";
}

export function canRunDepartmentCorrection(
  role: AdminRole | undefined | null,
): boolean {
  return role === "SUPER_ADMIN";
}

export function canViewSyncLogs(role: AdminRole | undefined | null): boolean {
  return role === "SUPER_ADMIN" || role === "ADMIN" || role === "PRINCIPAL";
}

/** Strict relative-path validator to prevent open redirects after sign-in. */
export function sanitizeCallbackUrl(raw: string | null | undefined): string {
  if (!raw) return "/dashboard";
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\")
  ) {
    return "/dashboard";
  }
  if (
    trimmed.startsWith("/login") ||
    trimmed.startsWith("/unauthorized") ||
    trimmed.startsWith("/access-denied") ||
    trimmed.startsWith("/api/")
  ) {
    return "/dashboard";
  }
  return trimmed;
}
