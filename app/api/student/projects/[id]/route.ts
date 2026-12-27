import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { z } from "zod";

import { badRequest, forbidden, handleError, notFound, ok } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { inferHostingProvider, validateDeploymentUrlSyntax } from "@/lib/ssrf";
import { safeUrlOrNull } from "@/lib/student-activation";
import { requireStudent } from "@/lib/student-auth";
import { canTransitionProject } from "@/lib/workflows";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  title: z.string().trim().min(3).max(160).optional(),
  summary: z.string().trim().min(10).max(2000).optional(),
  repoUrl: z.string().trim().max(300).optional().or(z.literal("")),
  deploymentUrl: z.string().trim().max(400).optional().or(z.literal("")),
  techStack: z.array(z.string().trim().min(1).max(40)).max(25).optional(),
  action: z.enum(["SAVE", "SUBMIT", "RESUBMIT", "ARCHIVE"]).default("SAVE"),
});

/** PATCH /api/student/projects/[id] — owner-only update, submit, resubmit, archive. */
export async function PATCH(request: NextRequest, { params }: Context) {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const { id } = await params;
    const project = await prisma.studentProject.findUnique({ where: { id } });
    if (!project) return notFound("Project not found.");
    if (project.ownerId !== student.userId) {
      return forbidden("You can only modify your own projects.");
    }

    const parsed = patchSchema.safeParse(await request.json());
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const { action } = parsed.data;
    let nextStatus = project.status;

    if (action === "SUBMIT") {
      if (!canTransitionProject(project.status, "SUBMITTED")) {
        return badRequest(`Cannot submit project in status ${project.status}.`);
      }
      nextStatus = "SUBMITTED";
    } else if (action === "RESUBMIT") {
      if (!canTransitionProject(project.status, "RESUBMITTED")) {
        return badRequest(`Cannot resubmit project in status ${project.status}.`);
      }
      nextStatus = "RESUBMITTED";
    } else if (action === "ARCHIVE") {
      if (!canTransitionProject(project.status, "ARCHIVED")) {
        return badRequest(`Cannot archive project in status ${project.status}.`);
      }
      nextStatus = "ARCHIVED";
    } else if (
      project.status !== "DRAFT" &&
      project.status !== "CHANGES_REQUESTED"
    ) {
      return badRequest(
        `Project in status ${project.status} cannot be edited directly.`,
      );
    }

    const repoUrl =
      parsed.data.repoUrl !== undefined
        ? parsed.data.repoUrl
          ? safeUrlOrNull(parsed.data.repoUrl)
          : null
        : project.repoUrl;

    let deploymentUrl = project.deploymentUrl;
    let hostingProvider = project.hostingProvider;
    if (parsed.data.deploymentUrl !== undefined) {
      if (!parsed.data.deploymentUrl) {
        deploymentUrl = null;
        hostingProvider = null;
      } else {
        const check = validateDeploymentUrlSyntax(parsed.data.deploymentUrl, {
          allowHttp: false,
        });
        if (!check.ok) {
          return badRequest(
            `Deployment URL rejected (${check.reason}). Use a public HTTPS URL.`,
          );
        }
        deploymentUrl = check.url.toString();
        hostingProvider = inferHostingProvider(deploymentUrl);
      }
    }

    const nextVersion = project.version + 1;
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.studentProject.update({
        where: { id },
        data: {
          title: parsed.data.title ?? project.title,
          summary: parsed.data.summary ?? project.summary,
          techStack: parsed.data.techStack ?? project.techStack,
          repoUrl,
          deploymentUrl,
          hostingProvider,
          status: nextStatus,
          version: nextVersion,
          ...(nextStatus === "SUBMITTED" || nextStatus === "RESUBMITTED"
            ? { submittedAt: new Date() }
            : {}),
        },
      });

      await tx.projectRevision.create({
        data: {
          projectId: id,
          version: nextVersion,
          event: action,
          actorUserId: student.userId,
          snapshot: {
            title: row.title,
            summary: row.summary,
            repoUrl: row.repoUrl,
            deploymentUrl: row.deploymentUrl,
            status: row.status,
          } as Prisma.InputJsonValue,
        },
      });

      // Keep project_deployments synchronized when student updates deploymentUrl.
      if (deploymentUrl && deploymentUrl !== project.deploymentUrl) {
        const existingDep = await tx.projectDeployment.findFirst({
          where: { projectId: id },
          orderBy: { createdAt: "desc" },
        });
        if (existingDep) {
          await tx.projectDeployment.update({
            where: { id: existingDep.id },
            data: {
              url: deploymentUrl,
              provider: hostingProvider ?? "OTHER",
              state: "URL_SUBMITTED",
              lastCheckedAt: null,
              lastStatusCode: null,
              lastLatencyMs: null,
              safeErrorCategory: null,
              consecutiveFailures: 0,
            },
          });
        } else {
          await tx.projectDeployment.create({
            data: {
              projectId: id,
              url: deploymentUrl,
              provider: hostingProvider ?? "OTHER",
              state: "URL_SUBMITTED",
            },
          });
        }
        await tx.projectVerification.upsert({
          where: {
            projectId_dimension: { projectId: id, dimension: "URL_SUBMITTED" },
          },
          create: {
            projectId: id,
            dimension: "URL_SUBMITTED",
            source: "STUDENT_SUBMITTED",
            verified: true,
            note: "Deployment URL updated by student (not yet checked).",
          },
          update: {
            source: "STUDENT_SUBMITTED",
            verified: true,
            note: "Deployment URL updated by student (not yet checked).",
            verifiedAt: new Date(),
          },
        });
      }

      return row;
    });

    if (action === "SUBMIT" || action === "RESUBMIT") {
      await recordAuditLog({
        action: "PROJECT_SUBMITTED",
        targetEmail: student.verifiedEmail,
        metadata: { projectId: id, userId: student.userId, action },
      });
    }

    return ok({ id: updated.id, status: updated.status, version: updated.version });
  } catch (error) {
    return handleError(error);
  }
}
