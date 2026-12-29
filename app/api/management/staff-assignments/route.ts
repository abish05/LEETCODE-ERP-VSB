import type { NextRequest } from "next/server";
import { z } from "zod";

import {
  badRequest,
  handleError,
  notFound,
  ok,
  requireRole,
  requireWriter,
} from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { resolveDepartmentScope } from "@/lib/department-scope";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** GET /api/management/staff-assignments — scoped list of staff-to-class assignments + candidates. */
export async function GET(request: NextRequest) {
  const { admin, response } = await requireRole(
    ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD", "STAFF"],
    { resource: "GET /api/management/staff-assignments" },
  );
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const scope = await resolveDepartmentScope(
      admin,
      searchParams.get("department"),
      "GET /api/management/staff-assignments",
    );
    if (!scope.ok) return scope.response;

    const classId = searchParams.get("classId") || undefined;

    const [assignments, staffCandidates, trackedStaff] = await Promise.all([
      prisma.facultyClassAssignment.findMany({
        where: {
          isActive: true,
          ...(classId ? { classId } : {}),
          ...(scope.department ? { class: { department: scope.department } } : {}),
          ...(admin.role === "STAFF" ? { adminId: admin.id } : {}),
        },
        orderBy: [{ assignmentRole: "asc" }, { effectiveFrom: "desc" }],
        include: {
          class: {
            select: {
              id: true,
              label: true,
              department: true,
              year: true,
              section: true,
            },
          },
          admin: {
            select: { id: true, name: true, email: true, department: true, isActive: true },
          },
        },
      }),
      admin.role === "SUPER_ADMIN" || admin.role === "ADMIN"
        ? prisma.admin.findMany({
            where: { role: "STAFF", isActive: true },
            select: { id: true, name: true, email: true, department: true },
            orderBy: { name: "asc" },
          })
        : Promise.resolve([]),
      admin.role === "SUPER_ADMIN" || admin.role === "ADMIN"
        ? prisma.user.findMany({
            where: {
              role: "STAFF",
              ...(scope.department ? { department: scope.department } : {}),
            },
            select: { id: true, registerNo: true, name: true, department: true, email: true },
            orderBy: [{ department: "asc" }, { name: "asc" }],
          })
        : Promise.resolve([]),
    ]);

    return ok({
      assignments: assignments.map((a) => ({
        id: a.id,
        classId: a.classId,
        classLabel: a.class.label,
        department: a.class.department,
        year: a.class.year,
        section: a.class.section,
        assignmentRole: a.assignmentRole,
        effectiveFrom: a.effectiveFrom.toISOString(),
        notes: a.notes,
        staff: a.admin,
      })),
      staffCandidates,
      trackedStaff,
    });
  } catch (error) {
    return handleError(error);
  }
}

const assignStaffSchema = z
  .object({
    classId: z.string().min(1),
    adminId: z.string().min(1).optional(),
    staffUserId: z.string().min(1).optional(),
    email: z.string().trim().email("Enter a valid Microsoft 365 email.").max(160).optional(),
    assignmentRole: z.enum(["PRIMARY_OD_REVIEWER", "CO_FACULTY"]).default("PRIMARY_OD_REVIEWER"),
    notes: z.string().trim().max(400).optional(),
    reason: z.string().trim().max(300).optional(),
  })
  .refine((d) => Boolean(d.adminId || d.staffUserId), {
    message: "Select an existing STAFF account or a faculty member from the Staff page.",
  });

/**
 * POST /api/management/staff-assignments — SUPER_ADMIN & ADMIN.
 * Supports:
 *  - Existing login-enabled STAFF account (`adminId`), OR
 *  - Selecting a tracked staff member from the Staff page (`staffUserId` + Microsoft 365 `email`),
 *    which safely provisions an Entra-ready `Admin` (`role: STAFF`, binds OID on first login)
 *    without duplicating identities or inventing emails.
 */
