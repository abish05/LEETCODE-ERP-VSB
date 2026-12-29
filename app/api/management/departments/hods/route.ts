import type { NextRequest } from "next/server";
import { z } from "zod";

import {
  badRequest,
  handleError,
  notFound,
  ok,
  requireRole,
  requireSuperAdmin,
} from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { resolveDepartmentScope } from "@/lib/department-scope";
import {
  getAllOfficialDepartmentCodes,
  getDepartmentName,
  isOfficialDepartment,
} from "@/lib/departments";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * GET /api/management/departments/hods
 * Returns all 7 official departments (including zero-student AIML & MECH)
 * with current primary/acting HOD, student counts, class counts, and vacancy alerts.
 */
export async function GET(request: NextRequest) {
  const { admin, response } = await requireRole(
    ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"],
    { resource: "GET /api/management/departments/hods" },
  );
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const scope = await resolveDepartmentScope(
      admin,
      searchParams.get("department"),
      "GET /api/management/departments/hods",
    );
    if (!scope.ok) return scope.response;

    const departments = scope.isScoped && scope.department
      ? [scope.department]
      : getAllOfficialDepartmentCodes();

    const [assignments, studentCounts, classCounts, pendingHodOds, hodCandidates] =
      await Promise.all([
        prisma.departmentHODAssignment.findMany({
          where: { isActive: true, department: { in: departments } },
          orderBy: [{ isActing: "desc" }, { effectiveFrom: "desc" }],
          include: {
            admin: {
              select: { id: true, name: true, email: true, role: true, isActive: true },
            },
            assignedBy: { select: { name: true, email: true } },
          },
        }),
        prisma.user.groupBy({
          by: ["department"],
          where: { role: "STUDENT", department: { in: departments } },
          _count: { _all: true },
        }),
        prisma.class.groupBy({
          by: ["department"],
          where: { isActive: true, academicYear: { isActive: true }, department: { in: departments } },
          _count: { _all: true },
        }),
        prisma.oDRequest.groupBy({
          by: ["department"],
          where: { status: "PENDING_HOD", department: { in: departments } },
          _count: { _all: true },
        }),
        admin.role === "SUPER_ADMIN" || admin.role === "ADMIN"
          ? prisma.admin.findMany({
              where: { role: { in: ["HOD", "AHOD"] }, isActive: true },
              select: { id: true, name: true, email: true, department: true },
              orderBy: { name: "asc" },
            })
          : Promise.resolve([]),
      ]);

    const studentMap = Object.fromEntries(studentCounts.map((c) => [c.department, c._count._all]));
    const classMap = Object.fromEntries(classCounts.map((c) => [c.department, c._count._all]));
    const odMap = Object.fromEntries(pendingHodOds.map((c) => [c.department, c._count._all]));

    return ok({
      departments: departments.map((code) => {
        const activeRows = assignments.filter((a) => a.department === code);
        const primary = activeRows.find((a) => !a.isActing) ?? null;
        const acting = activeRows.find((a) => a.isActing) ?? null;
        return {
          code,
          name: getDepartmentName(code),
          studentCount: studentMap[code] ?? 0,
          classCount: classMap[code] ?? 0,
          pendingHodOdCount: odMap[code] ?? 0,
          missingHod: !primary && !acting,
          primaryHod: primary
            ? {
                id: primary.id,
                adminId: primary.adminId,
                name: primary.admin.name,
                email: primary.admin.email,
                isActive: primary.admin.isActive,
                effectiveFrom: primary.effectiveFrom.toISOString(),
                effectiveTo: primary.effectiveTo?.toISOString() ?? null,
                notes: primary.notes,
              }
            : null,
          actingHod: acting
            ? {
                id: acting.id,
                adminId: acting.adminId,
                name: acting.admin.name,
                email: acting.admin.email,
                isActive: acting.admin.isActive,
                effectiveFrom: acting.effectiveFrom.toISOString(),
                effectiveTo: acting.effectiveTo?.toISOString() ?? null,
                notes: acting.notes,
              }
            : null,
        };
      }),
      hodCandidates,
    });
  } catch (error) {
    return handleError(error);
  }
}

const assignHodSchema = z.object({
  department: z.string().trim().min(1),
  adminId: z.string().min(1),
  isActing: z.boolean().default(false),
  effectiveTo: z.string().optional().nullable(),
  notes: z.string().trim().max(400).optional(),
  reason: z.string().trim().max(300).optional(),
});

/**
 * POST /api/management/departments/hods — SUPER_ADMIN only.
 * Assigns or replaces a department's primary (or acting) HOD inside one transaction.
 */
export async function POST(request: NextRequest) {
  const { admin: actor, response } = await requireSuperAdmin(
    "POST /api/management/departments/hods",
  );
  if (response) return response;

  try {
    const parsed = assignHodSchema.safeParse(await request.json());
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const dept = parsed.data.department.toUpperCase();
    if (!isOfficialDepartment(dept)) {
      return badRequest(`"${parsed.data.department}" is not an official department.`);
    }

    const target = await prisma.admin.findUnique({ where: { id: parsed.data.adminId } });
    if (!target || !target.isActive) {
      return notFound("Target HOD administrator account not found or inactive.");
    }
    if (target.role !== "HOD" && target.role !== "AHOD") {
      return badRequest("Only an active administrator with role HOD can be assigned as department HOD.");
    }

    const effectiveTo = parsed.data.effectiveTo ? new Date(parsed.data.effectiveTo) : null;
    if (effectiveTo && Number.isNaN(effectiveTo.getTime())) {
      return badRequest("Invalid effectiveTo date.");
    }

    const now = new Date();
    const created = await prisma.$transaction(async (tx) => {
      const existing = await tx.departmentHODAssignment.findFirst({
        where: { department: dept, isActive: true, isActing: parsed.data.isActing },
      });

      if (existing) {
        await tx.departmentHODAssignment.update({
          where: { id: existing.id },
          data: { isActive: false, effectiveTo: now },
        });
      }

      const row = await tx.departmentHODAssignment.create({
        data: {
          department: dept,
          adminId: target.id,
          isActing: parsed.data.isActing,
          replacesAssignmentId: existing?.id ?? null,
          isActive: true,
          effectiveFrom: now,
          effectiveTo,
          notes: parsed.data.notes || null,
          assignedById: actor.id,
        },
      });

      // Keep Admin.department aligned with the assigned department.
      if (target.department !== dept) {
        await tx.admin.update({
          where: { id: target.id },
          data: { department: dept },
        });
      }

      await tx.assignmentHistory.create({
        data: {
          targetType: "DEPARTMENT_HOD",
          action: existing ? "REPLACED" : "ASSIGNED",
          department: dept,
          prevAdminId: existing?.adminId ?? null,
          newAdminId: target.id,
          actorAdminId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          reason: parsed.data.reason || (existing ? "Replaced active HOD" : "Initial HOD assignment"),
          metadata: { isActing: parsed.data.isActing },
        },
      });

      return { row, replacedAdminId: existing?.adminId ?? null };
    });

    await recordAuditLog({
      action: "HOD_ASSIGNMENT_CHANGED",
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      targetAdminId: target.id,
      targetEmail: target.email,
      metadata: {
        department: dept,
        isActing: parsed.data.isActing,
        replacedAdminId: created.replacedAdminId,
      },
    });

    return ok({ id: created.row.id, department: dept, adminId: target.id }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
