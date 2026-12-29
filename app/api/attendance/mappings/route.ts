import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, ok } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { requirePermission } from "@/lib/permission-guard";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const putSchema = z.object({
  entries: z
    .array(
      z.object({
        sourceCode: z.string().trim().min(1).max(16),
        normalizedStatus: z.enum([
          "PRESENT",
          "ABSENT",
          "LEAVE",
          "HOLIDAY",
          "WEEKLY_OFF",
          "ON_DUTY",
          "HALF_DAY",
          "UNMAPPED",
        ]),
        countsAsPresent: z.boolean().default(false),
        countsTowardTotal: z.boolean().default(false),
        label: z.string().trim().max(120).optional(),
        notes: z.string().trim().max(500).optional(),
      }),
    )
    .min(1)
    .max(64),
});

export async function GET() {
  const { response } = await requirePermission("attendance.read", {
    resource: "GET /api/attendance/mappings",
  });
  if (response) return response;

  try {
    const rows = await prisma.attendanceStatusMapping.findMany({
      orderBy: [{ isUnmapped: "desc" }, { sourceCode: "asc" }],
      include: { updatedBy: { select: { name: true } } },
    });
    return ok({
      rows: rows.map((r) => ({
        id: r.id,
        sourceCode: r.sourceCode,
        normalizedStatus: r.normalizedStatus,
        isUnmapped: r.isUnmapped,
        countsAsPresent: r.countsAsPresent,
        countsTowardTotal: r.countsTowardTotal,
        label: r.label,
        notes: r.notes,
        updatedBy: r.updatedBy?.name ?? null,
        updatedAt: r.updatedAt.toISOString(),
      })),
      unmappedCount: rows.filter((r) => r.isUnmapped).length,
    });
  } catch (error) {
    return handleError(error);
  }
}

/**
 * PUT /api/attendance/mappings — confirm what each eSSL code means.
 *
 * Setting a status other than UNMAPPED clears the isUnmapped flag: that is the
 * explicit human confirmation the specification requires before a source code
 * may influence anyone's attendance.
 */
export async function PUT(request: NextRequest) {
  const { admin, response } = await requirePermission("attendance.mapping_manage", {
    minScope: "INSTITUTION",
    resource: "PUT /api/attendance/mappings",
  });
  if (response) return response;

  try {
    const parsed = putSchema.safeParse(await request.json());
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten());
    }

    await prisma.$transaction(
      parsed.data.entries.map((entry) => {
        const code = entry.sourceCode.trim().toUpperCase();
        const data = {
          normalizedStatus: entry.normalizedStatus,
          isUnmapped: entry.normalizedStatus === "UNMAPPED",
          countsAsPresent: entry.countsAsPresent,
          countsTowardTotal: entry.countsTowardTotal,
          label: entry.label ?? null,
          notes: entry.notes ?? null,
          updatedById: admin.id,
        };
        return prisma.attendanceStatusMapping.upsert({
          where: { sourceCode: code },
          create: { sourceCode: code, ...data },
          update: data,
        });
      }),
    );

    await recordAuditLog({
      action: "SETTINGS_UPDATED",
      actorId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      metadata: {
        event: "ATTENDANCE_STATUS_MAPPING_UPDATED",
        entries: parsed.data.entries.map((e) => `${e.sourceCode}->${e.normalizedStatus}`),
      },
    });

    return ok({ updated: parsed.data.entries.length });
  } catch (error) {
    return handleError(error);
  }
}