export async function POST(request: NextRequest) {
  const { admin: actor, response } = await requireWriter(
    "POST /api/management/staff-assignments",
  );
  if (response) return response;

  try {
    const parsed = assignStaffSchema.safeParse(await request.json());
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const cls = await prisma.class.findUnique({ where: { id: parsed.data.classId } });
    if (!cls || !cls.isActive) return notFound("Active class not found.");

    let staff: { id: string; email: string; name: string; role: string; isActive: boolean } | null =
      null;
    let provisionedAdmin = false;

    if (parsed.data.adminId) {
      staff = await prisma.admin.findUnique({
        where: { id: parsed.data.adminId },
        select: { id: true, email: true, name: true, role: true, isActive: true },
      });
      if (!staff || !staff.isActive) {
        return notFound("Target staff account not found or inactive.");
      }
      if (staff.role !== "STAFF") {
        return badRequest("Only active accounts with role STAFF can be assigned to classes.");
      }
    } else if (parsed.data.staffUserId) {
      const tracked = await prisma.user.findUnique({
        where: { id: parsed.data.staffUserId },
        select: { id: true, name: true, department: true, role: true, email: true },
      });
      if (!tracked || tracked.role !== "STAFF") {
        return notFound("Staff record not found on the Staff page.");
      }

      const normalizedEmail = (parsed.data.email || tracked.email || "").trim().toLowerCase();
      if (!normalizedEmail) {
        return badRequest(
          "Please enter this staff member's Microsoft 365 email so they can sign in and approve OD requests.",
        );
      }

      const existingAdmin = await prisma.admin.findUnique({
        where: { email: normalizedEmail },
        select: { id: true, email: true, name: true, role: true, isActive: true },
      });

      if (existingAdmin) {
        if (!existingAdmin.isActive) {
          return badRequest("An administrator account with that email exists but is inactive.");
        }
        if (existingAdmin.role !== "STAFF") {
          return badRequest(
            `Email "${normalizedEmail}" is already registered with role ${existingAdmin.role}.`,
          );
        }
        staff = existingAdmin;
      } else {
        // Only SUPER_ADMIN can create new Admin records in strict RBAC mode.
        if (actor.role !== "SUPER_ADMIN") {
          return badRequest(
            "Ask a SUPER_ADMIN to provision this staff member's login account first.",
          );
        }
        const createdAdmin = await prisma.$transaction(async (tx) => {
          const adm = await tx.admin.create({
            data: {
              email: normalizedEmail,
              name: tracked.name,
              role: "STAFF",
              department: tracked.department || cls.department,
              isActive: true,
            },
            select: { id: true, email: true, name: true, role: true, isActive: true },
          });
          if (!tracked.email) {
            await tx.user.update({
              where: { id: tracked.id },
              data: { email: normalizedEmail },
            });
          }
          return adm;
        });
        staff = createdAdmin;
        provisionedAdmin = true;
        await recordAuditLog({
          action: "ADMIN_CREATED",
          actorId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          targetAdminId: createdAdmin.id,
          targetEmail: createdAdmin.email,
          metadata: {
            role: "STAFF",
            department: tracked.department || cls.department,
            sourceUserId: tracked.id,
            provisionedFrom: "staff_class_assignment",
          },
        });
      }
    }

    if (!staff) return badRequest("Could not resolve staff account.");

    const now = new Date();
    const result = await prisma.$transaction(async (tx) => {
      let replacedPrimaryId: string | null = null;
      if (parsed.data.assignmentRole === "PRIMARY_OD_REVIEWER") {
        const currentPrimary = await tx.facultyClassAssignment.findFirst({
          where: {
            classId: cls.id,
            isActive: true,
            assignmentRole: "PRIMARY_OD_REVIEWER",
          },
        });
        if (currentPrimary && currentPrimary.adminId !== staff.id) {
          replacedPrimaryId = currentPrimary.adminId;
          await tx.facultyClassAssignment.update({
            where: { id: currentPrimary.id },
            data: { assignmentRole: "CO_FACULTY" },
          });
        }
      }

      const existingPair = await tx.facultyClassAssignment.findFirst({
        where: { classId: cls.id, adminId: staff.id, isActive: true },
      });

      const saved = existingPair
        ? await tx.facultyClassAssignment.update({
            where: { id: existingPair.id },
            data: {
              assignmentRole: parsed.data.assignmentRole,
              notes: parsed.data.notes ?? existingPair.notes,
            },
          })
        : await tx.facultyClassAssignment.create({
            data: {
              classId: cls.id,
              adminId: staff.id,
              assignmentRole: parsed.data.assignmentRole,
              isActive: true,
              effectiveFrom: now,
              notes: parsed.data.notes || null,
              assignedById: actor.id,
            },
          });

      await tx.assignmentHistory.create({
        data: {
          targetType: "CLASS_STAFF",
          action: replacedPrimaryId
            ? "REPLACED"
            : existingPair
              ? parsed.data.assignmentRole === "PRIMARY_OD_REVIEWER"
                ? "PROMOTED_PRIMARY"
                : "DEMOTED_CO_FACULTY"
              : "ASSIGNED",
          department: cls.department,
          classId: cls.id,
          prevAdminId: replacedPrimaryId,
          newAdminId: staff.id,
          actorAdminId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          reason: parsed.data.reason || `Assigned as ${parsed.data.assignmentRole}`,
          metadata: { assignmentRole: parsed.data.assignmentRole, classLabel: cls.label },
        },
      });

      return saved;
    });

    await recordAuditLog({
      action: "CLASS_STAFF_ASSIGNMENT_CHANGED",
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      targetAdminId: staff.id,
      targetEmail: staff.email,
      metadata: {
        classId: cls.id,
        classLabel: cls.label,
        assignmentRole: parsed.data.assignmentRole,
      },
    });

    return ok(
      {
        id: result.id,
        assignmentRole: result.assignmentRole,
        provisionedAdmin,
        staffEmail: staff.email,
      },
      { status: 201 },
    );
  } catch (error) {
    return handleError(error);
  }
}
