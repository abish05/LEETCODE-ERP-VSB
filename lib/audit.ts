import type { AdminRole, AuditAction, Prisma } from "@prisma/client";
import { headers } from "next/headers";

import { prisma } from "@/lib/prisma";

export interface AuditEntry {
  action: AuditAction;
  actorId?: string | null;
  actorEmail?: string | null;
  actorRole?: AdminRole | null;
  targetAdminId?: string | null;
  targetEmail?: string | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
}

/** Safely extracts client IP and User-Agent from request headers if available. */
export async function getRequestMetadata(): Promise<{
  ipAddress: string | null;
  userAgent: string | null;
}> {
  try {
    const h = await headers();
    const forwarded = h.get("x-forwarded-for");
    const ipAddress =
      forwarded?.split(",")[0]?.trim() ||
      h.get("x-real-ip")?.trim() ||
      null;
    const rawUa = h.get("user-agent")?.trim() || null;
    const userAgent = rawUa ? rawUa.slice(0, 500) : null;
    return { ipAddress, userAgent };
  } catch {
    return { ipAddress: null, userAgent: null };
  }
}

/**
 * Persists a security/RBAC audit event without ever throwing or leaking
 * credentials/tokens. Never call with passwords, client secrets, or OAuth tokens.
 */
export async function recordAuditLog(entry: AuditEntry): Promise<void> {
  try {
    let { ipAddress, userAgent } = entry;
    if (ipAddress === undefined || userAgent === undefined) {
      const meta = await getRequestMetadata();
      ipAddress = ipAddress ?? meta.ipAddress;
      userAgent = userAgent ?? meta.userAgent;
    }

    await prisma.auditLog.create({
      data: {
        action: entry.action,
        actorId: entry.actorId ?? null,
        actorEmail: entry.actorEmail ?? null,
        actorRole: entry.actorRole ?? null,
        targetAdminId: entry.targetAdminId ?? null,
        targetEmail: entry.targetEmail ?? null,
        metadata: entry.metadata
          ? (entry.metadata as Prisma.InputJsonValue)
          : undefined,
        ipAddress: ipAddress ?? null,
        userAgent: userAgent ?? null,
      },
    });
  } catch (error) {
    console.error("[audit] Failed to persist audit event:", {
      action: entry.action,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
