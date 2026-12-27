import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, forbidden, handleError, notFound, ok } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { inferHostingProvider, validateDeploymentUrlSyntax } from "@/lib/ssrf";
import { requireStudent } from "@/lib/student-auth";

export const dynamic = "force-dynamic";

/** GET /api/student/deployments — student's own deployments + recent checks. */
export async function GET() {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const deployments = await prisma.projectDeployment.findMany({
      where: { project: { ownerId: student.userId } },
      orderBy: { updatedAt: "desc" },
      include: {
        project: { select: { id: true, title: true, status: true } },
        checks: {
          orderBy: { checkedAt: "desc" },
          take: 10,
          select: {
            id: true,
            checkedAt: true,
            reachable: true,
            statusCode: true,
            latencyMs: true,
            safeErrorCategory: true,
          },
        },
      },
    });

    return ok({
      deployments: deployments.map((d) => ({
        ...d,
        lastCheckedAt: d.lastCheckedAt?.toISOString() ?? null,
        createdAt: d.createdAt.toISOString(),
        updatedAt: d.updatedAt.toISOString(),
        checks: d.checks.map((c) => ({ ...c, checkedAt: c.checkedAt.toISOString() })),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

const createSchema = z.object({
  projectId: z.string().min(1),
  url: z.string().trim().min(8).max(400),
});

/** POST /api/student/deployments — registers an SSRF-validated HTTPS deployment URL. */
export async function POST(request: NextRequest) {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const parsed = createSchema.safeParse(await request.json());
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const project = await prisma.studentProject.findUnique({
      where: { id: parsed.data.projectId },
    });
    if (!project) return notFound("Project not found.");
    if (project.ownerId !== student.userId) {
      return forbidden("You can only register deployments for your own projects.");
    }

    const check = validateDeploymentUrlSyntax(parsed.data.url, { allowHttp: false });
    if (!check.ok) {
      return badRequest(
        `URL rejected by security policy (${check.reason}). Provide a public HTTPS URL.`,
      );
    }

    const provider = inferHostingProvider(check.url.toString());
    const deployment = await prisma.projectDeployment.create({
      data: {
        projectId: project.id,
        url: check.url.toString(),
        provider,
        state: "URL_SUBMITTED",
      },
    });

    await recordAuditLog({
      action: "DEPLOYMENT_REGISTERED",
      targetEmail: student.verifiedEmail,
      metadata: {
        deploymentId: deployment.id,
        projectId: project.id,
        provider,
      },
    });

    return ok({ id: deployment.id, state: deployment.state, provider }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
