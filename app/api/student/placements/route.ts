import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, notFound, ok } from "@/lib/api";
import { evaluateOpportunityEligibility } from "@/lib/eligibility";
import { prisma } from "@/lib/prisma";
import { safeUrlOrNull } from "@/lib/student-activation";
import { requireStudent } from "@/lib/student-auth";

export const dynamic = "force-dynamic";

/** GET /api/student/placements — eligible opportunities + student's OWN apps & resumes only. */
export async function GET() {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const [opportunities, applications, resumes, activeProjectsCount] = await Promise.all([
      prisma.jobOpportunity.findMany({
        where: { status: "PUBLISHED" },
        orderBy: { applyDeadline: "asc" },
        include: {
          company: { select: { name: true, websiteUrl: true, industry: true } },
          eligibility: true,
        },
      }),
      prisma.jobApplication.findMany({
        where: { userId: student.userId },
        orderBy: { appliedAt: "desc" },
        include: {
          opportunity: {
            select: {
              id: true,
              title: true,
              kind: true,
              company: { select: { name: true } },
            },
          },
          interviews: { orderBy: { scheduledAt: "asc" } },
        },
      }),
      prisma.resumeDocument.findMany({
        where: { userId: student.userId, deletedAt: null },
        orderBy: [{ isDefault: "desc" }, { uploadedAt: "desc" }],
      }),
      prisma.studentProject.count({
        where: { ownerId: student.userId, status: { not: "ARCHIVED" } },
      }),
    ]);

    const appliedSet = new Set(applications.map((a) => a.opportunityId));

    return ok({
      opportunities: opportunities.map((o) => {
        const evalRes = evaluateOpportunityEligibility(
          {
            department: student.department,
            year: student.year,
            totalSolved: student.totalSolved,
            hasActiveProject: activeProjectsCount > 0,
          },
          o.eligibility,
        );
        return {
          id: o.id,
          title: o.title,
          kind: o.kind,
          description: o.description,
          ctcOrStipend: o.ctcOrStipend,
          location: o.location,
          applyDeadline: o.applyDeadline.toISOString(),
          externalUrl: o.externalUrl,
          company: o.company,
          eligible: evalRes.eligible,
          ineligibilityReasons: evalRes.reasons,
          alreadyApplied: appliedSet.has(o.id),
        };
      }),
      applications: applications.map((a) => ({
        id: a.id,
        status: a.status,
        appliedAt: a.appliedAt.toISOString(),
        opportunity: a.opportunity,
        interviews: a.interviews.map((iv) => ({
          ...iv,
          scheduledAt: iv.scheduledAt.toISOString(),
        })),
      })),
      resumes: resumes.map((r) => ({
        id: r.id,
        label: r.label,
        version: r.version,
        externalUrl: r.externalUrl,
        originalFileName: r.originalFileName,
        isDefault: r.isDefault,
        uploadedAt: r.uploadedAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

const applySchema = z.object({
  action: z.enum(["APPLY"]),
  opportunityId: z.string().min(1),
  resumeId: z.string().optional(),
  coverNote: z.string().trim().max(1000).optional(),
});

const resumeSchema = z.object({
  action: z.enum(["ADD_RESUME"]),
  label: z.string().trim().min(2).max(100),
  externalUrl: z.string().trim().min(8).max(400),
  isDefault: z.boolean().default(true),
});

export async function POST(request: NextRequest) {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const body = await request.json();

    if (body?.action === "ADD_RESUME") {
      const parsed = resumeSchema.safeParse(body);
      if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());
      const safe = safeUrlOrNull(parsed.data.externalUrl);
      if (!safe) return badRequest("Provide a valid HTTPS link to your resume.");

      const count = await prisma.resumeDocument.count({ where: { userId: student.userId } });
      const saved = await prisma.$transaction(async (tx) => {
        if (parsed.data.isDefault) {
          await tx.resumeDocument.updateMany({
            where: { userId: student.userId, isDefault: true },
            data: { isDefault: false },
          });
        }
        return tx.resumeDocument.create({
          data: {
            userId: student.userId,
            label: parsed.data.label,
            version: count + 1,
            externalUrl: safe,
            originalFileName: `${parsed.data.label.replace(/[^A-Za-z0-9_-]/g, "_")}.pdf`,
            isDefault: parsed.data.isDefault,
          },
        });
      });
      return ok({ id: saved.id }, { status: 201 });
    }

    const parsed = applySchema.safeParse(body);
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const opp = await prisma.jobOpportunity.findUnique({
      where: { id: parsed.data.opportunityId },
      include: { eligibility: true },
    });
    if (!opp || opp.status !== "PUBLISHED") return notFound("Opportunity not found or closed.");

    const activeProjects = await prisma.studentProject.count({
      where: { ownerId: student.userId, status: { not: "ARCHIVED" } },
    });
    const evalRes = evaluateOpportunityEligibility(
      {
        department: student.department,
        year: student.year,
        totalSolved: student.totalSolved,
        hasActiveProject: activeProjects > 0,
      },
      opp.eligibility,
    );
    if (!evalRes.eligible) {
      return badRequest(`Not eligible: ${evalRes.reasons.join(" ")}`);
    }

    if (parsed.data.resumeId) {
      const resume = await prisma.resumeDocument.findFirst({
        where: { id: parsed.data.resumeId, userId: student.userId, deletedAt: null },
      });
      if (!resume) return badRequest("Selected resume does not belong to you.");
    }

    const app = await prisma.jobApplication.upsert({
      where: {
        opportunityId_userId: { opportunityId: opp.id, userId: student.userId },
      },
      create: {
        opportunityId: opp.id,
        userId: student.userId,
        resumeId: parsed.data.resumeId || null,
        coverNote: parsed.data.coverNote || null,
        status: "APPLIED",
      },
      update: {},
    });

    return ok({ id: app.id, status: app.status }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
