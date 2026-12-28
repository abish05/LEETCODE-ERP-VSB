import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, ok, unauthorized } from "@/lib/api";
import { isValidAgentBearer } from "@/lib/attendance-agent-auth";
import {
  buildPublicationPlan,
  type PublicationCandidate,
} from "@/lib/attendance-publish";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const bodySchema = z.object({
  claimToken: z.string().min(1),
  /** Set when the agent itself failed (Oracle down, query error, …). */
  failed: z.boolean().optional(),
  errorSummary: z.string().trim().max(2000).optional(),
  reportedFetched: z.number().int().min(0).optional(),
  expectedBatches: z.number().int().min(0).optional(),
});

/**
 * POST /api/attendance/agent/jobs/:id/complete
 *
 * The agent has finished reading the source. Everything from here is server
 * side: validate what arrived, and either publish the whole range atomically
 * or publish nothing at all. A partial fetch never replaces good data.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!isValidAgentBearer(request.headers.get("authorization"))) {
    return unauthorized("Valid ATTENDANCE_AGENT_SECRET bearer token required.");
  }

  try {
    const { id } = await params;
    const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten());
    }
    const body = parsed.data;

    const job = await prisma.attendanceSyncJob.findUnique({ where: { id } });
    if (!job) return badRequest("Unknown sync job.");
    if (job.claimToken !== body.claimToken) {
      return unauthorized("Stale claim token — this job was reassigned.");
    }

    // Agent-side failure: record it, publish nothing.
    if (body.failed) {
      await prisma.attendanceSyncJob.update({
        where: { id },
        data: {
          status: "FAILED",
          finishedAt: new Date(),
          durationMs: Date.now() - job.startedAt.getTime(),
          errorSummary: body.errorSummary ?? "Agent reported failure.",
          message: "Synchronization failed. Previously published attendance is unchanged.",
        },
      });
      return ok({ published: false, status: "FAILED" });
    }

    await prisma.attendanceSyncJob.update({
      where: { id },
      data: { status: "VALIDATING", lastHeartbeat: new Date() },
    });

    const [receivedBatches, staging] = await Promise.all([
      prisma.attendanceBatch.count({ where: { jobId: id } }),
      prisma.attendanceStagingRow.findMany({
        where: { jobId: id },
        include: { user: { select: { department: true } } },
      }),
    ]);

    const mappings = await prisma.attendanceStatusMapping.findMany();
    const statusByCode = new Map(
      mappings.map((m) => [m.sourceCode.trim().toUpperCase(), m]),
    );

    const candidates: PublicationCandidate[] = staging.map((row) => {
      const mapping = statusByCode.get(row.originalStatus.trim().toUpperCase());
      return {
        sourceEmployeeCode: row.sourceEmployeeCode,
        attendanceDate: row.attendanceDate.toISOString().slice(0, 10),
        originalStatus: row.originalStatus,
        normalizedStatus:
          mapping && !mapping.isUnmapped ? mapping.normalizedStatus : "UNMAPPED",
        userId: row.userId,
        sourceRowHash: row.sourceRowHash,
        firstPunch: row.firstPunch,
        lastPunch: row.lastPunch,
        deviceId: row.deviceId,
        department: row.user?.department ?? row.sourceDepartment ?? "UNKNOWN",
      };
    });

    const plan = buildPublicationPlan({
      jobId: id,
      dateFrom: job.dateFrom.toISOString().slice(0, 10),
      dateTo: job.dateTo.toISOString().slice(0, 10),
      expectedBatches: body.expectedBatches ?? job.expectedBatches ?? receivedBatches,
      receivedBatches,
      reportedFetched: body.reportedFetched ?? job.totalFetched,
      candidates,
      failedRecords: job.failedRecords,
      deviceErrors: job.deviceErrors,
    });

    if (!plan.ok) {
      await prisma.attendanceSyncJob.update({
        where: { id },
        data: {
          status: "FAILED",
          finishedAt: new Date(),
          durationMs: Date.now() - job.startedAt.getTime(),
          errorSummary: plan.reason,
          message: "Nothing published. Previously published attendance is unchanged.",
        },
      });
      return ok({ published: false, status: "FAILED", reason: plan.reason, code: plan.code });
    }

    // Approved ODs covering the published range, so an authorised absence is
    // not reported as a plain absence. The source punch is never overwritten.
    const approvedOds = await prisma.oDRequest.findMany({
      where: {
        status: "APPROVED",
        startAt: { lte: new Date(`${plan.dateTo}T23:59:59.999Z`) },
        endAt: { gte: new Date(`${plan.dateFrom}T00:00:00.000Z`) },
      },
      select: {
        id: true,
        studentId: true,
        startAt: true,
        endAt: true,
        participants: { select: { userId: true } },
      },
    });

    // Covers the requesting student and every listed participant.
    const odCover: Array<{ id: string; userIds: Set<string>; from: number; to: number }> =
      approvedOds.map((od) => ({
        id: od.id,
        userIds: new Set([od.studentId, ...od.participants.map((p) => p.userId)]),
        from: od.startAt.getTime(),
        to: od.endAt.getTime(),
      }));

    function odFor(userId: string, date: string): string | null {
      // Midday probe: an OD spanning any part of the day covers that day.
      const t = new Date(`${date}T12:00:00.000Z`).getTime();
      for (const od of odCover) {
        if (od.userIds.has(userId) && od.from <= t && od.to >= t) return od.id;
      }
      return null;
    }

    await prisma.attendanceSyncJob.update({
      where: { id },
      data: { status: "PUBLISHING", lastHeartbeat: new Date() },
    });

    // Atomic: the whole range lands or none of it does.
    const CHUNK = 500;
    await prisma.$transaction(
      async (tx) => {
        for (let i = 0; i < plan.rows.length; i += CHUNK) {
          const slice = plan.rows.slice(i, i + CHUNK);
          for (const row of slice) {
            const odRequestId = row.userId ? odFor(row.userId, row.attendanceDate) : null;
            const data = {
              originalStatus: row.originalStatus,
              normalizedStatus: row.normalizedStatus,
              firstPunch: row.firstPunch,
              lastPunch: row.lastPunch,
              deviceId: row.deviceId,
              department: row.department,
              odRequestId,
              publishedByJobId: id,
              publishedAt: new Date(),
            };
            await tx.attendanceDaily.upsert({
              where: {
                userId_date: {
                  userId: row.userId as string,
                  date: new Date(`${row.attendanceDate}T00:00:00.000Z`),
                },
              },
              create: {
                userId: row.userId as string,
                date: new Date(`${row.attendanceDate}T00:00:00.000Z`),
                ...data,
              },
              update: data,
            });
          }
        }
      },
      { timeout: 50_000, maxWait: 10_000 },
    );

    const finished = await prisma.attendanceSyncJob.update({
      where: { id },
      data: {
        status: plan.unmappedCount > 0 || plan.skippedUnresolved > 0 ? "PARTIAL" : "SUCCESS",
        totalPublished: plan.rows.length,
        finishedAt: new Date(),
        durationMs: Date.now() - job.startedAt.getTime(),
        message: `Published ${plan.rows.length} record(s) for ${plan.dateFrom} → ${plan.dateTo}.`,
      },
    });

    await recordAuditLog({
      action: "SETTINGS_UPDATED",
      actorId: job.requestedById ?? undefined,
      actorEmail: job.requestedByEmail ?? "attendance-agent",
      metadata: {
        event: "ATTENDANCE_PUBLISHED",
        jobId: id,
        dateFrom: plan.dateFrom,
        dateTo: plan.dateTo,
        published: plan.rows.length,
        unmapped: plan.unmappedCount,
        unresolvedStudents: plan.skippedUnresolved,
      },
    });

    return ok({
      published: true,
      status: finished.status,
      rows: plan.rows.length,
      unmapped: plan.unmappedCount,
      unresolvedStudents: plan.skippedUnresolved,
    });
  } catch (error) {
    return handleError(error);
  }
}
