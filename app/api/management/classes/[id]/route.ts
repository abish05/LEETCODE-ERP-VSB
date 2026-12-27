import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, notFound, ok, requireWriter } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  isActive: z.boolean().optional(),
  label: z.string().trim().min(3).max(80).optional(),
});

/** PATCH /api/management/classes/[id] — update or deactivate a class safely. */
export async function PATCH(request: NextRequest, { params }: Context) {
  const { admin: actor, response } = await requireWriter("PATCH /api/management/classes/[id]");
  if (response) return response;

  try {
    const { id } = await params;
    const cls = await prisma.class.findUnique({ where: { id } });
    if (!cls) return notFound("Class not found.");

    const parsed = patchSchema.safeParse(await request.json());
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    if (parsed.data.isActive === false) {
      const pendingOds = await prisma.oDRequest.count({
        where: { classId: id, status: "PENDING_STAFF" },
      });
      if (pendingOds > 0) {
        return new Response(
          JSON.stringify({
            error: `Cannot deactivate class while ${pendingOds} OD request(s) remain in PENDING_STAFF.`,
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        );
      }
    }

    const updated = await prisma.class.update({
      where: { id },
      data: {
        ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
        ...(parsed.data.label ? { label: parsed.data.label } : {}),
      },
    });

    await recordAuditLog({
      action: parsed.data.isActive === false ? "CLASS_DEACTIVATED" : "CLASS_UPDATED",
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      metadata: { classId: id, label: updated.label, isActive: updated.isActive },
    });

    return ok(updated);
  } catch (error) {
    return handleError(error);
  }
}
