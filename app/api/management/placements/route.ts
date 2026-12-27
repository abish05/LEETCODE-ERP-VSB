import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, notFound, ok, requireRole, requireWriter } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { isOfficialDepartment } from "@/lib/departments";
import { prisma } from "@/lib/prisma";
import { safeUrlOrNull } from "@/lib/student-activation";

export const dynamic = "force-dynamic";

function isValidDate(value: string) {
  return !Number.isNaN(new Date(value).getTime());
}

export async function GET() {
  const { response } = await requireRole(
    ["SUPER_ADMIN", "ADMIN", "PRINCIPAL"],
    { resource: "GET /api/management/placements" },
  );
  if (response) return response;

  try {
    const [companies, opportunities] = await Promise.all([
      prisma.company.findMany({
        orderBy: { name: "asc" },
        take: 100,
        include: { _count: { select: { opportunities: true } } },
      }),
      prisma.jobOpportunity.findMany({
        orderBy: { createdAt: "desc" },
        take: 100,
        include: {
          company: { select: { name: true } },
          eligibility: true,
          _count: { select: { applications: true } },
        },
      }),
    ]);

    return ok({
      companies: companies.map((c) => ({
        ...c,
        opportunityCount: c._count.opportunities,
      })),
      opportunities: opportunities.map((o) => ({
        ...o,
        applyDeadline: o.applyDeadline.toISOString(),
        applicationCount: o._count.applications,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

const companySchema = z.object({
  kind: z.literal("COMPANY"),
  name: z.string().trim().min(2).max(120),
  industry: z.string().trim().max(80).nullable().optional(),
  location: z.string().trim().max(120).nullable().optional(),
  websiteUrl: z.string().trim().max(300).nullable().optional().or(z.literal("")),
});

const companyPatchSchema = companySchema.extend({
  id: z.string().min(1),
});

const opportunitySchema = z.object({
  kind: z.literal("OPPORTUNITY"),
  companyId: z.string().min(1),
  title: z.string().trim().min(3).max(160),
  opportunityKind: z.enum(["PLACEMENT", "INTERNSHIP", "APPRENTICESHIP"]).default("PLACEMENT"),
  description: z.string().trim().min(10).max(2000),
  ctcOrStipend: z.string().trim().max(80).nullable().optional(),
  location: z.string().trim().max(120).nullable().optional(),
  externalUrl: z.string().trim().max(300).nullable().optional().or(z.literal("")),
  applyDeadline: z.string().min(8).refine(isValidDate, "Invalid deadline date"),
  status: z.enum(["DRAFT", "PUBLISHED", "CLOSED", "ARCHIVED"]).optional(),
  departments: z.array(z.string()).default([]),
  years: z.array(z.number().int().min(1).max(6)).default([]),
  minLeetCodeSolved: z.number().int().min(0).max(5000).nullable().optional(),
});

const opportunityPatchSchema = opportunitySchema.extend({
  id: z.string().min(1),
});

const deleteSchema = z.object({
  kind: z.enum(["COMPANY", "OPPORTUNITY"]),
  id: z.string().min(1),
});

export async function POST(request: NextRequest) {
  const { admin: actor, response } = await requireWriter("POST /api/management/placements");
  if (response) return response;

  try {
    const body = await request.json();

    if (body?.kind === "COMPANY") {
      const parsed = companySchema.safeParse(body);
      if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());
      const websiteUrl = parsed.data.websiteUrl ? safeUrlOrNull(parsed.data.websiteUrl) : null;
      const saved = await prisma.company.create({
        data: {
          name: parsed.data.name,
          industry: parsed.data.industry || null,
          location: parsed.data.location || null,
          websiteUrl,
        },
      });
      return ok({ id: saved.id }, { status: 201 });
    }

    const parsed = opportunitySchema.safeParse({ ...body, kind: "OPPORTUNITY" });
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const normalizedDepts = parsed.data.departments.map((d) => d.trim().toUpperCase()).filter(Boolean);
    if (normalizedDepts.some((d) => !isOfficialDepartment(d))) {
      return badRequest("Eligibility departments must be official department codes.");
    }

    const externalUrl = parsed.data.externalUrl ? safeUrlOrNull(parsed.data.externalUrl) : null;

    const companyExists = await prisma.company.findUnique({ where: { id: parsed.data.companyId } });
    if (!companyExists) return notFound("Company not found.");

    const created = await prisma.$transaction(async (tx) => {
      const opp = await tx.jobOpportunity.create({
        data: {
          companyId: parsed.data.companyId,
          title: parsed.data.title,
          kind: parsed.data.opportunityKind,
          description: parsed.data.description,
          ctcOrStipend: parsed.data.ctcOrStipend || null,
          location: parsed.data.location || null,
          externalUrl,
          applyDeadline: new Date(parsed.data.applyDeadline),
          status: parsed.data.status ?? "PUBLISHED",
          createdById: actor.id,
        },
      });
      await tx.opportunityEligibility.create({
        data: {
          opportunityId: opp.id,
          departments: normalizedDepts,
          years: parsed.data.years,
          minLeetCodeSolved: parsed.data.minLeetCodeSolved ?? null,
        },
      });
      return opp;
    });

    await recordAuditLog({
      action: "PLACEMENT_OPPORTUNITY_PUBLISHED",
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      metadata: { opportunityId: created.id, title: created.title },
    });

    return ok({ id: created.id }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(request: NextRequest) {
  const { response } = await requireWriter("PATCH /api/management/placements");
  if (response) return response;

  try {
    const body = await request.json();

    if (body?.kind === "COMPANY") {
      const parsed = companyPatchSchema.safeParse(body);
      if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());
      const existing = await prisma.company.findUnique({ where: { id: parsed.data.id } });
      if (!existing) return notFound("Company not found.");

      const websiteUrl = parsed.data.websiteUrl ? safeUrlOrNull(parsed.data.websiteUrl) : null;
      const updated = await prisma.company.update({
        where: { id: parsed.data.id },
        data: {
          name: parsed.data.name,
          industry: parsed.data.industry || null,
          location: parsed.data.location || null,
          websiteUrl,
        },
      });
      return ok({ id: updated.id });
    }

    if (body?.kind === "OPPORTUNITY") {
      const parsed = opportunityPatchSchema.safeParse(body);
      if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());
      const existing = await prisma.jobOpportunity.findUnique({ where: { id: parsed.data.id } });
      if (!existing) return notFound("Opportunity not found.");

      const normalizedDepts = parsed.data.departments.map((d) => d.trim().toUpperCase()).filter(Boolean);
      if (normalizedDepts.some((d) => !isOfficialDepartment(d))) {
        return badRequest("Eligibility departments must be official department codes.");
      }

      const companyExists = await prisma.company.findUnique({ where: { id: parsed.data.companyId } });
      if (!companyExists) return notFound("Company not found.");

      const externalUrl = parsed.data.externalUrl ? safeUrlOrNull(parsed.data.externalUrl) : null;

      const updated = await prisma.$transaction(async (tx) => {
        const opp = await tx.jobOpportunity.update({
          where: { id: parsed.data.id },
          data: {
            companyId: parsed.data.companyId,
            title: parsed.data.title,
            kind: parsed.data.opportunityKind,
            description: parsed.data.description,
            ctcOrStipend: parsed.data.ctcOrStipend || null,
            location: parsed.data.location || null,
            externalUrl,
            applyDeadline: new Date(parsed.data.applyDeadline),
            ...(parsed.data.status ? { status: parsed.data.status } : {}),
          },
        });
        await tx.opportunityEligibility.upsert({
          where: { opportunityId: opp.id },
          create: {
            opportunityId: opp.id,
            departments: normalizedDepts,
            years: parsed.data.years,
            minLeetCodeSolved: parsed.data.minLeetCodeSolved ?? null,
          },
          update: {
            departments: normalizedDepts,
            years: parsed.data.years,
            minLeetCodeSolved: parsed.data.minLeetCodeSolved ?? null,
          },
        });
        return opp;
      });
      return ok({ id: updated.id });
    }

    return badRequest("Invalid kind. Expected COMPANY or OPPORTUNITY.");
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(request: NextRequest) {
  const { response } = await requireWriter("DELETE /api/management/placements");
  if (response) return response;

  try {
    const sp = request.nextUrl.searchParams;
    let payload: unknown;
    if (sp.get("kind") && sp.get("id")) {
      payload = { kind: sp.get("kind"), id: sp.get("id") };
    } else {
      payload = await request.json().catch(() => null);
    }

    const parsed = deleteSchema.safeParse(payload);
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    if (parsed.data.kind === "COMPANY") {
      const existing = await prisma.company.findUnique({
        where: { id: parsed.data.id },
        include: { _count: { select: { opportunities: true } } },
      });
      if (!existing) return notFound("Company not found.");
      if (existing._count.opportunities > 0) {
        return NextResponse.json(
          {
            error: `Cannot delete ${existing.name} while ${existing._count.opportunities} job opportunity record(s) belong to it. Delete those drives first.`,
          },
          { status: 409 },
        );
      }

      await prisma.company.delete({ where: { id: parsed.data.id } });
      return ok({ deleted: true, id: parsed.data.id });
    }

    const existing = await prisma.jobOpportunity.findUnique({ where: { id: parsed.data.id } });
    if (!existing) return notFound("Opportunity not found.");
    await prisma.jobOpportunity.delete({ where: { id: parsed.data.id } });
    return ok({ deleted: true, id: parsed.data.id });
  } catch (error) {
    return handleError(error);
  }
}
