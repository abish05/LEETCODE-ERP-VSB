import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { hasRole, isDepartmentScoped, type AdminRole } from "@/lib/roles";

export interface AuthenticatedAdmin {
  id: string;
  email: string;
  name: string;
  role: AdminRole;
  department: string | null;
  isActive: boolean;
  entraOid: string | null;
  entraTenantId: string | null;
}

export type AuthResult =
  | { admin: AuthenticatedAdmin; session: { user: AuthenticatedAdmin }; response: null }
  | { admin: null; session: null; response: NextResponse };

const ADMIN_SESSION_SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
  department: true,
  isActive: true,
  entraOid: true,
  entraTenantId: true,
} as const;

/**
 * Authoritative server-side session & active-account check for API routes and
 * server actions. Always reads the live `role`, `department`, and `isActive`
 * flags from PostgreSQL so changes take effect immediately.
 */
export async function requireAuth(): Promise<AuthResult> {
  const session = await auth();
  const userId = session?.user?.id;

  if (!userId) {
    return {
      admin: null,
      session: null,
      response: NextResponse.json(
        { error: "Authentication required. Please sign in again." },
        { status: 401 },
      ),
    };
  }

  const admin = await prisma.admin.findUnique({
    where: { id: userId },
    select: ADMIN_SESSION_SELECT,
  });

  if (!admin || !admin.isActive) {
    return {
      admin: null,
      session: null,
      response: NextResponse.json(
        { error: "Account is inactive or no longer authorized." },
        { status: 401 },
      ),
    };
  }

  // Fail closed for department-scoped roles missing a department assignment.
  if (isDepartmentScoped(admin.role) && !admin.department?.trim()) {
    await recordAuditLog({
      action: "ACCESS_DENIED_RBAC",
      actorId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      metadata: { reason: "missing_department_assignment" },
    });
    return {
      admin: null,
      session: null,
      response: NextResponse.json(
        {
          error:
            "Forbidden: your account has no assigned department. Contact a Super Administrator.",
        },
        { status: 403 },
      ),
    };
  }

  return {
    admin,
    session: { user: admin },
    response: null,
  };
}

/**
 * Enforces authentication AND exact role membership against the live DB role.
 * Never trusts role or department values supplied by client requests or headers.
 */
export async function requireRole(
  allowedRoles: readonly AdminRole[],
  options?: { resource?: string },
): Promise<AuthResult> {
  const authResult = await requireAuth();
  if (authResult.response) return authResult;

  const { admin } = authResult;
  if (!hasRole(admin.role, allowedRoles)) {
    await recordAuditLog({
      action: "ACCESS_DENIED_RBAC",
      actorId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      metadata: {
        requiredRoles: allowedRoles,
        actualRole: admin.role,
        resource: options?.resource ?? null,
      },
    });

    return {
      admin: null,
      session: null,
      response: NextResponse.json(
        { error: "Forbidden: insufficient permissions for this action." },
        { status: 403 },
      ),
    };
  }

  return authResult;
}

/** Helper for Server Components / layouts (returns null instead of NextResponse). */
export async function getCurrentAdmin(): Promise<AuthenticatedAdmin | null> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return null;

  const admin = await prisma.admin.findUnique({
    where: { id: userId },
    select: ADMIN_SESSION_SELECT,
  });

  if (!admin || !admin.isActive) return null;
  return admin;
}
