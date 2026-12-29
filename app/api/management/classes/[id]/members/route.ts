import type { NextRequest } from "next/server";
import { z } from "zod";

import {
  badRequest,
  forbidden,
  handleError,
  notFound,
  ok,
  requireRole,
  requireWriter,
} from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { ensureCanAccessRecordDepartment } from "@/lib/department-scope";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** GET /api/management/classes/[id]/members — scoped active student roster. */
export async function GET(_request: NextRequest, { params }: Context) {
  const { admin, response } = await requireRole(
    ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD", "STAFF"],
    { resource: "GET /api/management/classes/[id]/members" },
  );
  if (response) return response;

  try {
    const { id } = await params;
    const cls = await prisma.class.findUnique({
      where: { id },
      include: {
        staffAssignments: { where: { adminId: admin.id, isActive: true }, select: { id: true } },
      },
    });
    if (!cls) return notFound("Class not found.");

    const denied = await ensureCanAccessRecordDepartment(
      admin,
      cls.department,
      `GET /api/management/classes/${id}/members`,
    );
    if (denied) return denied;

    if (admin.role === "STAFF" && cls.staffAssignments.length === 0) {
      return forbidden("You are not assigned to this class.");
    }

    const members = await prisma.classMembership.findMany({
      where: { classId: id, isActive: true },
      orderBy: { user: { registerNo: "asc" } },
      include: {
        user: {
          select: {
            id: true,
            registerNo: true,
            name: true,
            department: true,
            year: true,
            section: true,
          },
        },
      },
    });

    return ok({
      classLabel: cls.label,
      members: members.map((m) => ({
        membershipId: m.id,
        effectiveFrom: m.effectiveFrom.toISOString(),
        reason: m.reason,
        ...m.user,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

const assignMemberSchema = z
  .object({
    registerNo: z.string().trim().min(1).max(40).optional(),
    registerNos: z.array(z.string().trim().min(1).max(40)).min(1).max(250).optional(),
    reason: z
      .enum(["INITIAL_RECONCILIATION", "TRANSFER", "PROMOTION", "CORRECTION"])
      .default("INITIAL_RECONCILIATION"),
  })
  .refine(
    (d) => Boolean(d.registerNo || (d.registerNos && d.registerNos.length > 0)),
    { message: "Provide registerNo or registerNos." },
  );

/**
 * POST /api/management/classes/[id]/members
 * Assigns or transfers one student (`registerNo`) OR a bulk batch (`registerNos`, up to 250)
 * into an active class atomically inside a single transaction with full history.
 */
export async function POST(request: NextRequest, { params }: Context) {
  const { admin: actor, response } = await requireWriter(
    "POST /api/management/classes/[id]/members",
  );
  if (response) return response;

  try {
    const { id: classId } = await params;
    const cls = await prisma.class.findUnique({ where: { id: classId } });
    if (!cls || !cls.isActive) return notFound("Active class not found.");

    const parsed = assignMemberSchema.safeParse(await request.json());
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const regSet = new Set<string>();
    if (parsed.data.registerNo) regSet.add(parsed.data.registerNo.toUpperCase());
    for (const r of parsed.data.registerNos ?? []) regSet.add(r.toUpperCase());
    const requestedRegs = [...regSet];

    const students = await prisma.user.findMany({
      where: { registerNo: { in: requestedRegs }, role: "STUDENT" },
      include: {
        classMemberships: {
          where: { isActive: true },
          take: 1,
        },
      },
    });

    if (students.length === 0) {
      return notFound(
        requestedRegs.length === 1
          ? `Student "${requestedRegs[0]}" not found.`
          : "No matching student records found.",
      );
    }

    const foundRegs = new Set(students.map((s) => s.registerNo));
    const missingRegs = requestedRegs.filter((r) => !foundRegs.has(r));

    const now = new Date();
    const summary = await prisma.$transaction(async (tx) => {
      let added = 0;
      let transferred = 0;
      let skipped = 0;
      let lastMembershipId: string | null = null;

      const toCloseIds: string[] = [];
      const toCreateMemberships: Array<{
        classId: string;
        userId: string;
        isActive: boolean;
        effectiveFrom: Date;
        reason: string;
        assignedById: string;
      }> = [];
      const toCreateHistory: Array<{
        targetType: "CLASS_MEMBERSHIP";
        action: "ASSIGNED" | "TRANSFERRED" | "PROMOTED_YEAR";
        department: string;
        classId: string;
        userId: string;
        actorAdminId: string;
        actorEmail: string;
        actorRole: typeof actor.role;
        reason: string;
        metadata: { previousClassId: string | null; registerNo: string };
      }> = [];

      for (const student of students) {
        const prev = student.classMemberships[0] ?? null;
        if (prev && prev.classId === classId) {
          skipped++;
          continue;
        }
        if (prev) {
          toCloseIds.push(prev.id);
          transferred++;
        } else {
          added++;
        }
        toCreateMemberships.push({
          classId,
          userId: student.id,
          isActive: true,
          effectiveFrom: now,
          reason: parsed.data.reason,
          assignedById: actor.id,
        });
        toCreateHistory.push({
          targetType: "CLASS_MEMBERSHIP",
          action:
            parsed.data.reason === "PROMOTION"
              ? "PROMOTED_YEAR"
              : prev
                ? "TRANSFERRED"
                : "ASSIGNED",
          department: cls.department,
          classId,
          userId: student.id,
          actorAdminId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          reason: parsed.data.reason,
          metadata: { previousClassId: prev?.classId ?? null, registerNo: student.registerNo },
        });
      }

      if (toCloseIds.length > 0) {
        await tx.classMembership.updateMany({
          where: { id: { in: toCloseIds } },
          data: { isActive: false, effectiveTo: now },
        });
      }
      if (toCreateMemberships.length > 0) {
        await tx.classMembership.createMany({ data: toCreateMemberships });
        await tx.assignmentHistory.createMany({ data: toCreateHistory });
        if (toCreateMemberships.length === 1) {
          const single = await tx.classMembership.findFirst({
            where: { classId, userId: toCreateMemberships[0].userId, isActive: true },
            select: { id: true },
          });
          lastMembershipId = single?.id ?? null;
        }
      }

      return { added, transferred, skipped, lastMembershipId };
    });

    await recordAuditLog({
      action: "CLASS_MEMBERSHIP_CHANGED",
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      metadata: {
        classId,
        classLabel: cls.label,
        reason: parsed.data.reason,
        requestedCount: requestedRegs.length,
        added: summary.added,
        transferred: summary.transferred,
        skipped: summary.skipped,
        missingCount: missingRegs.length,
      },
    });

    return ok(
      {
        classId,
        classLabel: cls.label,
        membershipId: summary.lastMembershipId,
        added: summary.added,
        transferred: summary.transferred,
        skipped: summary.skipped,
        missingRegs,
      },
      { status: 201 },
    );
  } catch (error) {
    return handleError(error);
  }
}
