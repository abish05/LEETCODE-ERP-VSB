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

/** GET /api/management/assignments — lists active faculty-student assignments. */
export async function GET(request: NextRequest) {
  const { admin, response } = await requireRole(
    ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"],
    { resource: "GET /api/management/assignments" },
  );
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const scope = await resolveDepartmentScope(
      admin,
      searchParams.get("department"),
      "GET /api/management/assignments",
    );
    if (!scope.ok) return scope.response;

    const assignments = await prisma.facultyStudentAssignment.findMany({
      where: {
        active: true,
        ...(scope.department ? { department: scope.department } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 200,
      include: {
        admin: {
          select: { id: true, name: true, email: true, role: true, department: true },
        },
        user: {
          select: {
            id: true,
            registerNo: true,
            name: true,
            department: true,
            year: true,
            section: true,
          },
        },
      },
    });

    return ok({
      assignments: assignments.map((a) => ({
        id: a.id,
        department: a.department,
        notes: a.notes,
        createdAt: a.createdAt.toISOString(),
        faculty: a.admin,
        student: a.user,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

const createSchema = z.object({
  adminId: z.string().min(1),
  registerNo: z.string().trim().min(1).max(40),
  notes: z.string().trim().max(300).optional(),
});

/** POST /api/management/assignments — SUPER_ADMIN & ADMIN create an assignment. */
export async function POST(request: NextRequest) {
  const { admin: actor, response } = await requireWriter(
    "POST /api/management/assignments",
  );
  if (response) return response;

  try {
    const parsed = createSchema.safeParse(await request.json());
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten());
    }

    const [faculty, student] = await Promise.all([
      prisma.admin.findUnique({ where: { id: parsed.data.adminId } }),
      prisma.user.findUnique({
        where: { registerNo: parsed.data.registerNo.toUpperCase() },
      }),
    ]);

    if (!faculty || !faculty.isActive) {
      return notFound("Faculty/administrator account not found or inactive.");
    }
    if (!student || student.role !== "STUDENT") {
      return notFound("Student record not found.");
    }

    const assignment = await prisma.facultyStudentAssignment.upsert({
      where: { adminId_userId: { adminId: faculty.id, userId: student.id } },
      create: {
        adminId: faculty.id,
        userId: student.id,
        assignedById: actor.id,
        department: student.department,
        active: true,
        notes: parsed.data.notes ?? null,
      },
      update: {
        active: true,
        endedAt: null,
        department: student.department,
        assignedById: actor.id,
        notes: parsed.data.notes ?? null,
      },
    });

    await recordAuditLog({
      action: "FACULTY_ASSIGNMENT_CREATED",
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      targetAdminId: faculty.id,
      targetEmail: faculty.email,
      metadata: {
        assignmentId: assignment.id,
        studentId: student.id,
        registerNo: student.registerNo,
        department: student.department,
      },
    });

    return ok({ id: assignment.id, active: true }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

const deleteSchema = z.object({ id: z.string().min(1) });

/** DELETE /api/management/assignments — ends an assignment (preserves history). */
export async function DELETE(request: NextRequest) {
  const { admin: actor, response } = await requireWriter(
    "DELETE /api/management/assignments",
  );
  if (response) return response;

  try {
    const parsed = deleteSchema.safeParse(await request.json());
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten());
    }

    const existing = await prisma.facultyStudentAssignment.findUnique({
      where: { id: parsed.data.id },
      include: { admin: { select: { email: true } } },
    });
    if (!existing) return notFound("Assignment not found.");

    await prisma.facultyStudentAssignment.update({
      where: { id: parsed.data.id },
      data: { active: false, endedAt: new Date() },
    });

    await recordAuditLog({
      action: "FACULTY_ASSIGNMENT_REMOVED",
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      targetAdminId: existing.adminId,
      targetEmail: existing.admin.email,
      metadata: {
        assignmentId: existing.id,
        studentId: existing.userId,
        department: existing.department,
      },
    });

    return ok({ removed: true });
  } catch (error) {
    return handleError(error);
  }
}
