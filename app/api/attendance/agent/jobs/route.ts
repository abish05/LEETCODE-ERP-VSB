import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { handleError, ok, unauthorized } from "@/lib/api";
import { isValidAgentBearer } from "@/lib/attendance-agent-auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** A claimed job with no heartbeat for this long is treated as abandoned. */
const STALE_CLAIM_MS = 10 * 60_000;

/**
 * GET /api/attendance/agent/jobs — the on-campus agent claims the next job.
 *
 * Claiming is a conditional update, so two agents polling at once cannot take
 * the same job: whoever's UPDATE matches first wins and the other sees count 0.
 */
export async function GET(request: NextRequest) {
  if (!isValidAgentBearer(request.headers.get("authorization"))) {
    return unauthorized("Valid ATTENDANCE_AGENT_SECRET bearer token required.");
  }

  try {
    const hostname =
      request.headers.get("x-agent-hostname")?.slice(0, 120) ?? null;

    // Release jobs whose agent died mid-run so work is never stranded.
    await prisma.attendanceSyncJob.updateMany({
      where: {
        status: { in: ["CLAIMED", "FETCHING"] },
        lastHeartbeat: { lt: new Date(Date.now() - STALE_CLAIM_MS) },
      },
      data: { status: "PENDING", claimToken: null, claimedAt: null },
    });

    const next = await prisma.attendanceSyncJob.findFirst({
      where: { status: "PENDING" },
      orderBy: { startedAt: "asc" },
    });
    if (!next) return ok({ job: null });

    const claimToken = randomUUID();
    const claimed = await prisma.attendanceSyncJob.updateMany({
      where: { id: next.id, status: "PENDING" },
      data: {
        status: "CLAIMED",
        claimToken,
        claimedAt: new Date(),
        lastHeartbeat: new Date(),
        agentHostname: hostname,
      },
    });
    if (claimed.count === 0) return ok({ job: null });

    return ok({
      job: {
        id: next.id,
        claimToken,
        syncType: next.syncType,
        sourceKey: next.sourceKey,
        dateFrom: next.dateFrom.toISOString().slice(0, 10),
        dateTo: next.dateTo.toISOString().slice(0, 10),
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
