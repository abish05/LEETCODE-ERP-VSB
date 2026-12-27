import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";

import { getRequestMetadata, recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import {
  generateOpaqueToken,
  hashOpaqueToken,
  signPendingIdentity,
  verifyPendingIdentity,
  type PendingStudentIdentity,
} from "@/lib/student-activation";

const IS_PROD = process.env.NODE_ENV === "production";

export const STUDENT_SESSION_COOKIE = IS_PROD
  ? "__Secure-lt.student-session"
  : "lt.student-session";

export const STUDENT_PENDING_COOKIE = IS_PROD
  ? "__Secure-lt.student-pending"
  : "lt.student-pending";

export const PORTAL_INTENT_COOKIE = "lt.portal-intent";

const SESSION_MAX_AGE_SEC = Math.max(
  300,
  Number(process.env.AUTH_SESSION_MAX_AGE) || 60 * 60 * 8,
);

export const STUDENT_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  secure: IS_PROD,
  // Intentionally NO `domain` attribute — cookies remain strictly host-only.
};

export interface AuthenticatedStudent {
  accountId: string;
  userId: string;
  registerNo: string;
  name: string;
  department: string;
  year: string | null;
  section: string | null;
  leetcodeUsername: string;
  email: string | null;
  bio: string | null;
  githubUrl: string | null;
  linkedinUrl: string | null;
  verifiedEmail: string | null;
  entraOid: string | null;
  entraTenantId: string | null;
  status: "PENDING_ACTIVATION" | "ACTIVE" | "SUSPENDED" | "PENDING_REVERIFICATION";
  totalSolved: number;
  easySolved: number;
  mediumSolved: number;
  hardSolved: number;
  todaySolved: number;
  currentStreak: number;
  maxStreak: number;
  ranking: number | null;
  contestRating: number | null;
  contestsCount: number;
  totalActiveDays: number;
  acceptanceRate: number | null;
  avatarUrl: string | null;
  lastSyncedAt: Date | null;
}

/** Creates a 60-second single-use opaque handoff ticket in PostgreSQL. */
export async function createStudentHandoff(params: {
  kind: "SESSION" | "PENDING_ACTIVATION";
  studentAccountId?: string;
  pendingPayload?: Omit<PendingStudentIdentity, "exp">;
}): Promise<string> {
  const ticket = generateOpaqueToken(32);
  const ticketHash = hashOpaqueToken(ticket);
  const expiresAt = new Date(Date.now() + 60_000);

  await prisma.studentAuthHandoff.create({
    data: {
      ticketHash,
      kind: params.kind,
      studentAccountId: params.studentAccountId ?? null,
      pendingPayload: params.pendingPayload
        ? (params.pendingPayload as unknown as Prisma.InputJsonValue)
        : undefined,
      expiresAt,
    },
  });

  return ticket;
}

/** Creates a hashed opaque DB session row and returns the raw cookie token. */
export async function createStudentSession(
  studentAccountId: string,
): Promise<{ token: string; expires: Date }> {
  const token = generateOpaqueToken(32);
  const sessionTokenHash = hashOpaqueToken(token);
  const expires = new Date(Date.now() + SESSION_MAX_AGE_SEC * 1000);
  const { ipAddress, userAgent } = await getRequestMetadata();

  await prisma.studentSession.create({
    data: {
      sessionTokenHash,
      studentAccountId,
      expires,
      ipAddress,
      userAgent,
    },
  });

  return { token, expires };
}

/** Deletes a student session by raw cookie token. Returns account info for audit. */
export async function deleteStudentSessionByToken(
  rawToken: string | undefined | null,
): Promise<{ studentAccountId: string; userId: string; email: string | null } | null> {
  if (!rawToken) return null;
  const sessionTokenHash = hashOpaqueToken(rawToken);
  try {
    const deleted = await prisma.studentSession.delete({
      where: { sessionTokenHash },
      include: {
        studentAccount: {
          select: { id: true, userId: true, verifiedEmail: true },
        },
      },
    });
    return {
      studentAccountId: deleted.studentAccount.id,
      userId: deleted.studentAccount.userId,
      email: deleted.studentAccount.verifiedEmail,
    };
  } catch {
    return null;
  }
}

