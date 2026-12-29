import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, ok, requireRole, requireSuperAdmin } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** GET /api/management/academic-years — list all academic years. */
export async function GET() {
  const { response } = await requireRole(
    ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"],
    { resource: "GET /api/management/academic-years" },
  );
  if (response) return response;

  try {
    const years = await prisma.academicYear.findMany({
      orderBy: [{ isActive: "desc" }, { startsOn: "desc" }],
      include: { _count: { select: { classes: true } } },
    });

    return ok({
      academicYears: years.map((y) => ({
        id: y.id,
        label: y.label,
        startsOn: y.startsOn.toISOString(),
        endsOn: y.endsOn.toISOString(),
        isActive: y.isActive,
        classCount: y._count.classes,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

const createYearSchema = z.object({
  label: z.string().trim().min(4).max(20),
  startsOn: z.string().min(8),
  endsOn: z.string().min(8),
  setActive: z.boolean().default(true),
});

/** POST /api/management/academic-years — SUPER_ADMIN creates/activates an academic year. */
export async function POST(request: NextRequest) {
  const { admin: actor, response } = await requireSuperAdmin(
    "POST /api/management/academic-years",
  );
  if (response) return response;

  try {
    const parsed = createYearSchema.safeParse(await request.json());
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const startsOn = new Date(parsed.data.startsOn);
    const endsOn = new Date(parsed.data.endsOn);
    if (Number.isNaN(startsOn.getTime()) || Number.isNaN(endsOn.getTime()) || endsOn <= startsOn) {
      return badRequest("End date must be after start date.");
    }

    const created = await prisma.$transaction(async (tx) => {
      if (parsed.data.setActive) {
        await tx.academicYear.updateMany({
          where: { isActive: true },
          data: { isActive: false },
        });
      }
      return tx.academicYear.upsert({
        where: { label: parsed.data.label },
        create: {
          label: parsed.data.label,
          startsOn,
          endsOn,
          isActive: parsed.data.setActive,
        },
        update: {
          startsOn,
          endsOn,
          ...(parsed.data.setActive ? { isActive: true } : {}),
        },
      });
    });

    await recordAuditLog({
      action: "ACADEMIC_YEAR_UPDATED",
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      metadata: {
        academicYearId: created.id,
        label: created.label,
        isActive: created.isActive,
      },
    });

    return ok({
      id: created.id,
      label: created.label,
      isActive: created.isActive,
    }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
