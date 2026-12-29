import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";

import { badRequest, handleError, ok, requireRole } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { resolveDepartmentScope } from "@/lib/department-scope";
import {
  buildOdExportCsv,
  buildOdExportExcel,
  buildOdExportFilename,
  buildOdExportMeta,
  buildOdExportPdf,
  istDateRangeToUtc,
  mapApprovedOdRows,
  OD_EXPORT_COLUMNS,
  OD_EXPORT_MAX_ROWS,
  parseOdExportFilters,
} from "@/lib/od-export";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * GET /api/reports/od
 * Authoritative Approved-Only OD Students Report & Export (JSON / XLSX / CSV / PDF).
 *
 * Security invariants:
 * - Strictly restricted to SUPER_ADMIN, ADMIN, PRINCIPAL, and department-scoped HOD.
 * - STAFF and STUDENT accounts are denied (403 / 401).
 * - HOD department scope is enforced server-side (cross-department requests return 403).
 * - Hard-locked to `status: "APPROVED"` (pending, rejected, withdrawn, draft excluded).
 * - Export downloads record an immutable audit event with zero student PII.
 */
export async function GET(request: NextRequest) {
  const { admin, response } = await requireRole(
    ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"],
    { resource: "GET /api/reports/od" },
  );
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const parsed = parseOdExportFilters(searchParams);
    if (!parsed.ok) {
      return badRequest(parsed.error);
    }
    const filters = parsed.filters;

    const scope = await resolveDepartmentScope(
      admin,
      filters.department,
      "GET /api/reports/od",
    );
    if (!scope.ok) return scope.response;

    const effectiveFilters = {
      ...filters,
      department: scope.department ?? null,
    };

    const { startUtc, endUtc } = istDateRangeToUtc(
      effectiveFilters.startDate,
      effectiveFilters.endDate,
    );

    const studentWhere: Prisma.UserWhereInput = {
      ...(effectiveFilters.year ? { year: effectiveFilters.year } : {}),
      ...(effectiveFilters.section
        ? { section: { equals: effectiveFilters.section, mode: "insensitive" } }
        : {}),
      ...(effectiveFilters.registerNo
        ? { registerNo: { contains: effectiveFilters.registerNo, mode: "insensitive" } }
        : {}),
      ...(effectiveFilters.studentName
        ? { name: { contains: effectiveFilters.studentName, mode: "insensitive" } }
        : {}),
    };

    const where: Prisma.ODRequestWhereInput = {
      // Authoritative APPROVED-only rule (never overridable by query parameters).
      status: "APPROVED",
      ...(effectiveFilters.department ? { department: effectiveFilters.department } : {}),
      // IST date-range overlap: includes single-day and multi-day approved ODs overlapping the window.
      ...(startUtc ? { endAt: { gte: startUtc } } : {}),
      ...(endUtc ? { startAt: { lte: endUtc } } : {}),
      ...(Object.keys(studentWhere).length > 0 ? { student: studentWhere } : {}),
    };

    const records = await prisma.oDRequest.findMany({
      where,
      orderBy: [{ startAt: "asc" }, { student: { registerNo: "asc" } }, { id: "asc" }],
      take: OD_EXPORT_MAX_ROWS + 1,
      select: {
        id: true,
        status: true,
        department: true,
        eventName: true,
        purpose: true,
        startAt: true,
        endAt: true,
        student: {
          select: {
            registerNo: true,
            name: true,
            department: true,
            year: true,
            section: true,
          },
        },
        approvals: {
          where: { decision: "APPROVED" },
          orderBy: { createdAt: "desc" },
          select: {
            stage: true,
            decision: true,
            actorEmail: true,
            actorRole: true,
            actorAdmin: { select: { name: true, email: true } },
            createdAt: true,
          },
        },
      },
    });

    if (records.length > OD_EXPORT_MAX_ROWS) {
      return badRequest(
        `Export exceeds the maximum limit of ${OD_EXPORT_MAX_ROWS} records. Please narrow your date range or department filters.`,
      );
    }

    const rows = mapApprovedOdRows(records);
    const meta = buildOdExportMeta(rows, effectiveFilters);

    if (effectiveFilters.format === "json") {
      return ok({
        columns: OD_EXPORT_COLUMNS,
        meta,
        scopedDepartment: scope.isScoped ? scope.department ?? null : null,
        rows,
      });
    }

    // Record immutable audit event for every exported file (no student PII logged).
    await recordAuditLog({
      action: "OD_DECISION_RECORDED",
      actorId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      metadata: {
        event: "OD_REPORT_EXPORTED",
        format: effectiveFilters.format,
        recordCount: rows.length,
        uniqueStudents: meta.uniqueStudents,
        filters: {
          startDate: effectiveFilters.startDate,
          endDate: effectiveFilters.endDate,
          department: effectiveFilters.department,
          year: effectiveFilters.year,
          section: effectiveFilters.section,
          hasRegisterNoFilter: Boolean(effectiveFilters.registerNo),
          hasStudentNameFilter: Boolean(effectiveFilters.studentName),
        },
      },
    });

    const filename = buildOdExportFilename(effectiveFilters.format, effectiveFilters);
    const commonHeaders = {
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    };

    if (effectiveFilters.format === "csv") {
      const csv = buildOdExportCsv(rows);
      return new Response(csv, {
        headers: {
          ...commonHeaders,
          "Content-Type": "text/csv; charset=utf-8",
        },
      });
    }

    if (effectiveFilters.format === "xlsx") {
      const buf = buildOdExportExcel(rows, meta);
      return new Response(new Uint8Array(buf), {
        headers: {
          ...commonHeaders,
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        },
      });
    }

    const pdfBuf = buildOdExportPdf(rows, meta);
    return new Response(new Uint8Array(pdfBuf), {
      headers: {
        ...commonHeaders,
        "Content-Type": "application/pdf",
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
