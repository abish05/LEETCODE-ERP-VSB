import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, ok, unauthorized } from "@/lib/api";
import { isValidAgentBearer } from "@/lib/attendance-agent-auth";
import {
  buildStatusLookup,
  buildStudentLookup,
  normalizeRows,
  type SourceAttendanceRow,
  type StatusMappingEntry,
} from "@/lib/attendance-normalize";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** Bounded so each request finishes well inside the function time limit. */
const MAX_ROWS_PER_BATCH = 1000;

const rowSchema = z.object({
  sourceEmployeeCode: z.string().trim().min(1).max(64),
  sourceName: z.string().trim().max(200).nullish(),
  sourceDepartment: z.string().trim().max(120).nullish(),
  attendanceDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  originalStatus: z.string().trim().max(16),
  firstPunch: z.string().trim().max(32).nullish(),
  lastPunch: z.string().trim().max(32).nullish(),
  deviceId: z.string().trim().max(64).nullish(),
  workedHours: z.string().trim().max(32).nullish(),
});

const bodySchema = z.object({
  jobId: z.string().min(1),
  claimToken: z.string().min(1),
  sequence: z.number().int().min(0),
  /** Total batches the agent intends to send; lets completion detect loss. */
  expectedBatches: z.number().int().min(1).optional(),
  reportedFetched: z.number().int().min(0).optional(),
  deviceErrors: z.number().int().min(0).optional(),
  rows: z.array(rowSchema).max(MAX_ROWS_PER_BATCH),
});

/**
 * POST /api/attendance/agent/batches — ingest one bounded batch into staging.
 *
 * Idempotent per (jobId, sequence): a retried push after a dropped connection
 * is accepted and ignored rather than double-counted.
 */
export async function POST(request: NextRequest) {
  if (!isValidAgentBearer(request.headers.get("authorization"))) {
    return unauthorized("Valid ATTENDANCE_AGENT_SECRET bearer token required.");
  }

  try {
    const parsed = bodySchema.safeParse(await request.json());
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten());
    }
    const body = parsed.data;

    const job = await prisma.attendanceSyncJob.findUnique({
      where: { id: body.jobId },
    });
    if (!job) return badRequest("Unknown sync job.");
    if (job.claimToken !== body.claimToken) {
      return unauthorized("Stale claim token — this job was reassigned.");
    }
    if (!["CLAIMED", "FETCHING"].includes(job.status)) {
      return badRequest(`Job is ${job.status} and no longer accepting batches.`);
    }

    const existing = await prisma.attendanceBatch.findUnique({
      where: { jobId_sequence: { jobId: job.id, sequence: body.sequence } },
    });
    if (existing) {
      return ok({ accepted: false, duplicateBatch: true, sequence: body.sequence });
    }

    const [mappings, students, priorHashes] = await Promise.all([
      prisma.attendanceStatusMapping.findMany(),
      prisma.user.findMany({
        // idCardNo is the biometric code the devices enrol people under;
        // registerNo only backs up those who have no card recorded yet.
        select: { id: true, registerNo: true, idCardNo: true },
      }),
      prisma.attendanceStagingRow.findMany({
        where: { jobId: job.id },
        select: { sourceRowHash: true },
      }),
    ]);

    const result = normalizeRows(body.rows as SourceAttendanceRow[], {
      statusLookup: buildStatusLookup(mappings as StatusMappingEntry[]),
      studentLookup: buildStudentLookup(students),
      seenHashes: new Set(priorHashes.map((r) => r.sourceRowHash)),
    });

    const persistable = result.outcomes.flatMap((o) =>
      o.kind === "mapped" || o.kind === "unmapped" ? [o.row] : [],
    );
    const byDate = new Map(body.rows.map((r) => [`${r.sourceEmployeeCode}|${r.attendanceDate}`, r]));

    // Device registry is discovered from the feed, so a newly installed eSSL
    // unit shows up by itself rather than going unnoticed.
    const deviceCounts = new Map<string, number>();
    for (const row of body.rows) {
      const id = row.deviceId?.trim();
      if (id) deviceCounts.set(id, (deviceCounts.get(id) ?? 0) + 1);
    }

    await prisma.$transaction([
      ...[...deviceCounts.entries()].map(([deviceId, count]) =>
        prisma.attendanceDevice.upsert({
          where: { deviceId },
          create: { deviceId, lastRowCount: count, totalRows: count },
          update: {
            lastSeenAt: new Date(),
            lastRowCount: count,
            totalRows: { increment: count },
          },
        }),
      ),
      prisma.attendanceBatch.create({
        data: {
          jobId: job.id,
          sequence: body.sequence,
          rowCount: body.rows.length,
        },
      }),
      prisma.attendanceStagingRow.createMany({
        data: persistable.map((row) => {
          const src = byDate.get(`${row.sourceEmployeeCode}|${row.attendanceDate}`);
          return {
            jobId: job.id,
            sourceEmployeeCode: row.sourceEmployeeCode,
            sourceName: src?.sourceName ?? null,
            sourceDepartment: src?.sourceDepartment ?? null,
            attendanceDate: new Date(`${row.attendanceDate}T00:00:00.000Z`),
            originalStatus: row.originalStatus,
            firstPunch: row.firstPunch,
            lastPunch: row.lastPunch,
            deviceId: row.deviceId,
            workedHours: src?.workedHours ?? null,
            sourceRowHash: row.sourceRowHash,
            userId: row.userId,
          };
        }),
        skipDuplicates: true,
      }),
      prisma.attendanceSyncJob.update({
        where: { id: job.id },
        data: {
          status: "FETCHING",
          lastHeartbeat: new Date(),
          ...(body.expectedBatches ? { expectedBatches: body.expectedBatches } : {}),
          totalFetched: { increment: body.rows.length },
          totalProcessed: { increment: result.counts.mapped + result.counts.unmapped },
          duplicatesSkipped: { increment: result.counts.duplicates },
          unmappedRecords: { increment: result.counts.unmapped },
          failedRecords: { increment: result.counts.failed },
          ...(body.deviceErrors ? { deviceErrors: { increment: body.deviceErrors } } : {}),
        },
      }),
    ]);

    return ok({
      accepted: true,
      sequence: body.sequence,
      counts: result.counts,
      unknownStatusCodes: result.unknownStatusCodes,
    });
  } catch (error) {
    return handleError(error);
  }
}
