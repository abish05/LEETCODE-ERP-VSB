import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";

import { recordAuditLog } from "@/lib/audit";
import { isDepartmentScoped, type AdminRole } from "@/lib/roles";
import { normalizeDepartment } from "@/lib/utils";

export interface DepartmentScopedPrincipal {
  id: string;
  email: string;
  role: AdminRole;
  department: string | null;
}

export type DepartmentScopeResolution =
  | { ok: true; department: string | undefined; isScoped: boolean }
  | { ok: false; response: NextResponse };

/**
 * Pure department-scope check (testable without Next/Prisma).
 *
 * - HOD & STAFF MUST have an assigned department; missing department fails closed.
 * - HOD & STAFF requesting a different department are explicitly denied (never
 *   silently swapped or widened).
 * - Institution-wide roles (SUPER_ADMIN, ADMIN, PRINCIPAL) may request any
 *   department or omit it for college-wide visibility.
 */
export function checkDepartmentAccess(
  principal: Pick<DepartmentScopedPrincipal, "role" | "department">,
  requestedDepartment?: string | null,
):
  | { allowed: true; effectiveDepartment: string | undefined; isScoped: boolean }
  | { allowed: false; reason: "missing_assignment" | "cross_department" } {
  const normalizedRequested =
    requestedDepartment && requestedDepartment.trim() !== "" && requestedDepartment !== "all"
      ? normalizeDepartment(requestedDepartment)
      : undefined;

  if (isDepartmentScoped(principal.role)) {
    const assigned = principal.department
      ? normalizeDepartment(principal.department)
      : null;

    if (!assigned) {
      return { allowed: false, reason: "missing_assignment" };
    }

    if (normalizedRequested && normalizedRequested !== assigned) {
      return { allowed: false, reason: "cross_department" };
    }

    return {
      allowed: true,
      effectiveDepartment: assigned,
      isScoped: true,
    };
  }

  return {
    allowed: true,
    effectiveDepartment: normalizedRequested,
    isScoped: false,
  };
}

/**
 * Server-side helper for API routes: enforces department isolation and records
 * an `ACCESS_DENIED_RBAC` audit log on any cross-department access attempt.
 */
export async function resolveDepartmentScope(
  principal: DepartmentScopedPrincipal,
  requestedDepartment: string | null | undefined,
  resource: string,
): Promise<DepartmentScopeResolution> {
  const check = checkDepartmentAccess(principal, requestedDepartment);

  if (!check.allowed) {
    await recordAuditLog({
      action: "ACCESS_DENIED_RBAC",
      actorId: principal.id,
      actorEmail: principal.email,
      actorRole: principal.role,
      metadata: {
        resource,
        reason: check.reason,
        assignedDepartment: principal.department,
        requestedDepartment: requestedDepartment ?? null,
      },
    });

    const message =
      check.reason === "missing_assignment"
        ? "Forbidden: your account has no assigned department. Contact a Super Administrator."
        : "Forbidden: you do not have permission to access another department's data.";

    return {
      ok: false,
      response: NextResponse.json({ error: message }, { status: 403 }),
    };
  }

  return {
    ok: true,
    department: check.effectiveDepartment,
    isScoped: check.isScoped,
  };
}

/**
 * Checks whether a principal can view a specific tracked user record belonging
 * to `recordDepartment`.
 */
export async function ensureCanAccessRecordDepartment(
  principal: DepartmentScopedPrincipal,
  recordDepartment: string,
  resource: string,
): Promise<NextResponse | null> {
  const resolved = await resolveDepartmentScope(
    principal,
    recordDepartment,
    resource,
  );
  return resolved.ok ? null : resolved.response;
}

/** Applies a resolved department scope cleanly to a Prisma `UserWhereInput`. */
export function applyDepartmentWhere(
  where: Prisma.UserWhereInput,
  department: string | undefined,
): Prisma.UserWhereInput {
  if (!department) return where;
  return { ...where, department };
}
