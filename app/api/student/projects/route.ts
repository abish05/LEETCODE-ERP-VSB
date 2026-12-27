import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { z } from "zod";

import { badRequest, handleError, ok } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { inferHostingProvider, validateDeploymentUrlSyntax } from "@/lib/ssrf";
import { safeUrlOrNull } from "@/lib/student-activation";
import { requireStudent } from "@/lib/student-auth";

export const dynamic = "force-dynamic";

/** GET /api/student/projects — projects owned by or joined by the student. */
export async function GET() {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const projects = await prisma.studentProject.findMany({
      where: {
        OR: [
          { ownerId: student.userId },
          { members: { some: { userId: student.userId } } },
        ],
      },
      orderBy: { updatedAt: "desc" },
      include: {
        members: {
          include: {
            user: { select: { id: true, registerNo: true, name: true } },
          },
        },
        mentor: { select: { id: true, name: true, email: true } },
        verifications: { select: { dimension: true, source: true, verified: true } },
        deployments: {
          select: { id: true, url: true, state: true, provider: true, lastCheckedAt: true },
        },
        revisions: {
          orderBy: { version: "desc" },
          take: 10,
          select: { id: true, version: true, event: true, comment: true, createdAt: true },
        },
      },
    });

    return ok({
      projects: projects.map((p) => ({
        ...p,
        startedAt: p.startedAt?.toISOString() ?? null,
        completedAt: p.completedAt?.toISOString() ?? null,
        submittedAt: p.submittedAt?.toISOString() ?? null,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
        deployments: p.deployments.map((d) => ({
          ...d,
          lastCheckedAt: d.lastCheckedAt?.toISOString() ?? null,
        })),
        revisions: p.revisions.map((r) => ({
          ...r,
          createdAt: r.createdAt.toISOString(),
        })),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

const createProjectSchema = z.object({
  title: z.string().trim().min(3).max(160),
  category: z.string().trim().min(2).max(60),
  summary: z.string().trim().min(10).max(2000),
  problemStatement: z.string().trim().max(1500).optional(),
  useCase: z.string().trim().max(1000).optional(),
  targetUsers: z.string().trim().max(500).optional(),
  techStack: z.array(z.string().trim().min(1).max(40)).max(25).default([]),
  repoUrl: z.string().trim().max(300).optional().or(z.literal("")),
  deploymentUrl: z.string().trim().max(400).optional().or(z.literal("")),
  isTeam: z.boolean().default(false),
  submitNow: z.boolean().default(false),
});

/** POST /api/student/projects — creates a project (DRAFT or SUBMITTED). */
export async function POST(request: NextRequest) {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const parsed = createProjectSchema.safeParse(await request.json());
    if (!parsed.success) {
      const flat = parsed.error.flatten();
      const fieldSummary = Object.entries(flat.fieldErrors)
        .map(([field, msgs]) => `${field}: ${(msgs ?? []).join(", ")}`)
        .filter(Boolean)
        .join(" · ");
      return badRequest(
        fieldSummary ? `Validation failed — ${fieldSummary}` : "Validation failed",
        flat,
      );
    }

    const data = parsed.data;
    const repoUrl = data.repoUrl ? safeUrlOrNull(data.repoUrl) : null;
    if (data.repoUrl && !repoUrl) {
      return badRequest("Invalid repository URL.");
    }

    let deploymentUrl: string | null = null;
    let hostingProvider: "VERCEL" | "RENDER" | "NETLIFY" | "AWS" | "OTHER" | null = null;
    if (data.deploymentUrl) {
      const check = validateDeploymentUrlSyntax(data.deploymentUrl, { allowHttp: false });
      if (!check.ok) {
        return badRequest(`Deployment URL rejected (${check.reason}). Use a public HTTPS URL.`);
      }
      deploymentUrl = check.url.toString();
      hostingProvider = inferHostingProvider(deploymentUrl);
    }

    // Auto-attach active mentor if assigned via FacultyStudentAssignment.
    const assignment = await prisma.facultyStudentAssignment.findFirst({
      where: { userId: student.userId, active: true },
      select: { adminId: true },
    });

    const initialStatus = data.submitNow ? "SUBMITTED" : "DRAFT";
    const now = new Date();

    const created = await prisma.$transaction(async (tx) => {
      const proj = await tx.studentProject.create({
        data: {
          ownerId: student.userId,
          title: data.title,
          category: data.category,
          summary: data.summary,
          problemStatement: data.problemStatement || null,
          useCase: data.useCase || null,
          targetUsers: data.targetUsers || null,
          techStack: data.techStack,
          repoUrl,
          deploymentUrl,
          hostingProvider,
          isTeam: data.isTeam,
          mentorId: assignment?.adminId ?? null,
          status: initialStatus,
          visibility: "INSTITUTION_ONLY",
          submittedAt: data.submitNow ? now : null,
        },
      });

      await tx.projectRevision.create({
        data: {
          projectId: proj.id,
          version: 1,
          event: data.submitNow ? "SUBMITTED" : "DRAFT_CREATED",
          actorUserId: student.userId,
          snapshot: {
            title: proj.title,
            summary: proj.summary,
            repoUrl: proj.repoUrl,
            deploymentUrl: proj.deploymentUrl,
          } as Prisma.InputJsonValue,
        },
      });

      if (deploymentUrl) {
        await tx.projectDeployment.create({
          data: {
            projectId: proj.id,
            url: deploymentUrl,
            provider: hostingProvider ?? "OTHER",
            state: "URL_SUBMITTED",
          },
        });
        await tx.projectVerification.create({
          data: {
            projectId: proj.id,
            dimension: "URL_SUBMITTED",
            source: "STUDENT_SUBMITTED",
            verified: true,
            note: "Deployment URL provided by student (not yet checked).",
          },
        });
      }

      return proj;
    });

    await recordAuditLog({
      action: data.submitNow ? "PROJECT_SUBMITTED" : "PROJECT_CREATED",
      targetEmail: student.verifiedEmail,
      metadata: {
        projectId: created.id,
        userId: student.userId,
        status: created.status,
      },
    });

    return ok({ id: created.id, status: created.status }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
