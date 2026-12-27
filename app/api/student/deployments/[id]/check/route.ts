import type { NextRequest } from "next/server";

import { forbidden, handleError, notFound, ok } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { checkDeploymentReachability } from "@/lib/deployment-monitor";
import { prisma } from "@/lib/prisma";
import { requireStudent } from "@/lib/student-auth";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/**
 * POST /api/student/deployments/[id]/check
 * Runs a single SSRF-safe reachability check for the student's own deployment.
 * Keeps `FACULTY_APPROVED` distinct from `URL_REACHABLE`!
 */
export async function POST(_request: NextRequest, { params }: Context) {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const { id } = await params;
    const deployment = await prisma.projectDeployment.findUnique({
      where: { id },
      include: { project: { select: { ownerId: true, id: true } } },
    });
    if (!deployment) return notFound("Deployment not found.");
    if (deployment.project.ownerId !== student.userId) {
      return forbidden("You can only check your own deployments.");
    }

    const result = await checkDeploymentReachability(deployment.url);
    const now = new Date();
    const nextFailures = result.reachable ? 0 : deployment.consecutiveFailures + 1;

    // Never downgrade FACULTY_APPROVED (even on a transient outage), and never
    // promote URL_REACHABLE to FACULTY_APPROVED automatically.
    const nextState =
      deployment.state === "FACULTY_APPROVED"
        ? deployment.state
        : result.reachable
          ? deployment.state === "DEPLOYMENT_VERIFIED" ||
            deployment.state === "REPOSITORY_VERIFIED"
            ? deployment.state
            : "URL_REACHABLE"
          : "DEPLOYMENT_DOWN";

    await prisma.$transaction([
      prisma.projectDeployment.update({
        where: { id },
        data: {
          state: nextState,
          lastCheckedAt: now,
          lastStatusCode: result.statusCode,
          lastLatencyMs: result.latencyMs,
          safeErrorCategory: result.safeErrorCategory,
          consecutiveFailures: nextFailures,
        },
      }),
      prisma.deploymentHealthCheck.create({
        data: {
          deploymentId: id,
          checkedAt: now,
          reachable: result.reachable,
          statusCode: result.statusCode,
          latencyMs: result.latencyMs,
          safeErrorCategory: result.safeErrorCategory,
        },
      }),
    ]);

    await recordAuditLog({
      action: "DEPLOYMENT_CHECKED",
      targetEmail: student.verifiedEmail,
      metadata: {
        deploymentId: id,
        reachable: result.reachable,
        statusCode: result.statusCode,
        errorCategory: result.safeErrorCategory,
      },
    });

    return ok({
      id,
      state: nextState,
      ...result,
      checkedAt: now.toISOString(),
    });
  } catch (error) {
    return handleError(error);
  }
}
