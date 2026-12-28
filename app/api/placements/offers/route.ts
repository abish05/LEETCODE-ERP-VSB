import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, notFound, ok } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { resolveDepartmentScope } from "@/lib/department-scope";
import { requirePermission } from "@/lib/permission-guard";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const offerSchema = z.object({
  applicationId: z.string().min(1),
  ctcAnnual: z.number().positive().max(100_000_000).nullable().optional(),
  stipendMonthly: z.number().positive().max(10_000_000).nullable().optional(),
  role: z.string().max(200).optional(),
  location: z.string().max(200).optional(),
  offeredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  respondByOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  placementYear: z.string().max(20).optional(),
});

const statusSchema = z.object({
  offerId: z.string().min(1),
  status: z.enum(["OFFERED", "ACCEPTED", "DECLINED", "WITHDRAWN_BY_COMPANY", "JOINED"]),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** GET /api/placements/offers — offers within the caller's scope. */
export async function GET(request: NextRequest) {
  const { admin, response } = await requirePermission("placements.read", {
    resource: "GET /api/placements/offers",
  });
  if (response) return response;

  try {
    const sp = new URL(request.url).searchParams;
    const scope = await resolveDepartmentScope(
      admin,
      sp.get("department"),
      "GET /api/placements/offers",
    );
    if (!scope.ok) return scope.response;

    const offers = await prisma.placementOffer.findMany({
      where: {
        ...(scope.department ? { user: { department: scope.department } } : {}),
        ...(sp.get("placementYear") ? { placementYear: sp.get("placementYear") as string } : {}),
      },
      orderBy: { offeredOn: "desc" },
      take: Math.min(Number(sp.get("limit") ?? 200), 1000),
      select: {
        id: true,
        ctcAnnual: true,
        stipendMonthly: true,
        role: true,
        location: true,
        status: true,
        offeredOn: true,
        respondByOn: true,
        joiningDate: true,
        placementYear: true,
        company: { select: { id: true, name: true } },
        user: { select: { id: true, name: true, registerNo: true, department: true } },
      },
    });

    return ok({ offers, scope: { department: scope.department } });
  } catch (error) {
    return handleError(error);
  }
}

/** POST /api/placements/offers — record an offer against an application. */
export async function POST(request: NextRequest) {
  const { admin, response } = await requirePermission("placements.manage_opportunities", {
    resource: "POST /api/placements/offers",
  });
  if (response) return response;

  try {
    const body = await request.json();

    if (body?.action === "SET_STATUS") {
      const parsed = statusSchema.safeParse(body);
      if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

      const existing = await prisma.placementOffer.findUnique({
        where: { id: parsed.data.offerId },
        select: { id: true, status: true, userId: true },
      });
      if (!existing) return notFound("Offer not found.");

      // JOINED is terminal: a student who has joined cannot later be recorded
      // as having declined, which would silently remove them from a return
      // that has already been filed.
      if (existing.status === "JOINED" && parsed.data.status !== "JOINED") {
        return badRequest("A joined offer cannot be changed. Record a separate event instead.");
      }

      const updated = await prisma.placementOffer.update({
        where: { id: existing.id },
        data: {
          status: parsed.data.status,
          respondedAt: new Date(),
          joiningDate: parsed.data.joiningDate ? new Date(parsed.data.joiningDate) : undefined,
        },
        select: { id: true, status: true },
      });

      await recordAuditLog({
        actorId: admin.id,
        action: "PLACEMENT_OFFER_RECORDED",
        metadata: {
          offerId: updated.id,
          from: existing.status,
          to: updated.status,
          userId: existing.userId,
        },
      });

      return ok(updated);
    }

    const parsed = offerSchema.safeParse(body);
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const application = await prisma.jobApplication.findUnique({
      where: { id: parsed.data.applicationId },
      select: {
        id: true,
        userId: true,
        opportunity: { select: { companyId: true } },
        offer: { select: { id: true } },
      },
    });
    if (!application) return notFound("Application not found.");
    if (application.offer) {
      return badRequest("An offer is already recorded against this application.");
    }

    const offer = await prisma.$transaction(async (tx) => {
      const created = await tx.placementOffer.create({
        data: {
          applicationId: application.id,
          userId: application.userId,
          companyId: application.opportunity.companyId,
          ctcAnnual: parsed.data.ctcAnnual ?? null,
          stipendMonthly: parsed.data.stipendMonthly ?? null,
          role: parsed.data.role ?? null,
          location: parsed.data.location ?? null,
          offeredOn: new Date(parsed.data.offeredOn),
          respondByOn: parsed.data.respondByOn ? new Date(parsed.data.respondByOn) : null,
          placementYear: parsed.data.placementYear ?? null,
          recordedById: admin.id,
        },
        select: { id: true },
      });

      // Keep the application in step, so the student's own view agrees with
      // what the placement office recorded.
      await tx.jobApplication.update({
        where: { id: application.id },
        data: { status: "OFFERED" },
      });

      return created;
    });

    await recordAuditLog({
      actorId: admin.id,
      action: "PLACEMENT_OFFER_RECORDED",
      metadata: {
        offerId: offer.id,
        applicationId: application.id,
        userId: application.userId,
        ctcAnnual: parsed.data.ctcAnnual ?? null,
      },
    });

    return ok(offer, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
