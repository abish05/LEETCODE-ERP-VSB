import { NextResponse, type NextRequest } from "next/server";
import {
  classifyHost,
  isSharedPath,
  isStudentPath,
  sanitizePortalCallbackUrl,
} from "@/lib/hosts";

function hasAdminCookie(request: NextRequest): boolean {
  return Boolean(
    request.cookies.get("__Secure-authjs.session-token")?.value ||
      request.cookies.get("authjs.session-token")?.value,
  );
}

function hasStudentCookie(request: NextRequest): boolean {
  return Boolean(
    request.cookies.get("__Secure-lt.student-session")?.value ||
      request.cookies.get("lt.student-session")?.value,
  );
}

/**
 * Next.js 16 Proxy — hostname-allowlisted optimistic gate for both portals:
 *  - Student portal: `students.vsbcetc.org`
 *  - Management / Faculty portal: `controlunit.vsbcetc.org` (transition: `leetcodemonitor.vsbcetc.org`)
 *
 * Full session validity, `isActive`/`status`, role, department, and row-level
 * ownership checks are ALWAYS enforced authoritatively against PostgreSQL in
 * server layouts and API guards (`requireAuth`, `requireRole`, `requireStudent`).
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const rawHost = request.headers.get("host") || request.headers.get("x-forwarded-host");
  const { portal, isLocalDev, isPreviewHost } = classifyHost(rawHost);
  const allowsBothPortals = isLocalDev || isPreviewHost;

  // Reject unapproved hostnames immediately (prevents Host-header spoofing).
  if (portal === "unknown") {
    return NextResponse.json({ error: "Unknown host" }, { status: 400 });
  }

  // Always allow shared auth endpoints & public auth pages.
  if (isSharedPath(pathname)) {
    return NextResponse.next();
  }

  const studentRoute = isStudentPath(pathname);
  const studentPublic =
    pathname === "/student/activate" ||
    pathname === "/api/student/activate" ||
    pathname === "/api/student/auth/complete" ||
    pathname === "/api/student/auth/logout";

  // ── Production Student Host Isolation (`students.vsbcetc.org`) ───────────
  if (portal === "student") {
    if (pathname === "/") {
      return NextResponse.redirect(new URL("/student/dashboard", request.url));
    }
    if (!studentRoute) {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json(
          { error: "Forbidden on student portal host." },
          { status: 403 },
        );
      }
      return NextResponse.redirect(new URL("/student/dashboard", request.url));
    }
    if (studentPublic) {
      return NextResponse.next();
    }
    if (!hasStudentCookie(request)) {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json(
          { error: "Student authentication required." },
          { status: 401 },
        );
      }
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set(
        "callbackUrl",
        sanitizePortalCallbackUrl(`${pathname}${search}`, "student"),
      );
      return NextResponse.redirect(loginUrl);
    }
    return NextResponse.next();
  }

  // ── Production Management Host Isolation (`controlunit.vsbcetc.org`) ─────
  if (!allowsBothPortals && studentRoute) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Forbidden on management portal host." },
        { status: 403 },
      );
    }
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  // ── Shared-host support for `/student/*` on local dev & exact Vercel Preview ─
  if (allowsBothPortals && studentRoute) {
    if (studentPublic) return NextResponse.next();
    if (!hasStudentCookie(request)) {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json(
          { error: "Student authentication required." },
          { status: 401 },
        );
      }
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set(
        "callbackUrl",
        sanitizePortalCallbackUrl(`${pathname}${search}`, "student"),
      );
      return NextResponse.redirect(loginUrl);
    }
    return NextResponse.next();
  }

  // ── Management / Faculty routes (existing behavior preserved) ────────────
  if (!hasAdminCookie(request)) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Authentication required. Please sign in again." },
        { status: 401 },
      );
    }

    const loginUrl = new URL("/login", request.url);
    const callbackUrl = sanitizePortalCallbackUrl(`${pathname}${search}`, "management");
    if (callbackUrl !== "/dashboard") {
      loginUrl.searchParams.set("callbackUrl", callbackUrl);
    }
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export default proxy;

export const config = {
  /**
   * Guard every page and API route except:
   *  - /api/auth/*             → the Auth.js OIDC endpoints
   *  - /api/sync               → GitHub Actions, with CRON_SECRET or a session
   *  - /api/health             → uptime probe
   *  - /api/attendance/agent/* → the on-campus Windows agent
   *  - Next.js internals and static assets
   *
   * The agent has no browser, no Entra identity and no session cookie, so the
   * portal gate can only ever reject it. Each agent route authenticates itself
   * against ATTENDANCE_AGENT_SECRET with a timing-safe comparison and fails
   * closed when the secret is unset or too short — the same arrangement
   * /api/sync already uses for CRON_SECRET.
   */
  matcher: [
    "/((?!api/auth|api/sync|api/health|api/attendance/agent|_next/static|_next/image|_vercel/|favicon.ico|logo.png|logo.svg|.*\\.(?:png|jpg|jpeg|svg|gif|webp|ico|woff|woff2|ttf)$).*)",
  ],
};
