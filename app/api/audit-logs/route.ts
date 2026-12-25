import type { NextRequest } from "next/server";
import type { AuditAction } from "@prisma/client";

import { handleError, ok, readPagination, requireSuperAdmin } from "@/lib/api";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const ALLOWED_ACTIONS = new Set<string>([
  "LOGIN_SUCCESS",
  "LOGIN_DENIED_UNKNOWN",
  "LOGIN_DENIED_INACTIVE",
  "LOGIN_DENIED_WRONG_TENANT",
  "LOGIN_DENIED_INVALID_CLAIMS",
  "LOGOUT",
  "IDENTITY_BOUND",
  "ADMIN_CREATED",
  "ADMIN_UPDATED",
  "ADMIN_ROLE_CHANGED",
  "ADMIN_ACTIVATED",
  "ADMIN_DEACTIVATED",
  "ADMIN_DELETED",
  "ACCESS_DENIED_RBAC",
  "SETTINGS_UPDATED",
]);

/** GET /api/audit-logs — SUPER_ADMIN only. Paginated security & RBAC audit log. */
export async function GET(request: NextRequest) {
  const { response } = await requireSuperAdmin("GET /api/audit-logs");
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const { page, pageSize, skip, take } = readPagination(searchParams);
    const actionParam = (searchParams.get("action") ?? "").trim();
    const q = (searchParams.get("q") ?? "").trim();

    const where = {
      ...(actionParam && ALLOWED_ACTIONS.has(actionParam)
        ? { action: actionParam as AuditAction }
        : {}),
      ...(q
        ? {
            OR: [
              { actorEmail: { contains: q, mode: "insensitive" as const } },
              { targetEmail: { contains: q, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take,
        select: {
          id: true,
          action: true,
          actorEmail: true,
          actorRole: true,
          targetEmail: true,
          metadata: true,
          ipAddress: true,
          userAgent: true,
          createdAt: true,
        },
      }),
      prisma.auditLog.count({ where }),
    ]);

    return ok({
      rows: rows.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
      total,
      page,
      pageSize,
      pageCount: Math.max(1, Math.ceil(total / pageSize)),
    });
  } catch (error) {
    return handleError(error);
  }
}
