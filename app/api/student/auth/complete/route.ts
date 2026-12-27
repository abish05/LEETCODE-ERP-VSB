import { NextResponse, type NextRequest } from "next/server";

import { prisma } from "@/lib/prisma";
import { hashOpaqueToken, type PendingStudentIdentity } from "@/lib/student-activation";
import {
  createStudentSession,
  setPendingIdentityCookie,
  setStudentSessionCookie,
} from "@/lib/student-auth";

export const dynamic = "force-dynamic";

/**
 * GET /api/student/auth/complete?ticket=<opaque>
 * Consumes a single-use 60-second handoff ticket issued inside `auth.ts`
 * after Microsoft Entra ID OIDC verification, sets host-only HttpOnly cookies,
 * and redirects to `/student/dashboard` or `/student/activate`.
 */
export async function GET(request: NextRequest) {
  const ticket = new URL(request.url).searchParams.get("ticket")?.trim();
  if (!ticket) {
    return NextResponse.redirect(new URL("/login?error=OAuthCallback", request.url));
  }

  const ticketHash = hashOpaqueToken(ticket);

  try {
    // Atomically read and delete the ticket so it can never be replayed.
    const handoff = await prisma.$transaction(async (tx) => {
      const found = await tx.studentAuthHandoff.findUnique({
        where: { ticketHash },
      });
      if (!found) return null;
      await tx.studentAuthHandoff.delete({ where: { id: found.id } });
      if (found.expiresAt <= new Date()) return null;
      return found;
    });

    if (!handoff) {
      return NextResponse.redirect(new URL("/login?error=Verification", request.url));
    }

    if (handoff.kind === "SESSION" && handoff.studentAccountId) {
      const { token, expires } = await createStudentSession(handoff.studentAccountId);
      const response = NextResponse.redirect(
        new URL("/student/dashboard", request.url),
      );
      setStudentSessionCookie(response, token, expires);
      return response;
    }

    if (handoff.kind === "PENDING_ACTIVATION" && handoff.pendingPayload) {
      const payload = handoff.pendingPayload as unknown as Omit<
        PendingStudentIdentity,
        "exp"
      >;
      const response = NextResponse.redirect(
        new URL("/student/activate", request.url),
      );
      setPendingIdentityCookie(response, payload);
      return response;
    }

    return NextResponse.redirect(new URL("/login?error=Default", request.url));
  } catch (error) {
    console.error("[student-auth] Failed to complete handoff:", error);
    return NextResponse.redirect(new URL("/unauthorized?reason=auth_error", request.url));
  }
}
