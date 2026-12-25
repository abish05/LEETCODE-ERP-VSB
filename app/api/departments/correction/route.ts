import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { z } from "zod";

import { badRequest, handleError, ok, requireSuperAdmin } from "@/lib/api";
import { getRequestMetadata } from "@/lib/audit";
import { buildDepartmentCorrectionPlan } from "@/lib/department-correction";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/departments/correction — SUPER_ADMIN ONLY.
 * Generates a read-only preview of proposed department corrections based ONLY
 * on verified branch-code mappings in `lib/department-correction.ts`.
 */
export async function GET() {
  const { response } = await requireSuperAdmin("GET /api/departments/correction");
  if (response) return response;

  try {
    const users = await prisma.user.findMany({
      orderBy: [{ registerNo: "asc" }],
      select: {
        id: true,
        registerNo: true,
        name: true,
        department: true,
        role: true,
      },
    });

    const plan = buildDepartmentCorrectionPlan(users);
    return ok(plan);
  } catch (error) {
    return handleError(error);
  }
}

const executeSchema = z.object({
  approved: z.literal(true, {
    errorMap: () => ({ message: "Explicit approval is required to execute department correction." }),
  }),
});

/**
 * POST /api/departments/correction — SUPER_ADMIN ONLY.
 * Re-reads all users and executes ONLY verified branch-code corrections inside
 * a database transaction. Unknown codes and malformed register numbers are left
 * untouched. Preserves all LeetCode stats, snapshots, and notifications.
 */
export async function POST(request: NextRequest) {
  const { admin: actor, response } = await requireSuperAdmin(
    "POST /api/departments/correction",
  );
  if (response) return response;

  try {
    const parsed = executeSchema.safeParse(await request.json());
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten());
    }

    const { ipAddress, userAgent } = await getRequestMetadata();

    const report = await prisma.$transaction(
      async (tx) => {
        const users = await tx.user.findMany({
          select: {
            id: true,
            registerNo: true,
            name: true,
            department: true,
            role: true,
          },
        });

        const plan = buildDepartmentCorrectionPlan(users);

        // Batch updates grouped by (oldDepartment -> newDepartment) for speed & safety
        // while keeping the exact conditional `department = oldDepartment` guard.
        let updatedCount = 0;
        const grouped = new Map<string, { oldDept: string; newDept: string; ids: string[] }>();

        for (const change of plan.changes) {
          const key = `${change.oldDepartment}\0${change.newDepartment}`;
          const entry = grouped.get(key);
          if (entry) {
            entry.ids.push(change.id);
          } else {
            grouped.set(key, {
              oldDept: change.oldDepartment,
              newDept: change.newDepartment,
              ids: [change.id],
            });
          }
        }

        for (const { oldDept, newDept, ids } of grouped.values()) {
          const res = await tx.user.updateMany({
            where: { id: { in: ids }, department: oldDept },
            data: { department: newDept },
          });
          updatedCount += res.count;
        }

        await tx.auditLog.create({
          data: {
            action: "DEPARTMENT_CORRECTION_EXECUTED",
            actorId: actor.id,
            actorEmail: actor.email,
            actorRole: actor.role,
            metadata: {
              updatedCount,
              totalUsers: plan.summary.totalUsers,
              alreadyCorrect: plan.summary.alreadyCorrect,
              unknownBranchCount: plan.summary.unknownBranchCount,
              malformedCount: plan.summary.malformedCount,
              mappings: plan.mappings,
              changesByTransition: plan.changesByTransition,
            } as Prisma.InputJsonValue,
            ipAddress,
            userAgent,
          },
        });

        return {
          executedAt: new Date().toISOString(),
          updatedCount,
          summary: plan.summary,
          changesByTransition: plan.changesByTransition,
          affectedByTargetDepartment: plan.affectedByTargetDepartment,
          unknownBranchSummary: plan.unknownBranchSummary,
        };
      },
      { maxWait: 10_000, timeout: 45_000 },
    );

    return ok(report);
  } catch (error) {
    return handleError(error);
  }
}