/** Reads and validates the live student session from PostgreSQL. */
export async function getCurrentStudent(): Promise<AuthenticatedStudent | null> {
  const store = await cookies();
  const rawToken =
    store.get("__Secure-lt.student-session")?.value ||
    store.get("lt.student-session")?.value;

  if (!rawToken) return null;

  const sessionTokenHash = hashOpaqueToken(rawToken);
  const record = await prisma.studentSession.findUnique({
    where: { sessionTokenHash },
    include: {
      studentAccount: {
        include: {
          user: true,
        },
      },
    },
  });

  if (!record) return null;

  if (record.expires <= new Date() || record.studentAccount.status !== "ACTIVE") {
    await prisma.studentSession.delete({ where: { id: record.id } }).catch(() => {});
    return null;
  }

  const acc = record.studentAccount;
  const u = acc.user;

  return {
    accountId: acc.id,
    userId: u.id,
    registerNo: u.registerNo,
    name: u.name,
    department: u.department,
    year: u.year,
    section: u.section,
    leetcodeUsername: u.leetcodeUsername,
    email: u.email,
    bio: u.bio,
    githubUrl: u.githubUrl,
    linkedinUrl: u.linkedinUrl,
    verifiedEmail: acc.verifiedEmail,
    entraOid: acc.entraOid,
    entraTenantId: acc.entraTenantId,
    status: acc.status,
    totalSolved: u.totalSolved,
    easySolved: u.easySolved,
    mediumSolved: u.mediumSolved,
    hardSolved: u.hardSolved,
    todaySolved: u.todaySolved,
    currentStreak: u.currentStreak,
    maxStreak: u.maxStreak,
    ranking: u.ranking,
    contestRating: u.contestRating,
    contestsCount: u.contestsCount,
    totalActiveDays: u.totalActiveDays,
    acceptanceRate: u.acceptanceRate,
    avatarUrl: u.avatarUrl,
    lastSyncedAt: u.lastSyncedAt,
  };
}

/** Authoritative guard for `/api/student/*` routes (excludes `/api/student/auth/*` and `/activate`). */
export async function requireStudent(): Promise<
  | { student: AuthenticatedStudent; response: null }
  | { student: null; response: NextResponse }
> {
  const student = await getCurrentStudent();
  if (!student) {
    return {
      student: null,
      response: NextResponse.json(
        { error: "Student authentication required. Please sign in again." },
        { status: 401 },
      ),
    };
  }
  return { student, response: null };
}

/** Reads the HMAC-signed pending Entra identity cookie (for `/student/activate`). */
export async function getPendingStudent(): Promise<PendingStudentIdentity | null> {
  const store = await cookies();
  const raw =
    store.get("__Secure-lt.student-pending")?.value ||
    store.get("lt.student-pending")?.value;
  return verifyPendingIdentity(raw);
}

/** Helper to attach the signed pending-identity cookie to a NextResponse. */
export function setPendingIdentityCookie(
  response: NextResponse,
  identity: Omit<PendingStudentIdentity, "exp">,
): void {
  const signed = signPendingIdentity(identity);
  response.cookies.set(STUDENT_PENDING_COOKIE, signed, {
    ...STUDENT_COOKIE_OPTIONS,
    maxAge: 60 * 15,
  });
}

/** Helper to attach the student session cookie and clear pending cookie. */
export function setStudentSessionCookie(
  response: NextResponse,
  token: string,
  expires: Date,
): void {
  response.cookies.set(STUDENT_SESSION_COOKIE, token, {
    ...STUDENT_COOKIE_OPTIONS,
    expires,
  });
  response.cookies.delete(STUDENT_PENDING_COOKIE);
  response.cookies.delete(PORTAL_INTENT_COOKIE);
}

export async function logStudentLogout(rawToken: string | undefined | null): Promise<void> {
  const deleted = await deleteStudentSessionByToken(rawToken);
  if (deleted) {
    await recordAuditLog({
      action: "STUDENT_LOGOUT",
      targetEmail: deleted.email,
      metadata: {
        studentAccountId: deleted.studentAccountId,
        userId: deleted.userId,
      },
    });
  }
}
