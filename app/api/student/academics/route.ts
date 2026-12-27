import { handleError, ok } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireStudent } from "@/lib/student-auth";

export const dynamic = "force-dynamic";

/** GET /api/student/academics — student's active class term, subjects, timetable, resources & events. */
export async function GET() {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const membership = await prisma.classMembership.findFirst({
      where: {
        userId: student.userId,
        isActive: true,
        class: { isActive: true },
      },
      include: {
        class: {
          include: {
            academicYear: { select: { label: true } },
            classSubjects: {
              include: {
                subject: { select: { code: true, name: true, credits: true } },
                term: { select: { name: true, semesterNumber: true, isActive: true } },
                timetable: { orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }] },
                resources: {
                  orderBy: { createdAt: "desc" },
                  select: {
                    id: true,
                    title: true,
                    resourceType: true,
                    externalUrl: true,
                    createdAt: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    const events = await prisma.academicEvent.findMany({
      where: {
        OR: [
          { department: null, classId: null },
          { department: student.department, classId: null },
          ...(membership ? [{ classId: membership.classId }] : []),
        ],
      },
      orderBy: { startsAt: "asc" },
      take: 30,
    });

    return ok({
      classInfo: membership
        ? {
            id: membership.class.id,
            label: membership.class.label,
            academicYearLabel: membership.class.academicYear.label,
            subjects: membership.class.classSubjects.map((cs) => ({
              id: cs.id,
              code: cs.subject.code,
              name: cs.subject.name,
              credits: cs.subject.credits,
              termName: cs.term.name,
              timetable: cs.timetable,
              resources: cs.resources.map((r) => ({
                ...r,
                createdAt: r.createdAt.toISOString(),
              })),
            })),
          }
        : null,
      events: events.map((e) => ({
        id: e.id,
        title: e.title,
        category: e.category,
        startsAt: e.startsAt.toISOString(),
        endsAt: e.endsAt.toISOString(),
        description: e.description,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}
