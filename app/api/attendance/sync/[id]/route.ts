import type { NextRequest } from "next/server";

import { handleError, notFound, ok } from "@/lib/api";
import { requirePermission } from "@/lib/permission-guard";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** GET /api/attendance/sync/:id — live progress for one run. */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { response } = await requirePermission("attendance.read", {
    resource: "GET /api/attendance/sync/[id]",
  });
  if (response) return response;

  try {
    const { id } = await params;
    const job = await prisma.attendanceSyncJob.findUnique({
      where: { id },
      include: { requestedBy: { select: { name: true, email: true } } },
    });
    if (!job) return notFound("Synchronization job not found.");

    const [batches, unresolved, unknownCodes] = await Promise.all([
      prisma.attendanceBatch.count({ where: { jobId: id } }),
      prisma.attendanceStagingRow.count({ where: { jobId: id, userId: null } }),
      prisma.attendanceStagingRow.findMany({
        where: { jobId: id },
        distinct: ["originalStatus"],
        select: { originalStatus: true },
        take: 50,
      }),
    ]);

    const mappings = await prisma.attendanceStatusMapping.findMany({
      where: { isUnmapped: true },
      select: { sourceCode: true },
    });
    const unmappedSet = new Set(mappings.map((m) => m.sourceCode.toUpperCase()));

    return ok({
      id: job.id,
      status: job.status,
      syncType: job.syncType,
      dateFrom: job.dateFrom.toISOString().slice(0, 10),
      dateTo: job.dateTo.toISOString().slice(0, 10),
      requestedBy: job.requestedBy?.name ?? job.requestedByEmail ?? "—",
      agentHostname: job.agentHostname,
      startedAt: job.startedAt.toISOString(),
      finishedAt: job.finishedAt?.toISOString() ?? null,
      lastHeartbeat: job.lastHeartbeat?.toISOString() ?? null,
      durationMs: job.durationMs,
      counters: {
        batchesReceived: batches,
        expectedBatches: job.expectedBatches,
        totalFetched: job.totalFetched,
        totalProcessed: job.totalProcessed,
        totalPublished: job.totalPublished,
        duplicatesSkipped: job.duplicatesSkipped,
        unmappedRecords: job.unmappedRecords,
        unresolvedStudents: unresolved,
        failedRecords: job.failedRecords,
        deviceErrors: job.deviceErrors,
      },
      /** Codes seen in this run that still have no confirmed mapping. */
      needsMapping: unknownCodes
        .map((r) => r.originalStatus)
        .filter((code) => unmappedSet.has(code.toUpperCase())),
      errorSummary: job.errorSummary,
      message: job.message,
    });
  } catch (error) {
    return handleError(error);
  }
}
