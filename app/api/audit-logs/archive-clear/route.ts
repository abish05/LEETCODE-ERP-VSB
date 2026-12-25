import type { NextRequest } from "next/server";
import type { AuditAction, Prisma } from "@prisma/client";
import { z } from "zod";

import { badRequest, handleError, ok, requireSuperAdmin } from "@/lib/api";
import { getRequestMetadata } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { ALLOWED_AUDIT_ACTIONS } from "../route";

export const dynamic = "force-dynamic";

const CONFIRMATION_PHRASE = "ARCHIVE AND CLEAR AUDIT LOGS";

const archiveClearSchema = z.object({
  confirmation: z.string().trim(),
  reason: z
    .string()
    .trim()
    .min(5, "Please provide a brief reason (at least 5 characters).")
    .max(500),
  /** Optional filter — if omitted, archives and clears all existing audit rows. */
  beforeDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "beforeDate must be YYYY-MM-DD")
    .optional(),
  action: z.string().trim().optional(),
});

/**
 * POST /api/audit-logs/archive-clear — SUPER_ADMIN ONLY.
 *
 * Atomically:
 *  1. Snapshots matching `audit_logs` records into durable `audit_archives`.
 *  2. Deletes ONLY those exact snapshotted IDs from `audit_logs`.
 *  3. Writes a permanent `AUDIT_ARCHIVED_AND_CLEARED` security event referencing
 *     the created archive ID.
 *
 * Never silently deletes audit history.
 */
export async function POST(request: NextRequest) {
  const { admin: actor, response } = await requireSuperAdmin(
    "POST /api/audit-logs/archive-clear",
  );
  if (response) return response;

  try {
    const parsed = archiveClearSchema.safeParse(await request.json());
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten());
    }

    const { confirmation, reason, beforeDate, action } = parsed.data;

    if (confirmation !== CONFIRMATION_PHRASE) {
      return badRequest(
        `Confirmation mismatch. Type "${CONFIRMATION_PHRASE}" exactly to proceed.`,
      );
    }

    const where: Prisma.AuditLogWhereInput = {
      ...(beforeDate
        ? { createdAt: { lte: new Date(`${beforeDate}T23:59:59.999Z`) } }
        : {}),
      ...(action && action !== "all" && ALLOWED_AUDIT_ACTIONS.has(action)
        ? { action: action as AuditAction }
        : {}),
    };

    const { ipAddress, userAgent } = await getRequestMetadata();

    const result = await prisma.$transaction(async (tx) => {
      const records = await tx.auditLog.findMany({
        where,
        orderBy: { createdAt: "asc" },
      });

      if (records.length === 0) {
        return { archived: 0, archiveId: null };
      }

      const serialized = records.map((r) => ({
        id: r.id,
        action: r.action,
        actorId: r.actorId,
        actorEmail: r.actorEmail,
        actorRole: r.actorRole,
        targetAdminId: r.targetAdminId,
        targetEmail: r.targetEmail,
        metadata: r.metadata,
        ipAddress: r.ipAddress,
        userAgent: r.userAgent,
        createdAt: r.createdAt.toISOString(),
      }));

      const archive = await tx.auditArchive.create({
        data: {
          clearedById: actor.id,
          clearedByEmail: actor.email,
          clearedByRole: actor.role,
          reason,
          recordCount: records.length,
          filterSummary: {
            beforeDate: beforeDate ?? null,
            action: action && action !== "all" ? action : null,
          } as Prisma.InputJsonValue,
          archivedRecords: serialized as unknown as Prisma.InputJsonValue,
          ipAddress,
          userAgent,
        },
        select: { id: true, archivedAt: true, recordCount: true },
      });

      const idsToDelete = records.map((r) => r.id);
      const deleted = await tx.auditLog.deleteMany({
        where: { id: { in: idsToDelete } },
      });

      await tx.auditLog.create({
        data: {
          action: "AUDIT_ARCHIVED_AND_CLEARED",
          actorId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          metadata: {
            archiveId: archive.id,
            archivedCount: deleted.count,
            reason,
            beforeDate: beforeDate ?? null,
            actionFilter: action && action !== "all" ? action : null,
          } as Prisma.InputJsonValue,
          ipAddress,
          userAgent,
        },
      });

      return {
        archived: deleted.count,
        archiveId: archive.id,
        archivedAt: archive.archivedAt.toISOString(),
      };
    });

    if (result.archived === 0) {
      return badRequest("No audit records matched the archive criteria.");
    }

    return ok(result);
  } catch (error) {
    return handleError(error);
  }
}
