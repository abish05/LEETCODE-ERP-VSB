import type { NextRequest } from "next/server";
import type { AuditAction, Prisma } from "@prisma/client";

import { handleError, ok, readPagination, requireRole } from "@/lib/api";
import { buildSafeCsv } from "@/lib/audit-utils";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export const ALLOWED_AUDIT_ACTIONS = new Set<string>([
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
  "AUDIT_ARCHIVED_AND_CLEARED",
  "DEPARTMENT_CORRECTION_EXECUTED",
]);

export function buildAuditWhere(searchParams: URLSearchParams): Prisma.AuditLogWhereInput {
  const actionParam = (searchParams.get("action") ?? "").trim();
  const q = (searchParams.get("q") ?? "").trim();
  const fromParam = (searchParams.get("from") ?? "").trim();
  const toParam = (searchParams.get("to") ?? "").trim();

  const createdAt: Prisma.DateTimeFilter = {};
  if (fromParam && /^\d{4}-\d{2}-\d{2}$/.test(fromParam)) {
    createdAt.gte = new Date(`${fromParam}T00:00:00.000Z`);
  }
  if (toParam && /^\d{4}-\d{2}-\d{2}$/.test(toParam)) {
    createdAt.lte = new Date(`${toParam}T23:59:59.999Z`);
  }

  return {
    ...(actionParam && ALLOWED_AUDIT_ACTIONS.has(actionParam)
      ? { action: actionParam as AuditAction }
      : {}),
    ...(Object.keys(createdAt).length > 0 ? { createdAt } : {}),
    ...(q
      ? {
          OR: [
            { actorEmail: { contains: q, mode: "insensitive" as const } },
            { targetEmail: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };
}

/**
 * GET /api/audit-logs — SUPER_ADMIN and ADMIN (read-only for ADMIN).
 * Supports filtering by administrator (`q`), `action`, date range (`from`/`to`),
 * pagination, and safe CSV export (`format=csv`).
 */
export async function GET(request: NextRequest) {
  const { response } = await requireRole(["SUPER_ADMIN", "ADMIN"], {
    resource: "GET /api/audit-logs",
  });
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const where = buildAuditWhere(searchParams);
    const wantsCsv = searchParams.get("format") === "csv";

    if (wantsCsv) {
      const rows = await prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 10_000,
        select: {
          id: true,
          createdAt: true,
          action: true,
          actorEmail: true,
          actorRole: true,
          targetEmail: true,
          ipAddress: true,
          userAgent: true,
          metadata: true,
        },
      });

      const csv = buildSafeCsv(
        [
          "ID",
          "Timestamp (UTC)",
          "Action",
          "Actor Email",
          "Actor Role",
          "Target Email",
          "IP Address",
          "User Agent",
          "Metadata",
        ],
        rows.map((r) => [
          r.id,
          r.createdAt.toISOString(),
          r.action,
          r.actorEmail ?? "",
          r.actorRole ?? "",
          r.targetEmail ?? "",
          r.ipAddress ?? "",
          r.userAgent ?? "",
          r.metadata ? JSON.stringify(r.metadata) : "",
        ]),
      );

      const dateStamp = new Date().toISOString().slice(0, 10);
      return new Response(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="control-unit-audit-logs-${dateStamp}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const { page, pageSize, skip, take } = readPagination(searchParams);

    const [rows, total, totalAll, archiveCount] = await Promise.all([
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
      prisma.auditLog.count(),
      prisma.auditArchive.count(),
    ]);

    return ok({
      rows: rows.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
      total,
      totalAll,
      archiveCount,
      page,
      pageSize,
      pageCount: Math.max(1, Math.ceil(total / pageSize)),
    });
  } catch (error) {
    return handleError(error);
  }
}
