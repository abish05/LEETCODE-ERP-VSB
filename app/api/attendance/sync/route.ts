import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, ok } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { requirePermission } from "@/lib/permission-guard";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const ACTIVE = ["PENDING", "CLAIMED", "FETCHING", "VALIDATING", "PUBLISHING"] as const;

const bodySchema = z.object({
  syncType: z.enum(["TODAY", "YESTERDAY", "CUSTOM", "MONTHLY", "HISTORICAL", "INCREMENTAL"]),
  dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  sourceKey: z.string().trim().max(64).default("ETIMETRACKLITE"),
});

/** IST day boundaries — the college's own calendar day, not UTC's. */
function istToday(offsetDays = 0): string {
  const now = new Date(Date.now() + 5.5 * 3600_000);
  now.setUTCDate(now.getUTCDate() + offsetDays);
  return now.toISOString().slice(0, 10);
}

function resolveRange(input: z.infer<typeof bodySchema>): { from: string; to: string } | null {
  switch (input.syncType) {
    case "TODAY":
      return { from: istToday(), to: istToday() };
    case "YESTERDAY":
      return { from: istToday(-1), to: istToday(-1) };
    case "MONTHLY": {
      const anchor = input.dateFrom ?? istToday();
      const [y, m] = anchor.split("-").map(Number);
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      return { from: `${anchor.slice(0, 7)}-01`, to: `${anchor.slice(0, 7)}-${String(last).padStart(2, "0")}` };
    }
    default:
      if (!input.dateFrom || !input.dateTo) return null;
      return { from: input.dateFrom, to: input.dateTo };
  }
}

/**
 * POST /api/attendance/sync — SYNC ENTIRE COLLEGE.
 *
 * Only queues the job. The on-campus agent does the Oracle read and pushes
 * batches back, so this request stays small and the work survives beyond any
 * one serverless invocation.
 */
export async function POST(request: NextRequest) {
  const { admin, response } = await requirePermission("attendance.sync_execute", {
    minScope: "INSTITUTION",
    resource: "POST /api/attendance/sync",
  });
  if (response) return response;

  try {
    const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten());
    }

    const range = resolveRange(parsed.data);
    if (!range) {
      return badRequest("dateFrom and dateTo are required for this synchronization type.");
    }
    if (range.from > range.to) {
      return badRequest("dateFrom must not be after dateTo.");
    }

    const from = new Date(`${range.from}T00:00:00.000Z`);
    const to = new Date(`${range.to}T00:00:00.000Z`);

    // Overlapping runs for the same source would race each other to publish.
    const clash = await prisma.attendanceSyncJob.findFirst({
      where: {
        sourceKey: parsed.data.sourceKey,
        status: { in: [...ACTIVE] },
        dateFrom: { lte: to },
        dateTo: { gte: from },
      },
      select: { id: true, status: true, dateFrom: true, dateTo: true },
    });
    if (clash) {
      return badRequest(
        `A synchronization for ${clash.dateFrom.toISOString().slice(0, 10)} → ${clash.dateTo
          .toISOString()
          .slice(0, 10)} is already ${clash.status}. Wait for it to finish.`,
        { conflictingJobId: clash.id },
      );
    }

    const job = await prisma.attendanceSyncJob.create({
      data: {
        syncType: parsed.data.syncType,
        sourceKey: parsed.data.sourceKey,
        dateFrom: from,
        dateTo: to,
        requestedById: admin.id,
        requestedByEmail: admin.email,
      },
    });

    await recordAuditLog({
      action: "SETTINGS_UPDATED",
      actorId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      metadata: {
        event: "ATTENDANCE_SYNC_REQUESTED",
        jobId: job.id,
        syncType: parsed.data.syncType,
        dateFrom: range.from,
        dateTo: range.to,
      },
    });

    return ok({
      jobId: job.id,
      status: job.status,
      dateFrom: range.from,
      dateTo: range.to,
      message:
        "Synchronization queued. The campus attendance agent will collect records from the central source.",
    });
  } catch (error) {
    return handleError(error);
  }
}

/** GET /api/attendance/sync — recent runs + whether the agent is alive. */
export async function GET() {
  const { response } = await requirePermission("attendance.read", {
    resource: "GET /api/attendance/sync",
  });
  if (response) return response;

  try {
    const [jobs, unmappedCodes] = await Promise.all([
      prisma.attendanceSyncJob.findMany({
        orderBy: { startedAt: "desc" },
        take: 20,
        include: { requestedBy: { select: { name: true, email: true } } },
      }),
      prisma.attendanceStatusMapping.count({ where: { isUnmapped: true } }),
    ]);

    const active = jobs.find((j) =>
      (ACTIVE as readonly string[]).includes(j.status),
    );

    return ok({
      active: active
        ? {
            id: active.id,
            status: active.status,
            lastHeartbeat: active.lastHeartbeat?.toISOString() ?? null,
            agentHostname: active.agentHostname,
          }
        : null,
      unmappedStatusCodes: unmappedCodes,
      jobs: jobs.map((job) => ({
        id: job.id,
        status: job.status,
        syncType: job.syncType,
        dateFrom: job.dateFrom.toISOString().slice(0, 10),
        dateTo: job.dateTo.toISOString().slice(0, 10),
        requestedBy: job.requestedBy?.name ?? job.requestedByEmail ?? "—",
        startedAt: job.startedAt.toISOString(),
        finishedAt: job.finishedAt?.toISOString() ?? null,
        durationMs: job.durationMs,
        totalFetched: job.totalFetched,
        totalProcessed: job.totalProcessed,
        totalPublished: job.totalPublished,
        duplicatesSkipped: job.duplicatesSkipped,
        unmappedRecords: job.unmappedRecords,
        failedRecords: job.failedRecords,
        deviceErrors: job.deviceErrors,
        errorSummary: job.errorSummary,
        message: job.message,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}
