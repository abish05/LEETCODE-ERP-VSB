import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

import { handleError, ok, unauthorized } from "@/lib/api";
import { checkDeploymentReachability } from "@/lib/deployment-monitor";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function validCronBearer(header: string): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || !header.startsWith("Bearer ")) return false;
  const a = Buffer.from(header.slice(7).trim());
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * POST /api/jobs/run — CRON_SECRET-protected background job endpoint.
 * Executes a bounded batch of SSRF-safe deployment reachability checks.
 */
export async function POST(request: NextRequest) {
  if (!validCronBearer(request.headers.get("authorization") ?? "")) {
    return unauthorized("Valid CRON_SECRET bearer token required.");
  }

  try {
    const stale = await prisma.projectDeployment.findMany({
      orderBy: [{ lastCheckedAt: "asc" }],
      take: 25,
    });

    let checked = 0;
    let reachableCount = 0;
    let downCount = 0;

    for (const d of stale) {
      const outcome = await checkDeploymentReachability(d.url);
      const now = new Date();
      const nextFailures = outcome.reachable ? 0 : d.consecutiveFailures + 1;
      // Preserve FACULTY_APPROVED even across transient outages; health check
      // metrics and consecutiveFailures still record the exact probe outcome.
      const nextState =
        d.state === "FACULTY_APPROVED"
          ? d.state
          : outcome.reachable
            ? d.state === "DEPLOYMENT_VERIFIED" || d.state === "REPOSITORY_VERIFIED"
              ? d.state
              : "URL_REACHABLE"
            : "DEPLOYMENT_DOWN";

      await prisma.$transaction([
        prisma.projectDeployment.update({
          where: { id: d.id },
          data: {
            state: nextState,
            lastCheckedAt: now,
            lastStatusCode: outcome.statusCode,
            lastLatencyMs: outcome.latencyMs,
            safeErrorCategory: outcome.safeErrorCategory,
            consecutiveFailures: nextFailures,
          },
        }),
        prisma.deploymentHealthCheck.create({
          data: {
            deploymentId: d.id,
            checkedAt: now,
            reachable: outcome.reachable,
            statusCode: outcome.statusCode,
            latencyMs: outcome.latencyMs,
            safeErrorCategory: outcome.safeErrorCategory,
          },
        }),
      ]);

      checked++;
      if (outcome.reachable) reachableCount++;
      else downCount++;
    }

    return ok({ checked, reachableCount, downCount });
  } catch (error) {
    return handleError(error);
  }
}
