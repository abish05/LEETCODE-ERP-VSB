import type { NextRequest } from "next/server";
import { z } from "zod";

import {
  badRequest,
  handleError,
  ok,
  requireRole,
  requireWriter,
} from "@/lib/api";
import { isValidClassInput } from "@/lib/assignments";
import { recordAuditLog } from "@/lib/audit";
import { resolveDepartmentScope } from "@/lib/department-scope";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** GET /api/management/classes — scoped class registry with live membership & staff status. */
export async function GET(request: NextRequest) {
  const { admin, response } = await requireRole(
    ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD", "STAFF"],
    { resource: "GET /api/management/classes" },
  );
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const scope = await resolveDepartmentScope(
      admin,
      searchParams.get("department"),
      "GET /api/management/classes",
    );
    if (!scope.ok) return scope.response;

    const academicYearId = searchParams.get("academicYearId") || undefined;
    const yearRaw = searchParams.get("year");
    const year = yearRaw && yearRaw !== "all" ? Number(yearRaw) : undefined;
    const section = searchParams.get("section")?.trim().toUpperCase() || undefined;
    const unassignedOnly = searchParams.get("unassignedOnly") === "true";

    const classes = await prisma.class.findMany({
      where: {
        isActive: true,
        ...(academicYearId ? { academicYearId } : { academicYear: { isActive: true } }),
        ...(scope.department ? { department: scope.department } : {}),
        ...(year && Number.isInteger(year) ? { year } : {}),
        ...(section && section !== "ALL" ? { section } : {}),
        ...(admin.role === "STAFF"
          ? { staffAssignments: { some: { adminId: admin.id, isActive: true } } }
          : {}),
      },
      orderBy: [{ department: "asc" }, { year: "asc" }, { section: "asc" }],
      include: {
        academicYear: { select: { id: true, label: true, isActive: true } },
        _count: {
          select: { memberships: { where: { isActive: true } } },
        },
        staffAssignments: {
          where: { isActive: true },
          include: {
            admin: { select: { id: true, name: true, email: true, isActive: true } },
          },
        },
      },
    });

    const mapped = classes
      .map((c) => {
        const primary = c.staffAssignments.find((s) => s.assignmentRole === "PRIMARY_OD_REVIEWER") ?? null;
        const coFaculty = c.staffAssignments.filter((s) => s.assignmentRole === "CO_FACULTY");
        return {
          id: c.id,
          academicYearId: c.academicYearId,
          academicYearLabel: c.academicYear.label,
          department: c.department,
          year: c.year,
          section: c.section,
          label: c.label,
          isActive: c.isActive,
          studentCount: c._count.memberships,
          primaryStaff: primary
            ? {
                assignmentId: primary.id,
                adminId: primary.adminId,
                name: primary.admin.name,
                email: primary.admin.email,
              }
            : null,
          coFaculty: coFaculty.map((s) => ({
            assignmentId: s.id,
            adminId: s.adminId,
            name: s.admin.name,
            email: s.admin.email,
          })),
          missingPrimaryStaff: !primary,
        };
      })
      .filter((c) => (unassignedOnly ? c.missingPrimaryStaff : true));

    return ok({ classes: mapped });
  } catch (error) {
    return handleError(error);
  }
}

const createClassSchema = z.object({
  academicYearId: z.string().min(1),
  department: z.string().trim().min(1),
  year: z.number().int().min(1).max(6),
  section: z.string().trim().min(1).max(12),
});

/** POST /api/management/classes — SUPER_ADMIN & ADMIN create a class. */
export async function POST(request: NextRequest) {
  const { admin: actor, response } = await requireWriter("POST /api/management/classes");
  if (response) return response;

  try {
    const parsed = createClassSchema.safeParse(await request.json());
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const valid = isValidClassInput({
      department: parsed.data.department,
      year: parsed.data.year,
      section: parsed.data.section,
    });
    if (!valid.ok) return badRequest(valid.error);

    const ay = await prisma.academicYear.findUnique({
      where: { id: parsed.data.academicYearId },
    });
    if (!ay) return badRequest("Academic year not found.");

    const existing = await prisma.class.findUnique({
      where: {
        academicYearId_department_year_section: {
          academicYearId: ay.id,
          department: valid.department,
          year: parsed.data.year,
          section: valid.section,
        },
      },
    });
    if (existing) {
      return new Response(
        JSON.stringify({ error: `Class "${valid.label}" already exists for ${ay.label}.` }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      );
    }

    const created = await prisma.class.create({
      data: {
        academicYearId: ay.id,
        department: valid.department,
        year: parsed.data.year,
        section: valid.section,
        label: valid.label,
        isActive: true,
      },
    });

    await recordAuditLog({
      action: "CLASS_CREATED",
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      metadata: {
        classId: created.id,
        label: created.label,
        department: created.department,
        academicYear: ay.label,
      },
    });

    return ok(created, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
