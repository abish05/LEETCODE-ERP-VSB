import type { NextRequest } from "next/server";
import { z } from "zod";
import { timingSafeEqual } from "node:crypto";

import {
  badRequest,
  forbidden,
  handleError,
  ok,
  requireInstitutionReader,
  unauthorized,
} from "@/lib/api";
import { getCurrentAdmin } from "@/lib/auth-guard";
import { recordAuditLog } from "@/lib/audit";
import { canWriteData } from "@/lib/roles";
import { prisma } from "@/lib/prisma";
import { runSync } from "@/lib/sync";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** Vercel Hobby caps a serverless function at 60 s. */
export const maxDuration = 60;

/** Batch size that comfortably finishes inside the function time budget. */
const DEFAULT_BATCH = 90;

const bodySchema = z.object({
  userIds: z.array(z.string()).max(500).optional(),
  limit: z.number().int().min(1).max(500).optional(),
  /** ISO timestamp cursor — the moment the admin clicked "Sync now". */
  startedBefore: z.string().datetime().optional(),
});

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * This route is excluded from the auth proxy so GitHub Actions can reach it,
 * which means it must authorise every request itself: either the shared
 * CRON_SECRET as a bearer token, or a signed-in active ADMIN / SUPER_ADMIN.
 * VIEWER_ADMIN is strictly forbidden (403).
 */
async function authorize(
  request: NextRequest,
): Promise<{ ok: true; triggeredBy: "cron" | "manual" } | { ok: false; response: Response }> {
  const header = request.headers.get("authorization") ?? "";
  const secret = process.env.CRON_SECRET;

  if (secret && header.startsWith("Bearer ")) {
    if (constantTimeEquals(header.slice(7).trim(), secret)) {
      return { ok: true, triggeredBy: "cron" };
    }
  }

  const admin = await getCurrentAdmin();
  if (!admin) {
    return { ok: false, response: unauthorized("Authentication required.") };
  }

  if (!canWriteData(admin.role)) {
    await recordAuditLog({
      action: "ACCESS_DENIED_RBAC",
      actorId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      metadata: {
        requiredRoles: ["SUPER_ADMIN", "ADMIN"],
        actualRole: admin.role,
        resource: "POST /api/sync",
      },
    });
    return {
      ok: false,
      response: forbidden("Forbidden: Viewer Admins cannot trigger data syncs."),
    };
  }

  return { ok: true, triggeredBy: "manual" };
}

export async function POST(request: NextRequest) {
  try {
    const authResult = await authorize(request);
    if (!authResult.ok) {
      return authResult.response;
    }

    let body: unknown = {};
    try {
      body = await request.json();
    } catch {
      /* An empty body is a valid "sync the next batch" request. */
    }

    const parsed = bodySchema.safeParse(body ?? {});
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten());
    }

    const { userIds, limit, startedBefore } = parsed.data;

    const summary = await runSync({
      triggeredBy: authResult.triggeredBy,
      userIds,
      limit: userIds?.length ? undefined : (limit ?? DEFAULT_BATCH),
      startedBefore: startedBefore ? new Date(startedBefore) : undefined,
    });

    return ok(summary);
  } catch (error) {
    return handleError(error);
  }
}

/** Sync history + how much of today's run is still outstanding. */
export async function GET() {
  const { response } = await requireInstitutionReader("GET /api/sync");
  if (response) return response;

  try {
    const [history, pending, totalUsers] = await Promise.all([
      prisma.syncLog.findMany({ orderBy: { startedAt: "desc" }, take: 15 }),
      prisma.user.count({
        where: {
          status: { not: "INVALID_PROFILE" },
          OR: [
            { lastSyncedAt: null },
            {
              lastSyncedAt: {
                lt: new Date(new Date().toISOString().slice(0, 10)),
              },
            },
          ],
        },
      }),
      prisma.user.count(),
    ]);

    const last = history[0] ?? null;

    return ok({
      running: last?.status === "RUNNING",
      pending,
      totalUsers,
      last: last
        ? {
            id: last.id,
            startedAt: last.startedAt.toISOString(),
            finishedAt: last.finishedAt?.toISOString() ?? null,
            status: last.status,
            totalUsers: last.totalUsers,
            succeeded: last.succeeded,
            failed: last.failed,
            durationMs: last.durationMs,
            triggeredBy: last.triggeredBy,
            message: last.message,
          }
        : null,
      history: history.map((row) => ({
        id: row.id,
        startedAt: row.startedAt.toISOString(),
        status: row.status,
        succeeded: row.succeeded,
        failed: row.failed,
        durationMs: row.durationMs,
        triggeredBy: row.triggeredBy,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}
