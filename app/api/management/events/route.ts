import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, notFound, ok, requireRole, requireWriter } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { isOfficialDepartment } from "@/lib/departments";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

function isValidDate(value: string) {
  return !Number.isNaN(new Date(value).getTime());
}

export async function GET() {
  const { response } = await requireRole(
    ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"],
    { resource: "GET /api/management/events" },
  );
  if (response) return response;

  try {
    const [events, announcements] = await Promise.all([
      prisma.campusEvent.findMany({
        orderBy: { startsAt: "desc" },
        take: 100,
        include: { _count: { select: { registrations: true } } },
      }),
      prisma.announcement.findMany({
        orderBy: { publishAt: "desc" },
        take: 100,
      }),
    ]);

    return ok({
      events: events.map((e) => ({
        ...e,
        startsAt: e.startsAt.toISOString(),
        endsAt: e.endsAt.toISOString(),
        registrationCount: e._count.registrations,
      })),
      announcements: announcements.map((a) => ({
        ...a,
        publishAt: a.publishAt.toISOString(),
        expiresAt: a.expiresAt ? a.expiresAt.toISOString() : null,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

const eventSchema = z.object({
  kind: z.literal("EVENT"),
  title: z.string().trim().min(3).max(160),
  organizer: z.string().trim().min(2).max(120),
  category: z.enum(["WORKSHOP", "SYMPOSIUM", "HACKATHON", "SEMINAR", "CLUB"]),
  scopeType: z.enum(["INSTITUTION", "DEPARTMENT", "CLASS"]).default("INSTITUTION"),
  department: z.string().trim().optional().nullable(),
  venue: z.string().trim().min(2).max(160),
  startsAt: z.string().min(8).refine(isValidDate, "Invalid start date"),
  endsAt: z.string().min(8).refine(isValidDate, "Invalid end date"),
  maxCapacity: z.number().int().min(1).max(5000).nullable().optional(),
  status: z.enum(["DRAFT", "PUBLISHED", "CANCELLED", "COMPLETED"]).optional(),
});

const eventPatchSchema = eventSchema.extend({
  id: z.string().min(1),
});

const announcementSchema = z.object({
  kind: z.literal("ANNOUNCEMENT"),
  title: z.string().trim().min(3).max(160),
  body: z.string().trim().min(5).max(2000),
  scopeType: z.enum(["INSTITUTION", "DEPARTMENT", "CLASS"]).default("INSTITUTION"),
  department: z.string().trim().optional().nullable(),
  priority: z.enum(["NORMAL", "IMPORTANT", "URGENT"]).default("NORMAL"),
});

const announcementPatchSchema = announcementSchema.extend({
  id: z.string().min(1),
});

const deleteSchema = z.object({
  kind: z.enum(["EVENT", "ANNOUNCEMENT"]),
  id: z.string().min(1),
});

export async function POST(request: NextRequest) {
  const { admin: actor, response } = await requireWriter("POST /api/management/events");
  if (response) return response;

  try {
    const body = await request.json();

    if (body?.kind === "ANNOUNCEMENT") {
      const parsed = announcementSchema.safeParse(body);
      if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());
      const dept = parsed.data.department?.trim().toUpperCase() || null;
      if (dept && !isOfficialDepartment(dept)) {
        return badRequest("Use one of the 7 official departments.");
      }

      const saved = await prisma.announcement.create({
        data: {
          title: parsed.data.title,
          body: parsed.data.body,
          scopeType: parsed.data.scopeType,
          department: dept,
          priority: parsed.data.priority,
          createdById: actor.id,
        },
      });
      await recordAuditLog({
        action: "ANNOUNCEMENT_PUBLISHED",
        actorId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        metadata: { announcementId: saved.id, scopeType: saved.scopeType },
      });
      return ok({ id: saved.id }, { status: 201 });
    }

    const parsed = eventSchema.safeParse({ ...body, kind: "EVENT" });
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());
    const dept = parsed.data.department?.trim().toUpperCase() || null;
    if (dept && !isOfficialDepartment(dept)) {
      return badRequest("Use one of the 7 official departments.");
    }
    const startsAt = new Date(parsed.data.startsAt);
    const endsAt = new Date(parsed.data.endsAt);
    if (endsAt < startsAt) return badRequest("End date must be on or after start date.");

    const saved = await prisma.campusEvent.create({
      data: {
        title: parsed.data.title,
        organizer: parsed.data.organizer,
        category: parsed.data.category,
        scopeType: parsed.data.scopeType,
        department: dept,
        venue: parsed.data.venue,
        startsAt,
        endsAt,
        maxCapacity: parsed.data.maxCapacity ?? null,
        status: parsed.data.status ?? "PUBLISHED",
        createdById: actor.id,
      },
    });
    return ok({ id: saved.id }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(request: NextRequest) {
  const { response } = await requireWriter("PATCH /api/management/events");
  if (response) return response;

  try {
    const body = await request.json();

    if (body?.kind === "ANNOUNCEMENT") {
      const parsed = announcementPatchSchema.safeParse(body);
      if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());
      const existing = await prisma.announcement.findUnique({ where: { id: parsed.data.id } });
      if (!existing) return notFound("Announcement not found.");

      const dept = parsed.data.department?.trim().toUpperCase() || null;
      if (dept && !isOfficialDepartment(dept)) {
        return badRequest("Use one of the 7 official departments.");
      }

      const updated = await prisma.announcement.update({
        where: { id: parsed.data.id },
        data: {
          title: parsed.data.title,
          body: parsed.data.body,
          scopeType: parsed.data.scopeType,
          department: parsed.data.scopeType === "INSTITUTION" ? null : dept,
          priority: parsed.data.priority,
        },
      });
      return ok({ id: updated.id });
    }

    if (body?.kind === "EVENT") {
      const parsed = eventPatchSchema.safeParse(body);
      if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());
      const existing = await prisma.campusEvent.findUnique({ where: { id: parsed.data.id } });
      if (!existing) return notFound("Campus event not found.");

      const dept = parsed.data.department?.trim().toUpperCase() || null;
      if (dept && !isOfficialDepartment(dept)) {
        return badRequest("Use one of the 7 official departments.");
      }
      const startsAt = new Date(parsed.data.startsAt);
      const endsAt = new Date(parsed.data.endsAt);
      if (endsAt < startsAt) return badRequest("End date must be on or after start date.");

      const updated = await prisma.campusEvent.update({
        where: { id: parsed.data.id },
        data: {
          title: parsed.data.title,
          organizer: parsed.data.organizer,
          category: parsed.data.category,
          scopeType: parsed.data.scopeType,
          department: parsed.data.scopeType === "INSTITUTION" ? null : dept,
          venue: parsed.data.venue,
          startsAt,
          endsAt,
          maxCapacity: parsed.data.maxCapacity ?? null,
          ...(parsed.data.status ? { status: parsed.data.status } : {}),
        },
      });
      return ok({ id: updated.id });
    }

    return badRequest("Invalid kind. Expected EVENT or ANNOUNCEMENT.");
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(request: NextRequest) {
  const { response } = await requireWriter("DELETE /api/management/events");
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

    if (parsed.data.kind === "ANNOUNCEMENT") {
      const existing = await prisma.announcement.findUnique({ where: { id: parsed.data.id } });
      if (!existing) return notFound("Announcement not found.");
      await prisma.announcement.delete({ where: { id: parsed.data.id } });
      return ok({ deleted: true, id: parsed.data.id });
    }

    const existing = await prisma.campusEvent.findUnique({ where: { id: parsed.data.id } });
    if (!existing) return notFound("Campus event not found.");
    await prisma.campusEvent.delete({ where: { id: parsed.data.id } });
    return ok({ deleted: true, id: parsed.data.id });
  } catch (error) {
    return handleError(error);
  }
}
