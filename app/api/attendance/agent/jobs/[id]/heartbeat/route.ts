import type { NextRequest } from "next/server";

import { badRequest, handleError, ok, unauthorized } from "@/lib/api";
import { isValidAgentBearer } from "@/lib/attendance-agent-auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/attendance/agent/jobs/:id/heartbeat — "still working".
 * Without this, a job whose agent died would stay CLAIMED forever and block
 * the next sync for that range.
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
    const claimToken = request.headers.get("x-claim-token");
    if (!claimToken) return badRequest("x-claim-token header is required.");

    const updated = await prisma.attendanceSyncJob.updateMany({
      where: { id, claimToken, status: { in: ["CLAIMED", "FETCHING"] } },
      data: { lastHeartbeat: new Date() },
    });
    if (updated.count === 0) {
      return unauthorized("Stale claim token — this job was reassigned.");
    }

    return ok({ alive: true });
  } catch (error) {
    return handleError(error);
  }
}
