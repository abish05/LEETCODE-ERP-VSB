import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, notFound, ok, requireRole, requireWriter } from "@/lib/api";
import { isOfficialDepartment } from "@/lib/departments";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

function isValidDate(value: string) {
  return !Number.isNaN(new Date(value).getTime());
}

export async function GET() {
  const { response } = await requireRole(
    ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"],
    { resource: "GET /api/management/academics" },
  );
  if (response) return response;

  try {
    const [terms, subjects, events] = await Promise.all([
      prisma.academicTerm.findMany({
        orderBy: [{ isActive: "desc" }, { semesterNumber: "asc" }],
        include: { academicYear: { select: { label: true } } },
      }),
      prisma.subject.findMany({
        orderBy: [{ department: "asc" }, { code: "asc" }],
        take: 200,
        include: { _count: { select: { classSubjects: true } } },
      }),
      prisma.academicEvent.findMany({ orderBy: { startsAt: "asc" }, take: 100 }),
    ]);

    return ok({
      terms: terms.map((t) => ({
        ...t,
        academicYearLabel: t.academicYear.label,
        startsOn: t.startsOn.toISOString(),
        endsOn: t.endsOn.toISOString(),
      })),
      subjects: subjects.map((s) => ({
        ...s,
        classSubjectCount: s._count.classSubjects,
      })),
      events: events.map((e) => ({
        ...e,
        startsAt: e.startsAt.toISOString(),
        endsAt: e.endsAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

const subjectSchema = z.object({
  kind: z.literal("SUBJECT"),
  code: z.string().trim().min(2).max(20),
  name: z.string().trim().min(3).max(120),
  department: z.string().trim().min(2),
  credits: z.number().int().min(1).max(10).nullable().optional(),
  isActive: z.boolean().optional(),
});

const subjectPatchSchema = subjectSchema.extend({
  id: z.string().min(1),
});

const eventSchema = z.object({
  kind: z.literal("EVENT"),
  title: z.string().trim().min(3).max(160),
  category: z.enum(["EXAM", "HOLIDAY", "DEADLINE", "ACADEMIC"]),
  department: z.string().trim().optional().nullable(),
  startsAt: z.string().min(8).refine(isValidDate, "Invalid start date"),
  endsAt: z.string().min(8).refine(isValidDate, "Invalid end date"),
  description: z.string().trim().max(800).nullable().optional(),
});

const eventPatchSchema = eventSchema.extend({
  id: z.string().min(1),
});

const deleteSchema = z.object({
  kind: z.enum(["SUBJECT", "EVENT"]),
  id: z.string().min(1),
});

export async function POST(request: NextRequest) {
  const { admin: actor, response } = await requireWriter("POST /api/management/academics");
  if (response) return response;

  try {
    const body = await request.json();

    if (body?.kind === "SUBJECT") {
      const parsed = subjectSchema.safeParse(body);
      if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());
      const dept = parsed.data.department.toUpperCase();
      if (!isOfficialDepartment(dept)) return badRequest("Use one of the 7 official departments.");

      const saved = await prisma.subject.upsert({
        where: { code: parsed.data.code.toUpperCase() },
        create: {
          code: parsed.data.code.toUpperCase(),
          name: parsed.data.name,
          department: dept,
          credits: parsed.data.credits ?? null,
          isActive: parsed.data.isActive ?? true,
        },
        update: {
          name: parsed.data.name,
          department: dept,
          credits: parsed.data.credits ?? null,
          ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
        },
      });
      return ok({ id: saved.id }, { status: 201 });
    }

    const parsed = eventSchema.safeParse({ ...body, kind: "EVENT" });
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const dept = parsed.data.department?.trim().toUpperCase() || null;
    if (dept && !isOfficialDepartment(dept)) {
      return badRequest("Use one of the 7 official departments or leave blank for institution-wide.");
    }
    const startsAt = new Date(parsed.data.startsAt);
    const endsAt = new Date(parsed.data.endsAt);
    if (endsAt < startsAt) return badRequest("End date must be on or after start date.");

    const saved = await prisma.academicEvent.create({
      data: {
        title: parsed.data.title,
        category: parsed.data.category,
        department: dept,
        startsAt,
        endsAt,
        description: parsed.data.description || null,
        createdById: actor.id,
      },
    });
    return ok({ id: saved.id }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(request: NextRequest) {
  const { response } = await requireWriter("PATCH /api/management/academics");
  if (response) return response;

  try {
    const body = await request.json();

    if (body?.kind === "SUBJECT") {
      const parsed = subjectPatchSchema.safeParse(body);
      if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());
      const dept = parsed.data.department.toUpperCase();
      if (!isOfficialDepartment(dept)) return badRequest("Use one of the 7 official departments.");

      const existing = await prisma.subject.findUnique({ where: { id: parsed.data.id } });
      if (!existing) return notFound("Subject not found.");

      const updated = await prisma.subject.update({
        where: { id: parsed.data.id },
        data: {
          code: parsed.data.code.toUpperCase(),
          name: parsed.data.name,
          department: dept,
          credits: parsed.data.credits ?? null,
          ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
        },
      });
      return ok({ id: updated.id });
    }

    if (body?.kind === "EVENT") {
      const parsed = eventPatchSchema.safeParse(body);
      if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

      const dept = parsed.data.department?.trim().toUpperCase() || null;
      if (dept && !isOfficialDepartment(dept)) {
        return badRequest("Use one of the 7 official departments or leave blank for institution-wide.");
      }
      const startsAt = new Date(parsed.data.startsAt);
      const endsAt = new Date(parsed.data.endsAt);
      if (endsAt < startsAt) return badRequest("End date must be on or after start date.");

      const existing = await prisma.academicEvent.findUnique({ where: { id: parsed.data.id } });
      if (!existing) return notFound("Academic event not found.");

      const updated = await prisma.academicEvent.update({
        where: { id: parsed.data.id },
        data: {
          title: parsed.data.title,
          category: parsed.data.category,
          department: dept,
          startsAt,
          endsAt,
          description: parsed.data.description || null,
        },
      });
      return ok({ id: updated.id });
    }

    return badRequest("Invalid kind. Expected SUBJECT or EVENT.");
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(request: NextRequest) {
  const { response } = await requireWriter("DELETE /api/management/academics");
  if (response) return response;

  try {
    const sp = request.nextUrl.searchParams;
    let payload: unknown;
    if (sp.get("kind") && sp.get("id")) {
      payload = { kind: sp.get("kind"), id: sp.get("id") };
    } else {
      payload = await request.json().catch(() => null);
    }

    const parsed = deleteSchema.safeParse(payload);
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    if (parsed.data.kind === "SUBJECT") {
      const existing = await prisma.subject.findUnique({
        where: { id: parsed.data.id },
        include: { _count: { select: { classSubjects: true } } },
      });
      if (!existing) return notFound("Subject not found.");
      if (existing._count.classSubjects > 0) {
        return NextResponse.json(
          {
            error: `Cannot delete ${existing.code} while it is linked to ${existing._count.classSubjects} class timetable assignment(s). Remove those links first or mark it inactive.`,
          },
          { status: 409 },
        );
      }

      await prisma.subject.delete({ where: { id: parsed.data.id } });
      return ok({ deleted: true, id: parsed.data.id });
    }

    const existing = await prisma.academicEvent.findUnique({ where: { id: parsed.data.id } });
    if (!existing) return notFound("Academic event not found.");
    await prisma.academicEvent.delete({ where: { id: parsed.data.id } });
    return ok({ deleted: true, id: parsed.data.id });
  } catch (error) {
    return handleError(error);
  }
}
