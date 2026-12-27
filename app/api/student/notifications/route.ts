import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, ok } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireStudent } from "@/lib/student-auth";

export const dynamic = "force-dynamic";

/** GET /api/student/notifications — strictly student's own notifications. */
export async function GET() {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const rows = await prisma.notification.findMany({
      where: { userId: student.userId },
      orderBy: { createdAt: "desc" },
      take: 60,
      select: {
        id: true,
        type: true,
        category: true,
        title: true,
        message: true,
        read: true,
        createdAt: true,
      },
    });

    return ok({
      rows: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
      unread: rows.filter((r) => !r.read).length,
    });
  } catch (error) {
    return handleError(error);
  }
}

const patchSchema = z.object({
  id: z.string().min(1).optional(),
  all: z.boolean().optional(),
});

export async function PATCH(request: NextRequest) {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const parsed = patchSchema.safeParse(await request.json());
    if (!parsed.success) return badRequest("Validation failed.");

    const result = await prisma.notification.updateMany({
      where: {
        userId: student.userId,
        ...(parsed.data.id && !parsed.data.all ? { id: parsed.data.id } : {}),
      },
      data: { read: true },
    });

    return ok({ updated: result.count });
  } catch (error) {
    return handleError(error);
  }
}
