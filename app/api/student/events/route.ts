import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, notFound, ok } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireStudent } from "@/lib/student-auth";

export const dynamic = "force-dynamic";

/** GET /api/student/events — scoped campus events & announcements. */
export async function GET() {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const membership = await prisma.classMembership.findFirst({
      where: { userId: student.userId, isActive: true },
      select: { classId: true },
    });

    const scopeOr = [
      { scopeType: "INSTITUTION" },
      { scopeType: "DEPARTMENT", department: student.department },
      ...(membership ? [{ scopeType: "CLASS", classId: membership.classId }] : []),
    ];

    const [events, announcements] = await Promise.all([
      prisma.campusEvent.findMany({
        where: { status: "PUBLISHED", OR: scopeOr },
        orderBy: { startsAt: "asc" },
        take: 40,
        include: {
          registrations: {
            where: { userId: student.userId },
            select: { status: true },
          },
          _count: { select: { registrations: { where: { status: "REGISTERED" } } } },
        },
      }),
      prisma.announcement.findMany({
        where: {
          OR: scopeOr,
          AND: [
            { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
          ],
        },
        orderBy: [{ priority: "desc" }, { publishAt: "desc" }],
        take: 30,
      }),
    ]);

    return ok({
      events: events.map((e) => ({
        id: e.id,
        title: e.title,
        organizer: e.organizer,
        category: e.category,
        scopeType: e.scopeType,
        venue: e.venue,
        startsAt: e.startsAt.toISOString(),
        endsAt: e.endsAt.toISOString(),
        maxCapacity: e.maxCapacity,
        registeredCount: e._count.registrations,
        myRegistrationStatus: e.registrations[0]?.status ?? null,
      })),
      announcements: announcements.map((a) => ({
        id: a.id,
        title: a.title,
        body: a.body,
        scopeType: a.scopeType,
        priority: a.priority,
        publishAt: a.publishAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

const registerSchema = z.object({
  eventId: z.string().min(1),
  action: z.enum(["REGISTER", "CANCEL"]).default("REGISTER"),
});

export async function POST(request: NextRequest) {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const parsed = registerSchema.safeParse(await request.json());
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const event = await prisma.campusEvent.findUnique({
      where: { id: parsed.data.eventId },
      include: { _count: { select: { registrations: { where: { status: "REGISTERED" } } } } },
    });
    if (!event || event.status !== "PUBLISHED") return notFound("Event not found.");

    if (parsed.data.action === "REGISTER" && event.maxCapacity !== null) {
      if (event._count.registrations >= event.maxCapacity) {
        return badRequest("This event has reached maximum capacity.");
      }
    }

    const status = parsed.data.action === "CANCEL" ? "CANCELLED" : "REGISTERED";
    await prisma.eventRegistration.upsert({
      where: { eventId_userId: { eventId: event.id, userId: student.userId } },
      create: { eventId: event.id, userId: student.userId, status },
      update: { status },
    });

    return ok({ eventId: event.id, status });
  } catch (error) {
    return handleError(error);
  }
}
