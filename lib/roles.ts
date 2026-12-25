/**
 * Shared role definitions and pure permission helpers.
 * Safe to import from both Server Components / API routes and Client Components.
 */
export type AdminRole = "SUPER_ADMIN" | "ADMIN" | "VIEWER_ADMIN";

export const ADMIN_ROLES: readonly AdminRole[] = [
  "SUPER_ADMIN",
  "ADMIN",
  "VIEWER_ADMIN",
] as const;

export const ROLE_META: Record<
  AdminRole,
  {
    label: string;
    shortLabel: string;
    description: string;
    badgeVariant: "gold" | "navy" | "muted";
  }
> = {
  SUPER_ADMIN: {
    label: "Super Admin",
    shortLabel: "Super Admin",
    description:
      "Full platform access, administrator management, role assignment, account status, and application settings.",
    badgeVariant: "gold",
  },
  ADMIN: {
    label: "Admin",
    shortLabel: "Admin",
    description:
      "Manage tracked users, bulk imports, syncs, and notifications. Cannot manage administrators or change roles.",
    badgeVariant: "navy",
  },
  VIEWER_ADMIN: {
    label: "Viewer Admin",
    shortLabel: "Viewer",
    description:
      "Read-only access to dashboard, LeetCode statistics, analytics, and reports. Cannot modify any data.",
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

export function canWriteData(role: AdminRole | undefined | null): boolean {
  return role === "SUPER_ADMIN" || role === "ADMIN";
}

export function canManageAdmins(role: AdminRole | undefined | null): boolean {
  return role === "SUPER_ADMIN";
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

/** Strict relative-path validator to prevent open redirects after sign-in. */
export function sanitizeCallbackUrl(raw: string | null | undefined): string {
  if (!raw) return "/dashboard";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return "/dashboard";
  }
  // Avoid redirecting back to auth/error screens.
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
